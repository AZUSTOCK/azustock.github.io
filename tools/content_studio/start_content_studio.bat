@echo off
setlocal
chcp 65001 >nul
set "PYTHONUTF8=1"
cd /d "%~dp0..\.."
where python >nul 2>nul
if %errorlevel%==0 (
    python -m tools.content_studio.content_studio %*
) else (
    where py >nul 2>nul
    if %errorlevel%==0 (
        py -3 -m tools.content_studio.content_studio %*
    ) else (
        echo [ERROR] 找不到 Python 3，請確認已安裝並加入 PATH。
        pause
        endlocal & exit /b 1
    )
)
set "EXIT_CODE=%errorlevel%"
if not "%EXIT_CODE%"=="0" pause
endlocal & exit /b %EXIT_CODE%
