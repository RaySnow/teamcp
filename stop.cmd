@echo off
cd /d "%~dp0"
node cli.mjs stop
if errorlevel 1 pause
