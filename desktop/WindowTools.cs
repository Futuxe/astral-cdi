using System.Diagnostics;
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
        double MinWidth, double MinHeight, double Zoom);

    private SavedWindow? dashboard;

    private void SetMini(bool mini)
    {
        if (mini && dashboard == null)
        {
            voice.CancelActive();
            var bounds = WindowState == WindowState.Normal
                ? new Rect(Left, Top, ActualWidth, ActualHeight) : RestoreBounds;
            dashboard = new(bounds, WindowState, Topmost, ResizeMode, MinWidth, MinHeight, AstralView.ZoomFactor);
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
    }

    private void SendWindowState() => Send(new
    {
        type = "window-state", mini = dashboard != null, pinned = Topmost
    });

    private bool HandleWindowTool(string? type, JsonElement data)
    {
        switch (type)
        {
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
