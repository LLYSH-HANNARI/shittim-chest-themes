@echo off
chcp 65001 >nul
title Shittim Chest OS - Antigravity 2.0 启动动画一键安装工具
cd /d "%~dp0.."

echo ============================================================
echo   [Shittim Chest OS] Antigravity 2.0 启动动画一键注入工具
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel% equ 0 (
    node "%~dp0asar-patcher.mjs" install
) else if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" (
    call "%APPDATA%\Antigravity\bin\agy-node.cmd" "%~dp0asar-patcher.mjs" install
) else (
    echo [错误] 未检测到 Node.js 环境，请确认已安装 Node.js 或 Antigravity。
    pause
    exit /b 1
)

echo.
if %errorlevel% equ 0 (
    echo [完成] 安装成功！下次启动或新建 Antigravity 2.0 窗口时即可看到什亭之匣启动动画。
) else (
    echo [提示] 如果提示文件占用，请先右键托盘退出 Antigravity 2.0 后再双击运行本脚本。
)
echo.
pause
