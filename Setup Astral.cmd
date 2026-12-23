@echo off
setlocal
title Astral setup
cd /d "%~dp0" || exit /b 1
where uv >nul 2>nul || goto missing
where node >nul 2>nul || goto missing
where npx >nul 2>nul || goto missing
echo This installs Python and frontend packages for Astral in the current folder.
echo uv can download Python 3.12 if needed. npm and uv use per-user caches.
echo Includes the 121 MB offline English voice pack. No administrator rights needed.
choice /C YN /N /M "Set up Astral now? [Y/N] "
if errorlevel 2 exit /b 0
if not errorlevel 1 exit /b 1
uv sync --python 3.12 --extra desktop --extra voice --extra astral-desktop --extra browser
if errorlevel 1 goto failed
uv pip install --python .venv\Scripts\python.exe kokoro-onnx==0.6.1
if errorlevel 1 goto failed
.venv\Scripts\python.exe -m astral.local_voice
if errorlevel 1 echo Voice download incomplete. The tray will use Windows speech.
pushd frontend || goto failed
call npx -y npm@11.19.0 ci --no-fund --no-audit
if errorlevel 1 (
  popd
  goto failed
)
popd
choice /C YN /N /M "Listen for Astral whenever the desktop app is running? [Y/N] "
if errorlevel 2 goto finish
if errorlevel 1 .venv\Scripts\python.exe -c "from astral.astral_desktop import SETTINGS, load_settings, save_settings; SETTINGS.parent.mkdir(exist_ok=True,parents=True); save_settings(dict(load_settings(),listening=True,private_voice=True))"
:finish
echo Setup finished. Open Start Astral.cmd to choose a model.
pause
exit /b 0
:missing
echo Install uv and Node.js 22.22 or newer and reopen this file. See README.md.
pause
exit /b 1
:failed
echo Setup failed. Check the message above before retrying.
pause
exit /b 1
