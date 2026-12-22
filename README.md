# Astral

Astral is a Windows desktop environment prototype intended to run as a regular user application alongside Explorer, not replace Windows or its shell.

## Stack

- Dashboard: dependency-free HTML, CSS, and vanilla JavaScript modules.
- Desktop host: WPF on .NET 10 with Microsoft WebView2.
- WebView2 package: Microsoft.Web.WebView2 1.0.4402.50. The package is declared in desktop/Astral.Desktop.csproj and restored from NuGet.org.
- No build step is needed for the browser preview. Open index.html in a modern browser.

## Milestones

- Milestones 1-2: Sakura dashboard, local command palette, workspace selector, and visual layout preview.
- Milestone 3: Optional click-to-start push-to-talk capture with visible state and cancellation.
- Milestone 5: Allowlisted local command routing and visible session activity log.
- Desktop host: WPF shell loads the dashboard from app-bundled files through a restricted WebView2 virtual host.

## Current behavior and limits

- Ctrl+K opens built-in Astral actions; Escape closes the palette. Commands are limited to dashboard, four workspaces, and tiled/floating previews. Input is validated and never interpreted as a shell command or file path.
- The Projects shelf is available in the Windows desktop host. After you choose a folder, Astral checks that folder and up to 500 immediate subfolders for common project marker files. It reads names and file metadata only, does not traverse deeper or follow child junctions, and keeps results in the current dashboard session. Cancel the folder picker to stop without scanning. Browser preview does not access the file system.
- Recent dashboard and microphone actions appear in an in-memory session log, which clears on reload.
- Push-to-talk asks for microphone permission only after the user activates it. The desktop host asks again for each microphone request and does not save that permission. Captured audio remains in memory and is discarded when stopped or cancelled. No audio is sent or saved. Speech transcription and command processing are not implemented.
- Local wake-word detection is not available in this stack. Astral does not use cloud transcription or continuous listening.
- Native app launching, general file search, and Windows window management are placeholders. The preview does not inspect or control Windows.
- Explorer remains the normal Windows desktop. Astral adds no startup entry or Windows settings changes.
- The desktop host requires the Microsoft Edge WebView2 Runtime. If it is unavailable, Astral shows a recovery message and can be closed to return to the Windows desktop.

## Run and test

With the NuGet feed reachable, restore and run the WPF host:

```powershell
dotnet restore desktop/Astral.Desktop.csproj --configfile NuGet.Config
dotnet run --project desktop/Astral.Desktop.csproj --no-restore
```
Run browser-side permission, cancellation, and command routing tests:

```powershell
node --check app.js
node --test tests/*.test.mjs
```
"# astral-cdi" 
