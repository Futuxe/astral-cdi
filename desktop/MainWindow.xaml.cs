using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using System.IO;
using System.Text.Json;
using System.Windows;

namespace Astral.Desktop;

public partial class MainWindow : Window
{
    private const string AppHost = "astral-app.test";

    private readonly ResourceSampler resources = new();
    private readonly VoiceSession voice;
    private bool closed;
    private bool prompting;
    private int? pendingVoice;

    public MainWindow()
    {
        InitializeComponent();
        voice = new VoiceSession(Dispatcher, Send);
        Loaded += OnLoaded;
        Deactivated += (_, _) => voice.CancelActive();
        Closed += (_, _) =>
        {
            closed = true;
            voice.Dispose();
            AstralView.Dispose();
        };
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        Loaded -= OnLoaded;
        try
        {
            // Keep the per-user dashboard and its saved plans across new build folders.
            AstralView.CreationProperties ??= new Microsoft.Web.WebView2.Wpf.CoreWebView2CreationProperties();
            AstralView.CreationProperties.UserDataFolder ??= Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AstralCDI", "WebView2");
            await AstralView.EnsureCoreWebView2Async();
            if (closed) return;
            var webRoot = Path.Combine(AppContext.BaseDirectory, "web");
            if (!File.Exists(Path.Combine(webRoot, "index.html")))
                throw new FileNotFoundException("The bundled dashboard files were not found.");

            var core = AstralView.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.SetVirtualHostNameToFolderMapping(AppHost, webRoot, CoreWebView2HostResourceAccessKind.Deny);
            core.PermissionRequested += OnPermissionRequested;
            core.NavigationStarting += OnNavigationStarting;
            core.ProcessFailed += (_, _) => voice.CancelActive();
            core.WebMessageReceived += OnWebMessageReceived;
            core.NewWindowRequested += (_, args) => args.Handled = true;
            core.Navigate($"https://{AppHost}/index.html");
        }
        catch (Exception ex)
        {
            ShowFallback(ex is WebView2RuntimeNotFoundException
                ? "The Microsoft Edge WebView2 Runtime is required. Install it for your user, then reopen Astral."
                : "Astral's local dashboard could not be loaded. Close this window to return to the Windows desktop, then rebuild Astral.");
        }
    }

    private void OnPermissionRequested(object? sender, CoreWebView2PermissionRequestedEventArgs e)
    {
        e.SavesInProfile = false;
        var isAstralOrigin = IsAstralOrigin(e.Uri);
        if (e.PermissionKind != CoreWebView2PermissionKind.Microphone || !isAstralOrigin || !e.IsUserInitiated)
        {
            e.State = CoreWebView2PermissionState.Deny;
            return;
        }

        var decision = MessageBox.Show(this,
            "Allow the microphone for the sphere visualizer? Audio levels stay on this device and are discarded when you stop.",
            "Astral microphone permission", MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No);
        e.State = decision == MessageBoxResult.Yes ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
    }

    private void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (!IsAstralOrigin(e.Uri)) { e.Cancel = true; return; }
        voice.CancelActive();
        pendingVoice = null;
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!IsAstralOrigin(e.Source)) return;

        try
        {
            using var message = JsonDocument.Parse(e.WebMessageAsJson);
            var data = message.RootElement;
            if (data.ValueKind != JsonValueKind.Object || !data.TryGetProperty("type", out var type)
                || type.ValueKind != JsonValueKind.String) return;
            if (type.GetString() == "sample-resources")
            {
                Send(resources.Sample());
                return;
            }
            if (type.GetString() is "begin-voice" or "cancel-voice")
            {
                if (!data.TryGetProperty("id", out var key) || key.ValueKind != JsonValueKind.Number
                    || !key.TryGetInt32(out var id) || id < 1) return;
                if (type.GetString() == "cancel-voice")
                {
                    if (pendingVoice == id) pendingVoice = null;
                    voice.Cancel(id);
                    return;
                }
                if (prompting || !IsActive)
                {
                    Send(new { type = "voice", id, status = "denied" });
                    return;
                }
                prompting = true;
                pendingVoice = id;
                Dispatcher.InvokeAsync(() => ConfirmVoice(id));
                return;
            }
            if (type.GetString() != "scan-projects" || prompting) return;

            var picker = new OpenFolderDialog
            {
                Title = "Choose a folder containing your projects",
                Multiselect = false
            };
            if (picker.ShowDialog(this) != true)
            {
                Send(new { type = "project-scan-result", status = "cancelled" });
                return;
            }

            var scan = ProjectScanner.Scan(picker.FolderName);
            var messageText = scan.Truncated ? "Scan limited to the first 500 immediate subfolders." : null;
            Send(new
            {
                type = "project-scan-result",
                status = "complete",
                folder = picker.FolderName,
                projects = scan.Projects,
                message = messageText
            });
        }
        catch (Exception)
        {
            Send(new
            {
                type = "project-scan-result",
                status = "error",
                message = "That folder could not be scanned. Choose a folder you can access."
            });
        }
    }

    private void ConfirmVoice(int id)
    {
        try
        {
            if (closed || pendingVoice != id) return;
            var decision = MessageBox.Show(this,
                "Listen for one English command starting with “Astral”? The installed recognizer processes speech locally for up to nine seconds. You review the command before it runs.",
                "Astral voice command", MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No);
            if (closed || pendingVoice != id) return;
            if (decision == MessageBoxResult.Yes && IsActive) voice.Start(id);
            else Send(new { type = "voice", id, status = "denied" });
        }
        finally { prompting = false; pendingVoice = null; }
    }

    private void Send(object result)
    {
        if (closed || AstralView.CoreWebView2 is null) return;
        var json = JsonSerializer.Serialize(result, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        AstralView.CoreWebView2.PostWebMessageAsJson(json);
    }

    private static bool IsAstralOrigin(string source) =>
        Uri.TryCreate(source, UriKind.Absolute, out var uri) &&
        uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort &&
        string.Equals(uri.Host, AppHost, StringComparison.OrdinalIgnoreCase);

    private void ShowFallback(string message)
    {
        AstralView.Visibility = Visibility.Collapsed;
        FallbackMessage.Text = message;
        HostFallback.Visibility = Visibility.Visible;
    }
}
