# Astral CDI

[Watch the 18-second demo](https://www.acwa.pl/demos/astral-cdi/) · [Portfolio](https://www.acwa.pl/#tools)

Astral runs alongside Explorer as a regular Windows app. The portfolio plays a recording. The local browser preview and desktop app share the same HTML, CSS, JavaScript modules, and Canvas renderer. The Windows host uses WPF on .NET 10 and Microsoft.Web.WebView2 1.0.4402.50. The dashboard has no package dependencies or build step.

## Dashboard

- Press **Ctrl+K** or **Cmd+K** to open the command palette. Type part of a command, use the arrows to select it, then press Enter. Escape closes a panel. Only predefined dashboard commands can run.
- Choose Focus, Studio, Rest, or Notes. Each workspace remembers its own tiled or floating dashboard layout during this session. These controls affect Astral panels only.
- Start a 5, 25, or 50 minute focus timer. Pause to switch durations or reset at any time. The activity panel keeps the last 50 events in memory.
- Open **Settings** to choose Ion blue or Sakura, disable sphere motion, or turn off the Space shortcut. The default motion setting follows the device. Only these preferences are stored locally under `astral-preferences`.
- The local browser preview lists public projects. The desktop Projects panel opens a folder picker on request. Cancel the picker to skip scanning. Astral checks project markers in that folder and up to 500 immediate subfolders, skips child junctions, and lists at most 100 results. Names, file metadata, and paths stay local to the session.

## Local assistant

Use the pulse button beside the command palette to open quick actions and live session status. The sound wave button opens Read aloud. The command palette recognizes short English requests, with an optional “Astral” prefix.

| Enter | Result |
| --- | --- |
| `PC info` | Show dashboard status and available local voices |
| `switch to Studio` | Change workspaces |
| `start a 25-minute timer` | Start a supported preset when no timer is running |
| `what time is it?` | Show the local time |
| `say Good morning` | Open an editable preview for read-aloud |

Review the text and choose **Read aloud** to start playback. The reader selects an English voice when available and remembers your choice for the current session. Only voices identified as local by the browser are listed. If none are available, the rest of the dashboard still works. Stop or close the reader to cancel speech. Closing the reader clears its text. The log records playback state only. The parser and reader require no API keys, model calls, Windows settings changes, or extra permissions.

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
