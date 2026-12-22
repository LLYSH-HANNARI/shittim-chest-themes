# Antigravity 2.0 — 什亭之匣

> [!WARNING]
> **使用前说明与风险提示（Disclaimer）**
> - 本项目为**纯本地视觉美化插件**（启动动画、背景/装饰、光标特效、本地控制面板），**绝不触碰** Google 账号 OAuth 凭据、模型 API 请求、请求头或配额限制，也不会向除 GitHub Releases（用于检查插件更新）外的任何外部服务器发送数据。
> - 为实现主界面外观定制，安装程序会对 Antigravity 客户端本地的 `app.asar` 进行就地增量修补。虽然目前公开案例未见纯本地 UI 美化触发账号风控，但修改客户端程序文件在理论上可能超出官方服务条款（ToS）允许范围，或受未来客户端完整性校验影响。
> - **请自行评估风险后使用**（主力/付费账号建议谨慎），且**切勿**在同一账号下混用第三方 OAuth 反代/刷量工具。随时可通过安装包内置的「卸载还原」功能一键恢复官方原版文件。

## 支持版本与适配状态

| 客户端 / 宿主 | 已验证支持版本 | 支持平台 | 安装与更新方式 | 备注 |
| --- | --- | --- | --- | --- |
| **Antigravity 桌面端** | `2.x` – **`2.42.0`**（最新已验证） | Windows x64（主力）<br>macOS arm64 / x64、Linux x64 | GitHub Releases 一键安装包 + 后台自动更新 | 自 Antigravity `2.42.0` 起，官方在 Windows / Linux 下默认关闭 `Run in Background`，未开启时系统托盘不会显示图标；在 Antigravity 设置中开启 **Run in Background（后台运行）** 即可自动显示什亭之匣托盘图标与名称。 |
| **DeepSeek Harness（DSH）** | `@deepseek-ai/dsh` `>=0.2.2-rc.3 <0.2.3-0` | 桌面端 / Web 客户端 | 原生插件 `dsh-skin-shittim-chest`（当前 `v0.8.0`，npm / 插件页更新） | 零改包原生插件，详见 [`adapters/dsh/README.md`](adapters/dsh/README.md)。 |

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

如果你克隆了本仓库并希望修改 `core/` 或 `adapters/` 后免打包直接预览效果，请在仓库根目录双击运行 [`scripts/install.bat`](scripts/install.bat)（会调用 `ag-shittim-chest.exe install --dev` 绑定当前仓库路径）。

---

## DeepSeek Harness（DSH）原生插件

本仓库同时提供 **DSH 原生插件适配**，代码与说明见 [adapters/dsh/README.md](adapters/dsh/README.md)。

- 与 Antigravity 版不同：DSH 版**不修改 `app.asar`、不使用 Rust 安装器、不参与 Antigravity 的自动更新与 Release 产物**。
- 安装：发布后使用 npm 包 `dsh-skin-shittim-chest`（DSH → **Settings → Plugins → Add plugin**，或 `dsh plugin --profile desktop add dsh-skin-shittim-chest`）；本地开发时选择 `adapters/dsh` 目录（不是仓库根目录）。
- 在线更新：npm 包由 GitHub Actions 在 `dsh-v*` tag 发布；DSH 插件页按 npm registry 检查新版本。发布流程见 [adapters/dsh/README.md](adapters/dsh/README.md#发布到-npm--github-release)。
- 能力：昼夜教室背景、Schale/阿罗娜品牌位、原生设置页、复用 `core/fx` 的光标特效；与其它全屏皮肤互斥。
- Antigravity 的安装包、`shittim-runtime.zip`、开机动画与自动更新链路保持完全不变。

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

---

## 版权声明与合规说明（Copyright & Disclaimer）

1. **非官方粉丝项目声明**
   - 本项目为出于个人爱好制作的**免费、非商业性质**第三方主题美化插件，与 **Google / Antigravity** 以及 **NEXON Games / Yostar（《蔚蓝档案 / Blue Archive》版权方）** 无任何官方隶属、授权或赞助关系。
   - 本项目不包含任何付费功能、广告、商业合作或打赏/赞助渠道。

2. **代码与素材权利边界**
   - 本仓库中的原创代码（`core/`、`adapters/`、`installer/`、`scripts/`）及代码绘制图形（`core/assets/schale-mark.png`）采用 **MIT License** 开源；第三方开源组件许可详见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
   - `core/assets/` 目录中涉及《蔚蓝档案》的角色立绘、背景、图标等美术资源，其著作权与商标权均归原权利人所有，**不适用 MIT 开源协议**，仅限用于个人学习与本地非商业视觉美化，禁止用于任何商业用途或单独提取再分发。

3. **客户端修改边界**
   - 本工具仅用于用户对本人设备上合法安装的 Antigravity 客户端进行本地外观个性化定制，**不绕过**任何付费墙、账号身份验证、API 配额或安全限制。

4. **权利人反馈与下架响应（Takedown / DMCA）**
   - 若原版权方或任何权利人认为本仓库中的任何素材、名称或内容侵犯了您的合法权益，请通过本仓库 **GitHub Issues** 或联系邮箱 **`LLYSH_Official@outlook.com`** 告知。作者将在收到通知并核实后**第一时间配合移除或替换相关内容**。
