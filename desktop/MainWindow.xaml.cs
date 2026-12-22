using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using System.IO;
using System.Text.Json;
using System.Windows;

namespace Astral.Desktop;

public partial class MainWindow : Window
{
    private const string AppHost = "astral-app.test";

    public MainWindow()
    {
        InitializeComponent();
        Loaded += OnLoaded;
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        Loaded -= OnLoaded;
        try
        {
            await AstralView.EnsureCoreWebView2Async();
            var webRoot = Path.Combine(AppContext.BaseDirectory, "web");
            if (!File.Exists(Path.Combine(webRoot, "index.html")))
                throw new FileNotFoundException("The bundled dashboard files were not found.");

            var core = AstralView.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.SetVirtualHostNameToFolderMapping(AppHost, webRoot, CoreWebView2HostResourceAccessKind.Deny);
            core.PermissionRequested += OnPermissionRequested;
            core.NavigationStarting += OnNavigationStarting;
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
        var isAstralOrigin = Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) &&
            string.Equals(uri.Host, AppHost, StringComparison.OrdinalIgnoreCase);
        if (e.PermissionKind != CoreWebView2PermissionKind.Microphone || !isAstralOrigin || !e.IsUserInitiated)
        {
            e.State = CoreWebView2PermissionState.Deny;
            return;
        }

        var decision = MessageBox.Show(this,
            "Allow microphone capture for this push-to-talk request? Audio stays on this device and is discarded when capture stops. Astral does not send audio, and speech transcription is not available yet.",
            "Astral microphone permission", MessageBoxButton.YesNo, MessageBoxImage.Question);
        e.State = decision == MessageBoxResult.Yes ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
    }

    private void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps ||
            !string.Equals(uri.Host, AppHost, StringComparison.OrdinalIgnoreCase)) e.Cancel = true;
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!IsAstralOrigin(e.Source)) return;

        try
        {
            using var message = JsonDocument.Parse(e.WebMessageAsJson);
            if (!message.RootElement.TryGetProperty("type", out var type) || type.GetString() != "scan-projects") return;

            var picker = new OpenFolderDialog
            {
                Title = "Choose a folder containing your projects",
                Multiselect = false
            };
            if (picker.ShowDialog(this) != true)
            {
                SendProjectScanResult(new { type = "project-scan-result", status = "cancelled" });
                return;
            }

            var scan = ProjectScanner.Scan(picker.FolderName);
            var messageText = scan.Truncated ? "Scan limited to the first 500 immediate subfolders." : null;
            SendProjectScanResult(new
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
            SendProjectScanResult(new
            {
                type = "project-scan-result",
                status = "error",
                message = "That folder could not be scanned. Choose a folder you can access."
            });
        }
    }

    private void SendProjectScanResult(object result)
    {
        if (AstralView.CoreWebView2 is null) return;
        var json = JsonSerializer.Serialize(result, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        AstralView.CoreWebView2.PostWebMessageAsJson(json);
    }

    private static bool IsAstralOrigin(string source) =>
        Uri.TryCreate(source, UriKind.Absolute, out var uri) &&
        uri.Scheme == Uri.UriSchemeHttps &&
        string.Equals(uri.Host, AppHost, StringComparison.OrdinalIgnoreCase);

    private void ShowFallback(string message)
    {
        AstralView.Visibility = Visibility.Collapsed;
        FallbackMessage.Text = message;
        HostFallback.Visibility = Visibility.Visible;
    }
}
