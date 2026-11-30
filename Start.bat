@echo off
title Wanderpost
rem Double-click to start, or drag a folder onto this file to open it directly.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install it with:  winget install OpenJS.NodeJS.LTS
  pause
  exit /b 1
)
rem After an update a new package may be needed: install what is missing.
node "%~dp0tools\check-deps.js" >nul 2>nul
if errorlevel 1 (
  echo Installing what the new version needs ...
  pushd "%~dp0"
  call npm install --omit=dev --no-audit --no-fund
  popd
)
node "%~dp0server.js" %*
if errorlevel 1 pause
