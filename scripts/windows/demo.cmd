@echo off
setlocal
cd /d "%~dp0..\.." || exit /b 1
call npm run demo
exit /b %errorlevel%
