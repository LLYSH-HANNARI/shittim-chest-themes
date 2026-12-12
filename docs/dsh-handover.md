# 什亭之匣 · DSH 原生插件交接文档

> 交接日期：2026-12-12 · 插件版本 `0.8.0` · 分支 `dsh`
> 文档位置：`docs/dsh-handover.md`（原 `adapters/dsh/HANDOVER.md`，已移入仓库 `docs/`）
> 这份文档写给下一位维护者。先看「快速上手」和「版本 / 缓存 / 重启」，再看架构和已知坑。

---

## 0. 快速上手

```powershell
# 静态契约校验
node adapters/dsh/test/check.mjs

# Host 路由 + 客户端契约单测（沙箱内必须关掉测试进程隔离）
node --test --test-isolation=none adapters/dsh/test/host-route.test.mjs adapters/dsh/test/client-contract.test.mjs
```

- 插件目录：`adapters/dsh`。本地开发不要把该目录单独移出仓库（开发模式仍通过相对路径只读引用仓库根 `core/assets/` 与 `core/fx/`）；npm 发布包由 `scripts/package-dsh-plugin.mjs` 复制 core 资源后自包含。
- 修改后最少做三件事：
  1. `package.json` 的 `version` 与 `client.js` 顶部 `VERSION` **同步加一**；
  2. 跑上面两条测试；
  3. 重启 DSH（客户端模块和 Host 资源清单都需要新代）。
- 打开 **Settings → 什亭之匣**，底部应显示 `v<版本> · 样式已加载`。这是最快的“新代是否生效”探针。

---

## 1. 项目定位与硬边界

- 把仅面向 Antigravity 的什亭之匣主题，**原生适配**到 DeepSeek Harness（DSH）Web 客户端。
- **不修改 `app.asar`**、不做 Electron 主进程注入、不经过 Rust 安装器、不参与 Antigravity 的自动更新与 Release。
- 只做视觉层：不读取、不修改、不转发任何 API Key、OAuth 凭据、Cookie、登录态或模型请求体；除本插件自己的同源静态资源外不发网络请求。
- 与其它**全屏皮肤互斥**（例如 `maid-atelier`）。两个同时启用会互相覆盖 `--dsw-alias-*`、背景和 body 状态。
- 参考实现仍在 `adapters/antigravity/renderer-theme.js`；当前 DSH 适配器很多视觉（文件夹晶格、对话框、侧栏涂鸦）是从那里逐段移植的。查 Antigravity 原样时优先搜原文件。

---

## 2. 文件地图

| 文件 | 职责 |
|---|---|
| `package.json` | DSH 插件 manifest：`dsh.bundle.patch`、`dsh.client`（`platform: web`、`exports ./client`）、版本、locale、icon、`files` 白名单 |
| `cordis.patch.yml` | 把插件行 `ui-skin-shittim-chest` 插入 profile |
| `index.js` | Host 半：配置归一化、`/shittim-chest/assets` 资源路由、`__SHITTIM_CHEST_HOST__` 全局默认值 |
| `client.js` | 浏览器半：body 状态、主题重绘、设置页、Slot 注册、启动动画、对话头像、菜单贴纸、Windows 菜单装饰、光标特效加载、输入框涂鸦注入 |
| `config.defaults.json` | Host 默认配置（插件 config 缺省时下发） |
| `assets.json` | Host 静态资源白名单（逻辑名 → 仓库内路径 / 类型 / 缓存策略） |
| `styles/shittim-chest.css` | 皮肤样式；末尾含生成块（侧栏三角纹理、Schale 水印、文件夹三角晶格） |
| `assets/` | 生成器输出的侧栏 PNG（数据最终内联进 CSS；PNG 作为可再生成源保留） |
| `tools/generate-sidebar-art.py` | 生成侧栏三角纹理、Schale 水印、文件夹三角晶格，并写回 CSS 的 `BEGIN/END GENERATED ...` 块 |
| `test/check.mjs` | 静态校验：manifest、locale、icon、assets、CSS 作用域/token、客户端契约 |
| `test/host-route.test.mjs` | Host 资源路由、配置 clamp、路径安全 |
| `test/client-contract.test.mjs` | 客户端 Slot 注册、body 状态、缓存默认值、主题重绘/背景解耦、清理 |
| `../../scripts/package-dsh-plugin.mjs` | 把 allowlist 的 core 资源复制进自包含 npm 发布包 |
| `../../.github/workflows/dsh-release.yml` | tag `dsh-v*` 时校验版本、跑测试、stage、发布 npm 与 GitHub Release |
| `README.md` | 面向用户：特性、安装、设置、限制、排障 |
| `docs/dsh-handover.md` | 本文件（交接文档，已从 `adapters/dsh/HANDOVER.md` 移入 `docs/`） |

---

## 3. 运行架构

### 3.1 Host（`index.js`）

- `ASSET_PREFIX = '/shittim-chest/assets'`；只允许 `assets.json` 白名单中的文件。
- `GET/HEAD` 路由，带 ETag；`sheet.css` / `cursor-fx.js` 为 `revalidate`（no-cache），图片为 `immutable`。
- 严格路径校验：拒绝 `..`、绝对路径、越出包根的路径；只读，不写。
- 启动时向页面注入 `window.__SHITTIM_CHEST_HOST__`（全局默认配置），客户端读取后与 localStorage 合并。
- **注意：`assets.json` 在 Host 启动时读取。新增资源条目后必须重启 DSH，否则新文件 404。**

### 3.2 Client（`client.js`）

`apply(ctx)` 的 effect 顺序：

1. locale 字典注册（`dsh-skin-shittim-chest` 命名空间）；
2. DSH 主题重绘（`theme/change` → 只重算背景/表面，不改任何设置）；
3. body 状态（`applyBodyState`）；
4. 样式表 `<link rel="stylesheet" href="assetUrl('sheet.css')">`；
5. 启动动画 `installBootAnimation()`；
6. 光标特效 `installCursorFx()`；
7. 输入框涂鸦 `installComposerDoodles()`；
8. 对话头像 `installMessageAvatars()`；
9. 菜单贴纸 `installMenuDecorations()`；
10. Windows 菜单装饰 `installWindowsMenuDecoration()`；
11. Slot 注册 `registerSlots(ctx)`。

body 状态：

- 属性：`data-dsh-shittim-chest`、`data-shittim-bg`、`data-shittim-glass`、`data-shittim-sidebar-anim`、`data-shittim-decor-off`、`data-shittim-doodles-off`；
- 变量：`--shittim-chrome-alpha`、`--shittim-brand-art`、`--shittim-avatar-art`、`--shittim-new-session-art`；
- 内联背景：body 的 `background-image` 由 `bg-room-day/night.jpg` + 面纱/暗角组成；`background-size: cover`、`background-attachment: fixed`；
- 主题关系：**外观是 UI 明暗的唯一来源**；背景 `auto` 跟随 `data-ds-dark-theme`，`day/night` 只固定插画，**不写 DSH 主题偏好**。`theme/change` 只触发重绘，不回写设置。可组合“深色界面 + 白天图”。
- 面板不透明度：只改 `--shittim-chrome-alpha` 控制的 panel fill（0.5–1）；侧栏三角/水印画在 SidebarRoot（`[class*="sidebarCol"] [data-slot="sidebar"] > [class*="root"]`，slot 包装层是 `display:contents`）上；三角用 `::before/::after` + `z-index:-1` + `isolation:isolate` 叠在 fill 之上、内容之下，100% 时仍显示；`lite` 用 `animation-play-state:paused` 保留当前进度，不归零。三角层另带固定 `filter: blur(0.5px)` 轻微磨砂。
- 侧栏遮罩：侧栏列 `::after` 加 `backdrop-filter: var(--shittim-sidebar-blur)`（标准 `blur(14px) saturate(155%)`，轻量磨砂为 `none`）。不要放在 SidebarRoot 上：会为 fixed 的收起/新会话按钮创建 containing block，导致错位或消失。
- 背景不透明度：滑到 5% 时 veil 为完全不透明，body 的 `--shittim-page-bg` 显示当前主题底色，插画完全退场；100% 时露出完整插画。
- 减少动态效果：无存储值时默认 FX 关闭、侧栏「精简」。

设置存储：

- `localStorage` key：`dsh.shittim-chest.settings.v1`；
- profile 默认值来自插件行 `config`（升级不丢失）；浏览器本地覆盖优先。

### 3.3 Slot 占用

- `sidebar.brand.mark`：Schale 标记；
- `sidebar.brand.name`：名称；
- `conversation.hero.brand.mark`：空白页 Hero 的 Arona/Plana 头像；
- `settings.section` + `settings.section.icon`：设置页入口。

> 输入框涂鸦**不再**占用 `conversation.composer.dock`；现在由 `installComposerDoodles()` 直接注入到 `[data-composer-card]` 的子层，因为 `composer.dock` 只位于卡片下方，覆盖不到卡片四周。
> 对话头像与菜单贴纸同样不占 Slot：头像给聊天行注入 `.dsh-sc-turn-head`（头像 + 名字 + 斜切模型名），菜单/弹窗注入 `.dsh-sc-menu-crayon` 图层；两者都由 MutationObserver 维护并在插件停用时清理。

### 3.4 输入框涂鸦（重点）

- 素材：`composer-doodles.png`（源 `core/assets/Image_Attend_Event20Days_1015.png`，1662×929 的 15 个精灵拼图）。
- `COMPOSER_DOODLES` 里每个精灵记录：`sx/sy/sw/sh`（拼图矩形）、`h`（显示高度）、`pos`（相对卡片的 top/left/right/bottom）、`tier`（宽度档）。
- 不切片、不创建 blob：每个 item 用整张图作 `background-image`，按 `scale = h / sh` 计算：
  - `width = round(sw * scale)`，`height = h`；
  - `background-size = 1662*scale × 929*scale`；
  - `background-position = -sx*scale × -sy*scale`。
- 注入层 `.dsh-sc-doodles` 绝对定位在 `[data-composer-card]` 内，`pointer-events: none`。
- 卡片尺寸档写回 `data-dsh-doodle-w`（xs/sm/md/lg/xl）与 `data-dsh-doodle-h`（short/tall），CSS 按档隐藏过密的小件。
- 通过 `MutationObserver` 扫描卡片重建/重渲染；`ResizeObserver` 更新尺寸档；effect 清理时移除层和 observer。
- 设置页「输入框装饰」通过 body 的 `data-shittim-doodles-off` 控制显示/隐藏。
- 对话头像：`[data-chat-group-part="response"]`（宿主把每条 assistant 回复标成 response）由 `installMessageAvatars()` 加 `data-dsh-sc-head`，并注入 `.dsh-sc-turn-head`——38px 头像、顶部同人格色光环 `::before`、15px 名字、下方 9px 斜切角模型名；`--shittim-avatar-art` 由 body 状态在昼夜阿罗娜/普拉娜之间切换。模型名取当前输入框的选择（`data-model-id`），按 Turn 记住，历史消息不回溯。React 重渲染可能移除注入的 header，扫描器会按行补回。
- 菜单/弹窗：`installMenuDecorations()` 扫描 `role=menu|listbox`、非全屏 `role=dialog`、`[data-menu-material]`，注入一枚 `.dsh-sc-menu-crayon` 蜡笔贴纸；关闭/卸载时连同临时 `position` 一起还原。设置弹层（`data-shortcut-modal="settings"`）跳过，避免与设置皮肤叠加。
- 悬停提示：映射 `--dsw-alias-tooltip-bg/label/key-bg`，并给 `[role="tooltip"]` 加深色玻璃、品牌描边与键帽；覆盖「新会话 Ctrl + N」「展开信息」「置顶会话」「归档会话」等宿主 tooltip。
- 左下角命令菜单 `+` 按钮是 InputBar 的 `.add`（宿主类 `*_add`，背景原用 `--dsw-specific-selector`）；适配器把该 token 映射到 `--shittim-layer-2`，并用 `[data-composer-card] button[class*="_add"]` 覆盖成 28px 圆形 shard 玻璃，hover/active/focus/disabled 全态跟随主题。

### 3.5 启动动画与 Hero

- 启动动画：`installBootAnimation()` 在样式表 effect 之后注入 `.dsh-sc-boot` overlay，播放顺序按 `core/startup/shittim-chest.html`：Arona 光环 + 180px 环形进度（0→20→100）→ heart + `Complete!` → loader 退场 → Schale 96×141 + 220/188 双旋转环 + 故障字幕 → 700ms → blackout 280ms → 320ms 淡出；背景为 `#bfe7fb → #f6d7ef` 渐变 + 3 层白色三角 + 星点 + 暖光。Esc 跳过；进度/动画用 16/50ms interval 驱动（不依赖 rAF，后台/无 rAF 环境也能结束）；`bootEnabled` 默认 true，只在当页激活时播放一次（`window.__shittimChestBootShown`）。
- 边界：Web 插件只能页面激活后覆盖，不能像 Antigravity 那样首帧前接管；`prefers-reduced-motion` 下所有时长减半并停用 glitch/网格/星点/双环动画。
- Hero：`HeroMark` 用 `useDarkTheme()` 监听 `data-ds-dark-theme`，白天 `avatar-arona.png`、夜晚 `avatar-plana.png`；`.dsh-sc-hero::after` 3.8s 呼吸光环，`data-shittim-decor-off` 时整体隐藏。

### 3.6 标题与侧边栏

- **Windows 标题栏**：preload 写死 `--dsh-windows-titlebar-height: 40px`，并绘制原生窗口按钮；插件只能改 Web 层的标题带/覆盖层。
  - 居中标题：`[class*="frame"]:has(> [class*="sidebarCol"])::after`，白天 `ARONA`、黑夜 `PLANA`；**只命中外壳 frame**。DSH 里聊天 turn rail、右侧面板、附件/问题框也各自有 `*frame*` 模块类，裸 `[class*="frame"]` 会把标题复制到这些位置（对话顶端两条 + 右侧一条），必须保留 `:has(> sidebarCol)` 约束；
  - **当前不带图片背景**（曾用 Battle Pass 图，已按用户要求移除）；标题带保留宿主默认底色；
  - 顶层「应用/编辑」菜单在 open shadow root 中，`installWindowsMenuDecoration()` 只加间距/圆角/悬停下划线和右下角小猫；**展开后的下拉是原生菜单，改不了**。
- **侧边栏**：
  - `[class*="sidebarCol"]`：18px 圆角、右贴中间栏、上/左/下 5px 内缩、柔和阴影 + 顶部内侧高光；
  - `::before`：mask 生成的 1.5px 渐变环，`clip-path` 只保留顶部约 30px，让光条沿 18px 圆角弯曲；
  - 背景层：`--shittim-tri-a/b`、`--shittim-sidebar-mark`（生成块内联），36s drift；`data-shittim-sidebar-anim="lite"` 时静止；
  - 文件夹/会话行：`[data-row-key^="workspace:"]` 斜切轮廓 + 三角晶格；`[data-row-key^="session:"]` 选中渐变 + 品牌色左条 + 三角点缀 + 胶囊动作按钮。
  - 折叠侧栏：新建按钮缩成标题栏/rail 图标控件（Windows 28px、窄栏 36px），宽幅 Battle Pass 图会被压成小方块；折叠态必须用 `[class*="sidebarCol"] [class*="collapsed"] button[class*="newSession"]` 去掉背景图，改用主题玻璃块 + hover 品牌渐变。

### 3.7 设置页

- 四组：启动动画 / 背景与面板 / 装饰 / 光标特效；
- 控件：启动动画开关、背景插画（跟随/白天图/夜晚图/关闭）、背景不透明度（0.05–1）、面板不透明度（0.5–1）、磨砂（standard/lite）、主题装饰、输入框装饰、对话头像、菜单贴纸、侧栏动画（lite/full）、光标 FX 全套；
- 底部显示版本 + 样式状态（`v0.8.0 · 样式已加载`），排障优先看这里。
- 宿主自带的 `账号与余额` / `通用设置` / `模型` / `内置插件` / `什亭之匣` 共用同一个设置弹层；`styles/shittim-chest.css` 末段的 “Settings surface skin” 按宿主稳定类名片段统一覆盖卡片、下拉、按钮、滑条与选中态。
- 猫猫探头：什亭之匣设置前两张卡（启动动画 / 背景与面板）和 Agent 预设的 `[data-agent-preset-id="ptc"]` 卡片上沿各有一只蜡笔猫；纯 CSS `::after`，`pointer-events:none`，悬停轻抬，不改 React 树。
- 账号与余额留白：`section:has(> [class*="balanceCard"])::after` 铺一块 300px 高的什亭账本装饰板（侧栏 Schale 水印 + 睡猫 + `ACCOUNT LEDGER` 字标），纯 CSS，不伪造余额、不出按钮。
- 设置导航：`[data-shortcut-modal="settings"] > nav` 在 ≥768px 时改为悬浮玻璃栏，复用三角 pseudo、Schale 水印、18px 圆角/阴影；`navCell[aria-current]` 用品牌渐变 + 左条 + 右侧三角点缀，和主侧栏选中行一致。

---

## 4. 当前视觉清单（用户已确认的取值）

- 背景：`core/assets/BG_AronaRoom.jpg`（白天）/ `BG_AronaRoom_Night.jpg`（黑夜）。
- 深色主题的对话框/输入对话框：`rgb(28, 22, 64)`；浅色主题 `#f7fbff`；不受面板不透明度影响。向用户提问只让卡片不透明，`.frame` 左右留白保持透明。
- 输入框气泡保持半透明（用户消息气泡不改）。
- 侧边栏：18px 圆角、上/左/下 5px、右 0；顶部沿圆角的渐变光条。
- 侧边栏动画：三角 A 38s / B 26s 的 transform 漂移；`lite` 用 `animation-play-state:paused` 在当前进度暂停；默认 `full`；系统减少动态效果时默认 `lite`。
- 新会话按钮：Battle Pass 横幅（黑夜 `Emblem_BG_BattlePass_1.png`、白天 `_2`），110% 铺满、主题底色兜底。
- 顶部标题：白天 `◆ SHITTIM CHEST OS · ARONA ◆`、黑夜 `◆ SHITTIM CHEST OS · PLANA ◆`，无图片背景。
- 启动动画：页面加载后按 `core/startup/shittim-chest.html` 的顺序播放一次（Arona 环→Complete→Schale 双环+字幕→黑场）；Esc 跳过，默认开启。
- 空白页 Hero 标题：`老师，欢迎回来！`（CSS `::after` 覆盖，原文案保留在 DOM）；头像白天 Arona、夜晚 Plana，带呼吸光环。
- 输入框涂鸦：15 枚蜡笔精灵，默认开启；设置页可关。
- 对话头像：每条 assistant 回答左侧 Arona（白天）/ Plana（夜晚）头像 + 顶部光环；右侧上名字、下斜切模型名，默认开启；设置页可关。
- 菜单/弹窗贴纸：菜单、listbox 与确认弹窗随机 1 枚蜡笔贴纸；设置页可关，默认开启。
- 悬停提示：侧栏新会话/展开信息/置顶/归档 tooltip 与快捷键键帽统一深色玻璃皮肤。
- 侧栏三角：SidebarRoot 上的两层 pseudo 漂移，100% 面板透明度下仍可见；三角层固定 `blur(0.5px)` 轻磨砂；精简模式在当前进度暂停。
- 侧栏遮罩：`blur(14px) saturate(155%)` 背景模糊，轻量磨砂时关闭；透出教室壁纸时呈轻毛玻璃。
- 背景不透明度 5%：纯当前主题底色，插画退场；100% 为完整插画。
- 设置页顺序：启动动画 / 背景与面板 / 装饰 / 光标特效。
- 设置猫猫探头：启动动画卡（wink）、背景与面板卡（love）、Agent 预设 PTC 卡（happy）上沿各一只，悬停上探。
- 账号与余额：下方补一块账本装饰板（Schale 水印 + 睡猫 + ACCOUNT LEDGER），填充固定高度设置面板里的留白。
- 设置导航：左侧 188px 轨变成独立悬浮玻璃栏，复用三角纹理、水印、圆角阴影与选中行品牌渐变/左条/三角点缀。
- 设置弹层内：账号/余额卡片、外观三选一、字体步进器、模型 provider 卡片与编辑按钮、内置插件预设下拉与卡片、什亭之匣滑条/分段按钮/重置按钮全部使用什亭之匣的玻璃面、斜切 shard 与品牌色描边。

---

## 5. 配置项（`config.defaults.json` / `cordis.patch.yml`）

```yaml
bootEnabled: true
backgroundMode: auto          # auto = follow Appearance; day/night = artwork only; off
backgroundOpacity: 0.6        # 0.05 - 1
uiPanelOpacity: 0.88          # 0.6 - 1
glassLevel: standard          # standard | lite
showThemeDecorations: true
showComposerDoodles: true
showMessageAvatars: true
showMenuDecorations: true
sidebarAnimation: full        # lite | full
cursorFxEnabled: true
cursorFxClickEnabled: true
cursorFxTrailEnabled: true
cursorFxTrailAlways: false
cursorFxColorMode: auto       # auto | arona | plana | custom
cursorFxCustomColor: '#4ca7ff'
cursorFxScale: 1.0            # 0.5 - 1.8
cursorFxOpacity: 0.9          # 0.2 - 1
```

- 只作为默认值；localStorage 覆盖优先。
- 修改 profile config 后插件会重启；刷新/重启页面生效。

---

## 6. 版本 / 缓存 / 重启（最容易踩坑）

1. **同步两处版本**：`package.json.version` 与 `client.js` 的 `VERSION`。测试会校验一致。
2. CSS 通过 `assetUrl('sheet.css')`，URL 带 `?v=<VERSION>`；版本变化会强制换 URL，绕开样式缓存。
3. **Host 资源清单**（`assets.json`）在启动时读取；新增/删除资源条目后必须**完整重启 DSH**。只刷新页面不够。
4. 纯 CSS 改动：可先试 `Ctrl+R` / `F5`；客户端模块改动通常需要重启 DSH。桌面端没有浏览器级 `Ctrl+Shift+R`。
5. 如果设置页底部版本不是当前版本 → 客户端模块还是旧代，重启 DSH；如果版本正确但样式不对 → 看样式状态是否为「样式已加载」，再检查对应选择器/资源。

---

## 7. 资源与生成器

- `assets.json` 当前资源（逻辑名）：
  - `bg-room-day.jpg` / `bg-room-night.jpg`
  - `brand-schale.png`
  - `avatar-arona.png` / `avatar-plana.png`
  - `boot-halo.png` / `boot-heart.png`（启动动画中央 Arona halo/heart）
  - `new-session-night.png` / `new-session-day.png`
  - `composer-doodles.png`
  - `crayon-cat-wink.png` / `crayon-cat-smile.png` / `crayon-cat-happy.png` / `crayon-cat-love.png` / `crayon-cat-sleep.png` / `crayon-chick-notes.png` / `crayon-cherry-cone.png`（菜单/弹窗贴纸）
  - `sheet.css` / `cursor-fx.js`
- 旧的 `deco-cat-smile.png` / `deco-cat-love.png` 逻辑名已改为 `crayon-cat-smile.png` / `crayon-cat-love.png`，供菜单贴纸复用；`halo.png` 仍未使用。
- 再生成侧栏/晶格：

```powershell
& 'C:\Users\LLYSH\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe' adapters/dsh/tools/generate-sidebar-art.py
```

生成器会重写 CSS 末尾的 `/* BEGIN GENERATED SIDEBAR ART */` 与 `/* BEGIN GENERATED FOLDER LATTICE */` 块；不要手改这些块。

---

## 8. 测试与验证

- 当前基线：`check.mjs` **827 checks PASS**；Node 单测 **16 pass**。
- `check.mjs` 覆盖：manifest、locale 完整性、icon、assets 白名单、CSS 作用域（不允许泄漏到 `body` 外）、token 存在性、客户端契约。
- Host 单测覆盖：路由 200/404/405、ETag/304、路径穿越拦截、配置 clamp。
- Client 单测覆盖：Slot 注册、body 状态、主题重绘/背景解耦、存储/宿主默认值、清理。
- 新增 Slot / 配置项 / 资源时，同步更新 `check.mjs`、对应测试与 README。

### 8.1 发布与在线更新

- npm 包名：`dsh-skin-shittim-chest`（公开 registry）。
- `scripts/package-dsh-plugin.mjs` 把 allowlist 的 `core/assets` + `core/fx/cursor-fx.runtime.js` 复制到发布包 `core/`；`index.js` 优先用包内 `./core/`，仓库开发时回退 `../../core/`。
- GitHub Actions：`.github/workflows/dsh-release.yml`，tag `dsh-v<version>` 触发；校验 tag/package 版本、跑测试、stage、`npm publish --provenance`、GitHub Release 附 `.tgz` + `latest.json`。带 `-` 的预发布版本自动发 `next`，稳定版发 `latest`。
- `package.json` 的 `prepublishOnly` 会拒绝没有 `core/` 的直接发布，防止漏掉自包含资源。
- 需要仓库 Secret `NPM_TOKEN`（npm granular token，允许 publish、绕过 2FA）。
- 用户安装：`dsh plugin --profile desktop add dsh-skin-shittim-chest`；DSH 插件页按 npm registry 检查更新。

---

## 9. 调试手册

1. **设置页底部**：`v<版本> · 样式已加载/加载失败`。
2. **资源路由**：`<当前 GUI origin>/shittim-chest/assets/sheet.css` 应 200；新资源 404 先重启 DSH。
3. **Slot**：`cordis_inspect_query` 查 `settings.section`、`sidebar.brand.mark`、`conversation.hero.brand.mark` 的 occupant。
4. **涂鸦层**：检查 `[data-composer-card] > .dsh-sc-doodles` 是否存在；没有则看 Console 是否有 `[ShittimChest]` 报错。
5. **body 状态**：检查 `data-dsh-shittim-chest`、`data-shittim-bg`、`data-shittim-doodles-off` 等属性。
6. **样式热更新**：优先重启；不要依赖桌面端浏览器快捷键。
7. **切换皮肤**：停用另一个全屏皮肤的**插件行**（不只是 bundle），再启用目标皮肤；残留的 profile `disabled: true` 会让「bundle 已启用但行仍停用」。

---

## 10. 已知限制与雷区

- **原生 Windows 层**：菜单名（应用/编辑）、展开后的下拉、最小化/最大化/关闭按钮、真实标题栏高度（40px）都不能通过本插件改；改它们需要 Electron 主进程 / `app.asar`，属于明确禁区。
- **选择器契约**：样式依赖 DSH 的 `[class*="sidebarCol"]`、`[data-composer-card]`、`[data-row-key]`、`[class*="titleGroup"]`、`[class*="frame"]` 等宿主结构。DSH 升级后若类名/属性变化，相关视觉会退化但不应白屏。
- **`*frame*` 不是外壳专属**：聊天 turn rail（`SNx2jG_frame`）、聊天视图（`V4vHZW_frame`）、右侧预览、附件、提问框、设置弹层都有自己的 `*frame*` 类。标题伪元素必须写成 `[class*="frame"]:has(> [class*="sidebarCol"])`；否则会复制到对话顶端与右侧。
- **样式表与宿主 token 的顺序**：`ui-theme` 把 `--dsw-alias-*` 写在 `body` / `body[data-ds-dark-theme]`（specificity 0,1,1）。冷启动时本插件的 `<link>` 可能先于它注入，裸 `body[data-dsh-shittim-chest]` 会与暗色规则同分并因顺序失败，表现就是「只有文件夹/新会话/替换文本生效，其余原版」。别名映射必须带 `[data-shittim-bg]`（0,2,1）——不要改回裸 body 选择器。
- **mask 光条**：侧边栏顶部光条使用 `mask-composite: exclude` + `clip-path`。若个别 Electron 版本不支持，可能不显示或显示异常；稳妥回退是给侧边栏加 `border-top: 1.5px solid <亮色>`（会失去横向渐变）。
- **资源清单启动读取**：新增 `assets.json` 条目必须重启；否则 404。
- **全屏皮肤互斥**：两个同时开会背景叠加、令牌冲突。
- **浏览器本地设置**：每个浏览器各自保存，不做同步；profile config 只是默认值。
- **光标 FX 层级**：best-effort 把浮层降到 z-index 300；DSH 结构变化后可能盖住弹窗（`pointer-events: none`，不挡点击）。
- **对话头像依赖聊天行契约**：头像/名字标签锚定 `[data-chat-group-part="response"]` 与 `data-chat-flow-kind="assistant-step"`；客户端注入 `.dsh-sc-turn-head`（头像 + 光环 + 名字 + 斜切模型名）并由 MutationObserver 补回，CSS 只负责样式。React 换行后靠扫描器补回；聊天渲染器改属性时头像会退化，不影响消息。
- **菜单贴纸依赖语义角色**：只装饰 `role=menu|listbox`、非全屏 `role=dialog`、`[data-menu-material]`；设置弹层 `data-shortcut-modal="settings"` 跳过。宿主若改用无角色浮层，贴纸不会出现。
- **启动动画边界**：Web 插件只能在页面激活后挂 overlay 近似，无法像 Antigravity 那样在主界面首帧前接管；真正的预首帧启动动画需要 Electron 主进程（超出本插件边界）。
- **版本基线**：按 DSH `0.2.2-rc.5` 的 Slot/令牌契约实现。

---

## 11. 后续建议 / TODO

1. 若用户想要真实标题栏高度/自定义菜单：只能在 DSH 主进程层实现，需先确认是否放宽「不改 `app.asar`」边界。
2. 输入框涂鸦可再做一版 **卡片宽度自适应缩放**（当前是固定 h + 档位隐藏），减少窄侧栏下的裁切。
3. 侧边栏光条可做 `border-top` 回退/特性检测，避免 mask 兼容问题。
4. 设置页可增加“标题栏光条强度/颜色”开关（当前硬编码）。
5. `assets.json` 可增加构建脚本，把 `core/assets` 必要文件复制进包内，便于独立分发（当前依赖仓库相对路径）。

---

## 12. Git / 交接状态

- 分支：`dsh`
- 最近提交（截至交接）：
  - `947d74b` style(dsh): curve the sidebar rim light around the top corners
  - `8e42e0b` fix(dsh): keep the sidebar inset in the collapsed state
  - `e64202f` style(dsh): run the sidebar rim light to the rounded edges
  - `3584d8c` style(dsh): inset the sidebar top and restore its rim light
  - `069c739` style(dsh): add the 5px sidebar bottom gap
  - `c0c7dbb` style(dsh): keep the sidebar flush to the centre column
  - `0253430` style(dsh): restore the caption band with Arona/Plana title and inset the sidebar
  - `c9ba4b8` style(dsh): drop the caption band image and keep the centered title
  - `2efde11` feat(dsh): restore the Antigravity crayon doodles around the composer
- 当前插件版本：`0.8.0`；测试：827 checks + 16 node tests 全绿。
- profile 状态（交付时）：`include:ui-skin-shittim-chest` enabled/active；maid-atelier 不在启用 bundles 中。
- 用户当前偏好：深色主题；顶部标题只要文字不要图片；侧边栏上/左/下 5px、右 0；侧边栏 18px 圆角 + 顶部光条；输入框 15 枚涂鸦；新会话按钮 Battle Pass 图。

---

## 13. 维护者约定

- 只改 `adapters/dsh` 与必要的 `README`/`docs/dsh-handover.md`；不要动 `core/` 与 `adapters/antigravity/`（除非同步上游 Antigravity 版）。
- 改任何影响客户端/资源的改动：bump 版本 + 测试 + 重启 DSH + 设置页确认状态。
- 提交信息建议：`feat(dsh): ...` / `fix(dsh): ...` / `style(dsh): ...` / `docs(dsh): ...`。
- 用户用中文交流；视觉描述常给截图或“参考 Antigravity 的某段代码”。优先按原实现移植，不要凭空发明。
