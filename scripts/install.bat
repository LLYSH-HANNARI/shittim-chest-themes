@echo off
chcp 65001 >nul
title Shittim Chest OS - 开发者本地热加载一键安装工具
cd /d "%~dp0.."

echo ============================================================
echo   [Shittim Chest OS] 开发者本地热加载一键安装工具 (v1.8.3)
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel% equ 0 (
    node "%~dp0package-runtime.mjs"
) else if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" (
    call "%APPDATA%\Antigravity\bin\agy-node.cmd" "%~dp0package-runtime.mjs"
) else (
    echo [错误] 未检测到 Node.js 环境，无法打包 runtime。
    pause
    exit /b 1
)
if %errorlevel% neq 0 (
    echo [错误] 运行时打包失败。
    pause
    exit /b 1
)

set "NEED_BUILD=0"
if not exist "installer\target\release\ag-shittim-chest.exe" (
    set "NEED_BUILD=1"
) else (
    powershell -NoProfile -Command "$exe=(Get-Item 'installer\target\release\ag-shittim-chest.exe').LastWriteTimeUtc; $newer=@(Get-ChildItem 'installer\src\*.rs','installer\Cargo.toml','installer\build.rs','installer\embedded\shittim-runtime.zip' | Where-Object { $_.LastWriteTimeUtc -gt $exe }); if ($newer.Count -gt 0) { exit 10 }"
    if %errorlevel% equ 10 set "NEED_BUILD=1"
)

if "%NEED_BUILD%"=="1" (
    echo [编译] 检测到未编译或源码/运行时已更新，正在执行 cargo build --release ...
    cargo build --release --manifest-path "installer\Cargo.toml"
    if %errorlevel% neq 0 (
        echo [错误] Rust 编译失败，请确认已安装 Rust 与 MSVC 构建工具。
        pause
        exit /b 1
    )
)

echo.
"installer\target\release\ag-shittim-chest.exe" install --dev "%CD%"
echo.
pause
