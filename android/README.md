# Astral for Android

The Android app runs on its own or connects to your Windows Astral assistant. It is built from the OpenUltron Android project with Astral’s own package name, pairing format, interface and update source. See [credits](CREDITS.md).

## First launch

Start with a simple command like **set a timer for five minutes**, **battery level**, **volume 40** or **open Wi-Fi settings**. Tap the central orb and allow the microphone when you want to speak. Tap again to stop. Android’s speech service may require a network connection. You can type instead.

- Under **Voice and language**, select the language, speaking speed and voice. Turn on **Say “Astral” to start** to require the wake word for new spoken commands. For a linked PC confirmation, answer **yes** or **no** within 12 seconds of the spoken question. Voice ID may require you to confirm on the PC.
- Under **Look and theme**, try the neural orb, web orb or hologram.
- Under **AI and keys**, add your own provider if you need cloud answers. The app asks before enabling a paid service. A local Gemma download takes about 2.5 GB. Leave enough free space and use Wi-Fi. Model downloads and web lookups need internet access.
- Follow the [phone pairing steps](../README.md#pair-a-phone) to use the PC. When linked, specify **on my phone** for a phone command.

## Routines and taught tasks

A routine strings together built-in commands. Say **When I say movie time, volume 40 and open Netflix**. Later use **Movie time**, **List my routines** or **Delete the movie time routine**. Use a single app launch at the end of a routine.

A taught task is a demonstration you start yourself. With Pilot enabled, say **Let me teach you to open the stopwatch**. Wait for the teaching bar, open the app and demonstrate the steps. Tap **Done** to keep them or **Cancel** to discard them. Say **Run open the stopwatch** to repeat the lesson, **List my tasks** to review it or **Forget how to open the stopwatch** to remove it. Only demonstrate actions and text you are comfortable storing on the phone. Pay attention to confirmation prompts and use **STOP** to interrupt replay.

## Data and controls

The PC and Android can share chat history. While linked, offline messages are queued for that PC. Chats started in standalone mode stay out of PC sync. Switching PCs moves unsent messages into your local chat. Use the [PC settings](../README.md#pair-a-phone) to revoke access if you lose a phone. Pairing only transfers a link key. Android uses its Keystore for new pairing and provider credentials. If storage is unavailable, the app warns you and new keys stay in memory for the session.

Search, news and weather contact external services. Memory can be included in your AI requests. Avoid saving private information you would not want sent to that provider. Camera mode can send a picture with your question.

Pilot uses an accessibility service on Android 11 or later. Opt in only if you want this feature. Screen text can reach your chosen AI. Watch each step and use **STOP** to interrupt. Review requests that send, buy or delete something. The app blocks sensitive categories and password fields, but it can misread other controls.

## Build the ARM64 debug APK

Use Node.js 24, JDK 21, the Android SDK with platform 37.0, build tools 37.0.0, an installed NDK, and Rust with the `aarch64-linux-android` target. Set `ANDROID_HOME` to the SDK and `NDK_HOME` to the selected NDK directory. From the repository root run

```sh
rustup target add aarch64-linux-android
cd frontend
npx -y npm@11.19.0 ci --no-fund --no-audit --ignore-scripts
npm run build:tauri
cd ../android
../frontend/node_modules/.bin/tauri android build --apk --debug --target aarch64
```

Find the test APK under `src-tauri/gen/android/app/build/outputs/apk/`. A debug build has a development signature and is for testing. Builds from different machines may use different signing keys. The updater checks this repository’s Android releases and still requires Android’s install confirmation.
