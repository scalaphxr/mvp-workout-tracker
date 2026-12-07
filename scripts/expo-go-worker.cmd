@echo off
setlocal
if not defined MVP_EXPO_GO_RUN_DIR exit /b 1
call :run >"%MVP_EXPO_GO_RUN_DIR%\launcher.log" 2>&1
exit /b %errorlevel%

:run
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on PATH.
  exit /b 1
)
node.exe -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(Number(major < 22 || (major === 22 && minor < 13)))"
if not errorlevel 1 (
  node.exe scripts\expo-go.cjs
  exit /b
)
where pnpm.cmd >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.13 or later, or add pnpm to PATH to use the Node.js 22 fallback.
  exit /b 1
)
echo Starting with Node.js 22 via pnpm.
call pnpm.cmd dlx node@22 scripts\expo-go.cjs
exit /b %errorlevel%
