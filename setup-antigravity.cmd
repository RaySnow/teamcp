@echo off
cd /d "%~dp0"
node cli.mjs sidecar %1
pause
