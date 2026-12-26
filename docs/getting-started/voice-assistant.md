# Astral voice assistant

[Download the Windows assistant source](https://github.com/Futuxe/astral-cdi/archive/refs/heads/astral-edition.zip) and follow the [setup guide](../../README.md#installation). Developers can also check out the assistant directly.

```powershell
git clone --branch astral-edition --single-branch https://github.com/Futuxe/astral-cdi.git Astral
Set-Location Astral
& '.\Setup Astral.cmd'
& '.\Start Astral.cmd'
```

## Listening and replies

Enable **Listening** on the tray icon. Say **Astral, what time is it?** in one phrase. The first use may need recognition model downloads. The Windows tray uses local speech recognition and can play the downloaded George voice. The browser has separate speech options. Review your provider settings before sending private requests.

Each new hands-free request needs **Astral**. A pending action can accept one **yes** or **no** within 12 seconds of the spoken question. Voice ID can require more speech or confirmation on the PC. Turn Listening off to stop the microphone. Use Escape to leave the full screen dashboard.

## More help

- [iPhone setup](../../ios/README.md)
- [Android setup](android.md)
- [Connection, voice and model help](../user-guide/troubleshooting.md)
- [Developer checks and upstream changes](../../DEVELOPMENT.md)
