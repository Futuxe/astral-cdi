# Astral CDI

[Watch the 18-second demo](https://www.acwa.pl/demos/astral-cdi/) · [Portfolio](https://www.acwa.pl/#tools)

Astral runs alongside Explorer as a regular Windows app. The portfolio plays a recording. The local browser preview and desktop app share the same HTML, CSS, JavaScript modules, and Canvas renderer. The Windows host uses WPF on .NET 10 and Microsoft.Web.WebView2 1.0.4402.50, plus System.Speech 10.0.0 for on-device English commands. The dashboard has no package dependencies or build step.

## Astral voice assistant and phone apps

For the OpenUltron-based assistant, open [Astral edition](https://github.com/Futuxe/astral-cdi/tree/astral-edition) or [download the assistant source](https://github.com/Futuxe/astral-cdi/archive/refs/heads/astral-edition.zip). That edition includes a Windows setup script, spoken replies, the “Astral” wake word and phone pairing. See the [Windows setup](https://github.com/Futuxe/astral-cdi/tree/astral-edition#installation), [iPhone guide](https://github.com/Futuxe/astral-cdi/blob/astral-edition/ios/README.md) and [Android guide](https://github.com/Futuxe/astral-cdi/blob/astral-edition/android/README.md).

## Try the Windows dashboard

[Open the Windows builds](https://github.com/Futuxe/astral-cdi/actions/workflows/windows.yml). Choose a successful run on `main` and download **Astral-Windows-x64** from Artifacts. Extract the entire ZIP and run **Astral.Desktop.exe**. The build includes .NET. The Microsoft Edge WebView2 Runtime is required. The executable is unsigned.

For a quick tour, press Ctrl+K, enter `task Review my build`, save the plan, then enter `brief me`. Use the focus icon on the timer to hide distractions. Press Escape to return.

## Dashboard

- Press **Ctrl+K** or **Cmd+K** to open the command palette. Type part of a command, use the arrows to select it, then press Enter. Escape closes a panel. Only predefined dashboard commands can run. Press **?** on the dashboard for the keyboard guide.
- Choose Focus, Studio, Rest, or Notes. Each workspace remembers its own tiled or floating dashboard layout across restarts. Alt+1 through Alt+4 switch workspaces. Use **Alt+L** to swap sides or reverse the two panels on either side. Preview the layout before applying it, or select **Default positions** and apply to reset. These controls affect Astral panels only.
- Choose a 5, 25, or 50 minute preset. Open History for a 1–90 minute custom timer, or type `17 minute timer`. Pause to change durations. The focus icon hides the side panels until you press Escape. The activity panel keeps the last 50 events in memory.
- Open **Settings** to choose Ion blue, Sakura, Ember, or Violet, reduce rendering cost with Economy (15 FPS), disable motion with Still, or turn off the Space shortcut. The default motion setting follows the device. Preferences are stored locally under `astral-preferences` and `astral-voice`.
- The local browser preview lists public projects. The desktop Projects panel opens a folder picker on request. Cancel the picker to skip scanning, or choose **Cancel scan** while the background check runs. Filter results by name or type. Cancelling leaves the last successful results in place. Astral checks project markers in that folder and up to 500 immediate subfolders, skips child junctions, and lists at most 100 results. Names, file metadata, and paths stay local to the session.

The segmented ring around the sphere shows the fraction of time remaining. Its color changes when paused or on a break. The numeric timer remains available with any theme. Astral suspends the sphere animation under dialogs and caps it at 12 FPS on compact displays below 220 CSS pixels. Still mode keeps the countdown accurate with motion off.

## Windows controls

Use **F11**, the expand button or the `fullscreen` command for borderless fullscreen on the current monitor. Press F11 again or Escape on the dashboard to restore the previous window. Escape first dismisses an open panel, focus view or push-to-talk session. The mini timer temporarily leaves fullscreen and restores it when you return.

Press **Alt+M** or use the mini-window icon on the timer. The small timer shares the current session and stays above other windows. Use **Unpin** to let other windows cover it. Press **Escape** or select **Restore** to bring back the previous size and position. Closing the window exits Astral.

Type `open apps` in Commands or choose **Windows apps** in System status. The chooser supports Calculator, Notepad, and Paint. Typing an app name selects it in the chooser. Choose the app and confirm the Windows prompt to launch it. No files or arguments are passed. If an app is missing, Astral reports that and leaves the system unchanged.

## Focus rounds and goals

Open **Alt+T** or type `pomodoro`. Choose 2–8 rounds, 1–90 minutes of focus, and 1–30 minutes per break. Starting a series requires an idle timer. Finish or reset an existing session first. After each phase, press **Start** when ready to continue. You can also use **Skip break** in Alt+T, or **End** on the timer to stop the series. Only completed focus intervals add to your totals.

Open **History** below the timer to set a daily goal in minutes, up to 720. Set it to zero to disable it. Rounds, goal and timer state are saved locally. Your briefing includes the current phase and progress toward your goal.

## Focus sounds

Use **Alt+S** or the headphone icon. Choose Rain, Surf, Drift or Brown noise and press **Play sound**. Astral generates the sounds locally. They fade during microphone use and read-aloud playback. Stop playback from the headphone panel, the `stop sound` command, or Alt+S in mini mode.

Select **Stop when the timer ends** to fade out at the end of a session. Timer and reminder chimes are opt-in for the current session. Enabling chimes plays a short preview. Astral remembers the sound selection and volume, and always starts silently.

## Calendar and reminders

Press **Alt+C** or choose the date beneath the clock. Use arrow keys to select a day and Page Up or Page Down to move by month. See scheduled reminders alongside the last seven days of focus totals. Choose **Add reminder** to start a draft for the selected date. A dot marks days with reminders, including projected repeats.

Press **Alt+R** or choose the bell beside the clock. Try `remind me in 15 minutes to stretch`, `remind me tomorrow at 09:00 to check the build`, or `remind me daily at 18:30 to review tasks`. Review the local date and time, then add the reminder. Reminder text is never run as a command.

Astral stores up to 32 reminders locally. Due items appear while Astral is open, including in the mini timer. A missed reminder waits for the next launch. Choose **Daily**, **Weekdays** or **Weekly** to repeat. Weekly reminders use the weekday of the chosen date. Mark a repeating reminder done to schedule the next occurrence. Snoozing adds five minutes without moving its usual time. Stop a series with **Stop repeat**. Undo reverses the last change during the session.

Other examples include `remind me every Monday at 09:00 to check the plan`, `remind me weekdays at 17:00 to wrap up`, and `remind me in 1 hour and 5 minutes to check the build`.

## Quick answers and world clocks

Type in **Ctrl+K** for an instant preview. Press Enter to select the result or send it to the local reader for review. Escape closes the panel. Calculations run locally and the log omits the expression and result.

- Try `= (7 + 3) * 4`, `2^8` or `20% * 180`. The percent sign divides the preceding number by 100. Results use floating point with up to 12 significant digits.
- Convert distance, weight, duration, speed, storage or temperature with `5 ft to cm`, `72 km/h to mph`, `8 GiB to MiB` or `32 F in C`. Storage units refer to bytes. GB is decimal and GiB is binary.
- Type `time in New York` or `time in Asia/Tokyo` and choose **Pin clock**. Open **Alt+W** or select **Local time** to manage six saved clocks. Select × to unpin one. Available cities and daylight saving rules come from the runtime’s time zone data. No location access or network connection is needed.

## Time and system status

The current timer survives a restart. A running timer uses its original end time and a paused one keeps its remaining time. Astral credits completed timers to the day they ended, including one that finished while the app was closed. It keeps seven days of totals on this device. Nothing runs in the background when the app is closed.

On Windows the footer shows processor and physical memory usage. Select the graphs or type `PC info` for details including Windows uptime. The dashboard samples aggregate counters every 2.5 seconds while visible. CPU usage needs two samples. The last 30 measurements stay in the window only. There are no system readings in the web preview.

## Workspace plans

Press **Alt+N** or choose **Plan**. Each workspace has a private checklist of up to 40 tasks and a note of up to 4,000 characters. Move a task to the top with ↑ or undo the last removal. Save with Ctrl+Enter. Escape cancels edits. The check mark beside the next task completes it immediately. Reopen the plan to uncheck it.

Type `task Check the release` or `note Review the design` in Commands to start a draft. Saving stores plain text in local storage on this device. Avoid sensitive information. The log does not include plan contents. If storage is unavailable, the plan stays in this window until you close it.

Choose **All plans** below the workspace note or use **Alt+G** to see all four workspaces together. Enter `find release` in Ctrl+K to search directly. Filter by workspace and item type, then press Enter or select a result to edit the matching text in its workspace. **Remind** copies an open task into a reminder draft for review. The reminder stays independent of the task. Search terms stay out of the activity log.

## Ask Astral

Press **Alt+A** or choose **Ask Astral** under the sphere. Try “What’s next?”, “What’s on my calendar?”, “What about tomorrow?”, “How much time is left?”, or “How is my PC?”. For a city clock, ask “Time in Tokyo” followed by “And in London?”. Ctrl+K also accepts `ask How did I do this week?`. On Windows you can use the listed voice phrases, for example “Astral, what is next”.

Answers use a built-in English phrase list and local dashboard data. There is no model account, API key or cloud chat. Suggested actions open the matching panel for review. **Read aloud** sends the answer to the local reader for review. Questions never run commands, and notes are excluded from answers. Up to eight exchanges stay in memory until you clear chat, change workspaces, reload or exit.

## Local assistant

Use the pulse button beside the command palette to open quick actions and live session status. The sound wave button opens Read aloud. The command palette recognizes short English requests, with an optional “Astral” prefix.

| Enter | Result |
| --- | --- |
| `brief me` | Review a greeting, time, workspace, next task and focus progress |
| `focus history` | Show daily totals and choose a custom timer |
| `focus view` | Hide the side panels |
| `PC info` | Show dashboard status and available local voices |
| `switch to Studio` | Change workspaces |
| `start a 25-minute timer` | Start a timer when no timer is running |
| `what time is it?` | Show the local time |
| `say Good morning` | Open an editable preview for read-aloud |

Briefings include the next unfinished task. Workspace notes are excluded. Review the text and choose **Read aloud** to start playback. The reader selects an English voice when available and remembers your choice for the current session. Only voices identified as local by the browser are listed. If none are available, the rest of the dashboard still works. Stop or close the reader to cancel speech. Closing the reader clears its text. The log records playback state only. The parser and reader require no API keys, model calls, Windows settings changes, or extra permissions.

## Hands-free wake word on Windows

1. Open **Settings**, select **English commands**, then choose **Listen for “Astral”**. Approve microphone use for this session. Wake mode starts off every time.
2. Say **“Astral, show status”** in one phrase. Or say **“Astral”**, wait for **Listening**, then say one supported command within seven seconds. Try **“What is next”**, **“full screen”**, or **“exit full screen”**. The wake word alone runs no command.
3. Say **“Astral, stop listening”**, click **Mute mic**, or press **Alt+Shift+M** in Astral to turn it off. Escape or “cancel” during the seven-second window cancels just that turn.

The microphone stays active while Astral is in the background or minimized. A wake can restore the window. Windows checks speech locally against a fixed vocabulary. No continuous transcript, recording, online transcription, or wake-word service is used. **Wake word on** means the microphone is active. When the reader or voice review opens, Astral pauses the microphone and resumes after closing the panel. Closing or reloading the app, locking Windows, or suspending the PC ends the session.

Nearby voices or audio playback can activate the listener. Choose **Review every wake command** for manual approval. Otherwise supported dashboard commands run hands-free. Timer resets and replacing an in-progress timer still require review. Edits are protected and opening a Windows utility requires a separate confirmation. In voice review, choose **Discard** to cancel. The microphone help panel lists supported phrases.

## Microphone and permissions

On Windows, choose **Push to talk** or press Space with the dashboard background focused. Approve a single microphone request, then say “Astral, give me a briefing”, “Astral, switch to Studio”, or “Astral, start a five minute timer”. The help link below the button lists every supported phrase. Astral uses an installed English speech recognizer with a fixed grammar. Push to talk stops after one command or at most nine seconds.

For push to talk, review the result and choose **Run command**. Escape cancels listening or discards the proposed command. Low-confidence results are rejected. There is no file access, app launching, or arbitrary text dictation through voice commands. The microphone stays off until you ask. If recognition is unavailable, type with Ctrl+K.

Choose **Settings → Microphone mode → Visualizer only** to disable recognition. The local browser preview supports only visualization, which requires HTTPS or localhost and enabled sphere motion. It uses a Web Audio level meter without recording audio. Stop, press Escape, switch panels, or hide the dashboard to release the input. Astral does not save or upload audio.

No administrator rights, startup entries, services, shell changes, or system configuration changes are required. Close Astral to return to Explorer. To roll back, close the current app and run an earlier build from its original directory. Desktop plans, settings and timers live in a per-user WebView2 profile under `%LOCALAPPDATA%\AstralCDI\WebView2`. Earlier builds used a profile beside the executable. That profile is left untouched, so older settings may need to be selected again.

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

To run the native smoke test on Windows, use `dotnet run --project tests/DesktopSmoke/DesktopSmoke.csproj -c Release`. It opens the WPF host with a fresh temporary WebView2 profile, exercises the planner, reader and timer, reloads the app, and checks five viewport sizes. The project scanner runs against synthetic folders. If a local English recognizer is installed, the test emulates a command without accessing a microphone.
