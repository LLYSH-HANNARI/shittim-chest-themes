# Shittim Chest · 什亭之匣

<p align="center">
  <a href="README.md">简体中文</a> &nbsp;|&nbsp; <a href="README.ja.md">日本語</a> &nbsp;|&nbsp; <b>English</b>
</p>

> Welcome back to SCHALE, Sensei.
> A purely local *Blue Archive*-inspired theme suite for **Antigravity**, **DeepSeek Harness**, and the **ChatGPT / Codex Desktop** app—Arona watches over the sunlit ocean classroom by day, and Plana takes over the starlit night shift after dark.

> [!NOTE]
> **Security Boundary**: This project only customizes local UI appearance. It **never reads or modifies your login credentials, chat content, API keys, or quota requests**, makes no external network calls other than optional theme update checks, and can be cleanly reverted to the official stock look in one click.

---

## Supported Clients & Companion Ecosystem

| Project / Client | Status | Integration Method | Getting Started |
| --- | --- | --- | --- |
| **Antigravity Desktop** | Primary · Supports `2.x` – `2.43.x` | One-click installer + silent background update | [Install Below](#antigravity-quick-start) |
| **DeepSeek Harness** | Native Plugin · `v0.8.0` | Official Plugins page / `npm` install (zero file patching) | [DSH Guide](adapters/dsh/README.md) |
| **ChatGPT / Codex Desktop** | Zero-Patch · Merged to main | Standalone launcher shortcut (zero Store file modification) | [Codex Guide](adapters/codex/README.md) |
| **Shittim Quota Widget (Desktop App)** | Independent OSS · Day/Night Sync | Multi-client quota HUD + live Spine companion + auto shift switch | [Widget Repo](https://github.com/LLYSH-HANNARI/shittim-quota-widget) |

---

## Highlights

- **Signature Boot Sequence**: Plays a 1:1 Shittim Chest startup animation whenever you launch the app or open a new window—press `Esc` to skip instantly, or toggle it off anytime in Settings.
- **Day & Night Dual-Persona Classrooms**: Automatically switches between Arona (Daylight) and Plana (Starlight) following your client's light/dark theme, or locks to your preferred persona manually.
- **Unified Full-UI Skinning**: Layered frosted-glass sidebar, skewed geometric folders and buttons, sticky header bleed-through masks, glowing chat avatar halos, 15 hand-drawn crayon doodles around the composer, and playful cat stickers in menus.
- **Blue Archive Cursor FX**: Click ripple rings, geometric shard bursts, and pointer light trails powered by WebGL2—automatically idling at zero cost when the pointer stops.
- **Desktop Widget Linkage**: When paired with the standalone [**Shittim Quota Widget**](https://github.com/LLYSH-HANNARI/shittim-quota-widget), the control panel automatically detects its running status and version, offering day/night sync and quick character/display mode switching.

---

## Day & Night Showcase Across All Three Clients

| Client | Day · Arona's Daylight Classroom | Night · Plana's Starlight Classroom |
| --- | --- | --- |
| **Antigravity 2.0** | ![Antigravity Day](docs/previews/antigravity-day.png) | ![Antigravity Night](docs/previews/antigravity-night.png) |
| **OpenAI Codex** | ![Codex Day](docs/previews/codex-day.png) | ![Codex Night](docs/previews/codex-night.png) |
| **DeepSeek Harness** | ![DeepSeek Harness Day](docs/previews/dsh-day.png) | ![DeepSeek Harness Night](docs/previews/dsh-night.png) |

---

## Antigravity Quick Start

### 1. Installation

1. Download the installer for your platform from [**GitHub Releases**](https://github.com/LLYSH-HANNARI/shittim-chest-themes/releases/latest):
   - Windows: `ag-shittim-chest-win-x64.exe`
   - macOS: `ag-shittim-chest-macos-arm64` / `ag-shittim-chest-macos-x64`
   - Linux: `ag-shittim-chest-linux-x64`
2. **Windows**: Double-click to run. If SmartScreen prompts, click **More info → Run anyway**. The installer automatically deploys the theme and restarts Antigravity.
3. **macOS / Linux**: Grant execute permission and run in your terminal:
   ```bash
   chmod +x ag-shittim-chest-*
   ./ag-shittim-chest-*
   ```

> **System Tray Note**: Starting from Antigravity `2.42.0`, background residency is disabled by default. To keep the Shittim Chest tray icon visible, simply enable **Run in Background** in Antigravity's native settings.

### 2. Customizing Appearance

Both entry points stay synced in real time—use whichever feels best:

- **Quick Floating Panel**: Press **`Ctrl + Shift + A`** anywhere to summon the control panel.
- **Native Side Panel**: Open **`Overview → Plugins → 什亭之匣`** in the right sidebar without obstructing your main chat area.

Both background opacity and UI opacity preview live as you drag. Silent update checks run every 12 hours by default, and users who need faster GitHub downloads can configure a mirror prefix at the bottom of the panel.

### 3. One-Click Restore to Official Stock

To temporarily disable the theme, simply toggle it **Off** on Antigravity's Plugins page. To uninstall completely and restore the original app files, run the installer again and choose **`[4] Uninstall`** or execute [`scripts/restore.bat`](scripts/restore.bat).

---

## Performance Modes & Known Resource Notes

> [!IMPORTANT]
> **Please choose visual intensity according to your hardware.**
> Layering animated backdrops, frosted glass, and floating motion over a full desktop client inevitably consumes GPU and CPU cycles. Because discrete GPUs, integrated graphics power limits, and display refresh rates vary widely, **we strongly recommend keeping the default `Smart Sleep` mode for daily use**. On ultrabooks, integrated GPUs, or battery power, feel free to pick a lighter preset or disable glass blur rather than maxing out every effect.

### Choosing Among the 5 UI Motion & Performance Modes

| Mode | Actual Behavior | Best For |
| --- | --- | --- |
| **Static Off** | Disables sidebar drift and home emblem breathing, keeping static decor only (~0% idle GPU) | Integrated-GPU ultrabooks, battery work, ultra-quiet operation |
| **Hover Only** | Plays sidebar drift only while hovering the left sidebar; home screen stays static | Saving power while keeping subtle responsiveness when switching chats |
| **Smart Sleep (Default)** | Full motion while active; sleeps immediately when unfocused or after **5s** idle, waking instantly on pointer movement | Best all-around balance for most machines |
| **Bg Sleep** | Continuous smooth playback whenever the window is in the foreground; pauses only when blurred or minimized | Discrete GPUs or plugged-in desktops that enjoy ambient motion |
| **Limit Break** | **Removes all throttling limits and renders every effect continuously**: no sleep, no downsampling, keeps glass blur even at high opacity | High-headroom discrete GPUs or full-fidelity visual showcases |

### 3 Known Performance Behaviors to Keep in Mind

1. **Elevated Idle GPU Usage in Continuous Modes**
   Under `Bg Sleep` or `Limit Break`, any continuously running CSS animation forces high-refresh-rate displays or integrated GPUs to re-composite frames at monitor refresh rate, which may show 15%–20% GPU usage in Task Manager. Switching back to **`Smart Sleep`**, **`Hover Only`**, or **`Static Off`** drops idle usage back near 0%.
2. **Brief CPU / Memory Spikes During Rapid Scrolling with Many Workspace Folders**
   Scrolling rapidly through dense project trees causes temporary CPU and memory spikes due to virtual-list DOM rebuilding and cached images, settling back down a few seconds after you stop (not a memory leak). On older machines, disabling glass blur and choosing `Static Off` keeps scrolling effortless.
3. **Stacking Frosted Glass + Always-On Cursor Trail**
   Standard glass blur below 95% UI opacity requires real-time backdrop blur compositing; combining it with `Always-On Trail` adds further GPU workload during constant pointer movement. On 4K displays or integrated GPUs, switching glass blur to **Light** and keeping drag-triggered trails is recommended.

<details>
<summary>Expand for Technical Internals, Risk Notes & Developer Hot-Reload</summary>

### Antigravity Architecture & Risk Notes

- **Why Local File Patching Is Used**: Antigravity does not expose official APIs for global theming or pre-first-frame splash overlays. The installer applies an idempotent, marker-delimited incremental patch to the local `app.asar`, allowing safe coexistence with other patch plugins such as `antigravity-effort-slider` and clean removal via the uninstaller.
- **Self-Healing Across Official Updates**: Whenever an official Antigravity update overwrites `app.asar`, the background relay process and `hooks.json` `SessionStart` hook automatically detect the change and re-inject the loader while preserving your theme config.
- **Terms & Signing Reminder**: Modifying local client files may theoretically fall outside official Terms of Service or be affected by future integrity checks—please evaluate the risk for primary/paid accounts and never mix with unauthorized proxies or abuse tools. On macOS, modifying `app.asar` may trigger code-signing checks (especially on Apple Silicon).

### Rendering Reasons Behind Performance Behavior

- As long as any infinite CSS animation remains in `running` state, Chromium's Viz compositor cannot sleep at `0 FPS` and continues submitting full-window frames at display refresh rate. Standard presets pause animations and release `will-change` via `blur` / `visibilitychange` and a 5-second idle state machine.
- Standard presets pre-rasterize 7 high-frequency sidebar SVG textures into PNGs once at startup, tag virtualized list rows incrementally, and route opacity sliders through O(1) root CSS variables to avoid full-page reflows.
- `Limit Break` intentionally bypasses idle suspension, automatic `backdrop-filter` bypass at `uiOpacity >= 95%`, and SVG pre-rasterization downsampling, while restoring live folder `drop-shadow` effects.

### Developer Hot-Reload Mode

After cloning this repository, double-click [`scripts/install.bat`](scripts/install.bat) to run `ag-shittim-chest.exe install --dev` and bind the loader directly to your local source tree—edit `core/` or `adapters/` and restart the client to preview changes immediately.

</details>

---

## Companion Clients & Ecosystem

- **DeepSeek Harness**: Zero client file patching—simply search for or install `dsh-skin-shittim-chest` on DSH's Plugins page. See the [**DSH Adaptation Guide**](adapters/dsh/README.md) for setup and troubleshooting.
- **ChatGPT / Codex Desktop**: A zero-patch adapter built for the Windows Microsoft Store edition—launches via a dedicated shortcut and leaves the official app 100% untouched on exit. See the [**Codex Adaptation Guide**](adapters/codex/README.md) for details.
- **Shittim Quota Widget (Standalone Desktop App)**: A companion floating desktop widget featuring multi-client quota tracking, interactive Arona / Plana Spine animations, and automatic day/night shift synchronization with your active window. Download and source at [**shittim-quota-widget**](https://github.com/LLYSH-HANNARI/shittim-quota-widget).

---

## Copyright & Disclaimer

> [!IMPORTANT]
> - **Design Inspiration & Tribute**: The visual aesthetic, day/night dual-persona classroom themes, and startup sequence interactions of this project are inspired by and pay tribute to the *Shittim Chest / A.R.O.N.A / P.L.A.N.A* world of *Blue Archive*. This is a non-commercial, third-party open-source fan project with no official affiliation, endorsement, or sponsorship from **Google / Antigravity**, **DeepSeek**, **OpenAI**, or **NEXON Games / Yostar**, and contains no paid features or advertisements.
> - **No Official Proprietary Source Code**: All client-side logic, reverse-interception middleware, and physics animation engines in this project were independently designed and written by the author. This repository contains no closed-source commercial code, protected source code, or proprietary binary assets belonging to any of the companies mentioned above.
> - **Use at Your Own Risk**: The code in this project is provided strictly for frontend engineering exchange, interaction design exploration, and personal study/research. Users who choose to install, run, or inject this plugin must independently evaluate potential impacts on their local software environment; the author assumes no warranty or liability for any software anomalies or consequences of use.
> - **Open-Source License & Asset Rights Boundary**: Original source code in this repository is licensed under the **MIT License** (third-party notices are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)). Character artwork, classroom backgrounds, and icons related to *Blue Archive* under `core/assets/` remain the copyright of their respective original rights holders and are **excluded from the MIT License**—they are restricted to personal study and local non-commercial customization only, and may not be used commercially or extracted/redistributed separately. If any original copyright holder believes there is an infringement, please contact us via **GitHub Issues** or **`LLYSH_Official@outlook.com`**, and we will promptly remove or replace the material upon verification.
