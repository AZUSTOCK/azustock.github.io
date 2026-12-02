@echo off
setlocal
cd /d "%~dp0..\.."
python -m tools.content_studio.content_studio %*
if errorlevel 1 pause
endlocal
