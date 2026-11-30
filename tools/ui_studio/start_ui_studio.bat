@echo off
cd /d "%~dp0..\.."
python -m tools.ui_studio.ui_studio %*
if errorlevel 1 pause
