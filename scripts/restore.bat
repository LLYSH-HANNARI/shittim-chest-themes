@echo off
chcp 65001 >nul
title Shittim Chest OS - 官方原版一键还原与卸载工具
cd /d "%~dp0.."

echo ============================================================
echo   [Shittim Chest OS] Antigravity 2.0 一键卸载还原工具
echo ============================================================
echo.

set "PLUGIN_BIN=%USERPROFILE%\.gemini\config\plugins\antigravity-shittim-chest\bin\ag-shittim-chest.exe"
set "DEV_BIN=installer\target\release\ag-shittim-chest.exe"

if exist "%PLUGIN_BIN%" (
    "%PLUGIN_BIN%" uninstall
) else if exist "%DEV_BIN%" (
    "%DEV_BIN%" uninstall
) else (
    echo [错误] 未找到 ag-shittim-chest.exe，请先下载 Release 安装器或运行 install.bat 编译。
    pause
    exit /b 1
)

echo.
pause
