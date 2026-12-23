@echo off
setlocal EnableExtensions

echo ================================================
echo   Claude Code + DeepSeek (claude-ds) Auto Setup
echo ================================================
echo.

:: 1. Ensure %USERPROFILE%\bin exists
set "BIN_DIR=%USERPROFILE%\bin"
if not exist "%BIN_DIR%" (
    mkdir "%BIN_DIR%"
    if errorlevel 1 (
        echo [ERROR] Could not create "%BIN_DIR%"
        pause
        exit /b 1
    )
    echo [OK] Created "%BIN_DIR%"
) else (
    echo [OK] Folder exists: "%BIN_DIR%"
)

:: 2. Write claude-ds.cmd (reads DEEPSEEK_API_KEY from user env)
set "LAUNCHER=%BIN_DIR%\claude-ds.cmd"
(
    echo @echo off
    echo setlocal
    echo if "%%DEEPSEEK_API_KEY%%"=="" (
    echo     echo [ERROR] DEEPSEEK_API_KEY is not set. Re-run setup-claude-ds.cmd.
    echo     exit /b 1
    echo ^)
    echo set "ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic"
    echo set "ANTHROPIC_AUTH_TOKEN=%%DEEPSEEK_API_KEY%%"
    echo set "ANTHROPIC_API_KEY="
    echo set "ANTHROPIC_MODEL=deepseek-v4-pro[1m]"
    echo set "ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]"
    echo set "ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-flash[1m]"
    echo set "ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-flash"
    echo set "CLAUDE_CODE_SUBAGENT_MODEL=deepseek-flash"
    echo set "CLAUDE_CODE_EFFORT_LEVEL=max"
    echo set "CLAUDE_CODE_AUTO_COMPACT_WINDOW=786432"
    echo claude %%*
    echo endlocal
) > "%LAUNCHER%"

echo [OK] Created "%LAUNCHER%"

:: 3. Add %USERPROFILE%\bin to User PATH safely (no setx truncation)
powershell -NoProfile -Command ^
    "$bin = Join-Path $env:USERPROFILE 'bin';" ^
    "$p = [Environment]::GetEnvironmentVariable('Path','User');" ^
    "if (-not $p) { $p = '' };" ^
    "$parts = $p -split ';' | Where-Object { $_ -ne '' };" ^
    "if ($parts -notcontains $bin) {" ^
    "  [Environment]::SetEnvironmentVariable('Path', (($parts + $bin) -join ';'), 'User');" ^
    "  Write-Host ('[OK] Added to User PATH: ' + $bin);" ^
    "} else {" ^
    "  Write-Host ('[OK] Already in User PATH: ' + $bin);" ^
    "}"

:: 4. Prompt for DeepSeek API key and store in User env var
echo.
set "DS_KEY="
set /p "DS_KEY=Paste your DeepSeek API key (or press Enter to keep existing): "
if not "%DS_KEY%"=="" (
    powershell -NoProfile -Command "[Environment]::SetEnvironmentVariable('DEEPSEEK_API_KEY', $env:DS_KEY, 'User')"
    echo [OK] Saved DEEPSEEK_API_KEY to User environment variables.
) else (
    echo [INFO] Skipped API key update.
)

:: 5. Check if Claude Code is installed
echo.
where claude >nul 2>&1
if errorlevel 1 (
    echo [WARN] 'claude' command not found in PATH yet. Install Claude Code first, then restart your terminal.
) else (
    echo [OK] Found Claude Code CLI.
)

echo.
echo ================================================
echo   Done! Open a NEW terminal and run:
echo     claude      -^> Official Anthropic Claude
echo     claude-ds   -^> DeepSeek inside Claude Code
echo ================================================
pause
endlocal
