# Astral CDI

[Try the dashboard in your browser](https://www.acwa.pl/astral/) · [Portfolio](https://www.acwa.pl/#tools)

Astral runs alongside Explorer as a regular Windows app. The web demo and desktop app share the same HTML, CSS, JavaScript modules, and Canvas renderer. The Windows host uses WPF on .NET 10 and Microsoft.Web.WebView2 1.0.4402.50. The dashboard has no package dependencies or build step.

## Dashboard

- Press **Ctrl+K** or **Cmd+K** to open the command palette. Type part of a command, use the arrows to select it, then press Enter. Escape closes a panel. Only predefined dashboard commands can run.
- Choose Focus, Studio, Rest, or Notes. Each workspace remembers its own tiled or floating dashboard layout during this session. These controls affect Astral panels only.
- Start a 5, 25, or 50 minute focus timer. Pause to switch durations or reset at any time. The activity panel keeps the last 50 events in memory.
- Open **Settings** to choose Ion blue or Sakura, disable sphere motion, or turn off the Space shortcut. The default motion setting follows the device. Only these preferences are stored locally under `astral-preferences`. The portfolio demo initially follows the portfolio’s Sakura setting.
- The web demo lists public projects. The desktop Projects panel opens a folder picker on request. Cancel the picker to skip scanning. Astral checks project markers in that folder and up to 500 immediate subfolders, skips child junctions, and lists at most 100 results. Names, file metadata, and paths stay local to the session.

## Microphone and permissions

Click **Push to talk** or press **Space** with the dashboard background focused. The microphone is optional. The desktop app asks for permission on each request. In a browser, permission is managed in site settings and capture requires HTTPS or localhost.

The sphere responds to local audio levels when Web Audio and motion are enabled. Stop, cancel with Escape, switch panels, or hide the page to release the input. Audio is discarded and never uploaded. Astral does not transcribe speech, run spoken commands, or listen for a wake word. The palette remains available without microphone access.

No administrator rights, startup entries, services, shell changes, or system configuration changes are required. Close Astral to return to Explorer. To undo the dashboard update, revert its commit and rebuild the host. Clear the app's site data to remove preferences if desired.

## Run and test

For the browser preview, serve the repository root over HTTP so the browser can load modules. With Python available, run this command and visit [localhost](http://127.0.0.1:8000/).

```sh
python -m http.server 8000 --bind 127.0.0.1
```

On Windows with the .NET 10 SDK, WebView2 Runtime, and NuGet.org access, run the desktop host from the repository root.

```powershell
dotnet restore desktop/Astral.Desktop.csproj --configfile NuGet.Config
dotnet run --project desktop/Astral.Desktop.csproj --no-restore
```

Run the JavaScript checks with Node.js 22.7 or later.

```sh
node --check app.js
node --test tests/*.test.mjs
```

## Portfolio release

The Tools page hosts a static copy at `/astral/`. To refresh it, use sibling checkouts of both repositories and run the following from the Astral root. The same manifest supplies the WPF bundle. The portfolio also uses `core.mjs` to draw the animated cover without activating the microphone.

```powershell
[xml]$project = Get-Content -Raw desktop/Astral.Desktop.csproj
foreach ($asset in $project.Project.ItemGroup.Content) {
    $file = Split-Path $asset.Include -Leaf
    Copy-Item -LiteralPath $file -Destination ../futuxe.github.io/astral/
}
```
