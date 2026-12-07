@echo off
chcp 65001 >nul
setlocal
set "PYTHONUTF8=1"
for %%I in ("%~dp0.") do set "PROJECT_ROOT=%%~fI"
set "AZU_WF_DIR=%AZU_WORKFLOWS_DIR%"

if not defined AZU_WF_DIR (
    if exist "C:\Users\iambe\Desktop\azu-workflows\tools\init_workflow.py" (
        set "AZU_WF_DIR=C:\Users\iambe\Desktop\azu-workflows"
    ) else if exist "%~dp0..\azu-workflows\tools\init_workflow.py" (
        set "AZU_WF_DIR=%~dp0..\azu-workflows"
    ) else if exist "%~dp0..\azu-workflow\tools\init_workflow.py" (
        set "AZU_WF_DIR=%~dp0..\azu-workflow"
    )
)

if not exist "%AZU_WF_DIR%\tools\init_workflow.py" (
    echo [ERROR] azu-workflows directory not found. Set AZU_WORKFLOWS_DIR or place azu-workflows in the parent directory.
    pause
    exit /b 1
)

where py >nul 2>nul
if %ERRORLEVEL%==0 (
    py -3 "%AZU_WF_DIR%\tools\init_workflow.py" --page version-log --root "%PROJECT_ROOT%" %*
) else (
    python "%AZU_WF_DIR%\tools\init_workflow.py" --page version-log --root "%PROJECT_ROOT%" %*
)
if errorlevel 1 pause
endlocal
