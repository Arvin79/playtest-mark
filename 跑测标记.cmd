@echo off
chcp 65001 >nul
title playtest-mark
if not exist "%~dp0mark.mjs" (
  echo.
  echo   请先把整个 zip 解压出来，再双击这个文件。
  echo   Please unzip the whole folder first, then run this file again.
  echo.
  pause
  exit /b 1
)
set "NODE=%~dp0runtime\node.exe"
if exist "%NODE%" goto run
set "NODE=node"
node -e "process.exit(+process.versions.node.split('.')[0] < 22 ? 1 : 0)" >nul 2>nul
if not errorlevel 1 goto run
echo.
echo   这份是源代码，缺少运行环境。请下载现成的包，解压后双击就能用：
echo   https://github.com/Arvin79/playtest-mark/releases/latest
echo   也可以自己装 Node.js 22 或更新的版本，再双击这个文件。
echo.
pause
exit /b 1
:run
"%NODE%" "%~dp0mark.mjs" %*
if errorlevel 1 pause
