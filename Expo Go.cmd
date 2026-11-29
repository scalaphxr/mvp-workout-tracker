@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on PATH.
  pause
  exit /b 1
)
node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(Number(major < 22 || (major === 22 && minor < 13)))"
if errorlevel 1 (
  echo Expo Go requires Node.js 22.13 or later. Starting with Node.js 22 via pnpm.
  call pnpm.cmd dlx node@22 "%~dp0scripts\expo-go.cjs"
) else (
  node "%~dp0scripts\expo-go.cjs"
)
set "expoExit=%errorlevel%"
pause
exit /b %expoExit%
