@echo off
setlocal
cd /d "%~dp0"
python -m tools.launcher %*
if errorlevel 1 pause
endlocal
