"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.attachLoadingOverlay = attachLoadingOverlay;

const electron_1 = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");

/**
 * 本地热加载路径与 Base64 内联保底占位符：
 * 在执行 scripts/asar-patcher.mjs 时，会自动替换为工程真实路径与 Base64 数据。
 */
const HOT_RELOAD_HTML_PATH = "__SHITTIM_HOT_RELOAD_HTML_PATH__";
const FALLBACK_HTML_BASE64 = "__SHITTIM_FALLBACK_HTML_BASE64__";

const BG_DAY_PATH = "__SHITTIM_BG_DAY_PATH__";
const BG_DAY_BASE64 = "__SHITTIM_BG_DAY_BASE64__";
const BG_NIGHT_PATH = "__SHITTIM_BG_NIGHT_PATH__";
const BG_NIGHT_BASE64 = "__SHITTIM_BG_NIGHT_BASE64__";

const DEFAULT_CONFIG = {
    bootEnabled: true,
    shortcut: "Ctrl+Shift+A",
    shortcutVersion: 2,
    backgroundMode: "auto", // "auto" | "day" | "night" | "off"
    backgroundOpacity: 0.25,
    uiPanelOpacity: 0.78,
};

/** 记录所有已挂载的窗口同步回调，修改设置后可实时广播至所有打开的窗口 */
const activeWindowControllers = new Set();

/** 缓存已解析的背景图 Data URL，避免重复读取大文件 */
let cachedBgDataUrls = null;

/**
 * 获取持久化配置文件路径（%APPDATA%/Antigravity/shittim-config.json）
 * @returns {string}
 */
function getConfigFilePath() {
    try {
        if (electron_1.app && typeof electron_1.app.getPath === "function") {
            return path.join(electron_1.app.getPath("userData"), "shittim-config.json");
        }
    }
    catch (_) {
        // Fallback below
    }
    return path.join(os.homedir(), ".shittim-config.json");
}

/**
 * 规范化并校验配置对象
 * @param {object} raw
 */
function normalizeConfig(raw) {
    const incoming = raw && typeof raw === "object" ? raw : {};
    const cfg = { ...DEFAULT_CONFIG, ...incoming };
    cfg.bootEnabled = typeof cfg.bootEnabled === "boolean" ? cfg.bootEnabled : DEFAULT_CONFIG.bootEnabled;

    // 从旧版 Ctrl+Alt+A 自动迁移至新版默认 Ctrl+Shift+A
    if (!incoming.shortcutVersion && cfg.shortcut === "Ctrl+Alt+A") {
        cfg.shortcut = DEFAULT_CONFIG.shortcut;
    }
    cfg.shortcutVersion = 2;
    cfg.shortcut = typeof cfg.shortcut === "string" && cfg.shortcut.trim() ? cfg.shortcut.trim() : DEFAULT_CONFIG.shortcut;

    if (!["auto", "day", "night", "off"].includes(cfg.backgroundMode)) {
        cfg.backgroundMode = DEFAULT_CONFIG.backgroundMode;
    }
    const bgOpacityNum = Number(cfg.backgroundOpacity);
    cfg.backgroundOpacity = Number.isFinite(bgOpacityNum)
        ? Math.max(0.05, Math.min(1.0, Math.round(bgOpacityNum * 100) / 100))
        : DEFAULT_CONFIG.backgroundOpacity;

    const uiOpacityNum = Number(cfg.uiPanelOpacity);
    cfg.uiPanelOpacity = Number.isFinite(uiOpacityNum)
        ? Math.max(0.0, Math.min(1.0, Math.round(uiOpacityNum * 100) / 100))
        : DEFAULT_CONFIG.uiPanelOpacity;

    return cfg;
}

/**
 * 读取本地持久化配置
 */
function loadConfig() {
    try {
        const filePath = getConfigFilePath();
        if (fs.existsSync(filePath)) {
            const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
            return normalizeConfig(parsed);
        }
    }
    catch (_) {
        // Ignore corrupt config and use defaults
    }
    return { ...DEFAULT_CONFIG };
}

/**
 * 保存配置到本地文件并广播到所有已打开窗口
 * @param {object} partial
 */
function updateAndBroadcastConfig(partial) {
    const nextConfig = normalizeConfig({ ...loadConfig(), ...partial });
    try {
        const filePath = getConfigFilePath();
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(filePath, JSON.stringify(nextConfig, null, 2), "utf-8");
    }
    catch (err) {
        console.warn("[ShittimOverlay] Failed to save config:", err);
    }

    for (const ctrl of activeWindowControllers) {
        try {
            ctrl.applyConfig(nextConfig);
        }
        catch (_) {
            // Ignore destroyed windows
        }
    }
    return nextConfig;
}

/**
 * 读取图片文件并转为 Data URL（优先本地热加载，失败则使用 Base64 内联保底）
 * @param {string} localPath
 * @param {string} fallbackBase64
 * @param {string} mimeType
 */
function resolveImageDataUrl(localPath, fallbackBase64, mimeType = "image/jpeg") {
    try {
        if (localPath && !localPath.startsWith("__SHITTIM_") && fs.existsSync(localPath)) {
            const b64 = fs.readFileSync(localPath).toString("base64");
            return `data:${mimeType};base64,${b64}`;
        }
    }
    catch (_) {
        // Fallback to embedded base64
    }
    if (fallbackBase64 && !fallbackBase64.startsWith("__SHITTIM_")) {
        return `data:${mimeType};base64,${fallbackBase64}`;
    }
    return "";
}

/**
 * 获取白天与黑夜背景图 Data URL
 */
function getBackgroundDataUrls() {
    if (!cachedBgDataUrls) {
        cachedBgDataUrls = {
            day: resolveImageDataUrl(BG_DAY_PATH, BG_DAY_BASE64, "image/jpeg"),
            night: resolveImageDataUrl(BG_NIGHT_PATH, BG_NIGHT_BASE64, "image/jpeg"),
        };
    }
    return cachedBgDataUrls;
}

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

    return `<!DOCTYPE html><html><body style="margin:0;background:${backgroundColor};color:${foregroundColor};display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;">SHITTIM CHEST OS INITIALIZING...</body></html>`;
}

/**
 * 在主窗口上安装统一的 titleBarOverlay 托管器，兼顾启动动画伪装与主界面透明底色保持。
 *
 * @param {import('electron').BrowserWindow} win
 * @param {string} initialFg
 * @param {string} initialBg
 */
function ensureTitleBarHost(win, initialFg, initialBg) {
    if (win.__shittimTitleBarHost) {
        return win.__shittimTitleBarHost;
    }
    if (process.platform !== "win32" || typeof win.setTitleBarOverlay !== "function") {
        win.__shittimTitleBarHost = null;
        return null;
    }

    const originalSetTitleBarOverlay = win.setTitleBarOverlay.bind(win);
    const host = {
        originalSetTitleBarOverlay,
        savedHostOptions: {
            color: initialBg,
            symbolColor: initialFg,
            height: 30,
        },
        bootCamouflageActive: false,
    };

    win.setTitleBarOverlay = (options) => {
        if (options && typeof options === "object") {
            host.savedHostOptions = {
                color: options.color || host.savedHostOptions.color,
                symbolColor: options.symbolColor || host.savedHostOptions.symbolColor,
                height: options.height || 30,
            };
        }
        if (!host.bootCamouflageActive && !win.isDestroyed()) {
            syncTitleBarOverlayForConfig(win, loadConfig());
        }
    };

    win.__shittimTitleBarHost = host;
    return host;
}

/**
 * 根据当前配置同步主界面右上角窗口控制按钮（titleBarOverlay）：
 * - 当背景开启或 UI 组件透明度 < 100% 时，保持按钮底色全透明 (#00000000)，图标色跟随宿主主题；
 * - 当背景关闭且 UI 透明度为 100% 时，还原宿主原版底色。
 *
 * @param {import('electron').BrowserWindow} win
 * @param {object} cfg
 */
function syncTitleBarOverlayForConfig(win, cfg) {
    const host = win && win.__shittimTitleBarHost;
    if (!host || host.bootCamouflageActive || win.isDestroyed()) {
        return;
    }
    const needTransparent = cfg.backgroundMode !== "off" || (typeof cfg.uiPanelOpacity === "number" && cfg.uiPanelOpacity < 0.999);
    try {
        if (needTransparent) {
            host.originalSetTitleBarOverlay({
                color: "#00000000",
                symbolColor: host.savedHostOptions.symbolColor,
                height: host.savedHostOptions.height || 30,
            });
        }
        else {
            host.originalSetTitleBarOverlay(host.savedHostOptions);
        }
    }
    catch (_) {
        // Ignore if unsupported
    }
}

/**
 * 创建 Windows 原生右上角窗口控制按钮（titleBarOverlay）Alpha 透明与同色隐形守卫。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @param {string} initialFg 初始前景色
 * @param {string} initialBg 初始背景色
 */
function createTitleBarOverlayCamouflage(win, initialFg, initialBg) {
    const host = ensureTitleBarHost(win, initialFg, initialBg);
    if (!host) {
        return {
            transitionTo() {},
            restore() {},
        };
    }

    host.bootCamouflageActive = true;
    let isCamouflaged = true;
    let interpTimer = null;

    const applyTransparentOverlay = (symbolHex) => {
        if (!isCamouflaged || win.isDestroyed()) {
            return;
        }
        try {
            host.originalSetTitleBarOverlay({
                color: "#00000000",
                symbolColor: symbolHex,
                height: 30,
            });
        }
        catch (_) {
            try {
                host.originalSetTitleBarOverlay({
                    color: symbolHex,
                    symbolColor: symbolHex,
                    height: 30,
                });
            }
            catch (__) {
                // Ignore
            }
        }
    };

    const parseHexRgb = (hexStr) => {
        const clean = String(hexStr || "#000000").replace("#", "");
        return [
            parseInt(clean.substring(0, 2), 16) || 0,
            parseInt(clean.substring(2, 4), 16) || 0,
            parseInt(clean.substring(4, 6), 16) || 0,
        ];
    };

    const rgbToHex = (r, g, b) => {
        const pad = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
        return `#${pad(r)}${pad(g)}${pad(b)}`;
    };

    applyTransparentOverlay("#000000");

    return {
        transitionTo(startHex, targetHex, durationMs) {
            if (!isCamouflaged || win.isDestroyed()) {
                return;
            }
            if (interpTimer) {
                clearInterval(interpTimer);
                interpTimer = null;
            }
            if (durationMs <= 0) {
                applyTransparentOverlay(targetHex);
                return;
            }
            const [r1, g1, b1] = parseHexRgb(startHex);
            const [r2, g2, b2] = parseHexRgb(targetHex);
            const startTime = Date.now();
            interpTimer = setInterval(() => {
                if (!isCamouflaged || win.isDestroyed()) {
                    clearInterval(interpTimer);
                    interpTimer = null;
                    return;
                }
                const rawT = Math.min(1, (Date.now() - startTime) / durationMs);
                const easedT = 1 - Math.pow(1 - rawT, 3);
                const curHex = rgbToHex(
                    r1 + (r2 - r1) * easedT,
                    g1 + (g2 - g1) * easedT,
                    b1 + (b2 - b1) * easedT
                );
                applyTransparentOverlay(curHex);
                if (rawT >= 1) {
                    clearInterval(interpTimer);
                    interpTimer = null;
                }
            }, 32);
        },

        restore() {
            if (!isCamouflaged) {
                return;
            }
            isCamouflaged = false;
            host.bootCamouflageActive = false;
            if (interpTimer) {
                clearInterval(interpTimer);
                interpTimer = null;
            }
            syncTitleBarOverlayForConfig(win, loadConfig());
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
 * 播放一次什亭之匣全屏启动动画遮罩层（WebContentsView）
 *
 * @param {import('electron').BrowserWindow} win
 * @param {string} foregroundColor
 * @param {string} backgroundColor
 */
function playBootOverlay(win, foregroundColor, backgroundColor) {
    if (win.isDestroyed()) {
        return;
    }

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
            if (!view.webContents.isDestroyed()) {
                view.webContents.close();
            }
        }
        catch (_) {
            // Ignore if window was closed rapidly
        }
    };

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

    view.webContents.on("page-title-updated", (_event, title) => {
        if (title === "SHITTIM_BG_LIGHT") {
            titleBarCamouflage.transitionTo("#000000", "#c7e5f9", 800);
        }
        else if (title === "SHITTIM_BG_BLACK") {
            titleBarCamouflage.transitionTo("#c7e5f9", "#000000", 500);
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

    void waitForMainAppRootRendered(win).then(() => {
        mainUiRendered = true;
        checkReadyToProceedBlackout();
    });

    const safetyTimer = setTimeout(() => {
        triggerImmediateFadeOut();
    }, 60000);
}

/**
 * 向主窗口注入阿罗娜房间动态背景控制器，支持：
 * - auto（跟随 Antigravity 页面亮度，兼容 Ctrl+Shift+P 的 Toggle Between Light/Dark Themes）
 * - day（强制使用 BG_AronaRoom）
 * - night（强制使用 BG_AronaRoom_Night）
 * - off（关闭背景）
 *
 * @param {import('electron').BrowserWindow} win
 */
function setupBackgroundController(win) {
    const bgUrls = getBackgroundDataUrls();

    const syncBackgroundToRenderer = (cfg) => {
        if (win.isDestroyed() || win.webContents.isDestroyed()) {
            return;
        }
        const payload = JSON.stringify({
            mode: cfg.backgroundMode,
            opacity: cfg.backgroundOpacity,
            uiOpacity: cfg.uiPanelOpacity,
            dayUrl: bgUrls.day,
            nightUrl: bgUrls.night,
        });

        const script = `
          (() => {
            const cfg = ${payload};
            window.__shittimBgConfig = cfg;

            const ensureLayer = () => {
              let layer = document.getElementById("shittim-arona-bg-layer");
              if (!layer && document.body) {
                layer = document.createElement("div");
                layer.id = "shittim-arona-bg-layer";
                layer.style.cssText = [
                  "position: fixed",
                  "inset: 0",
                  "width: 100vw",
                  "height: 100vh",
                  "pointer-events: none",
                  "z-index: 0",
                  "background-size: cover",
                  "background-position: center center",
                  "background-repeat: no-repeat",
                  "transition: opacity 0.28s ease, background-image 0.45s ease",
                  "opacity: 0"
                ].join(";");
                document.body.prepend(layer);
              }
              return layer;
            };

            const colorCanvas = document.createElement("canvas");
            colorCanvas.width = 1;
            colorCanvas.height = 1;
            const colorCtx = colorCanvas.getContext("2d", { willReadFrequently: true });
            const colorCache = new Map();

            const parseRgba = (colorStr) => {
              if (!colorStr || colorStr === "transparent" || colorStr === "none") return null;
              if (colorCache.has(colorStr)) return colorCache.get(colorStr);
              let res = null;
              const match = colorStr.match(/rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)(?:[,/\\s]+([\\d.]+%?))?\\s*\\)/i);
              if (match) {
                let a = 1;
                if (match[4] !== undefined) {
                  a = match[4].endsWith("%") ? parseFloat(match[4]) / 100 : parseFloat(match[4]);
                }
                if (a > 0.02) {
                  res = { r: parseInt(match[1], 10), g: parseInt(match[2], 10), b: parseInt(match[3], 10), a };
                }
              } else if (colorCtx) {
                colorCtx.clearRect(0, 0, 1, 1);
                colorCtx.fillStyle = "rgba(0,0,0,0)";
                colorCtx.fillStyle = colorStr;
                colorCtx.fillRect(0, 0, 1, 1);
                const d = colorCtx.getImageData(0, 0, 1, 1).data;
                if (d[3] > 5) {
                  res = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
                }
              }
              if (colorCache.size > 500) colorCache.clear();
              colorCache.set(colorStr, res);
              return res;
            };

            const clearPreviousOverrides = () => {
              document.querySelectorAll("[data-shittim-bg-cleared='1']").forEach((el) => {
                el.style.removeProperty("background-color");
                el.style.removeProperty("background-image");
                el.style.removeProperty("box-shadow");
                el.removeAttribute("data-shittim-bg-cleared");
              });
              document.querySelectorAll("[data-shittim-ui-target='1']").forEach((el) => {
                el.style.removeProperty("background-color");
                el.removeAttribute("data-shittim-ui-target");
              });
            };

            const ensureStickyClearStyle = (enabled) => {
              let styleEl = document.getElementById("shittim-anti-sticky-style");
              if (!enabled) {
                if (styleEl) styleEl.remove();
                return;
              }
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-anti-sticky-style";
                styleEl.textContent = [
                  "[data-shittim-bg-cleared='1'],",
                  "[data-shittim-bg-cleared='1']::before,",
                  "[data-shittim-bg-cleared='1']::after {",
                  "  background-color: transparent !important;",
                  "  background-image: none !important;",
                  "  box-shadow: none !important;",
                  "}"
                ].join(" ");
                document.head.appendChild(styleEl);
              }
            };

            const detectIsDarkTheme = () => {
              const candidates = [
                document.getElementById("root")?.firstElementChild,
                document.getElementById("root"),
                document.body?.firstElementChild,
                document.body,
                document.documentElement
              ];
              for (const el of candidates) {
                if (!el || el.id === "shittim-arona-bg-layer") continue;
                const rgba = parseRgba(getComputedStyle(el).backgroundColor);
                if (rgba) {
                  const lum = (0.299 * rgba.r + 0.587 * rgba.g + 0.114 * rgba.b) / 255;
                  return lum < 0.5;
                }
              }
              const attrTheme = (
                document.documentElement.getAttribute("data-theme") ||
                document.documentElement.getAttribute("data-color-mode") ||
                document.documentElement.className ||
                document.body?.className ||
                ""
              ).toLowerCase();
              if (attrTheme.includes("light")) return false;
              if (attrTheme.includes("dark")) return true;
              return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
            };

            const collectUiTargets = () => {
              const vw = window.innerWidth || 1;
              const vh = window.innerHeight || 1;
              const targets = new Set();
              const sidebarItems = new Set();
              const fullWrappers = new Set();
              const stickyWrappers = new Set();

              const root = document.getElementById("root") || (document.body ? document.body.children[1] : null);
              if (root && root.id !== "shittim-arona-bg-layer") {
                if (getComputedStyle(root).position === "static") {
                  root.style.position = "relative";
                }
                root.style.zIndex = "1";
                fullWrappers.add(root);
              }

              const isSkippedTag = (el) => {
                const tag = el.tagName;
                return (
                  tag === "HTML" || tag === "BODY" || tag === "SCRIPT" || tag === "STYLE" ||
                  tag === "SVG" || tag === "PATH" || tag === "IMG" || tag === "BUTTON" ||
                  tag === "INPUT" || tag === "SELECT" || tag === "A"
                );
              };

              const addPanelAndInnerLayers = (panelEl, panelRect, isLeftSidebar) => {
                targets.add(panelEl);
                panelEl.querySelectorAll("div, aside, nav, section, header, footer, ul").forEach((child) => {
                  if (isSkippedTag(child)) return;
                  const cRect = child.getBoundingClientRect();
                  if (cRect.width < panelRect.width * 0.55 && cRect.height < panelRect.height * 0.4) return;
                  if (parseRgba(getComputedStyle(child).backgroundColor)) {
                    targets.add(child);
                  }
                });

                if (isLeftSidebar) {
                  panelEl.querySelectorAll("button, a, [role='button'], div").forEach((item) => {
                    const iRect = item.getBoundingClientRect();
                    if (iRect.width < panelRect.width * 0.48 || iRect.height < 22 || iRect.height > 64) return;
                    if (parseRgba(getComputedStyle(item).backgroundColor)) {
                      sidebarItems.add(item);
                    }
                  });
                }
              };

              // 1. 定位对话输入框外层卡片容器及其内部背景层
              document.querySelectorAll("textarea, [contenteditable='true']").forEach((inputEl) => {
                if (parseRgba(getComputedStyle(inputEl).backgroundColor)) {
                  targets.add(inputEl);
                }
                const chain = [];
                let p = inputEl.parentElement;
                for (let depth = 0; p && depth < 7 && p !== document.body; depth += 1, p = p.parentElement) {
                  const rect = p.getBoundingClientRect();
                  if (rect.width < 180 || rect.height < 36 || rect.height > 420) continue;
                  const cs = getComputedStyle(p);
                  const rgba = parseRgba(cs.backgroundColor);
                  if (rgba) {
                    chain.push(p);
                  }
                  const br = parseFloat(cs.borderTopLeftRadius) || 0;
                  if (rgba && (br >= 6 || p.tagName === "FORM")) {
                    chain.forEach((node) => targets.add(node));
                    break;
                  }
                }
              });

              // 2. 扫描布局容器：全屏底色透出 + 左侧边栏 + 右侧 Overview + 中间对话气泡及外层黑边
              const allEls = document.body
                ? document.body.querySelectorAll("div, aside, section, nav, main, header, footer, article, ul, form")
                : [];
              allEls.forEach((el) => {
                if (isSkippedTag(el) || el.tagName === "TEXTAREA" || el.id === "shittim-arona-bg-layer") return;
                const rect = el.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;

                const cs = getComputedStyle(el);
                const rgba = parseRgba(cs.backgroundColor);
                const hasGradient = Boolean(cs.backgroundImage && cs.backgroundImage.includes("gradient"));
                const isStickyBar = cs.position === "sticky" && rect.height <= 220 && rect.width >= 180;

                // 独立的渐变遮罩条 / sticky 遮罩条（即使 background-color 为透明也清理）
                if ((hasGradient || isStickyBar) && rect.left >= 100 && rect.width >= 180 && rect.height <= 220) {
                  stickyWrappers.add(el);
                }

                if (!rgba) return;

                // 全屏/准全屏底色包装层：透出底层阿罗娜房间背景
                if (rect.width >= vw * 0.85 && rect.height >= vh * 0.85) {
                  fullWrappers.add(el);
                  return;
                }

                // 顶部标题栏 / 菜单栏（Antigravity / File / View / Window）
                if (
                  rect.top <= 10 &&
                  rect.height >= 24 &&
                  rect.height <= 56 &&
                  rect.width >= vw * 0.55
                ) {
                  targets.add(el);
                  return;
                }

                // 左侧边栏 / 历史窗口
                if (
                  rect.left <= 32 &&
                  rect.width >= 150 &&
                  rect.width <= 480 &&
                  rect.height >= vh * 0.45
                ) {
                  addPanelAndInnerLayers(el, rect, true);
                  return;
                }

                // 右侧 Overview 组件
                if (
                  rect.right >= vw - 32 &&
                  rect.width >= 180 &&
                  rect.width <= 640 &&
                  rect.height >= vh * 0.35
                ) {
                  addPanelAndInnerLayers(el, rect, false);
                  return;
                }

                // 中间对话记录气泡（兼容侧边栏/Overview收起时的宽度变化）
                const br = parseFloat(cs.borderTopLeftRadius) || 0;
                if (
                  br >= 6 &&
                  rect.width >= 100 &&
                  rect.width <= vw * 0.88 &&
                  rect.height >= 26 &&
                  rect.height <= vh * 0.85
                ) {
                  targets.add(el);

                  // 向上清理紧邻的 sticky/row 矩形黑边父容器及其兄弟遮罩节点
                  let wp = el.parentElement;
                  for (let d = 0; wp && d < 5 && wp !== document.body && wp.id !== "root"; d += 1, wp = wp.parentElement) {
                    const wpRect = wp.getBoundingClientRect();
                    if (wpRect.height <= rect.height + 120 && wpRect.width <= vw * 0.92) {
                      const wpCs = getComputedStyle(wp);
                      if (
                        parseRgba(wpCs.backgroundColor) ||
                        (wpCs.backgroundImage && wpCs.backgroundImage !== "none") ||
                        (wpCs.boxShadow && wpCs.boxShadow !== "none")
                      ) {
                        stickyWrappers.add(wp);
                      }
                      Array.from(wp.children).forEach((sib) => {
                        if (sib === el || sib.contains(el) || isSkippedTag(sib)) return;
                        const sRect = sib.getBoundingClientRect();
                        if (sRect.height <= 120 && sRect.width >= 120) {
                          const sCs = getComputedStyle(sib);
                          if (parseRgba(sCs.backgroundColor) || (sCs.backgroundImage && sCs.backgroundImage.includes("gradient"))) {
                            stickyWrappers.add(sib);
                          }
                        }
                      });
                    }
                  }
                }
              });

              return { targets, sidebarItems, fullWrappers, stickyWrappers };
            };

            const applyLayer = () => {
              const cur = window.__shittimBgConfig;
              const layer = ensureLayer();
              if (!layer || !cur) return;

              // 先临时清除旧的覆写，确保能读取当前真实主题颜色
              clearPreviousOverrides();

              const isBgEnabled = cur.mode !== "off";
              ensureStickyClearStyle(isBgEnabled);

              let useNight = false;
              if (cur.mode === "night") {
                useNight = true;
              } else if (cur.mode === "day") {
                useNight = false;
              } else {
                useNight = detectIsDarkTheme();
              }

              const targetUrl = useNight ? cur.nightUrl : cur.dayUrl;
              if (!isBgEnabled || !targetUrl) {
                layer.style.opacity = "0";
              } else {
                const nextBgImage = 'url("' + targetUrl + '")';
                if (layer.style.backgroundImage !== nextBgImage) {
                  layer.style.backgroundImage = nextBgImage;
                }
                layer.style.opacity = String(cur.opacity);
              }

              const uiAlpha = typeof cur.uiOpacity === "number" ? cur.uiOpacity : 0.78;
              const needUiAlpha = uiAlpha < 0.999;
              if (!isBgEnabled && !needUiAlpha) {
                return;
              }

              const { targets, sidebarItems, fullWrappers, stickyWrappers } = collectUiTargets();

              if (isBgEnabled) {
                fullWrappers.forEach((el) => {
                  el.setAttribute("data-shittim-bg-cleared", "1");
                  el.style.setProperty("background-color", "transparent", "important");
                });
                stickyWrappers.forEach((el) => {
                  if (targets.has(el)) return;
                  el.setAttribute("data-shittim-bg-cleared", "1");
                  el.style.setProperty("background-color", "transparent", "important");
                  el.style.setProperty("background-image", "none", "important");
                  el.style.setProperty("box-shadow", "none", "important");
                });
              }

              if (needUiAlpha) {
                targets.forEach((el) => {
                  const rgba = parseRgba(getComputedStyle(el).backgroundColor);
                  if (!rgba) return;
                  const finalAlpha = Math.max(0, Math.min(1, rgba.a * uiAlpha));
                  el.setAttribute("data-shittim-ui-target", "1");
                  el.style.setProperty(
                    "background-color",
                    "rgba(" + rgba.r + ", " + rgba.g + ", " + rgba.b + ", " + finalAlpha.toFixed(3) + ")",
                    "important"
                  );
                });

                const sideItemAlpha = Math.max(0.18, uiAlpha * 0.75);
                sidebarItems.forEach((el) => {
                  if (targets.has(el)) return;
                  const rgba = parseRgba(getComputedStyle(el).backgroundColor);
                  if (!rgba) return;
                  const finalAlpha = Math.max(0.18, Math.min(1, rgba.a * sideItemAlpha));
                  el.setAttribute("data-shittim-ui-target", "1");
                  el.style.setProperty(
                    "background-color",
                    "rgba(" + rgba.r + ", " + rgba.g + ", " + rgba.b + ", " + finalAlpha.toFixed(3) + ")",
                    "important"
                  );
                });
              }
            };

            if (!window.__shittimBgObserverInstalled) {
              window.__shittimBgObserverInstalled = true;
              let rafPending = false;
              const scheduleApply = () => {
                if (rafPending) return;
                rafPending = true;
                requestAnimationFrame(() => {
                  rafPending = false;
                  applyLayer();
                });
              };

              const obs = new MutationObserver(scheduleApply);
              obs.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ["class", "style", "data-theme", "data-color-mode"]
              });
              if (document.body) {
                obs.observe(document.body, {
                  attributes: true,
                  attributeFilter: ["class", "style", "data-theme", "data-color-mode"]
                });
              }

              if (window.matchMedia) {
                const mq = window.matchMedia("(prefers-color-scheme: dark)");
                if (typeof mq.addEventListener === "function") {
                  mq.addEventListener("change", scheduleApply);
                }
              }

              // 兜底监听：当用户通过 Ctrl+Shift+P 切换主题或切换会话时及时同步
              window.addEventListener("keyup", () => setTimeout(scheduleApply, 120), true);
              window.addEventListener("click", () => setTimeout(scheduleApply, 120), true);
              setInterval(applyLayer, 1500);
            }

            applyLayer();
          })();
        `;

        void win.webContents.executeJavaScript(script).catch(() => {});
    };

    const onDidFinishLoad = () => {
        syncBackgroundToRenderer(loadConfig());
    };
    win.webContents.on("did-finish-load", onDidFinishLoad);

    if (!win.webContents.isLoading()) {
        syncBackgroundToRenderer(loadConfig());
    }

    return {
        applyConfig(nextCfg) {
            syncBackgroundToRenderer(nextCfg);
        },
        dispose() {
            try {
                if (!win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
                    win.webContents.off("did-finish-load", onDidFinishLoad);
                }
            }
            catch (_) {
                // Ignore already-destroyed webContents on window close
            }
        },
    };
}

/**
 * 构建什亭之匣设置面板（WebContentsView）HTML
 * @param {object} cfg
 */
function buildSettingsPanelHtml(cfg) {
    const safeCfg = JSON.stringify(cfg);
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>SHITTIM_SETTINGS</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: rgba(8, 12, 20, 0.42);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      color: #f3f7ff;
      user-select: none;
    }
    .panel {
      width: 440px;
      max-width: calc(100vw - 32px);
      background: linear-gradient(145deg, rgba(22, 29, 43, 0.96), rgba(14, 19, 30, 0.97));
      border: 1px solid rgba(143, 211, 244, 0.35);
      border-radius: 14px;
      box-shadow: 0 22px 54px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(246, 215, 239, 0.12) inset;
      padding: 20px 22px 18px;
      animation: popIn 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    @keyframes popIn {
      from { opacity: 0; transform: translateY(-8px) scale(0.97); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 14px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      margin-bottom: 16px;
    }
    .title-wrap { display: flex; flex-direction: column; gap: 3px; }
    .title {
      font-size: 15px;
      font-weight: 600;
      letter-spacing: 0.4px;
      background: linear-gradient(90deg, #bfe7fb, #f6d7ef);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .subtitle { font-size: 11px; color: #8ea0ba; }
    .close-btn {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.1);
      color: #b7c5db;
      width: 28px;
      height: 28px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.15s ease;
    }
    .close-btn:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
    .section { margin-bottom: 16px; }
    .section:last-of-type { margin-bottom: 10px; }
    .section-label {
      font-size: 11px;
      font-weight: 600;
      color: #8ea0ba;
      letter-spacing: 0.6px;
      margin-bottom: 8px;
      text-transform: uppercase;
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.07);
      border-radius: 10px;
      padding: 10px 12px;
      margin-bottom: 8px;
    }
    .row-info { display: flex; flex-direction: column; gap: 2px; }
    .row-title { font-size: 13px; font-weight: 500; color: #eef4ff; }
    .row-desc { font-size: 11px; color: #8698b3; }
    .btn {
      border: 1px solid rgba(191, 231, 251, 0.35);
      background: rgba(191, 231, 251, 0.14);
      color: #dff3ff;
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.15s ease;
    }
    .btn:hover { background: rgba(191, 231, 251, 0.26); }
    .btn.is-off {
      border-color: rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: #9baabf;
    }
    .seg-group {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 10px;
    }
    .seg-btn {
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.04);
      color: #b7c5db;
      padding: 8px 6px;
      border-radius: 8px;
      font-size: 12px;
      cursor: pointer;
      transition: all 0.15s ease;
      text-align: center;
    }
    .seg-btn:hover { background: rgba(255, 255, 255, 0.09); color: #fff; }
    .seg-btn.active {
      border-color: #9cd6f7;
      background: linear-gradient(135deg, rgba(191, 231, 251, 0.22), rgba(246, 215, 239, 0.18));
      color: #ffffff;
      font-weight: 600;
    }
    .slider-wrap {
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.07);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .slider-head {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      margin-bottom: 8px;
      color: #dbe6f7;
    }
    input[type="range"] {
      width: 100%;
      accent-color: #9cd6f7;
      cursor: pointer;
    }
    .footer {
      text-align: right;
      font-size: 11px;
      color: #7789a5;
      padding-top: 6px;
    }
  </style>
</head>
<body>
  <div class="panel" id="panelCard">
    <div class="header">
      <div class="title-wrap">
        <div class="title">SHITTIM CHEST OS // 控制面板</div>
        <div class="subtitle">快捷键：<span id="shortcutLabel"></span></div>
      </div>
      <button class="close-btn" id="closeBtn" title="关闭 (Esc)">✕</button>
    </div>

    <div class="section">
      <div class="section-label">启动动画</div>
      <div class="row">
        <div class="row-info">
          <div class="row-title">重播启动动画</div>
          <div class="row-desc">立即在当前窗口播放一次什亭之匣启动画面</div>
        </div>
        <button class="btn" id="replayBtn">立即重播</button>
      </div>
      <div class="row">
        <div class="row-info">
          <div class="row-title">自动播放启动动画</div>
          <div class="row-desc">启动或新建窗口时自动显示启动动画</div>
        </div>
        <button class="btn" id="toggleBootBtn"></button>
      </div>
    </div>

    <div class="section">
      <div class="section-label">阿罗娜房间背景</div>
      <div class="seg-group" id="modeGroup">
        <button class="seg-btn" data-mode="auto">跟随主题</button>
        <button class="seg-btn" data-mode="day">指定白天</button>
        <button class="seg-btn" data-mode="night">指定黑夜</button>
        <button class="seg-btn" data-mode="off">关闭背景</button>
      </div>
      <div class="slider-wrap" style="margin-bottom: 8px;">
        <div class="slider-head">
          <span>阿罗娜背景透明度（实时预览）</span>
          <span id="opacityValue">25%</span>
        </div>
        <input type="range" id="opacityRange" min="5" max="100" step="1" />
      </div>
      <div class="slider-wrap">
        <div class="slider-head">
          <span>UI 组件背景透明度（侧边栏 / Overview / 输入框 / 气泡）</span>
          <span id="uiOpacityValue">78%</span>
        </div>
        <input type="range" id="uiOpacityRange" min="0" max="100" step="1" />
      </div>
    </div>

    <div class="footer">按 Esc 或点击空白区域关闭</div>
  </div>

  <script>
    const state = ${safeCfg};

    const sendCmd = (cmd, payload = {}) => {
      console.log("__SHITTIM_CMD__:" + JSON.stringify({ cmd, ...payload }));
    };

    const renderState = () => {
      document.getElementById("shortcutLabel").textContent = state.shortcut || "Ctrl+Shift+A";

      const toggleBtn = document.getElementById("toggleBootBtn");
      toggleBtn.textContent = state.bootEnabled ? "已启用" : "已禁用";
      toggleBtn.classList.toggle("is-off", !state.bootEnabled);

      document.querySelectorAll("#modeGroup .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.mode === state.backgroundMode);
      });

      const pct = Math.round((state.backgroundOpacity ?? 0.25) * 100);
      document.getElementById("opacityRange").value = String(pct);
      document.getElementById("opacityValue").textContent = pct + "%";

      const uiPct = Math.round((state.uiPanelOpacity ?? 0.78) * 100);
      document.getElementById("uiOpacityRange").value = String(uiPct);
      document.getElementById("uiOpacityValue").textContent = uiPct + "%";
    };

    document.getElementById("closeBtn").addEventListener("click", () => sendCmd("close"));
    document.getElementById("replayBtn").addEventListener("click", () => sendCmd("replayBoot"));
    document.getElementById("toggleBootBtn").addEventListener("click", () => {
      state.bootEnabled = !state.bootEnabled;
      renderState();
      sendCmd("updateConfig", { bootEnabled: state.bootEnabled });
    });

    document.querySelectorAll("#modeGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.backgroundMode = btn.dataset.mode;
        renderState();
        sendCmd("updateConfig", { backgroundMode: state.backgroundMode });
      });
    });

    const opacityRange = document.getElementById("opacityRange");
    opacityRange.addEventListener("input", () => {
      const pct = Number(opacityRange.value);
      state.backgroundOpacity = Math.round(pct) / 100;
      document.getElementById("opacityValue").textContent = pct + "%";
      sendCmd("updateConfig", { backgroundOpacity: state.backgroundOpacity });
    });

    const uiOpacityRange = document.getElementById("uiOpacityRange");
    uiOpacityRange.addEventListener("input", () => {
      const pct = Number(uiOpacityRange.value);
      state.uiPanelOpacity = Math.round(pct) / 100;
      document.getElementById("uiOpacityValue").textContent = pct + "%";
      sendCmd("updateConfig", { uiPanelOpacity: state.uiPanelOpacity });
    });

    document.body.addEventListener("click", (e) => {
      if (e.target === document.body) {
        sendCmd("close");
      }
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        sendCmd("close");
      }
    });

    renderState();
  </script>
</body>
</html>`;
}

/**
 * 判断 Electron before-input-event 的按键是否匹配配置快捷键（如 "Ctrl+Shift+A"）
 * @param {Electron.Input} input
 * @param {string} shortcutStr
 */
function matchesShortcut(input, shortcutStr) {
    if (!input || input.type !== "keyDown") {
        return false;
    }
    const parts = String(shortcutStr || "Ctrl+Shift+A")
        .split("+")
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean);
    if (parts.length === 0) {
        return false;
    }
    const keyPart = parts[parts.length - 1];
    const needCtrl = parts.includes("ctrl") || parts.includes("control") || parts.includes("cmdorctrl");
    const needAlt = parts.includes("alt") || parts.includes("option");
    const needShift = parts.includes("shift");

    const hasCtrl = process.platform === "darwin" ? Boolean(input.meta || input.control) : Boolean(input.control);
    if (hasCtrl !== needCtrl || Boolean(input.alt) !== needAlt || Boolean(input.shift) !== needShift) {
        return false;
    }
    return String(input.key || "").toLowerCase() === keyPart;
}

/**
 * 为主窗口注册快捷键（默认 Ctrl+Shift+A）与什亭之匣设置面板
 *
 * @param {import('electron').BrowserWindow} win
 * @param {string} foregroundColor
 * @param {string} backgroundColor
 */
function setupSettingsPanelController(win, foregroundColor, backgroundColor) {
    let panelView = null;
    let resizeHandler = null;

    const closePanel = () => {
        if (!panelView) {
            return;
        }
        const closingView = panelView;
        panelView = null;
        try {
            if (resizeHandler && !win.isDestroyed()) {
                win.off("resize", resizeHandler);
            }
            resizeHandler = null;
            if (!win.isDestroyed()) {
                win.contentView.removeChildView(closingView);
            }
            if (!closingView.webContents.isDestroyed()) {
                closingView.webContents.close();
            }
        }
        catch (_) {
            // Ignore
        }
    };

    const openPanel = () => {
        if (win.isDestroyed() || panelView) {
            return;
        }
        const cfg = loadConfig();
        const view = new electron_1.WebContentsView({
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true,
            },
        });
        panelView = view;

        if (typeof view.setBackgroundColor === "function") {
            try {
                view.setBackgroundColor("#00000000");
            }
            catch (_) {
                // Ignore
            }
        }

        const updateBounds = () => {
            if (win.isDestroyed() || panelView !== view) {
                return;
            }
            const [width, height] = win.getContentSize();
            view.setBounds({ x: 0, y: 0, width, height });
        };
        resizeHandler = updateBounds;
        updateBounds();
        win.on("resize", updateBounds);

        view.webContents.on("console-message", (eventOrLevel, _level, messageArg) => {
            const rawMsg = typeof eventOrLevel === "object" && eventOrLevel !== null
                ? eventOrLevel.message
                : messageArg;
            if (typeof rawMsg !== "string" || !rawMsg.startsWith("__SHITTIM_CMD__:")) {
                return;
            }
            try {
                const payload = JSON.parse(rawMsg.slice("__SHITTIM_CMD__:".length));
                if (payload.cmd === "close") {
                    closePanel();
                }
                else if (payload.cmd === "replayBoot") {
                    closePanel();
                    playBootOverlay(win, foregroundColor, backgroundColor);
                }
                else if (payload.cmd === "updateConfig") {
                    const { cmd: _cmd, ...rest } = payload;
                    updateAndBroadcastConfig(rest);
                }
            }
            catch (_) {
                // Ignore malformed payload
            }
        });

        const html = buildSettingsPanelHtml(cfg);
        void view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
        win.contentView.addChildView(view);
        view.webContents.focus();
    };

    const togglePanel = () => {
        if (panelView) {
            closePanel();
        }
        else {
            openPanel();
        }
    };

    const onBeforeInput = (event, input) => {
        const cfg = loadConfig();
        if (matchesShortcut(input, cfg.shortcut)) {
            event.preventDefault();
            togglePanel();
        }
    };

    win.webContents.on("before-input-event", onBeforeInput);

    return {
        dispose() {
            closePanel();
            if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
                win.webContents.off("before-input-event", onBeforeInput);
            }
        },
    };
}

/**
 * 入口函数：挂载什亭之匣（Shittim Chest）启动动画、动态主题背景与控制面板。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @param {string} foregroundColor 前景色
 * @param {string} backgroundColor 背景色
 */
function attachLoadingOverlay(win, foregroundColor, backgroundColor) {
    const cfg = loadConfig();
    ensureTitleBarHost(win, foregroundColor, backgroundColor);

    const bgController = setupBackgroundController(win);
    const panelController = setupSettingsPanelController(win, foregroundColor, backgroundColor);

    const windowEntry = {
        applyConfig(nextCfg) {
            bgController.applyConfig(nextCfg);
            syncTitleBarOverlayForConfig(win, nextCfg);
        },
    };
    activeWindowControllers.add(windowEntry);

    win.once("closed", () => {
        activeWindowControllers.delete(windowEntry);
        bgController.dispose();
        try {
            panelController.dispose();
        }
        catch (_) {
            // Ignore already-destroyed webContents
        }
    });

    if (cfg.bootEnabled) {
        playBootOverlay(win, foregroundColor, backgroundColor);
    }
    else {
        syncTitleBarOverlayForConfig(win, cfg);
    }
}
