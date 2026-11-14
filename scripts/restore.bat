@echo off
chcp 65001 >nul
title Shittim Chest OS - Antigravity 2.0 官方原版一键还原工具
cd /d "%~dp0.."

echo ============================================================
echo   [Shittim Chest OS] Antigravity 2.0 官方原版一键还原工具
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel% equ 0 (
    node "%~dp0asar-patcher.mjs" restore
) else if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" (
    call "%APPDATA%\Antigravity\bin\agy-node.cmd" "%~dp0asar-patcher.mjs" restore
) else (
    echo [错误] 未检测到 Node.js 环境，请确认已安装 Node.js 或 Antigravity。
    pause
    exit /b 1
)

echo.
pause
