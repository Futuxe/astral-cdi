# Astral

Astral is a voice assistant for Windows with Android and iPhone apps. It builds directly on [OpenUltron by Nitish](https://github.com/codeWithNitish01/OpenUltron/tree/223b9f9d847204fe0cfbde0d1422b995f5d6d9d3) and OpenJarvis. The source in this branch is the Astral edition. The [original CDI dashboard](https://github.com/Futuxe/astral-cdi/tree/main) still has its own Windows executable and settings.

[Download the Astral edition](https://github.com/Futuxe/astral-cdi/archive/refs/heads/astral-edition.zip) · [Android](android/README.md) · [iPhone](ios/README.md) · [Changes and credits](ASTRAL-CHANGES.md)

| Platform | What you can do |
| --- | --- |
| Windows | Ask by voice or text, open apps, read text on screen, use Pilot for desktop tasks, manage reminders, run a local model or connect an AI provider. |
| Android | Use voice routines, taught tasks, instant phone commands, the camera, search, local memory and optional Pilot. Choose a separate AI key or a local Gemma download. Link a PC for its tools, voice and shared chat. |
| iPhone | Teach a spoken routine, choose an English voice and speed, use supported Apple on-device models, or ask a paired PC. Scan the pairing code to view the PC’s resource meters, recent activity and chat. |

## Device blocks

Open **Device blocks** beside fullscreen on Windows and choose **Try a demo**. Drag in a simulator block or connect lights, fans, sensors and compatible protected doors through Home Assistant on a Raspberry Pi. Try “Astral, close the studio door” with the simulator. [Pair devices and review safety requirements](docs/device-blocks.md).

## Installation

### Windows 10 and 11

1. Extract the whole ZIP to a writable folder with a short path.
2. Install [uv](https://docs.astral.sh/uv/) and [Node.js](https://nodejs.org/) 22.22 or newer. Run `Setup Astral.cmd` once as a standard user. It asks before downloading the Python and frontend dependencies.
3. Open `Start Astral.cmd`. Choose your own provider in the first-run wizard or use a local model. Cloud providers may charge for use and receive your requests. Keep keys private. Run `"Start Astral.cmd" --setup` to reconfigure.
4. Type a request, or right-click the Astral tray icon and enable **Listening ("Astral")**. Setup downloads the verified 121 MB Kokoro voice pack and offers to listen every time you open Astral. The first voice session also downloads speech recognition models. Try **Astral, what time is it?** in one phrase. Start each new command with Astral. When Astral asks you to confirm a specific action, say **yes** or **no** within 12 seconds of the spoken question. Voice ID can require a longer response such as **yes please**. Disable Listening in the tray to mute. The dashboard has its own microphone switch and a full screen control beside the activity log. Press Esc to exit web fullscreen.

Hands-free mode uses local speech recognition on Windows. The separate browser recognition option can send microphone audio to the browser provider. Commands can reach the AI service you select. Desktop actions can affect files, apps or connected accounts. Review the allowed tools and pending actions before enabling them. Start with Windows is optional.

### Android

See the [Android guide](android/README.md) for standalone mode, phone commands, linking and a debug build. Tap the core to start. Under **Voice and language**, enable **Say “Astral” to start** if you want to require the wake word. The app uses your Android speech service. The Android package name is `com.astral.phone`.

### iPhone

Open [the Xcode project](ios/README.md) and sign it with your Apple account. The app listens only while open. It uses iPhone speech and does not have Android’s accessibility controls. A simulator build or an unsigned archive needs the additional steps in the guide before it can run on a physical phone.

## Useful shortcuts

- On Windows, run `"Start Astral.cmd" --shortcut` from the extracted folder to create shortcuts for your account. The tray can optionally start a locally installed Ollama. Run `.venv\Scripts\astral.exe doctor` from the assistant directory to check your model configuration.
- On Android, try **When I say movie time, volume 40 and open Netflix**. Later, say **Movie time**. Use **List my routines** to review them.
- On iPhone, try **Astral, morning briefing** or **Astral, when I say quick check, tell me the time and battery**. Change the voice or edit routines in Settings. Use **PC status and activity** in Settings to see processor and memory use and recent actions. **Recent PC chat** loads up to 30 entries on request.

## Pair a phone

1. Run this edition on Windows. Install Tailscale and sign into your private tailnet on both devices. Pairing can start Tailscale Serve for the local Astral API using the port shown by the dashboard. Review the prompt before enabling it. An address already in use by another app is left alone.
2. On the PC, open **Settings → Phone → Pair my phone**. On Android select **Your PC → Linked to my PC → Scan the QR code**. On iPhone open Settings and choose **Scan PC code**. You can also enter the address and pairing key manually.
3. Check that the address belongs to your PC and confirm the pairing on your phone. To revoke access use **Unpair all phones** on the PC. This also removes a private route created by Astral if it still points only at that service. Manually configured routes stay in place.

## Privacy

The pairing QR code contains a secret. Keep it private. A paired phone can send requests to your PC and access its history. Pairing keeps PC provider credentials on the PC. Add a separate provider key on Android only if you want standalone cloud answers. Windows, browser and Android speech services have different privacy settings. Cloud requests can include your questions, recent messages and any screen or photo content you choose to share. Paid providers can incur charges.

## AI routing

The voice reads the answer. The model you choose in `Start Astral.cmd --setup` decides what to say.

- **Direct NVIDIA** uses the key and model selected in setup. With Nemotron 3.5 Lightning, ordinary requests prioritize a quick response. Try **Astral, think carefully, compare these two options** for a larger reasoning budget on the first model call. This may take longer. Local shortcuts like asking the time still run directly.
- **OmniRoute** routes requests through your own configured models. Choose OmniRoute in setup, then configure the `astral-free` combo in [your local router](http://127.0.0.1:20128). Choose a fast model first and add only providers you trust with your requests. Each route keeps its own limits and possible charges. Installing the router alone does not configure providers.
- **Optional second model** for “think carefully” questions. Set `ASTRAL_DEEP_MODEL` in `.astral/cloud-keys.env` to a model available on your current provider or a combo you created in OmniRoute. Quit Astral and restart it. For example, with OmniRoute you can use `ASTRAL_DEEP_MODEL=astral-deep` after creating that combo. Remove the setting to return to a single model.
- **Rate limits** on direct NVIDIA requests trigger a temporary pause for the affected model. Astral respects the server’s retry delay and uses 15 seconds when it is missing. During that time it tries the existing Ollama fallback. Ollama must be running with the selected model installed. The offline fallback answers without PC tools.

## Voice Studio on Windows

The Windows tray and dashboard default to **Heart (US)** at **110%**. The tray starts speaking completed sentences while the rest of the response arrives. Spoken confirmation opens only after the final question plays. The default end-of-speech pause is 650 ms in the tray and 900 ms in the dashboard. If you have already chosen a different tray voice, select Heart under **Voice and speed → Offline voice pack**. In the dashboard choose **Astral voice pack (PC) → Heart (US)**. If the pack is unavailable the dashboard can fall back to browser speech.


Right-click the Astral icon near the clock and choose **Voice Studio**. Settings affect the Windows tray. The dashboard and phones have separate controls.

- **Make a reply voice.** Choose two English voices, adjust the balance, then click **Preview mix**. The first voice sets the accent. Tick **Use for replies** and **Save changes**. To switch back, choose a voice in **Voice and speed**. Your blend remains available under **Custom mix**.
- **Add personal recordings.** Choose a startup greeting of up to 8 seconds and a listening cue of up to 3 seconds. Use a short recording like “I'm listening” for the cue. Press **Play** to check each clip before saving. Supported formats are WAV, MP3 and FLAC up to 8 MB, mono or stereo, 8 to 96 kHz. These clips play at those two moments only. The selected speech engine generates new sentences.
- **Pause after “Astral”.** Enable this option and tray Listening. Say **Astral**, wait for the spoken cue, then ask **What time is it?** The floating orb counts down the six-second window for starting one request. A nearby voice can be picked up during this window. Turn the option off to require “Astral” and the command in one phrase. Muting the tray closes the window. A spoken yes or no still requires a separate pending confirmation.

Astral stores local WAV copies under `.astral/voices/cues` in your profile. **Reset** followed by **Save changes** removes the selected app copy and restores the default phrase. Original recordings are left in place. **Cancel** discards your edits.

## Voice pack

Right-click the Windows tray icon and choose **Voice and speed**. Pick one of eight English voices in **Offline voice pack**, select a speed and use **Preview voice**. Preview is available when Astral has finished speaking and no response is pending.

If your own voice is installed as a Windows SAPI 5 voice, restart Astral and select its name in the same menu. A WAV recording or an MP3 sample alone cannot speak new sentences. Windows voices use the speech engine you install. Check whether it needs a network connection. Switching to an installed voice in the tray never selects Edge. The optional Edge voice sends text to Microsoft and only appears when you explicitly set `ASTRAL_ONLINE_VOICE=1`.

[Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) includes Heart and seven other voices used by Astral. The existing `george` folder holds the whole pack. Setup downloads the [quantized ONNX model and voices](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) into your home directory under `.astral/voices/george`. Each download is checked against its expected SHA-256 digest. The voice sample is `Astral-voice.wav`. If the download fails, the tray uses Windows speech. Re-run setup to retry. The tray uses the local voice by default. Offline speech recognition and synthesis do not make a cloud AI provider local.

## Source and notices

See [NOTICE](NOTICE), [LICENSE](LICENSE) and [the list of changes](ASTRAL-CHANGES.md). This edition has a separate `.astral` profile. Existing OpenUltron configurations are left alone. Work directly on `astral-edition`. The [verification branch](https://github.com/Futuxe/astral-cdi/tree/astral-import) checks pinned source commits and keeps the original importer for reference. It does not publish or overwrite this branch. See [the development guide](DEVELOPMENT.md) for tests and how to bring in future changes.
