# 什亭之匣 · DeepSeek Harness 原生插件

为 DeepSeek Harness（DSH）Web 客户端提供什亭之匣主题的**原生插件适配**：昼夜教室背景、启动动画、Schale/阿罗娜品牌位、Hero 双人格与呼吸光环、圆角悬浮侧边栏与顶部光条、15 枚蜡笔输入框涂鸦、对话头像、菜单蜡笔贴纸、原生设置页，以及复用自本仓库 `core/fx` 的光标特效。

> 交接文档见 [docs/dsh-handover.md](../../docs/dsh-handover.md)（架构、版本/缓存流程、已知限制与调试步骤）。

> **与 Antigravity 版的边界**：本适配器**不修改 `app.asar`**，不走 Electron 主进程注入、不使用 Rust 安装器、不参与 Antigravity 的自动更新与 Release 产物。Antigravity 的安装包、`shittim-runtime.zip`、侧边栏、开机动画全部保持原样。
>
> **只做视觉层**：不读取、不修改、不转发任何 API Key、OAuth 凭据、Cookie、登录态或模型请求体；除读取本包自己的同源静态资源外不发网络请求。

## English summary

- A native DSH Web-client skin: day/night classroom backdrop, DSH token theming, a Schale sidebar mark/name, a rounded inset sidebar with shard art and a rim light, an Arona hero mark, 15 crayon doodles around the composer, a centered Arona/Plana caption title, and optional cursor effects.
- The New Session bar and the composer use Battle Pass / sprite-sheet artwork served by the plugin's Host route.
- Dialogs, the bottom composer (model picker + send), and web menus use opaque surfaces so the wallpaper never shows through their text.
- Open **Settings → Shittim Chest** to adjust backdrop mode and opacity, panel opacity, glass, decorations, and cursor effects.
- **Follow** uses the artwork for the current DSH Appearance; **Day art / Night art** only choose the classroom artwork and never change the UI theme.
- Preferences live in this browser (`localStorage`); profile defaults come from the plugin `config` in `cordis.patch.yml`.
- It does not patch `app.asar`, does not read credentials, and must not run beside another full-page skin.
- Under `prefers-reduced-motion: reduce`, cursor effects and the sidebar shard drift default off until the user turns them on.

## 特性

- **昼夜教室背景**：跟随当前 DSH 外观，或手动固定白天图/夜晚图；背景插画与 UI 明暗解耦，因此可以组合“深色界面 + 白天教室图”。背景与面板透明度可调；背景不透明度拉到 5% 时退到当前主题底色。
- **启动动画**：按 [core/startup/shittim-chest.html](../../core/startup/shittim-chest.html) 的播放顺序复刻——Arona 光环 + 环形进度 → Complete! → Schale 徽标 + 双旋转环 + 故障字幕，浅蓝/粉渐变三角背景；页面加载后播放一次，Esc 跳过，可在设置页关闭。受 Web 插件边界限制，它是页面加载后的 overlay，无法像 Antigravity 那样在主界面首帧前接管。
- **主题令牌皮肤**：只覆盖 DSH 的 `--dsw-alias-*` 颜色别名与少量表面透明度，保留终端、Diff、Office/PDF 预览、JSON Tree、图表等组件自己的可读配色。
- **侧栏装饰**：Schale 标记与名称、两层漂浮小三角纹理、右下角半透明 Schale 水印；三角层带固定 `blur(0.5px)` 轻微磨砂，精简模式会在当前进度暂停而非归零。
- **悬浮圆角侧边栏**：侧边栏 18px 圆角、顶部/左侧/底部 5px 内缩（右侧贴中间栏），顶部带一条沿圆角弯曲的渐变光条与辉光；侧栏表面带 `blur(14px) saturate(155%)` 毛玻璃背景遮罩（轻量磨砂时关闭）。
- **侧栏树样式**：参考 Antigravity 的文件夹/对话呈现——文件夹行使用斜切轮廓 + 右缘三角晶格，选中的对话行使用渐变底色 + 品牌色左条 + 三角点缀，悬停动作按钮变为胶囊。选择器锚定 DSH 树自身的 `data-row-key`，不依赖哈希类名。
- **不透明弹层**：设置/确认等对话框、向用户提问卡片、底部输入对话框（模型选择 + 发送）与 Web 菜单使用不透明表面，**不受面板不透明度滑块影响**，避免透出背景文字；提问卡的左右留白保持透明，不再出现整条不透明背景板；遮罩仍保持半透明，用户消息气泡保持原有半透明设计。深色主题下对话框/输入对话框底色为 `rgb(28, 22, 64)`。
- **品牌位**：空白会话 Hero 头像通过官方 Slot 注册，白天阿罗娜 / 夜晚普拉娜自动切换，并带缓慢呼吸光环；不接管官方聊天渲染器。
- **手绘装饰**：输入框四周的 15 枚蜡笔涂鸦（礼花筒、小花、爱心、星星、手枪、小鸡、桃心、音符、Arona、鲸鱼等），按卡片宽高自动隐藏过密的小件，可单独关闭。
- **对话头像**：每条 assistant 回答左侧显示阿罗娜（白天）/ 普拉娜（夜晚）头像，头像上方有同人格色的漂浮光环；右侧名字在上、斜切角模型名在下，名字字号大于模型名。模型名在首次装饰时取当前输入框选择并按 Turn 记住；使用宿主聊天行的稳定 `data-chat-*` 属性注入头部，React 重渲染后会自动补回，可在设置页关闭。
- **菜单与弹窗贴纸**：下拉菜单、listbox 与确认弹窗随机挂 1 枚蜡笔猫/小鸡/樱桃贴纸；菜单关闭或弹窗卸载时自动清理，可在设置页单独关闭。
- **悬停提示**：侧栏「新会话 Ctrl + N」「展开信息」「置顶会话」「归档会话」等 tooltip 统一为深色玻璃面 + 品牌描边 + 快捷键键帽，不再落回宿主默认提示样式。
- **设置猫猫探头**：什亭之匣设置的「启动动画 / 背景与面板」卡片和 Agent 预设的 **PTC 模式**卡片上沿各有一只蜡笔猫探头；悬停时轻轻上探，纯 CSS 伪元素，不挡点击。
- **账号与余额账本**：账号页下方留白补上一块什亭账本装饰板——Schale 水印、睡猫和 `ACCOUNT LEDGER` 字标；纯 CSS 伪元素，不伪造余额、不增加按钮。
- **设置导航复用侧栏**：设置弹层左侧导航变成独立悬浮玻璃栏，复用主侧栏的三角纹理、Schale 水印、18px 圆角/阴影与选中行的品牌渐变、左条和三角点缀。
- **输入框工具栏**：左下角 `+` 命令菜单按钮改为主题圆形 shard 玻璃；悬停切换为品牌色渐变与辉光，聚焦/禁用态同步。
- **顶部标题**：Windows 标题栏中央显示 `◆ SHITTIM CHEST OS · ARONA ◆` / `◆ SHITTIM CHEST OS · PLANA ◆`（白天/黑夜），不再使用图片背景，保留原生菜单与窗口按钮。
- **新会话按钮**：使用《蔚蓝档案》Battle Pass 横幅作为按钮底图（黑夜极光 / 白天云海），与设置页主题联动；折叠侧栏时自动切换为主题玻璃图标按钮，避免宽幅横幅被压成小方块。
- **Windows 标题栏菜单**：为“应用/编辑”顶层菜单按钮加主题强调，并在“应用”按钮右下角加 `crayon-deco-cat-wink.png` 小猫；原生下拉菜单由 Electron/系统绘制，Web 插件无法样式化（见下方限制）。
- **原生设置页**：Settings → **什亭之匣**，包含启动动画、背景与面板、装饰、光标特效四组设置。
- **设置弹层统一皮肤**：账号与余额、通用设置、模型、内置插件、什亭之匣共用的 DSH 设置弹层内，卡片、外观三选一、下拉/选择器、字体步进器、模型信息卡与编辑按钮、插件预设下拉与插件卡、滑条/分段按钮/重置按钮都换成什亭之匣的玻璃面、斜切 shard 与品牌色描边。
- **光标特效**：点击波纹与指针拖尾，复用 `core/fx/cursor-fx.runtime.js`，按需加载、显式销毁；可在设置页关闭。

## 安装

### 方式一：npm（推荐，支持在线更新）

发布后可以直接按包名安装，DSH 插件页会像其他 npm 皮肤一样检查新版本并提供更新：

```powershell
dsh plugin --profile desktop add dsh-skin-shittim-chest
```

也可以在 **Settings → Plugins → Add plugin** 里输入包名 `dsh-skin-shittim-chest`。安装或更新后重启一次 DSH。

### 方式二：本地 checkout（开发）

```powershell
dsh plugin --profile desktop add "<本仓库绝对路径>\adapters\dsh"
```

> 本地目录安装会 link 到 checkout，因此开发模式会**只读引用**仓库的 `core/assets/` 与 `core/fx/`。npm 发布包是自包含的：`scripts/package-dsh-plugin.mjs` 会把 allowlist 里的 core 文件复制进包的 `core/`，`index.js` 优先使用包内 `./core/`，所以发布包不依赖本仓库路径。

### 发布到 npm / GitHub Release

- GitHub Actions：[`.github/workflows/dsh-release.yml`](../../.github/workflows/dsh-release.yml)
- 触发标签：`dsh-v0.8.0`（必须与 `adapters/dsh/package.json` 的 `version` 一致）
- 需要仓库 Secret：`NPM_TOKEN`（npm granular token，允许 publish 且绕过 2FA）
- 流程：校验 tag → 跑 `check.mjs` / Node 单测 → `scripts/package-dsh-plugin.mjs` 生成自包含包 → `npm publish --provenance` → GitHub Release 附 `.tgz` 与 `latest.json`
- 预发布版本（如 `0.8.1-beta.1`）自动发到 npm `next` dist-tag，不会进入 `latest`；稳定版发到 `latest`。
- `prepublishOnly` 会拒绝没有 `core/` 的直接发布；请始终从 staged 目录或 CI 发布。

```powershell
git tag dsh-v0.8.0
git push origin dsh-v0.8.0
```

本地预览发布包内容：

```powershell
node scripts/package-dsh-plugin.mjs --out dist-release/dsh-package
cd dist-release/dsh-package
npm pack
```

### 与其它皮肤互斥

本插件是**全屏皮肤**，会覆盖 `--dsw-alias-*` 系列令牌。不要与其它全屏皮肤（例如 `maid-atelier`）同时启用；两者同时启用会出现背景叠加与配色冲突。切换方式：停用其中一个 → 刷新页面。

## 使用

### 设置页

**Settings → 什亭之匣**（英文界面显示为 **Shittim Chest**，位于 General/Models/Plugins 之后）：

- **启动动画**：开关（默认开启）。页面加载后按启动 HTML 的节奏播放一次；Esc 跳过；系统启用「减少动态效果」时缩短并关闭 glitch/漂移动画。
- **背景与面板**：背景插画（跟随/白天图/夜晚图/关闭）、背景不透明度（5% 为当前主题底色，100% 为完整插画）、面板不透明度（0.5–1，避免面板过度透明影响可读性；只控制侧边面板，不压暗漂浮三角）、磨砂（标准/轻量，控制菜单与浮层模糊）。
  - **跟随**：插画跟随通用设置里的外观（浅色/深色/跟随系统）自动切换，不改动外观本身。
  - **白天图 / 夜晚图**：只固定背景插画，不切换 DSH 外观；适合“深色 UI + 白天图”这类组合。
  - **关闭**：只隐藏教室背景，不改变 DSH 外观。
- **装饰**：主题装饰（Hero 阿罗娜/普拉娜头像与呼吸光环）、输入框装饰（15 枚蜡笔涂鸦）、对话头像、菜单贴纸。对话头像和菜单贴纸可单独关闭。
- **侧边栏动画**：精简（小三角保持当前进度暂停）/ 完整动画（小三角缓慢漂移）。完整动画默认开启；系统启用「减少动态效果」时默认精简，仍可手动切到完整动画。
- **光标特效**：总开关、点击波纹、指针拖尾、常驻拖尾、颜色模式（自动/阿罗娜/普拉娜/自定义）、自定义颜色、尺寸、不透明度。

设置保存在**当前浏览器**的 `localStorage`（键名 `dsh.shittim-chest.settings.v1`），不会写回 profile 文件；换浏览器或清除站点数据会回到默认值。设置页底部的「恢复默认」只清除本页覆盖值。系统启用「减少动态效果」时，光标特效默认关闭（仍可手动开启）。

### 插件配置默认值

用户级默认值来自 DSH profile 的插件行 `config`（`cordis.patch.yml`），升级不会丢失。示例：

```yaml
- id: ui-skin-shittim-chest
  name: dsh-skin-shittim-chest
  config:
    bootEnabled: true
    backgroundMode: auto          # auto = follow Appearance; day/night = artwork only; off
    backgroundOpacity: 0.6        # 0.05 - 1
    uiPanelOpacity: 0.88          # 0.6 - 1
    glassLevel: standard          # standard | lite
    showThemeDecorations: true
    showComposerDoodles: true
    showMessageAvatars: true
    showMenuDecorations: true
    sidebarAnimation: full        # lite | full（lite = 小三角静止）
    cursorFxEnabled: true
    cursorFxClickEnabled: true
    cursorFxTrailEnabled: true
    cursorFxTrailAlways: false
    cursorFxColorMode: auto       # auto | arona | plana | custom
    cursorFxCustomColor: '#4ca7ff'
    cursorFxScale: 1.0            # 0.5 - 1.8
    cursorFxOpacity: 0.9          # 0.2 - 1
```

配置只作为**默认值**下发；设置页里的浏览器本地覆盖优先。修改配置后插件会重启，刷新页面生效。

## 已知限制

- **仅 Web 客户端**：插件入口是 `dsh.client`（`platform: web`）；不适用于 DSH 的无 Web 形态。
- **启动动画只能近似**：插件在页面激活后才挂 overlay，无法像 Antigravity 那样在主界面首帧前接管；DSH 主界面可能先闪一下再被 boot 覆盖。设置里的开关只决定是否播放，默认开启。
- **浏览器本地偏好**：每个浏览器各自保存设置，不做跨浏览器同步。
- **与其它全屏皮肤互斥**，见上文。
- **Windows 原生下拉菜单不可样式化**：DSH Desktop 的“应用/编辑”顶层菜单按钮位于 preload 的 open shadow root 中，插件可以访问并加主题强调/小猫；但它展开的**下拉菜单是 Electron/系统原生菜单**，不是页面 DOM，DSH 不提供扩展点。要改下拉菜单的外观或把图片放进下拉菜单，只能在 Electron 主进程/`app.asar` 层修改，超出本插件“不改 `app.asar`”的边界。
- **对话头像依赖聊天行契约**：头像装饰锚定 `[data-chat-group-part="response"]` 与 `data-chat-flow-kind="assistant-step"`；DSH 聊天渲染器若改这些属性，头像会退化但不会影响消息本身。
- **菜单贴纸依赖语义角色**：只装饰 `role="menu"` / `role="listbox"` / 非全屏 `role="dialog"`，并跳过设置弹层。宿主若改用无角色的浮层，贴纸不会出现。
- **光标特效层级**：共享 FX 运行时的浮层默认 z-index 极高；本适配器会在挂载后尽量把它降到 300，但这是基于 DOM 的 best-effort。如果 DSH 后续改动浮层结构，特效仍可用，只是可能盖在弹窗之上（`pointer-events: none`，不会阻挡点击）。关闭特效即可完全避免。
- **Windows 原生标题栏高度固定**：preload 将 `--dsh-windows-titlebar-height` 写为 40px，原生最小化/最大化/关闭按钮由主进程绘制；插件只能改 Web 层标题带的视觉（背景、居中标题），不能改真实标题栏/窗口按钮高度。居中标题是 Web 覆盖层，原生菜单名与下拉仍不可样式化。
- **未实现**：真正的预首帧启动动画（需要 Electron 主进程）；Web 版已在页面激活后做 overlay 近似，视觉顺序对齐 `core/startup/shittim-chest.html`。
- **版本基线**：按 DSH `0.2.2-rc.5` 的 Slot / 令牌契约实现；DSH 升级后如遇 Slot 名称或令牌改名，样式可能退化但不应导致页面白屏。

## 开发与验证

```powershell
# 静态校验（manifest / locale / icon / assets / CSS 作用域 / 客户端契约）
node adapters/dsh/test/check.mjs

# Host 路由与客户端契约单测（沙箱内禁用测试进程隔离，避免 spawn 限制）
node --test --test-isolation=none adapters/dsh/test/host-route.test.mjs adapters/dsh/test/client-contract.test.mjs

# 仓库按需索引（不改被索引文件时应通过）
node scripts/gen-codebase-index.mjs --check

# 重新生成侧栏三角纹理、Schale 水印，并把 PNG 数据内联进 styles/shittim-chest.css
& '<workspace python>' adapters/dsh/tools/generate-sidebar-art.py
```

安装到 desktop profile 后：

- 用 `cordis_inspect_query` 查 `settings.section` / `sidebar.brand.mark` / `conversation.hero.brand.mark` 的 occupant 是否为 `dsh-skin-shittim-chest`；输入框涂鸦不再占 `conversation.composer.dock`，而是由客户端注入到 `[data-composer-card]`。
- 直接请求 `<当前 GUI origin>/shittim-chest/assets/sheet.css` 应返回 CSS（若被连接鉴权拦截，以页面实际加载为准）。
- 检查 `[data-composer-card] > .dsh-sc-doodles` 是否存在（涂鸦层），以及设置页底部版本/样式状态。

## 素材与许可

- 本目录代码采用仓库根 `LICENSE`（MIT）。
- `core/assets/` 中的《蔚蓝档案》角色立绘、背景、图标等美术资源**不适用 MIT**，仅限个人学习与本地非商业视觉美化，禁止商用或单独提取再分发；详见根 `README.md` 与 `THIRD_PARTY_NOTICES.md`。
- 光标特效运行时 Adapted from [ba-click-fx](https://github.com/CialloKing/ba-click-fx) v1.3.15（MIT），详见 `THIRD_PARTY_NOTICES.md`。
- 本项目为非官方粉丝项目，与 DeepSeek、NEXON Games / Yostar 无隶属或授权关系。

## 故障排查

| 现象 | 处理 |
|---|---|
| 插件行启用但页面无变化 | 检查浏览器 Console 是否有 `[ShittimChest] stylesheet failed`；确认 `adapters/dsh` 仍在原仓库路径（本地 link 依赖 `core/` 相对路径）。 |
| 背景不出现或很淡 | 尝试 `Ctrl+R` / `F5` 或重启 DSH；在设置页把背景插画设为「跟随/白天图」并将背景不透明度调高；确认 Console 中没有 `[ShittimChest]` 警告。 |
| 设置页出现「皮肤样式加载失败」 | 资源路由未命中或被鉴权拦截；确认 `/shittim-chest/assets/sheet.css` 可访问。 |
| 设置入口偶尔消失 | 0.2.0 之后每次重新注入都会创建新的注册对象，不再复用旧对象；若仍出现请重启 DSH。 |
| 背景与另一个皮肤叠加 | 停用另一个全屏皮肤后刷新。 |
| 更新插件代码后页面仍旧 | 优先重启 DSH：Desktop 没有浏览器级 `Ctrl+Shift+R`，且客户端模块代通常要重启才换新；纯 CSS 改动可先试 `Ctrl+R`/`F5`。 |
| 启动动画不想每次看到 | 打开 **Settings → 什亭之匣 → 启动动画** 关闭；当次可按 Esc 跳过。 |
| 样式大部分未生效 | 打开 **Settings → 什亭之匣** 看底部状态：显示 `v0.8.0 · 样式已加载` 说明客户端与样式都是新代；若版本不是 0.8.0，重启 DSH；若显示「样式加载失败」，检查资源路由。 |
| 光标特效消失 | 设置页确认总开关；查看 Console 是否有 `cursor FX runtime failed`；重载页面后再次尝试。 |
