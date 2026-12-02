@echo off
setlocal
cd /d "%~dp0..\.."
python -m tools.config.site_config_editor %*
set "EXIT_CODE=%errorlevel%"
if not "%EXIT_CODE%"=="0" pause
endlocal & exit /b %EXIT_CODE%
