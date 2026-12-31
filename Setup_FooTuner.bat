@echo off
title FooTuner Pro x64 - 1-Click Setup
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0Setup_FooTuner.ps1"
if not errorlevel 1 exit /b
echo.
echo The setup window could not start. Running the text setup instead...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -NewPortableDir "%LOCALAPPDATA%\FooTuner" -Shortcuts -SkipUtag
echo.
pause
