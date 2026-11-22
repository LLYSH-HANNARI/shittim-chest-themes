# Antigravity 2.0 — 什亭之匣

## 第一步：安装指南（按难易程度与推荐度排序）

请根据你的使用习惯选择以下任意一种安装方式（**推荐优先使用方式一**）：
### 方式一：双击一键脚本安装（最简单 · 最推荐）

1. 确保已安装 Antigravity 2.0（默认路径为 `%LOCALAPPDATA%\Programs\antigravity\resources\app.asar`）。
2. 进入本项目的 `scripts` 目录，直接双击运行 [`scripts/install.bat`](scripts/install.bat)。
3. 脚本会自动检测系统 `Node.js` 或 Antigravity 内置的 `%APPDATA%\Antigravity\bin\agy-node.cmd`，自动创建原版备份 `app.asar.shittim.bak`，并完成注入。
4. 若提示文件被占用，请先在系统托盘右键完全退出 Antigravity 2.0，再重新双击运行即可。

### 方式二：命令行标准安装（较简单 · 适合开发者）

在项目根目录打开终端执行：

```bash
# （可选）先进行封包自检，不写入目标文件
node scripts/asar-patcher.mjs dry-run

# 执行注入安装（自动备份原版 app.asar）
node scripts/asar-patcher.mjs install
```

### 方式三：自定义路径安装（进阶 · 非默认安装目录）

如果你的 Antigravity 安装在其他盘符或自定义目录，可通过 `--asar` 参数显式指定 `app.asar` 路径：

```bash
node scripts/asar-patcher.mjs install --asar "D:\YourPath\antigravity\resources\app.asar"
```

## 使用、升级与还原

- **立即体验**：安装完成后，启动 Antigravity 2.0 或在主界面按 **`Ctrl + Shift + N`** 新建窗口，即可看到 1:1 复刻的什亭之匣启动画面；按 **`Esc`** 可静默跳过。
- **控制面板与动态背景**：在主界面按 **`Ctrl + Shift + A`** 可呼出什亭之匣控制面板，支持重播启动动画、开关自动播放，以及切换阿罗娜房间背景模式（**跟随主题自动切换白天/黑夜**、指定白天 `BG_AronaRoom`、指定黑夜 `BG_AronaRoom_Night` 或关闭）、调节阿罗娜背景透明度及 **UI 组件背景透明度**（左侧边栏、右侧 Overview、输入框与中间对话气泡）。
- **热加载调试**：直接修改 [`src/shittim-chest.html`](src/shittim-chest.html) 并保存，无需重新打包 `app.asar`，重启 Antigravity 即可生效（若移动或删除工程目录，会自动回退至内联 Base64 保底版本）。
- **版本更新后重装**：Antigravity 2.0 客户端自动更新会覆盖 `app.asar`，更新后重新双击 [`scripts/install.bat`](scripts/install.bat) 即可恢复。
- **一键还原官方原版**：随时双击 [`scripts/restore.bat`](scripts/restore.bat)（或运行 `node scripts/asar-patcher.mjs restore`），即可从 `app.asar.shittim.bak` 还原官方默认状态。

---