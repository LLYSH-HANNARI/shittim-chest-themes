# Antigravity 2.0 — 什亭之匣

## 第一步：安装指南（推荐下载 Release 一键安装）

### 方式一：下载独立安装包（最简单 · 最推荐）

1. 前往本仓库 [**GitHub Releases**](https://github.com/LLYSH-HANNARI/antigravity-Shittim-Chest-animation/releases/latest) 页面，下载对应平台的离线安装包：
   - Windows x64：`ag-shittim-chest-win-x64.exe`
   - macOS Apple Silicon：`ag-shittim-chest-macos-arm64`
   - macOS Intel：`ag-shittim-chest-macos-x64`
   - Linux x64：`ag-shittim-chest-linux-x64`
2. **Windows 用户**：直接双击运行 `ag-shittim-chest-win-x64.exe`（若首次运行弹出 SmartScreen 提示，点击「更多信息」→「仍要运行」即可）。
   - 程序将自动部署插件至 `%USERPROFILE%\.gemini\config\plugins\antigravity-shittim-chest\`，实时打印安装日志，完成就地增量注入后**自动重启 Antigravity**。
3. **macOS / Linux 用户**：在终端赋予执行权限后运行：
   ```bash
   chmod +x ag-shittim-chest-*
   ./ag-shittim-chest-*
   ```
   > **提示**：macOS 修改 `app.asar` 可能触发应用签名校验（Apple Silicon 尤其需要注意），如系统拦截可参考移除隔离属性或重签说明。

### 方式二：开发者本地热加载模式（适合改源码调试）

如果你克隆了本仓库并希望修改 `src/` 或 `assets/` 后免打包直接预览效果，请在仓库根目录双击运行 [`scripts/install.bat`](scripts/install.bat)（会调用 `ag-shittim-chest.exe install --dev` 绑定当前仓库路径）。

---

## 核心特性与自动更新机制

- **立即体验**：启动 Antigravity 2.0 或按 **`Ctrl + Shift + N`** 新建窗口，即可看到 1:1 复刻的什亭之匣启动画面；按 **`Esc`** 可静默跳过。
- **控制面板与更新中心（双入口实时同步）**：在主界面按 **`Ctrl + Shift + A`** 呼出悬浮控制面板，或点击右侧边栏 **`Overview → Plugins → 什亭之匣`** 打开原生侧边栏控制面板（不遮挡中间对话区，两边修改实时双向同步），支持：
  - 切换启动动画、阿罗娜/普拉娜日夜动态背景、透明度、磨砂质感、对话头像与手绘涂鸦；
  - **每 12 小时自动检查更新**：后台静默下载校验轻量 `shittim-runtime.zip` 更新包，完成后弹出 **Antigravity 原生系统通知**，点击通知或面板内的「立即重启生效」即可完成更新；
  - **国内网络镜像支持**：自动继承系统代理，并支持在控制面板中填入 GitHub 镜像前缀（如 `https://gh-proxy.com/`）。
- **Antigravity 官方更新双保险自愈**：
  - 官方客户端触发自动更新时，内置接力钩子会监听新版 `app.asar` 落盘并自动就地重注入（保留你已更新的插件主题与设置）；
  - 若官方覆盖安装漏接，开启对话时 `hooks.json` 的 `SessionStart` 钩子也会自动检测修复并提示重启生效。
- **原生插件页联动 & 多插件共存**：
  - 安装后可在 Antigravity 原生插件管理页看到 `什亭之匣 (Shittim Chest)`；在插件页点击**禁用**或**卸载**时，引导垫片会自动静默回退为官方原版外观；
  - 全面采用带起止标记的**就地增量修补**，与 `antigravity-effort-slider` 等其他插件安全共存、互不覆盖。
- **一键卸载还原**：再次双击 `ag-shittim-chest-win-x64.exe` 选择 `[4] 卸载什亭之匣`，或运行 [`scripts/restore.bat`](scripts/restore.bat) / `ag-shittim-chest uninstall`，即可精确剥离什亭补丁还原官方原版。
