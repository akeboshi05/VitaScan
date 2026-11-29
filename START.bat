@echo off
cd /d "%~dp0backend"
where node >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 LTS from https://nodejs.org/
  pause
  exit /b 1
)
node --env-file-if-exists=.env server.js
pause
