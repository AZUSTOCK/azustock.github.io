@echo off
setlocal
cd /d "%~dp0..\.."
python -m tools.config.site_config_editor %*
if errorlevel 1 pause
endlocal
