@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
set "interactive=0"
set "deps=0"
if not "%~2"=="" goto usage
if "%~1"=="" goto interactive
if /i "%~1"=="--with-deps" goto deps
if /i "%~1"=="--no-deps" goto start
:usage
echo Usage: install.cmd [--with-deps ^| --no-deps]
exit /b 2

:interactive
set "interactive=1"
echo TeaMCP - Antigravity and Codex
echo Optional: install missing Node.js LTS with WinGet and a local Codex CLI with npm.
choice /C YN /M "Allow installation of missing dependencies"
if errorlevel 3 goto fail
if errorlevel 2 goto start
:deps
set "deps=1"

:start
chcp 65001 >nul
where.exe node.exe >nul 2>&1
if not errorlevel 1 goto node
if "%deps%"=="0" goto missingnode
where.exe winget.exe >nul 2>&1
if errorlevel 1 goto missingnode
echo Installing Node.js LTS ...
winget.exe install --exact --id OpenJS.NodeJS.LTS --source winget --disable-interactivity
if errorlevel 1 goto missingnode
set "PATH=%ProgramFiles%\nodejs;%PATH%"
where.exe node.exe >nul 2>&1
if errorlevel 1 goto missingnode

:node
node.exe -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||major===22&&minor>=13?0:1)"
if errorlevel 1 goto missingnode
node.exe install.mjs --probe
if not errorlevel 1 goto register
if errorlevel 11 goto fail
if not errorlevel 10 goto fail
if "%deps%"=="0" goto missingcodex
where.exe npm.cmd >nul 2>&1
if errorlevel 1 goto missingcodex
echo Installing a private copy of Codex CLI 0.177.4 ...
call npm.cmd install --prefix ".tools\codex-cli" --ignore-scripts --include=optional --no-save --no-package-lock --no-audit --no-fund @openai/codex@0.177.4
if errorlevel 1 goto missingcodex

:register
node.exe install.mjs
if errorlevel 1 goto fail
node.exe check.mjs
if errorlevel 1 goto fail
if "%interactive%"=="1" pause
exit /b 0

:missingnode
echo Install or update Node.js LTS from https://nodejs.org/en/download then reopen the terminal and retry.
goto fail
:missingcodex
echo Codex CLI missing. Run install.cmd --with-deps with npm available, or set TEAMCP_CODEX_EXE to codex.exe.
:fail
if "%interactive%"=="1" pause
exit /b 1
