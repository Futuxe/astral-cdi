# Troubleshooting Astral

| Symptom | What to check |
| --- | --- |
| The ZIP has no `Setup Astral.cmd` | Download the [assistant branch](https://github.com/Futuxe/astral-cdi/archive/refs/heads/astral-edition.zip). The original CDI dashboard has a different layout. Extract the entire ZIP into a short writable path. |
| Setup cannot find a dependency | Install uv and Node.js 22.22 or newer, open a fresh terminal and try setup again. |
| No spoken reply | Check the speaker and tray settings. Re-run setup to retry the local voice download. Check Windows output volume. |
| Voice commands do nothing | Enable the intended microphone, use a full phrase beginning with Astral and wait for speech models to load. On iPhone, keep the app open and check microphone and speech permissions. |
| A model cannot answer | Run `.venv\Scripts\astral.exe doctor` in the source folder. Check the model, provider and endpoint. `"Start Astral.cmd" --setup` reopens configuration. |
| No PC connection | Verify both devices use your private tailnet, the assistant is running, and the address and pairing key match. If another app owns the HTTPS address, Astral leaves it alone. |
| A PC action needs confirmation | Listen to the full prompt before replying. Review the action on the PC if voice verification declines your answer. |
| Android reports a vault error | New keys may last only for this session. Reopen Astral and check storage before entering credentials again. |

## Sharing error details

The error panel can prepare a report for the [Astral issue tracker](https://github.com/Futuxe/astral-cdi/issues). Console details are optional. Review copied text before sharing. Automatic filtering can miss private information. Remove personal data, provider credentials and pairing codes before posting.

See the [installation guide](../../README.md#installation) for the platform-specific instructions.
