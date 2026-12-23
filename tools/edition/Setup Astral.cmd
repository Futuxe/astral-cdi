@echo off
setlocal
title Astral setup
cd /d "%~dp0" || exit /b 1
where uv >nul 2>nul || goto missing
where node >nul 2>nul || goto missing
where npx >nul 2>nul || goto missing
echo This installs Python and frontend packages for Astral in the current folder.
echo uv can download Python 3.12 if needed. npm and uv use per-user caches.
echo No administrator rights are needed.
choice /C YN /N /M "Set up Astral now? [Y/N] "
if errorlevel 2 exit /b 0
if not errorlevel 1 exit /b 1
uv sync --python 3.12 --extra desktop --extra voice --extra astral-desktop --extra browser
if errorlevel 1 goto failed
pushd frontend || goto failed
call npx -y npm@11.19.0 ci --no-fund --no-audit
if errorlevel 1 (
  popd
  goto failed
)
popd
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
