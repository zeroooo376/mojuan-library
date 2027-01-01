@echo off
chcp 65001 >nul
title 墨卷图书馆管理系统
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [错误] 未检测到 Node.js。
  echo 请先安装 Node.js 22.13 或更高版本（推荐 Node.js 24 LTS）：https://nodejs.org/
  echo.
  pause
  exit /b 1
)

node -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<13)){console.error('需要 Node.js 22.13 或更高版本，当前版本：'+process.versions.node);process.exit(1)}"
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)

if not exist "data" mkdir "data"
if "%PORT%"=="" set "PORT=3000"

echo.
echo 正在启动墨卷图书馆管理系统...
echo 启动后请在浏览器打开：http://localhost:%PORT%
echo 按 Ctrl+C 可安全停止服务。
echo.
node server.mjs

echo.
echo 服务已停止。
pause
