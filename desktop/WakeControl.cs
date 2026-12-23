using Microsoft.Win32;
using System.Text.Json;
using System.Windows;

namespace Astral.Desktop;

public partial class MainWindow
{
    private readonly WakeListener wake;
    private int wakeId, pendingWake;
    private bool wakePaused;

    private void OnSessionSwitch(object sender, SessionSwitchEventArgs e)
    {
        if (e.Reason is SessionSwitchReason.SessionLock or SessionSwitchReason.SessionLogoff
            or SessionSwitchReason.ConsoleDisconnect or SessionSwitchReason.RemoteDisconnect)
            Dispatcher.InvokeAsync(() => StopWake());
    }

    private void OnPowerChanged(object sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Suspend) Dispatcher.InvokeAsync(() => StopWake());
    }

    private void StopWake(string status = "off", bool report = true)
    {
        int id = wakeId != 0 ? wakeId : pendingWake;
        pendingWake = wakeId = 0;
        wakePaused = false;
        wake.Dispose();
        if (closed) return;
        Title = "Astral";
        if (id > 0 && report) Send(new { type = "wake", id, status });
    }

    private void WakeEvent(string status, string? phrase = null)
    {
        if (closed || wakeId == 0) return;
        if (status is "off" or "unavailable") { StopWake(status); return; }
        Title = status switch
        {
            "awake" => "Astral · Listening for a command",
            "paused" => "Astral · Wake word paused",
            _ => "Astral · Wake microphone on"
        };
        if ((status == "command" || status == "awake") && WindowState == WindowState.Minimized)
            WindowState = WindowState.Normal;
        if (status == "command" && dashboard != null &&
            phrase is not ("start timer" or "pause timer" or "resume timer" or "stop sound"))
        {
            SetMini(false);
            SendWindowState();
        }
        Send(new { type = "wake", id = wakeId, status, phrase });
    }

    private void ConfirmWake(int id)
    {
        try
        {
            if (closed || pendingWake != id) return;
            var decision = MessageBox.Show(this,
                "Keep the microphone on for this session, even when Astral is in the background or minimized?\n\n" +
                "Windows listens locally for “Astral”. Nearby voices or speakers may trigger dashboard commands. " +
                "A wake can restore the window. No recordings are saved or uploaded.\n\n" +
                "Say “Astral, stop listening” or click Mute mic to turn it off.",
                "Enable the Astral wake word?", MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No);
            if (closed || pendingWake != id) return;
            if (decision != MessageBoxResult.Yes || !IsActive) { StopWake("denied"); return; }
            wakeId = id;
            if (!wake.Start()) { StopWake("unavailable"); return; }
            WakeEvent("waiting");
        }
        finally { pendingWake = 0; prompting = false; }
    }

    private bool HandleWake(string? type, JsonElement data)
    {
        if (type is not ("wake-start" or "wake-stop" or "wake-pause" or "wake-resume" or "wake-cancel")) return false;
        if (!data.TryGetProperty("id", out var key) || key.ValueKind != JsonValueKind.Number ||
            !key.TryGetInt32(out int id) || id < 1) return true;
        if (type == "wake-start")
        {
            if (id == wakeId || id == pendingWake) return true;
            if (closed || !IsActive || prompting || activeScan != null || wakeId != 0 || dashboard != null)
            {
                Send(new { type = "wake", id, status = "denied" });
                return true;
            }
            voice.CancelActive();
            prompting = true;
            pendingWake = id;
            Dispatcher.InvokeAsync(() => ConfirmWake(id));
            return true;
        }
        if (type == "wake-stop" && (id == wakeId || id == pendingWake)) StopWake();
        else if (id == wakeId)
        {
            if (type == "wake-pause" && !wakePaused)
            {
                wakePaused = true;
                wake.Dispose();
                WakeEvent("paused");
            }
            else if (type == "wake-resume" && wakePaused)
            {
                wakePaused = false;
                if (wake.Start()) WakeEvent("waiting");
                else StopWake("unavailable");
            }
            else if (type == "wake-cancel" && !wakePaused) wake.Disarm();
        }
        return true;
    }
}
