using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Interop;
using System.IO;
using System.Text.Json;
using System.Windows;

namespace Astral.Desktop;

internal sealed record AppChoice(string Label, string FileName)
{
    internal static AppChoice? FromId(string? id) => id switch
    {
        "calculator" => new("Calculator", "calc.exe"),
        "notepad" => new("Notepad", "notepad.exe"),
        "paint" => new("Paint", "mspaint.exe"),
        _ => null
    };

    internal ProcessStartInfo StartInfo() => new()
    {
        FileName = Path.Combine(Environment.SystemDirectory, FileName),
        WorkingDirectory = Environment.SystemDirectory,
        UseShellExecute = false
    };
}

public partial class MainWindow
{
    private sealed record SavedWindow(Rect Bounds, WindowState State, bool Pinned, ResizeMode Resize,
        double MinWidth, double MinHeight, double Zoom, WindowStyle Style);

    private SavedWindow? dashboard;
    private SavedWindow? windowed;
    private bool resumeFullscreen;

    private SavedWindow SnapshotWindow() => new(
        WindowState == WindowState.Normal ? new Rect(Left, Top, ActualWidth, ActualHeight) : RestoreBounds,
        WindowState, Topmost, ResizeMode, MinWidth, MinHeight, AstralView.ZoomFactor, WindowStyle);

    private void RestoreWindow(SavedWindow saved)
    {
        WindowState = WindowState.Normal;
        WindowStyle = saved.Style;
        Topmost = saved.Pinned;
        ResizeMode = saved.Resize;
        MinWidth = saved.MinWidth;
        MinHeight = saved.MinHeight;
        Left = saved.Bounds.Left;
        Top = saved.Bounds.Top;
        Width = saved.Bounds.Width;
        Height = saved.Bounds.Height;
        AstralView.ZoomFactor = saved.Zoom;
        WindowState = saved.State;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public int Size;
        public int Left, Top, Right, Bottom;
        public int WorkLeft, WorkTop, WorkRight, WorkBottom;
        public uint Flags;
    }
    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32.dll", EntryPoint = "GetMonitorInfoW")]
    private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);

    private bool SetFullscreen(bool enabled)
    {
        if (dashboard != null) return false;
        if (enabled == (windowed != null)) return true;
        if (!enabled)
        {
            RestoreWindow(windowed!);
            windowed = null;
            return true;
        }
        // Work in monitor pixels, including the taskbar strip and negative display origins.
        var handle = new WindowInteropHelper(this).Handle;
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        const uint nearest = 2, noZOrder = 4, frameChanged = 32;
        if (!GetMonitorInfo(MonitorFromWindow(handle, nearest), ref info)) return false;
        windowed = SnapshotWindow();
        WindowState = WindowState.Normal;
        MinWidth = MinHeight = 0;
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        if (SetWindowPos(handle, IntPtr.Zero, info.Left, info.Top, info.Right - info.Left,
            info.Bottom - info.Top, noZOrder | frameChanged)) return true;
        RestoreWindow(windowed);
        windowed = null;
        return false;
    }

    private void SendFullscreen(bool ok) => Send(new { type = "fullscreen-state", active = windowed != null, ok });

    private void SetMini(bool mini)
    {
        if (mini && dashboard == null)
        {
            voice.CancelActive();
            resumeFullscreen = windowed != null;
            if (resumeFullscreen) SetFullscreen(false);
            dashboard = SnapshotWindow();
            WindowState = WindowState.Normal;
            MinWidth = 340;
            MinHeight = 208;
            ResizeMode = ResizeMode.CanMinimize;
            Width = 396;
            Height = 228;
            AstralView.ZoomFactor = 1;
            Topmost = true;
        }
        else if (!mini && dashboard is { } saved)
        {
            dashboard = null;
            RestoreWindow(saved);
            if (resumeFullscreen) SendFullscreen(SetFullscreen(true));
            resumeFullscreen = false;
        }
    }

    private void SendWindowState() => Send(new
    {
        type = "window-state", mini = dashboard != null, pinned = Topmost
    });

    private bool HandleWindowTool(string? type, JsonElement data)
    {
        switch (type)
        {
            case "fullscreen-enter":
            case "fullscreen-exit":
                SendFullscreen(!prompting && SetFullscreen(type == "fullscreen-enter"));
                return true;
            case "mini-enter":
            case "mini-exit":
                if (!prompting) SetMini(type == "mini-enter");
                SendWindowState();
                return true;
            case "mini-pin":
                if (dashboard != null) Topmost = !Topmost;
                SendWindowState();
                return true;
            case "choose-app":
                if (!data.TryGetProperty("app", out var app) || app.ValueKind != JsonValueKind.String ||
                    AppChoice.FromId(app.GetString()) is not { } target || !IsActive ||
                    prompting || dashboard != null || activeScan != null)
                {
                    Send(new { type = "app-result", status = "unavailable" });
                    return true;
                }
                prompting = true;
                Dispatcher.InvokeAsync(() => ConfirmApp(target));
                return true;
            default:
                return false;
        }
    }

    private void ConfirmApp(AppChoice app)
    {
        var status = "cancelled";
        try
        {
            if (closed || !IsActive) return;
            var decision = MessageBox.Show(this,
                $"Open Windows {app.Label}? No files or arguments will be passed.",
                "Astral · Open application", MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No);
            if (decision != MessageBoxResult.Yes || closed) return;
            var start = app.StartInfo();
            if (!File.Exists(start.FileName)) { status = "unavailable"; return; }
            using var process = Process.Start(start);
            status = process == null ? "unavailable" : "started";
        }
        catch (Exception) { status = "unavailable"; }
        finally
        {
            prompting = false;
            Send(new { type = "app-result", name = app.Label, status });
        }
    }
}
