# 什亭之匣 · DeepSeek Harness 原生插件

> 老师，DeepSeek Harness 这边也能直接连上什亭之匣了。
> 这套皮肤以官方原生插件形式运行，**完全不修改客户端安装包**，也不会读取或改动你的账号、对话内容和 API 密钥。

<details>
<summary>English Summary</summary>

- Native DeepSeek Harness Web-client skin with day/night classroom backdrops, a Shittim Chest startup overlay, rounded floating sidebar, Arona/Plana hero & assistant avatars, 15 composer crayon doodles, menu stickers, a native Settings page, and optional cursor effects.
- Dialogs, menus, and the bottom composer stay opaque so the wallpaper never bleeds through text.
- Install via **Settings → Plugins → Add plugin** with `dsh-skin-shittim-chest`, then open **Settings → Shittim Chest** to customize.
- Does not patch `app.asar`, never reads credentials, and should not be enabled together with another full-page skin.

</details>

---

## 视觉亮点一览

- **入场与日夜教室**：打开页面可播放什亭之匣启动画面，按 `Esc` 随时跳过；教室背景可跟随 DSH 外观自动切换，也能固定白天或夜晚插画，搭出“深色界面配白天教室”的组合。
- **悬浮玻璃侧栏与横幅**：侧栏改为圆角悬浮卡片配顶部渐变光条、双层漂浮三角和夏莱水印；新会话按钮换上《蔚蓝档案》极光/云海横幅，收起侧栏时自动缩成精致图标按钮。
- **双人格陪伴与玻璃轻卡**：空白页和每条 AI 回复都会按日夜展示阿罗娜或普拉娜头像与漂浮光环；AI 回复区采用与 Antigravity 同款的上下满宽通透玻璃轻卡配左侧人格色亮条，代码块同步透出柔和靛紫/海蓝玻璃质感；输入框四周点缀 15 枚蜡笔涂鸦，菜单、弹窗和设置卡片上沿还会藏着探头小猫贴纸。
- **可读性优先保护**：对话框、底部输入框、右键菜单以及代码 Diff、终端、PDF 与图表预览均做了防穿透保护，不会被背景图干扰阅读。
- **独立设置与鼠标特效**：在 **Settings → 什亭之匣** 里一站式调节背景、透明度、磨砂、各项装饰、侧栏动效与蔚蓝档案鼠标特效。

---

## 两步安装

### 方式一：官方插件页 / 命令行安装（推荐）

在 DSH 客户端进入 **Settings → Plugins → Add plugin**，输入包名 **`dsh-skin-shittim-chest`** 安装，完成后重启一次 DSH 即可生效。

也可以直接用命令行安装：

```powershell
dsh plugin --profile desktop add dsh-skin-shittim-chest
```

> **提示**：这是一套全屏皮肤，请不要与其它全屏皮肤同时启用，否则会出现背景重叠或配色打架；切换时先停用另一个皮肤再刷新页面即可。

### 方式二：从本地仓库安装（开发者调试）

```powershell
dsh plugin --profile desktop add "<本仓库绝对路径>\adapters\dsh"
```

---

## 常用设置说明

打开 **Settings → 什亭之匣** 即可自由开关：

- **启动动画**：默认开启，觉得每次进页面多看一遍麻烦可以随时关掉。
- **背景与面板**：背景插画支持跟随外观、固定白天、固定夜晚或关闭；背景与侧栏透明度均可滑块调节，核显或高分屏建议把磨砂切为 **轻量**。
- **界面动效与性能**：提供「静态关闭 / 仅悬停 / 智能休眠 / 仅后台休眠 / 制约解除」5 档（默认智能休眠，失焦即停且静置 5 秒自动休眠；核显或轻薄本请量力而行选择省电档）。
- **装饰与鼠标特效**：主页徽标、输入框涂鸦、对话头像、菜单贴纸以及鼠标点击/拖尾特效都支持单独开关与调色。

你的偏好会自动保存在当前浏览器里，点设置页底部的「恢复默认」可一键清回初始效果。

---

## 提前知道的几个小限制

- **启动动画会稍晚半拍**：因为不修改客户端底层程序，启动画面只能在页面加载后覆盖播放，打开瞬间可能会先闪一下原界面。
- **Windows 原生下拉菜单无法换肤**：顶部「应用 / 编辑」按钮可以加主题描边和小猫，但点开后的系统下拉菜单归操作系统绘制，插件改不了。
- **只面向网页版与桌面 Web 界面**：不适用于纯命令行形态；偏好设置按浏览器独立保存。

---

## 常见问题速查

| 遇到什么情况 | 怎么解决 |
| --- | --- |
| 装完启用了但界面没变 | 先重启一次 DSH；如果是本地仓库安装，请确认没有移动过仓库文件夹。 |
| 背景看不见或特别淡 | 按 `F5` 刷新一下，到 **Settings → 什亭之匣** 把背景插画设为「跟随」或「白天图」，调高背景透明度。 |
| 更新后还是旧样式 | 直接重启 DSH 桌面端；纯样式改动也可先按 `F5` 试一下。 |
| 画面和别的皮肤叠在一起 | 去插件页停用另一个全屏皮肤，然后刷新页面。 |
| 不想每次都看开屏动画 | 去 **Settings → 什亭之匣** 关掉「启动动画」，临时跳过按 `Esc`。 |

---

<details>
<summary>展开查看：进阶配置、底层技术边界与开发发版说明</summary>

### 插件级默认值配置

如果希望换浏览器或清空缓存后仍保留默认偏好，可在 DSH profile 的 `cordis.patch.yml` 中配置默认值（设置页里的本地修改优先级高于此处）：

```yaml
- id: ui-skin-shittim-chest
  name: dsh-skin-shittim-chest
  config:
    bootEnabled: true
    backgroundMode: auto          # auto | day | night | off
    backgroundOpacity: 0.6        # 0.05 - 1
    uiPanelOpacity: 0.88          # 0.6 - 1
    glassLevel: standard          # standard | lite
    showThemeDecorations: true
    showComposerDoodles: true
    showMessageAvatars: true
    showMenuDecorations: true
    sidebarAnimation: smart       # off | lite | smart | full | unleashed
    cursorFxEnabled: true
    cursorFxClickEnabled: true
    cursorFxTrailEnabled: true
    cursorFxTrailAlways: false
    cursorFxColorMode: auto       # auto | arona | plana | custom
    cursorFxCustomColor: '#4ca7ff'
    cursorFxScale: 1.0            # 0.5 - 1.8
    cursorFxOpacity: 0.9          # 0.2 - 1
```

### 技术契约与边界说明

- **适配基线**：基于 DSH `0.2.2-rc.5` 的 Slot 与 `--dsw-alias-*` 令牌契约实现，侧栏树锚定 `data-row-key`，对话头像锚定 `[data-chat-group-part="response"]` 与 `data-chat-flow-kind="assistant-step"`，菜单贴纸锚定语义 `role` 浮层。
- **与 Antigravity 隔离**：不修改 `app.asar`、不使用 Rust 安装器、不参与 Antigravity 的 `shittim-runtime.zip` 与自动更新链路；本地开发模式只读引用仓库 `core/assets/` 与 `core/fx/`，npm 发布包通过 `scripts/package-dsh-plugin.mjs` 自包含打包。
- **层级与标题栏限制**：Windows 原生标题栏高度由宿主固定为 `40px`，居中标题与装饰仅覆盖 Web 标题带；共享光标特效层在挂载后尽量压低至 `z-index: 300`（`pointer-events: none` 不阻挡点击）。
- 更多架构与排障交接见 [docs/dsh-handover.md](../../docs/dsh-handover.md)。

### 本地校验与 npm 发布流程

```powershell
# 1. 静态校验与 Host / Client 契约单测
node adapters/dsh/test/check.mjs
node --test --test-isolation=none adapters/dsh/test/host-route.test.mjs adapters/dsh/test/client-contract.test.mjs

# 2. 校验仓库按需索引
node scripts/gen-codebase-index.mjs --check

# 3. 预览自包含 npm 发布包
node scripts/package-dsh-plugin.mjs --out dist-release/dsh-package
```

- GitHub Actions 流水线位于 [`.github/workflows/dsh-release.yml`](../../.github/workflows/dsh-release.yml)，推送与 `adapters/dsh/package.json` 版本一致的 `dsh-v*` 标签即可触发校验、打包并发布到 npm 与 GitHub Release。

</details>

---

## 素材与许可

本目录代码采用仓库根目录的 **MIT License**；《蔚蓝档案》角色与背景美术素材版权归原权利人所有，仅限个人学习与本地非商业美化；光标特效改编自 [ba-click-fx](https://github.com/CialloKing/ba-click-fx)（MIT）。详见根目录 [`README.md`](../../README.md) 与 [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)。
