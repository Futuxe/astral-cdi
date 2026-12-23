# Astral

An independent Windows voice assistant and native iPhone companion. This edition is based on [OpenUltron by Nitish](https://github.com/codeWithNitish01/OpenUltron/tree/0c8f90519aee8a6ea77cd10dbff88c2fad370f8f), which builds on OpenJarvis. The separate [Astral CDI dashboard](https://github.com/Futuxe/astral-cdi/tree/main) has its own Windows executable and settings.

## Windows 10 and 11

1. Extract the whole ZIP to a writable folder with a short path.
2. Install [uv](https://docs.astral.sh/uv/) and [Node.js](https://nodejs.org/) 22.22 or newer. Run `Setup Astral.cmd` once as a standard user. It asks before downloading the Python and frontend dependencies.
3. Open `Start Astral.cmd`. Choose your own provider in the first-run wizard or use a local model. Cloud providers may charge for use and receive your requests. Keep keys private. Run `"Start Astral.cmd" --setup` to reconfigure.
4. Type a request, or right-click the Astral tray icon and enable **Listening ("Astral")**. The first voice session downloads speech models. Try **Astral, what time is it?** in one phrase. Include Astral again with every command. Disable Listening in the tray to mute. The dashboard has its own microphone switch and a full screen control beside the activity log. Press Esc to exit web fullscreen.

Hands-free mode uses local speech recognition on Windows. The separate browser recognition option can send microphone audio to the browser provider. Commands can reach the AI service you select. Desktop actions can affect files, apps or connected accounts. Review the allowed tools and pending actions before enabling them. Start with Windows is optional.

## iPhone

See [iPhone setup](ios/README.md). Local commands work without a PC. To use the PC assistant, run **this edition** on Windows, set up private HTTPS with Tailscale and choose phone pairing in Settings. Enter the PC address and the pairing key only inside your app. Never publish your pairing key. Disconnect a lost phone in the PC settings.

## Source and notices

See [NOTICE](NOTICE), [LICENSE](LICENSE) and [the list of changes](ASTRAL-CHANGES.md). This edition has a separate `.astral` profile. Existing OpenUltron configurations are left alone. Source build instructions live on the [import branch](https://github.com/Futuxe/astral-cdi/tree/astral-import).
