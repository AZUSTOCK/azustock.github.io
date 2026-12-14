@echo off
chcp 65001 >nul
setlocal
set "PYTHONUTF8=1"
for %%I in ("%~dp0.") do set "PROJECT_ROOT=%%~fI"
set "AZU_WF_DIR=%AZU_WORKFLOWS_DIR%"

if not defined AZU_WF_DIR (
    if exist "%USERPROFILE%\.azu_workflows_path" (
        set /p AZU_WF_DIR=<"%USERPROFILE%\.azu_workflows_path"
    )
)
if defined AZU_WF_DIR (
    if not exist "%AZU_WF_DIR%\tools\project_hub.py" set "AZU_WF_DIR="
)
if not defined AZU_WF_DIR (
    if exist "C:\Projects\azu-workflows\tools\project_hub.py" (
        set "AZU_WF_DIR=C:\Projects\azu-workflows"
    ) else if exist "%~dp0..\azu-workflows\tools\project_hub.py" (
        set "AZU_WF_DIR=%~dp0..\azu-workflows"
    ) else if exist "%~dp0..\azu-workflow\tools\project_hub.py" (
        set "AZU_WF_DIR=%~dp0..\azu-workflow"
    )
)

if not exist "%AZU_WF_DIR%\tools\project_hub.py" (
    echo [ERROR] azu-workflows directory not found. Run azu-workflows Hub once or set AZU_WORKFLOWS_DIR.
    pause
    exit /b 1
)

set "AZU_PY="
if exist "%PROJECT_ROOT%\.azuworkflows\.azu_python" (
    set /p AZU_PY=<"%PROJECT_ROOT%\.azuworkflows\.azu_python"
) else if exist "%PROJECT_ROOT%\tools\.azu_python" (
    set /p AZU_PY=<"%PROJECT_ROOT%\tools\.azu_python"
)
if defined AZU_PY (
    if not exist "%AZU_PY%" set "AZU_PY="
)
if not defined AZU_PY (
    if exist "%PROJECT_ROOT%\.venv\Scripts\python.exe" set "AZU_PY=%PROJECT_ROOT%\.venv\Scripts\python.exe"
)
if not defined AZU_PY (
    if exist "%PROJECT_ROOT%\venv\Scripts\python.exe" set "AZU_PY=%PROJECT_ROOT%\venv\Scripts\python.exe"
)

if defined AZU_PY (
    "%AZU_PY%" "%AZU_WF_DIR%\tools\project_hub.py" --root "%PROJECT_ROOT%" %*
) else (
    where py >nul 2>nul
    if %ERRORLEVEL%==0 (
        py -3 "%AZU_WF_DIR%\tools\project_hub.py" --root "%PROJECT_ROOT%" %*
    ) else (
        python "%AZU_WF_DIR%\tools\project_hub.py" --root "%PROJECT_ROOT%" %*
    )
)
if errorlevel 1 pause
endlocal
