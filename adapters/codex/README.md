# 什亭之匣 · ChatGPT / Codex 桌面端适配器（零改包匿名管道 CDP 版）

为 Windows 微软商店版 **ChatGPT / Codex 桌面端**（包标识 `OpenAI.Codex_2p2nqsd0c76g0`，基于 OpenAI OWL Chromium 运行时）提供**零修改安装文件**的什亭之匣主题适配。

> **架构与安全红线**：
> - **零修改主安装**：绝不改动 `C:\Program Files\WindowsApps\OpenAI.Codex_*`、`app.asar`、`webview.asar`、数字签名或官方快捷方式。
> - **零开放端口**：不监听 `127.0.0.1` TCP 调试端口、不产生 `DevToolsActivePort` 文件，仅通过 Win32 匿名继承管道（`--remote-debugging-pipe` + `--remote-debugging-io-pipes`）与当次拉起的官方执行别名 `chatgpt-desktop.exe` 通信。
> - **隔离世界执行**：所有前端逻辑运行在 Chromium 独立的 `Page.createIsolatedWorld("ShittimChest.Codex.v1")` 隔离上下文中，不污染宿主 JS 主世界，不触碰 `window.electronBridge`。
> - **纯视觉边界**：绝不读取、拦截、修改或上传任何聊天正文、账号凭据、Cookie、OAuth Token 或网络请求；本地素材全部从本仓库 `core/assets/` 只读打包为符合页面 CSP 的 `data:` URI。

---

## 视觉特性（10 项全量对齐）

1. **昼夜教室背景**：跟随宿主浅色/深色外观或手动固定白天/黑夜插画，支持背景不透明度、面板不透明度与标准/轻量磨砂调节。
2. **Schale / 阿罗娜品牌位与首页 Hero**：侧栏顶部 S.C.H.A.L.E. 品牌条；空会话首页显示阿罗娜（白天）/ 普拉娜（夜晚）头像与呼吸光环（开始对话后自动隐藏）。
3. **悬浮圆角侧栏**：18px 圆角内缩、顶部渐变光条、双层漂浮三角纹理（精简模式可静止）、右下角 Schale 水印、Antigravity 1:1 斜切晶格项目文件夹（展开/收起双色几何图标与光晕）、选中会话行品牌渐变 + 左条 + 三角点缀、新会话 Battle Pass 极光/云海横幅按钮。
4. **输入框 15 枚蜡笔涂鸦**：按 `Image_Attend_Event20Days_1015.png` 精准切片，通过 `ResizeObserver` 按输入框宽高自动隐藏过密小件。
5. **对话助手头像与模型徽章**：助手回复左侧显示阿罗娜/普拉娜头像、漂浮光环、名字与斜切角模型名（仅读取模型选择器标签，绝不读取聊天内容）。
6. **菜单、二级弹窗与蜡笔贴纸**：下拉菜单、列表框、`+` 号一级/二级展开面板及非设置弹窗统一覆盖昼夜玻璃底色、悬停高亮与细滚动条，并自动挂载不挡字底层贴纸（关闭时自动清理，保留原生彩色图标）；同时保护代码编辑器、终端与 Diff 视图清晰可读。
7. **原生设置页皮肤与双入口控制面板**：美化 ChatGPT 设置页并注入左侧「什亭之匣」入口；同时支持侧栏快捷按钮与 **`Ctrl+Shift+A`** 随时呼出中英文双语控制面板，设置通过匿名管道原子落盘至 `%LOCALAPPDATA%\ShittimChest\codex-config.json`。
8. **顶部标题栏饰条**：Web 层居中显示 `◆ SHITTIM CHEST OS · ARONA / PLANA ◆`，避让原生窗口按钮。
9. **启动入场动画覆盖层**：复刻 `core/startup/shittim-chest.html` 两阶段节奏（Arona 光环进度 → Complete! → Schale 徽标与故障字幕），首次注入后播放一次，`Esc`/点击跳过，可在设置页关闭。
10. **光标特效**：只读复用 `core/fx/cursor-fx.runtime.js`，在隔离世界按需懒加载，关闭时显式销毁。

---

## 已知边界（诚实声明）

- **原生窗口标题按钮（`titleBarOverlay`）不可改**：Windows 右上角最小化/最大化/关闭按钮的颜色与高度由主进程绘制，零改包 CDP 路线无法修改，本适配器仅美化 Web 层顶栏背景与居中饰条。
- **启动动画为后置覆盖层**：因不修改 `app.asar`，无法在进程建窗前替代原生冷启动帧；动画在隔离世界挂载后立即触发。
- **单实例启动约束**：商店版 ChatGPT 为单实例应用；若已有原版进程在运行，启动器会弹窗温和提示先从托盘完全退出后再点“重试”，**绝不强杀正在进行的任务**。

---

## 安装、使用与回退

环境要求：Windows 10/11、微软商店版 ChatGPT / Codex（`OpenAI.Codex`）、Python 3.11+（含 `pythonw.exe`，零第三方 pip 依赖）。

```powershell
# 1. 运行隔离空白 profile 冒烟校验（不触碰当前登录态与正在运行的 ChatGPT）
python -B adapters/codex/manage.py check

# 2. 创建独立桌面快捷方式「什亭之匣 · ChatGPT.lnk」（不改官方入口）
python -B adapters/codex/manage.py install

# 3. 卸载（默认保留个人设置；加 --purge-config 一并清理）
python -B adapters/codex/manage.py uninstall
```

**随时回退官方原版**：从系统托盘完全退出 ChatGPT，直接点击原版 ChatGPT/Codex 图标启动即 100% 恢复官方纯净界面。

---

## 开发与测试

```powershell
# 运行 Python 单元测试（CDP 帧编解码、配置归一化/原子写入、资产打包、安全边界）
python -B -m unittest discover -s adapters/codex/test -v

# 运行隔离空白 profile 冒烟校验并输出截屏
python -B adapters/codex/manage.py check --screenshot temp-probe.png
```
