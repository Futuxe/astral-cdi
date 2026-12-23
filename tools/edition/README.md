# Astral

An independent Windows voice assistant and native iPhone companion. This edition is based on [OpenUltron by Nitish](https://github.com/codeWithNitish01/OpenUltron/tree/0c8f90519aee8a6ea77cd10dbff88c2fad370f8f), which builds on OpenJarvis. The separate [Astral CDI dashboard](https://github.com/Futuxe/astral-cdi/tree/main) has its own Windows executable and settings.

## Windows 10 and 11

1. Extract the whole ZIP to a writable folder with a short path.
2. Install [uv](https://docs.astral.sh/uv/) and [Node.js](https://nodejs.org/) 22.22 or newer. Run `Setup Astral.cmd` once as a standard user. It asks before downloading the Python and frontend dependencies.
3. Open `Start Astral.cmd`. Choose your own provider in the first-run wizard or use a local model. Cloud providers may charge for use and receive your requests. Keep keys private. Run `"Start Astral.cmd" --setup` to reconfigure.
4. Type a request, or right-click the Astral tray icon and enable **Listening ("Astral")**. Setup downloads the verified 121 MB Kokoro George voice pack and offers to listen every time you open Astral. The first voice session also downloads speech recognition models. Try **Astral, what time is it?** in one phrase. Start each new command with Astral. When Astral asks you to confirm a specific action, say **yes** or **no** within 12 seconds of the spoken question. Voice ID can require a longer response such as **yes please**. Disable Listening in the tray to mute. The dashboard has its own microphone switch and a full screen control beside the activity log. Press Esc to exit web fullscreen.

Hands-free mode uses local speech recognition on Windows. The separate browser recognition option can send microphone audio to the browser provider. Commands can reach the AI service you select. Desktop actions can affect files, apps or connected accounts. Review the allowed tools and pending actions before enabling them. Start with Windows is optional.

## iPhone

See [iPhone setup](ios/README.md). Local commands work without a PC. To use the PC assistant, run **this edition** on Windows, set up private HTTPS with Tailscale and choose phone pairing in Settings. Enter the PC address and the pairing key only inside your app. Never publish your pairing key. Disconnect a lost phone in the PC settings.

## Voice pack

[George](https://huggingface.co/hexgrad/Kokoro-82M) is an English voice for Kokoro. Setup downloads the [quantized ONNX model and voices](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) into your home directory under `.astral/voices/george`. Each download is checked against its expected SHA-256 digest. The voice sample is `Astral-voice.wav`. If the download fails, the tray uses Windows speech. Re-run setup to retry. The tray uses the local voice by default. Offline speech recognition and synthesis do not make a cloud AI provider local.

## Source and notices

See [NOTICE](NOTICE), [LICENSE](LICENSE) and [the list of changes](ASTRAL-CHANGES.md). This edition has a separate `.astral` profile. Existing OpenUltron configurations are left alone. Source build instructions live on the [import branch](https://github.com/Futuxe/astral-cdi/tree/astral-import).
