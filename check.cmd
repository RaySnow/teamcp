@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 from https://nodejs.org/en/download and try again.
  pause
  exit /b 1
)
chcp 65001 >nul
node.exe check.mjs
set "rc=%errorlevel%"
pause
exit /b %rc%
