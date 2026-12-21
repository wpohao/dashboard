@echo off
cd /d %~dp0
where claude >nul 2>nul || (echo [comic4] claude CLI not found. Install and log in to Claude Code first. & pause & exit /b 1)
echo [comic4] http://127.0.0.1:8790/
start "" http://127.0.0.1:8790/
node bridge.mjs
pause
