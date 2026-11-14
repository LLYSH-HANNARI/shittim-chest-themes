"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.attachLoadingOverlay = attachLoadingOverlay;

const electron_1 = require("electron");
const fs = require("fs");

/**
 * 本地热加载 HTML 绝对路径占位符：
 * 在执行 scripts/asar-patcher.mjs 时，会自动替换为工程目录下 src/shittim-chest.html 的真实路径。
 * 这样用户直接用编辑器修改 src/shittim-chest.html 后，无需重新打包 app.asar，重启 Antigravity 即可生效。
 */
const HOT_RELOAD_HTML_PATH = "__SHITTIM_HOT_RELOAD_HTML_PATH__";

/**
 * 内联保底 HTML 内容（由补丁脚本在打包时将 src/shittim-chest.html Base64 编码注入此处）。
 * 当外部工程文件夹被移动或删除时，自动无缝回退至内联版本，绝不白屏。
 */
const FALLBACK_HTML_BASE64 = "__SHITTIM_FALLBACK_HTML_BASE64__";

/**
 * 读取什亭之匣启动动画 HTML 源码（优先热加载本地文件，失败则使用内联 Base64 保底）
 * @param {string} foregroundColor 宿主前景色
 * @param {string} backgroundColor 宿主背景色
 * @returns {string} 完整的 HTML 字符串
 */
function resolveShittimHtml(foregroundColor, backgroundColor) {
    try {
        if (HOT_RELOAD_HTML_PATH && !HOT_RELOAD_HTML_PATH.startsWith("__SHITTIM_") && fs.existsSync(HOT_RELOAD_HTML_PATH)) {
            return fs.readFileSync(HOT_RELOAD_HTML_PATH, "utf-8");
        }
    }
    catch (err) {
        console.warn("[ShittimOverlay] Failed to read hot-reload HTML, using embedded fallback:", err);
    }

    if (FALLBACK_HTML_BASE64 && !FALLBACK_HTML_BASE64.startsWith("__SHITTIM_")) {
        try {
            return Buffer.from(FALLBACK_HTML_BASE64, "base64").toString("utf-8");
        }
        catch (_) {
            // Ignore decode error and use minimal emergency template
        }
    }

    // 极端情况下的最小保底模板
    return `<!DOCTYPE html><html><body style="margin:0;background:${backgroundColor};color:${foregroundColor};display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;">SHITTIM CHEST OS INITIALIZING...</body></html>`;
}

/**
 * 创建 Windows 原生右上角窗口控制按钮（titleBarOverlay）隐形守卫。
 *
 * 原理说明：
 * 在 Windows 下，BrowserWindow 的 titleBarOverlay 最小化/最大化/关闭按钮由系统级视图绘制在最顶层。
 * 此外，Antigravity 主界面的 main.js 在后台加载中途会通过 IPC 调用 win.setTitleBarOverlay 刷新按钮颜色。
 * 本守卫通过：
 * 1. 临时接管 win.setTitleBarOverlay 实例方法，将主界面后台发来的颜色配置缓存到 savedHostOptions 中，阻止其破坏动画画面；
 * 2. 将按钮区的底色 (color) 与图标线条色 (symbolColor) 同时设置为与当前动画最顶部像素一致的色值（#000000 <-> #bfe7fb 平滑插值），使右上角三个图标与矩形色块 100% 融于背景、肉眼完全隐形；
 * 3. 在动画卸载瞬间，还原原生 win.setTitleBarOverlay 并立即应用缓存的主界面主题色。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @param {string} initialFg 初始前景色
 * @param {string} initialBg 初始背景色
 */
function createTitleBarOverlayCamouflage(win, initialFg, initialBg) {
    if (process.platform !== "win32" || typeof win.setTitleBarOverlay !== "function") {
        return {
            transitionTo() {},
            restore() {},
        };
    }

    const originalSetTitleBarOverlay = win.setTitleBarOverlay.bind(win);
    let savedHostOptions = {
        color: initialBg,
        symbolColor: initialFg,
        height: 30,
    };
    let isCamouflaged = true;
    let interpTimer = null;

    // 拦截主界面在后台加载期间通过 window:set-title-bar-overlay IPC 发起的调用
    win.setTitleBarOverlay = (options) => {
        if (options && typeof options === "object") {
            savedHostOptions = {
                color: options.color || savedHostOptions.color,
                symbolColor: options.symbolColor || savedHostOptions.symbolColor,
                height: options.height || 30,
            };
        }
        if (!isCamouflaged && !win.isDestroyed()) {
            try {
                originalSetTitleBarOverlay(savedHostOptions);
            }
            catch (_) {
                // Ignore
            }
        }
    };

    const applyRawColor = (hexColor) => {
        if (!isCamouflaged || win.isDestroyed()) {
            return;
        }
        try {
            originalSetTitleBarOverlay({
                color: hexColor,
                symbolColor: hexColor,
                height: 30,
            });
        }
        catch (_) {
            // Ignore
        }
    };

    const parseHex = (hex) => {
        const clean = hex.replace("#", "");
        return [
            parseInt(clean.substring(0, 2), 16) || 0,
            parseInt(clean.substring(2, 4), 16) || 0,
            parseInt(clean.substring(4, 6), 16) || 0,
        ];
    };

    const toHex = (r, g, b) => {
        const pad = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
        return `#${pad(r)}${pad(g)}${pad(b)}`;
    };

    // 初始階段（0~520ms）动画背景为全黑 #000000，立即将右上角设为全黑同色隐形
    applyRawColor("#000000");

    return {
        /**
         * 随动画背景淡入/淡出平滑过渡右上角隐形色值（与 Easing.out(Easing.cubic) 同步）
         */
        transitionTo(fromHex, toHex, durationMs) {
            if (!isCamouflaged || win.isDestroyed()) {
                return;
            }
            if (interpTimer) {
                clearInterval(interpTimer);
                interpTimer = null;
            }
            if (durationMs <= 0) {
                applyRawColor(toHex);
                return;
            }
            const [r1, g1, b1] = parseHex(fromHex);
            const [r2, g2, b2] = parseHex(toHex);
            const start = Date.now();
            interpTimer = setInterval(() => {
                if (!isCamouflaged || win.isDestroyed()) {
                    clearInterval(interpTimer);
                    interpTimer = null;
                    return;
                }
                const rawT = Math.min(1, (Date.now() - start) / durationMs);
                const easedT = 1 - Math.pow(1 - rawT, 3);
                const curHex = toHex(
                    r1 + (r2 - r1) * easedT,
                    g1 + (g2 - g1) * easedT,
                    b1 + (b2 - b1) * easedT
                );
                applyRawColor(curHex);
                if (rawT >= 1) {
                    clearInterval(interpTimer);
                    interpTimer = null;
                }
            }, 32);
        },

        /**
         * 动画结束卸载时，恢复原生 setTitleBarOverlay 并还原主界面右上角按钮显示
         */
        restore() {
            if (!isCamouflaged) {
                return;
            }
            isCamouflaged = false;
            if (interpTimer) {
                clearInterval(interpTimer);
                interpTimer = null;
            }
            try {
                win.setTitleBarOverlay = originalSetTitleBarOverlay;
                if (!win.isDestroyed()) {
                    originalSetTitleBarOverlay(savedHostOptions);
                }
            }
            catch (_) {
                // Ignore
            }
        },
    };
}

/**
 * 探测底层 Antigravity 主界面 (#root) 是否已经真正完成了异步网络初始化与 React 树渲染。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @returns {Promise<void>}
 */
function waitForMainAppRootRendered(win) {
    const probeScript = `
      new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        };

        const isAppReady = () => {
          const root = document.getElementById("root");
          if (!root || root.childElementCount === 0) {
            return false;
          }
          const rect = root.firstElementChild ? root.firstElementChild.getBoundingClientRect() : null;
          if (!rect || (rect.width === 0 && rect.height === 0)) {
            return false;
          }
          return true;
        };

        if (isAppReady()) {
          done();
          return;
        }

        const obs = new MutationObserver(() => {
          if (isAppReady()) {
            obs.disconnect();
            clearInterval(pollId);
            done();
          }
        });
        obs.observe(document.documentElement, { childList: true, subtree: true });

        const pollId = setInterval(() => {
          if (isAppReady()) {
            obs.disconnect();
            clearInterval(pollId);
            done();
          }
        }, 100);
      });
    `;

    const runProbe = () => {
        if (win.isDestroyed() || win.webContents.isDestroyed()) {
            return Promise.resolve();
        }
        return win.webContents.executeJavaScript(probeScript).catch(() => {});
    };

    return new Promise((resolve) => {
        const onFinishLoad = () => {
            void runProbe().then(() => {
                if (!win.isDestroyed()) {
                    win.webContents.off("did-finish-load", onFinishLoad);
                }
                resolve();
            });
        };

        win.webContents.on("did-finish-load", onFinishLoad);
        if (!win.webContents.isLoading()) {
            onFinishLoad();
        }
    });
}

/**
 * 挂载什亭之匣 (Shittim Chest) 全屏启动动画遮罩层（WebContentsView）。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @param {string} foregroundColor 前景色
 * @param {string} backgroundColor 背景色
 */
function attachLoadingOverlay(win, foregroundColor, backgroundColor) {
    const titleBarCamouflage = createTitleBarOverlayCamouflage(win, foregroundColor, backgroundColor);

    const view = new electron_1.WebContentsView({
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    if (typeof view.setBackgroundColor === "function") {
        try {
            view.setBackgroundColor("#00000000");
        }
        catch (_) {
            // Ignore if unsupported
        }
    }

    const html = resolveShittimHtml(foregroundColor, backgroundColor);
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}#embedded`;
    void view.webContents.loadURL(dataUrl);

    win.contentView.addChildView(view);

    const updateBounds = () => {
        if (win.isDestroyed()) {
            return;
        }
        const [width, height] = win.getContentSize();
        view.setBounds({ x: 0, y: 0, width, height });
    };
    updateBounds();
    win.on("resize", updateBounds);

    let mainUiRendered = false;
    let stage2Ready = false;
    let blackoutTriggered = false;
    let fadeOutStarted = false;
    let overlayRemoved = false;

    /**
     * 最终从主窗口卸载遮罩视图、恢复右上角窗口控制按钮并清理监听器
     */
    const removeOverlayCleanly = () => {
        if (overlayRemoved) {
            return;
        }
        overlayRemoved = true;
        clearTimeout(safetyTimer);
        titleBarCamouflage.restore();
        try {
            if (!win.isDestroyed()) {
                win.off("resize", updateBounds);
                win.contentView.removeChildView(view);
            }
        }
        catch (_) {
            // Ignore if window was closed rapidly
        }
    };

    /**
     * 紧急跳过或完成 blackout 后的淡出卸载（340ms）
     */
    const triggerImmediateFadeOut = () => {
        if (fadeOutStarted || overlayRemoved) {
            return;
        }
        fadeOutStarted = true;
        titleBarCamouflage.restore();
        try {
            if (!view.webContents.isDestroyed()) {
                void view.webContents
                    .executeJavaScript("window.__shittimStartFadeOut && window.__shittimStartFadeOut();")
                    .catch(() => {
                        removeOverlayCleanly();
                    });
                setTimeout(removeOverlayCleanly, 340);
                return;
            }
        }
        catch (_) {
            // Fall through
        }
        removeOverlayCleanly();
    };

    /**
     * 当「阶段 2 已展示满 900ms」与「底层 #root React 界面已真实挂载」同时满足时，
     * 通知动画解除阶段 2 驻留，进入最后的 500ms blackout + 320ms 淡出
     */
    const checkReadyToProceedBlackout = () => {
        if (!mainUiRendered || !stage2Ready || blackoutTriggered || overlayRemoved) {
            return;
        }
        blackoutTriggered = true;
        try {
            if (!view.webContents.isDestroyed()) {
                void view.webContents
                    .executeJavaScript("window.__shittimProceedToBlackout && window.__shittimProceedToBlackout();")
                    .catch(() => {
                        triggerImmediateFadeOut();
                    });
                setTimeout(removeOverlayCleanly, 1000);
                return;
            }
        }
        catch (_) {
            // Fall through
        }
        triggerImmediateFadeOut();
    };

    // 监听渲染层通过 document.title 发来的状态与背景色过渡信号
    view.webContents.on("page-title-updated", (_event, title) => {
        if (title === "SHITTIM_BG_LIGHT") {
            // 动画背景从 #000000 淡入到粉蓝顶部色 #bfe7fb（800ms）
            titleBarCamouflage.transitionTo("#000000", "#bfe7fb", 800);
        }
        else if (title === "SHITTIM_BG_BLACK") {
            // 动画末尾 blackout 从 #bfe7fb 过渡到 #000000（500ms）
            titleBarCamouflage.transitionTo("#bfe7fb", "#000000", 500);
        }
        else if (title === "SHITTIM_FORCE_SKIP") {
            triggerImmediateFadeOut();
        }
        else if (title === "SHITTIM_STAGE2_READY") {
            stage2Ready = true;
            checkReadyToProceedBlackout();
        }
        else if (title === "SHITTIM_FADEOUT_COMPLETE") {
            removeOverlayCleanly();
        }
    });

    // 启动底层 #root 真实 React 树挂载探测
    void waitForMainAppRootRendered(win).then(() => {
        mainUiRendered = true;
        checkReadyToProceedBlackout();
    });

    // 极端断网安全兜底（60 秒）
    const safetyTimer = setTimeout(() => {
        triggerImmediateFadeOut();
    }, 60000);
}
