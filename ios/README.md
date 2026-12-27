# Astral for iPhone

This is a native SwiftUI companion for iOS 17 and later. The source includes an Xcode project. The simulator build can only run on a Mac. To put the app on your own iPhone you need Xcode on a Mac and an Apple account for signing.

1. Open `Astral.xcodeproj` with Xcode 16 or newer. Xcode 26 or newer enables the optional on-device Foundation Models integration when the device supports it.
2. Select the Astral target and choose your team under Signing & Capabilities. Use a unique bundle identifier if prompted. Select your connected phone and press Run. Follow Apple's [device setup instructions](https://developer.apple.com/documentation/xcode/running-your-app-in-simulator-or-on-a-device).
3. Type **time** to test without permissions. Tap the orb, allow voice access and say **Astral, check battery**. Tap again to mute. The microphone stops when the app leaves the foreground. An English on-device speech recognizer is required for voice input. The speaker button uses iOS speech synthesis.
4. To link Windows, use this edition's PC settings to pair a phone over your private Tailscale HTTPS address. Open the sliders button on iPhone, choose **Scan PC code** and check the displayed address before tapping **Pair with PC**. The camera opens only on request. If scanning is unavailable, enter the address and pairing key by hand. Test with **Astral, what's my CPU usage?**. PC commands can perform actions. A pending question accepts a single yes or no for 12 seconds after playback. If the PC requires owner voice verification, review and answer on the PC or use the on-screen buttons. Voice audio stays on the iPhone. The paired PC receives text, may store history and can use AI services you configure.

Time, date and battery work locally. Other unpaired questions use Apple's on-device model on supported, configured devices. This version does not control other iPhone apps, listen on the lock screen or change system settings. Forget the PC in the app to erase the local Keychain entry. Revoke a lost device in the PC settings.

[Apple signing guidance](https://developer.apple.com/help/account/basics/about-your-developer-account)

## Paired PC

In Settings, **PC status and activity** shows CPU, RAM, uptime, model and the five most recent actions. A GPU meter appears when the PC reports one. **Recent PC chat** reads up to 30 entries saved in the desktop history, newest first. Tap Refresh for a new snapshot. The views fetch only when opened or refreshed. They do not import the desktop history into your active conversation or copy AI keys.

## Voice and routines

Tap the sliders, then **Voice and speed** to preview an English system voice. Change the speed from 75% to 125% or restore the default UK voice. Preview plays a sample even if replies are muted. The Windows voice pack is separate.

With the mic on, say **Astral, morning briefing** to hear the date, time and battery level. To teach your own phrase, try these in order.

1. “Astral, when I say quick check, tell me the time and battery.”
2. “Astral, quick check.”
3. “Astral, list my routines.”

You can also type these phrases. Open **Settings → Routines** to create, edit, reorder or remove routines. The first is pinned to the home screen. Tap each check in the order you want to hear it. Up to 24 phrases are saved locally, independently of chat history. Time, date and battery work offline. Adding **PC status** reads a snapshot from your paired PC and reports CPU, memory and available GPU usage. A disconnected PC does not interrupt the remaining checks. Routines cannot run arbitrary commands.

To run the portable Swift tests from the ios directory, use `swiftc Astral/Commands.swift Astral/Routines.swift Tests.swift -o /tmp/astral-tests && /tmp/astral-tests`.
