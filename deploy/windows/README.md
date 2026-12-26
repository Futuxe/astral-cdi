# Windows setup

For the voice assistant and dashboard, follow [the regular setup](../../README.md#installation). Run `Setup Astral.cmd` once and open `Start Astral.cmd`. To add per-user desktop and Start Menu shortcuts, run `"Start Astral.cmd" --shortcut` in a Command Prompt from the extracted folder.

## Optional native server

The PowerShell installer in this folder targets the separate server deployment. Review it before use. It can install prerequisites and Ollama, download a starter model, create a command shim and change your user PATH. The scheduled task is optional. The ordinary voice assistant works without it.

Install [uv](https://docs.astral.sh/uv/) first. The native extension needs Microsoft C++ build tools. In PowerShell from the extracted source, the command below skips registration of the login task.

```powershell
.\deploy\windows\install.ps1 -SkipService
```

The default source is `Futuxe/astral-cdi` on `astral-edition`. The default checkout lives in `%LOCALAPPDATA%\Astral\src`. `-Force` requests a fast-forward update. If that path contains a different repository or branch, choose a separate `ASTRAL_HOME` to keep the checkouts independent.

## Removing the optional service

If you explicitly registered the login task, use the matching `astral-service.ps1 uninstall` command in the deployment folder to remove it. Review your saved data before removing an installation folder. Keep provider keys and phone pairing secrets private.
