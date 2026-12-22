@echo off
cd /d %~dp0
where claude >nul 2>nul || (echo [comic4] claude CLI not found. Install and log in to Claude Code first. & pause & exit /b 1)
echo [comic4] https://wpohao.github.io/dashboard/Lab/comic4/
start "" https://wpohao.github.io/dashboard/Lab/comic4/
node bridge.mjs
pause
