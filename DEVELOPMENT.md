# Developing Astral

The assistant lives on [astral-edition](https://github.com/Futuxe/astral-cdi/tree/astral-edition). New work belongs in these application sources. The original CDI dashboard on `main` uses a separate Windows host.

```sh
git clone --branch astral-edition --single-branch https://github.com/Futuxe/astral-cdi.git
cd astral-cdi
```

## Where to start

| Change | Files |
| --- | --- |
| Tray, wake word, local voice | `src/astral/astral_desktop.py`, `src/astral/voice_gate.py`, `src/astral/local_voice.py` |
| Model, tools and confirmations | `src/astral/server/astral_brain.py`, `src/astral/server/assistant_tools.py` |
| HUD and speech controls | `frontend/src/pages/AstralPage.tsx`, `frontend/src/lib/astralWake.ts` |
| Android UI and storage | `frontend/src/components/Phone*.tsx`, `frontend/src/lib/phone.ts`, `frontend/src/lib/vault.ts` |
| Android native plugins | `android/src-tauri/src/lib.rs` and `android/src-tauri/gen/android/app/src/main/java/com/astral/phone/` |
| Native iPhone app | `ios/Astral/` and `ios/Tests.swift` |

## Local checks

With Node.js 24, from the repository root

```sh
node scripts/check-wake.mjs
cd frontend
npx -y npm@11.19.0 ci --no-fund --no-audit --ignore-scripts
npm run build
npx --no-install vitest run
```

In a development copy on Windows, from the repository root

```powershell
uv sync --python 3.12 --extra desktop --extra voice --extra astral-desktop --extra browser
uv pip install --python .venv\Scripts\python.exe kokoro-onnx==0.6.1 pytest pytest-asyncio
.venv\Scripts\python.exe scripts/check_voice.py
.venv\Scripts\python.exe -IB scripts/check_prompts.py
.venv\Scripts\python.exe -m pytest -q tests/test_phone_link.py tests/test_pilot_slow_ai.py tests/test_launcher.py tests/test_first_run.py tests/test_desktop_enter_confirm.py
```

The voice tests use simulated input. Test a real microphone separately. Confirm that background conversation does nothing, a command beginning with “Astral” reaches the assistant and an expired answer cannot run a pending action. Keep personal accounts disconnected during testing.

See [Android build instructions](android/README.md#build-the-arm64-debug-apk) and [iPhone setup](ios/README.md). To check iPhone request parsing on a machine with Swift, run `swiftc ios/Astral/Commands.swift ios/Tests.swift -o /tmp/astral-checks && /tmp/astral-checks`.

## Updating the upstream base

The current base is [OpenUltron 5fc03910b](https://github.com/codeWithNitish01/OpenUltron/tree/5fc03910b0e9227c88182d12eec9074bedd9edcf). Use [the change manifest](ASTRAL-CHANGES.md) to review future upstream changes against the matching Astral files. Keep the existing Astral profile, confirmation checks, phone permissions, native iPhone project and attribution. In particular, check that the phone can reach the expected endpoints after pairing, that unpairing revokes access and that the PC never serves its AI credentials to a phone.

The read-only workflow on `astral-import` takes a pinned commit in `SOURCE`. It runs checks on push to that tooling branch. Point it at a candidate from this repository before updating the source branch. The historical import scripts predate Android support and should not be used to regenerate the app. No CI job publishes to Git or holds a signing identity.
