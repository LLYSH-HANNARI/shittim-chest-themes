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
const AVATAR_ARONA_PATH = "__SHITTIM_AVATAR_ARONA_PATH__";
const AVATAR_ARONA_BASE64 = "__SHITTIM_AVATAR_ARONA_BASE64__";
const AVATAR_PLANA_PATH = "__SHITTIM_AVATAR_PLANA_PATH__";
const AVATAR_PLANA_BASE64 = "__SHITTIM_AVATAR_PLANA_BASE64__";
const SCHALE_MARK_PATH = "__SHITTIM_SCHALE_PATH__";
const SCHALE_MARK_BASE64 = "__SHITTIM_SCHALE_BASE64__";
const ARONA_HALO_PATH = "__SHITTIM_HALO_PATH__";
const ARONA_HALO_BASE64 = "__SHITTIM_HALO_BASE64__";

const DEFAULT_CONFIG = {
    bootEnabled: true,
    shortcut: "Ctrl+Shift+A",
    shortcutVersion: 2,
    backgroundMode: "auto", // "auto" | "day" | "night" | "off"
    backgroundOpacity: 0.42,
    uiPanelOpacity: 0.78,
    glassLevel: "standard", // "standard" | "lite"
    showGeminiAvatar: true,
};

/** 记录所有已挂载的窗口同步回调，修改设置后可实时广播至所有打开的窗口 */
const activeWindowControllers = new Set();

/** 缓存已解析的背景图 Data URL，避免重复读取大文件 */
let cachedBgDataUrls = null;

/** 缓存已解析的 Arona / Plana 头像 Data URL */
let cachedAvatarDataUrls = null;

/** 缓存已解析的夏莱徽标 / 光环 Data URL */
let cachedDecorDataUrls = null;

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

    cfg.glassLevel = ["standard", "lite"].includes(cfg.glassLevel) ? cfg.glassLevel : DEFAULT_CONFIG.glassLevel;
    cfg.showGeminiAvatar = typeof cfg.showGeminiAvatar === "boolean" ? cfg.showGeminiAvatar : DEFAULT_CONFIG.showGeminiAvatar;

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
 * 获取 Arona（白天）与 Plana（暗色）圆形头像 Data URL
 */
function getAvatarDataUrls() {
    if (!cachedAvatarDataUrls) {
        cachedAvatarDataUrls = {
            day: resolveImageDataUrl(AVATAR_ARONA_PATH, AVATAR_ARONA_BASE64, "image/png"),
            night: resolveImageDataUrl(AVATAR_PLANA_PATH, AVATAR_PLANA_BASE64, "image/png"),
        };
    }
    return cachedAvatarDataUrls;
}

/**
 * 获取夏莱徽标与光环剪影 Data URL
 */
function getDecorDataUrls() {
    if (!cachedDecorDataUrls) {
        cachedDecorDataUrls = {
            schale: resolveImageDataUrl(SCHALE_MARK_PATH, SCHALE_MARK_BASE64, "image/png"),
            halo: resolveImageDataUrl(ARONA_HALO_PATH, ARONA_HALO_BASE64, "image/png"),
        };
    }
    return cachedDecorDataUrls;
}

/**
 * 在主进程侧统一解析当前生效的日/夜模式（供标题栏图标色与设置面板使用）
 * @param {object} cfg
 */
function resolveEffectiveIsNight(cfg) {
    if (cfg && cfg.backgroundMode === "night") {
        return true;
    }
    if (cfg && cfg.backgroundMode === "day") {
        return false;
    }
    try {
        if (electron_1.nativeTheme && typeof electron_1.nativeTheme.shouldUseDarkColors === "boolean") {
            return electron_1.nativeTheme.shouldUseDarkColors;
        }
    }
    catch (_) {
        // Ignore
    }
    return true;
}

const shittimConvDbModelCache = new Map();
const shittimSnippetToFileCache = new Map();

function formatModelDisplayName(rawId) {
    if (!rawId) return "";
    const tokens = String(rawId).trim().split("-").filter(Boolean);
    if (tokens.length === 0) return "";
    if (tokens.length > 2 && /^(n|default)$/i.test(tokens[tokens.length - 1])) {
        tokens.pop();
    }
    const out = [];
    for (let i = 0; i < tokens.length; i += 1) {
        const t = tokens[i];
        if (/^\d+$/.test(t) && i + 1 < tokens.length && /^\d+$/.test(tokens[i + 1]) && tokens[0].toLowerCase() === "claude") {
            out.push(`${t}.${tokens[i + 1]}`);
            i += 1;
            continue;
        }
        if (/^\d+(?:\.\d+)?$/.test(t)) {
            out.push(t);
        } else if (/^gpt$/i.test(t)) {
            out.push("GPT");
        } else {
            out.push(t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());
        }
    }
    return out.join(" ");
}

function extractModelFromDbBuffer(buf) {
    if (!buf || buf.length < 10) return "";
    let lastModelId = "";
    for (let i = 0; i < buf.length - 6; i += 1) {
        if (buf[i] === 0xe2 && buf[i + 1] === 0x01) {
            const len = buf[i + 2];
            if (len >= 6 && len <= 64 && i + 3 + len + 1 < buf.length) {
                if (buf[i + 3 + len] === 0xf2 && buf[i + 4 + len] === 0x01) {
                    const candidate = buf.subarray(i + 3, i + 3 + len).toString("ascii");
                    if (/^(gemini|claude|gpt|o\d)[a-z0-9._-]+$/i.test(candidate)) {
                        lastModelId = candidate;
                        i += 3 + len;
                    }
                }
            }
        }
    }
    return lastModelId ? formatModelDisplayName(lastModelId) : "";
}

function readModelFromDbFile(dbPath) {
    try {
        const stat = fs.statSync(dbPath);
        const cached = shittimConvDbModelCache.get(dbPath);
        if (cached && cached.mtimeMs === stat.mtimeMs) {
            return cached.modelName;
        }
        const modelName = extractModelFromDbBuffer(fs.readFileSync(dbPath));
        shittimConvDbModelCache.set(dbPath, { mtimeMs: stat.mtimeMs, modelName });
        return modelName;
    } catch (_) {
        return "";
    }
}

function resolveConversationModel(query) {
    const dir = path.join(os.homedir(), ".gemini", "antigravity", "conversations");
    if (!fs.existsSync(dir)) {
        return { foundDb: false, modelName: "" };
    }
    const convId = query && typeof query.convId === "string" ? query.convId.trim() : "";
    if (convId) {
        const directDb = path.join(dir, `${convId}.db`);
        if (fs.existsSync(directDb)) {
            return { foundDb: true, modelName: readModelFromDbFile(directDb) };
        }
        const directPb = path.join(dir, `${convId}.pb`);
        if (fs.existsSync(directPb)) {
            return { foundDb: false, modelName: "" };
        }
    }
    const snippet = query && typeof query.snippet === "string" ? query.snippet.trim() : "";
    if (snippet.length >= 6) {
        const cachedFile = shittimSnippetToFileCache.get(snippet);
        if (cachedFile && fs.existsSync(cachedFile)) {
            return { foundDb: true, modelName: readModelFromDbFile(cachedFile) };
        }
        try {
            const needle = Buffer.from(snippet, "utf-8");
            const files = fs
                .readdirSync(dir)
                .filter((f) => f.endsWith(".db"))
                .map((f) => {
                    const full = path.join(dir, f);
                    return { full, mtimeMs: fs.statSync(full).mtimeMs };
                })
                .sort((a, b) => b.mtimeMs - a.mtimeMs);
            for (const item of files) {
                const buf = fs.readFileSync(item.full);
                if (buf.includes(needle)) {
                    shittimSnippetToFileCache.set(snippet, item.full);
                    if (shittimSnippetToFileCache.size > 200) shittimSnippetToFileCache.clear();
                    const modelName = extractModelFromDbBuffer(buf);
                    shittimConvDbModelCache.set(item.full, { mtimeMs: item.mtimeMs, modelName });
                    return { foundDb: true, modelName };
                }
            }
        } catch (_) {
            // Ignore scan errors
        }
    }
    return { foundDb: false, modelName: "" };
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
    const symbolColor = cfg.backgroundMode === "day"
        ? "#14263D"
        : cfg.backgroundMode === "night"
            ? "#E8F1FF"
            : host.savedHostOptions.symbolColor;
    try {
        if (needTransparent) {
            host.originalSetTitleBarOverlay({
                color: "#00000000",
                symbolColor,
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

    let mainUiRendered = false;
    let stage2Ready = false;
    let blackoutTriggered = false;
    let fadeOutStarted = false;
    let overlayRemoved = false;

    const updateBounds = () => {
        if (win.isDestroyed() || overlayRemoved) {
            return;
        }
        const [width, height] = win.getContentSize();
        view.setBounds({ x: 0, y: 0, width, height });
    };
    const scheduleUpdateBounds = () => {
        updateBounds();
        setImmediate(updateBounds);
        setTimeout(updateBounds, 80);
    };
    updateBounds();
    win.on("resize", scheduleUpdateBounds);
    win.on("maximize", scheduleUpdateBounds);
    win.on("unmaximize", scheduleUpdateBounds);
    win.on("enter-full-screen", scheduleUpdateBounds);
    win.on("leave-full-screen", scheduleUpdateBounds);

    const removeOverlayCleanly = () => {
        if (overlayRemoved) {
            return;
        }
        overlayRemoved = true;
        clearTimeout(safetyTimer);
        titleBarCamouflage.restore();
        try {
            if (!win.isDestroyed()) {
                win.off("resize", scheduleUpdateBounds);
                win.off("maximize", scheduleUpdateBounds);
                win.off("unmaximize", scheduleUpdateBounds);
                win.off("enter-full-screen", scheduleUpdateBounds);
                win.off("leave-full-screen", scheduleUpdateBounds);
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
    const decorUrls = getDecorDataUrls();

    const syncBackgroundToRenderer = (cfg) => {
        if (win.isDestroyed() || win.webContents.isDestroyed()) {
            return;
        }
        const avatarUrls = getAvatarDataUrls();
        const payload = JSON.stringify({
            mode: cfg.backgroundMode,
            opacity: cfg.backgroundOpacity,
            uiOpacity: cfg.uiPanelOpacity,
            glassLevel: cfg.glassLevel || "standard",
            dayUrl: bgUrls.day,
            nightUrl: bgUrls.night,
            schaleUrl: decorUrls.schale,
            haloUrl: decorUrls.halo,
            showAvatar: cfg.showGeminiAvatar !== false,
            aronaUrl: avatarUrls.day,
            planaUrl: avatarUrls.night,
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
              document.querySelectorAll("[data-shittim-topbar='1']").forEach((el) => {
                el.removeAttribute("data-shittim-topbar");
                el.removeAttribute("data-shittim-topbar-empty-center");
              });
              document.querySelectorAll("[data-shittim-topbar-controls='1']").forEach((el) => {
                el.removeAttribute("data-shittim-topbar-controls");
              });
              document.querySelectorAll("[data-shittim-sidebar='1']").forEach((el) => {
                el.removeAttribute("data-shittim-sidebar");
              });
              document.querySelectorAll("[data-shittim-sidebar-actions='1']").forEach((el) => {
                el.removeAttribute("data-shittim-sidebar-actions");
              });
              document.querySelectorAll("[data-shittim-sidebar-bg-clear='1']").forEach((el) => {
                el.removeAttribute("data-shittim-sidebar-bg-clear");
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

            const resolveShittimTheme = (latestCfg) => {
              const hostIsDark = detectIsDarkTheme();
              const mode = latestCfg && latestCfg.mode ? latestCfg.mode : "auto";
              const isNight = mode === "night" ? true : mode === "day" ? false : hostIsDark;
              return {
                isNight,
                hostIsDark,
                persona: isNight ? "plana" : "arona",
                mismatch: isNight !== hostIsDark
              };
            };

            const ensureGlassThemeStyle = (enabled, uiAlpha, theme, glassLevel, decor) => {
              let styleEl = document.getElementById("shittim-arona-glass-style");
              if (!enabled) {
                if (styleEl) styleEl.remove();
                document.documentElement.removeAttribute("data-shittim-persona");
                document.documentElement.removeAttribute("data-shittim-mismatch");
                return;
              }
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-arona-glass-style";
                document.head.appendChild(styleEl);
              }
              if (!styleEl) return;

              const isNight = Boolean(theme && theme.isNight);
              const persona = theme && theme.persona ? theme.persona : (isNight ? "plana" : "arona");
              const mismatch = Boolean(theme && theme.mismatch);
              const isLite = glassLevel === "lite" || uiAlpha >= 0.95;
              const schaleUrl = decor && decor.schaleUrl ? decor.schaleUrl : "";
              const haloUrl = decor && decor.haloUrl ? decor.haloUrl : "";

              document.documentElement.setAttribute("data-shittim-persona", persona);
              if (mismatch) {
                document.documentElement.setAttribute("data-shittim-mismatch", "1");
              } else {
                document.documentElement.removeAttribute("data-shittim-mismatch");
              }

              const modeKey = [
                isNight ? "night" : "day",
                mismatch ? "m1" : "m0",
                uiAlpha.toFixed(2),
                isLite ? "lite" : "std",
                schaleUrl ? "s1" : "s0",
                haloUrl ? "h1" : "h0"
              ].join(":");
              if (styleEl.dataset.modeKey === modeKey) return;
              styleEl.dataset.modeKey = modeKey;

              const k = Math.max(0, Math.min(1, uiAlpha));
              const calcAlpha = (floorVal, ceilVal, liteBoost = 0) => {
                const base = floorVal + (ceilVal - floorVal) * k;
                return Math.min(0.98, base + (isLite ? liteBoost : 0)).toFixed(3);
              };

              // 分层 α（L2 阅读层最轻透、L3 Chrome 适度磨砂、L4 浮层最实）
              const chromeAlpha = calcAlpha(isNight ? 0.36 : 0.38, isNight ? 0.70 : 0.72, 0.12);
              const topbarAlpha = (Number(chromeAlpha) * 0.62).toFixed(3);
              const composerAlpha = calcAlpha(isNight ? 0.46 : 0.50, isNight ? 0.78 : 0.82, 0.10);
              const readAlpha = calcAlpha(isNight ? 0.20 : 0.22, isNight ? 0.52 : 0.58, 0.08);
              const bubbleAlpha = calcAlpha(isNight ? 0.34 : 0.40, isNight ? 0.62 : 0.78, 0.08);
              const codeAlpha = calcAlpha(isNight ? 0.66 : 0.72, isNight ? 0.86 : 0.92, 0.04);

              const blurChrome = isLite ? "none" : "blur(14px) saturate(160%)";
              const blurComposer = isLite ? "none" : "blur(18px) saturate(170%)";
              const blurFloat = isLite ? "none" : "blur(24px) saturate(170%)";

              const tokens = isNight
                ? [
                    "--shittim-base-top: #0B1638;",
                    "--shittim-base-bottom: #1B1848;",
                    "--shittim-accent: #6EE7FF;",
                    "--shittim-accent-strong: #9CF0FF;",
                    "--shittim-accent-sub: #B9A6FF;",
                    "--shittim-accent-sub-soft: rgba(185, 166, 255, 0.18);",
                    "--shittim-accent-soft: rgba(110, 231, 255, 0.14);",
                    "--shittim-accent-hud: rgba(110, 231, 255, 0.56);",
                    "--shittim-warm: rgba(255, 217, 194, 0.55);",
                    "--shittim-persona-ring: #B9A6FF;",
                    "--shittim-persona-glow: rgba(185, 166, 255, 0.22);",
                    "--shittim-surface-chrome: rgba(16, 26, 58, " + chromeAlpha + ");",
                    "--shittim-surface-topbar: rgba(14, 24, 54, " + topbarAlpha + ");",
                    "--shittim-surface-composer: rgba(20, 32, 70, " + composerAlpha + ");",
                    "--shittim-surface-read: rgba(18, 30, 64, " + readAlpha + ");",
                    "--shittim-surface-bubble: rgba(40, 78, 130, " + bubbleAlpha + ");",
                    "--shittim-surface-code: rgba(8, 14, 34, " + codeAlpha + ");",
                    "--shittim-surface-popup: rgba(16, 24, 54, 0.86);",
                    "--shittim-surface-frosted: rgba(20, 32, 70, 0.68);",
                    "--shittim-surface-hover: rgba(110, 231, 255, 0.10);",
                    "--shittim-surface-active: rgba(110, 231, 255, 0.16);",
                    "--shittim-text-primary: #E8F1FF;",
                    "--shittim-text-secondary: #A9BEDD;",
                    "--shittim-text-muted: #7489AD;",
                    "--shittim-text-on-accent: #071230;",
                    "--shittim-inline-code-text: #D7CCFF;",
                    "--shittim-hairline: rgba(124, 200, 255, 0.16);",
                    "--shittim-border: rgba(124, 200, 255, 0.28);",
                    "--shittim-border-active: rgba(110, 231, 255, 0.62);",
                    "--shittim-highlight-inset: inset 0 1px 0 rgba(190, 225, 255, 0.12);",
                    "--shittim-edge-glow: 0 0 0 1px rgba(110, 231, 255, 0.08);",
                    "--shittim-shadow-sm: 0 4px 16px rgba(2, 6, 24, 0.36);",
                    "--shittim-shadow-md: 0 10px 30px rgba(2, 6, 24, 0.46);",
                    "--shittim-shadow-lg: 0 18px 48px rgba(0, 4, 18, 0.60);",
                    "--shittim-focus-ring: 0 0 0 3px rgba(110, 231, 255, 0.20);",
                    "--shittim-header-tint: rgba(110, 231, 255, 0.10);",
                    "--shittim-selected-start: rgba(110, 231, 255, 0.18);",
                    "--shittim-selected-end: rgba(110, 231, 255, 0.04);"
                  ]
                : [
                    "--shittim-base-top: #DDF1FD;",
                    "--shittim-base-bottom: #F8E6F3;",
                    "--shittim-accent: #4AAEFF;",
                    "--shittim-accent-strong: #1E8FEA;",
                    "--shittim-accent-sub: #FF9EC7;",
                    "--shittim-accent-sub-soft: #F6D7EF;",
                    "--shittim-accent-soft: rgba(74, 174, 255, 0.12);",
                    "--shittim-accent-hud: rgba(74, 174, 255, 0.55);",
                    "--shittim-warm: #FFD9C2;",
                    "--shittim-persona-ring: #4AAEFF;",
                    "--shittim-persona-glow: rgba(74, 174, 255, 0.20);",
                    "--shittim-surface-chrome: rgba(248, 252, 255, " + chromeAlpha + ");",
                    "--shittim-surface-topbar: rgba(248, 252, 255, " + topbarAlpha + ");",
                    "--shittim-surface-composer: rgba(255, 255, 255, " + composerAlpha + ");",
                    "--shittim-surface-read: rgba(255, 255, 255, " + readAlpha + ");",
                    "--shittim-surface-bubble: rgba(226, 242, 255, " + bubbleAlpha + ");",
                    "--shittim-surface-code: rgba(244, 249, 255, " + codeAlpha + ");",
                    "--shittim-surface-popup: rgba(250, 253, 255, 0.88);",
                    "--shittim-surface-frosted: rgba(246, 251, 255, 0.74);",
                    "--shittim-surface-hover: rgba(74, 174, 255, 0.10);",
                    "--shittim-surface-active: rgba(74, 174, 255, 0.16);",
                    "--shittim-text-primary: #14263D;",
                    "--shittim-text-secondary: #4A6585;",
                    "--shittim-text-muted: #7A91AB;",
                    "--shittim-text-on-accent: #FFFFFF;",
                    "--shittim-inline-code-text: #B83D78;",
                    "--shittim-hairline: rgba(74, 174, 255, 0.20);",
                    "--shittim-border: rgba(74, 174, 255, 0.34);",
                    "--shittim-border-active: rgba(30, 143, 234, 0.70);",
                    "--shittim-highlight-inset: inset 0 1px 0 rgba(255, 255, 255, 0.90);",
                    "--shittim-edge-glow: 0 0 0 1px rgba(255, 255, 255, 0.55);",
                    "--shittim-shadow-sm: 0 4px 14px rgba(38, 110, 180, 0.08);",
                    "--shittim-shadow-md: 0 10px 28px rgba(38, 110, 180, 0.12);",
                    "--shittim-shadow-lg: 0 18px 44px rgba(28, 86, 150, 0.18);",
                    "--shittim-focus-ring: 0 0 0 3px rgba(74, 174, 255, 0.22);",
                    "--shittim-header-tint: rgba(191, 231, 251, 0.36);",
                    "--shittim-selected-start: rgba(74, 174, 255, 0.18);",
                    "--shittim-selected-end: rgba(74, 174, 255, 0.04);"
                  ];

              // 共用几何、磨砂分级、素材 URL 与向后兼容旧变量别名
              tokens.push(
                "--shittim-blur-chrome: " + blurChrome + ";",
                "--shittim-blur-composer: " + blurComposer + ";",
                "--shittim-blur-float: " + blurFloat + ";",
                "--shittim-radius-lg: 12px;",
                "--shittim-radius-md: 8px;",
                "--shittim-radius-sm: 6px;",
                "--shittim-skew: -12deg;",
                "--shittim-schale-url: " + (schaleUrl ? 'url("' + schaleUrl + '")' : "none") + ";",
                "--shittim-halo-url: " + (haloUrl ? 'url("' + haloUrl + '")' : "none") + ";",
                "--shittim-surface-sidebar: var(--shittim-surface-chrome);",
                "--shittim-surface-card: var(--shittim-surface-read);",
                "--shittim-border-subtle: var(--shittim-hairline);",
                "--shittim-cta-bg: var(--shittim-accent);",
                "--shittim-cta-bg-hover: var(--shittim-accent-strong);",
                "--shittim-cta-border: var(--shittim-border);",
                "--shittim-cta-text: var(--shittim-text-on-accent);"
              );

              const baseLayerBg = isNight
                ? "radial-gradient(60% 40% at 80% 0%, rgba(185, 166, 255, 0.14), transparent), linear-gradient(180deg, var(--shittim-base-top) 0%, var(--shittim-base-bottom) 100%)"
                : "linear-gradient(180deg, var(--shittim-base-top) 0%, var(--shittim-base-bottom) 100%)";

              const rules = [
                ":root {",
                tokens.join(" "),
                "}",

                /* 00. L0 品牌色基座（彻底取代宿主黑灰/透明底与发灰混合） */
                "html, body {",
                "  background: " + baseLayerBg + " fixed !important;",
                "}",

                /* 0. 顶部贴边玻璃导航栏与右上角 Toggle Side Panel 区域（L3 轻透磨砂 + OS 微标） */
                '[data-shittim-topbar="1"] {',
                "  background-color: var(--shittim-surface-topbar) !important;",
                "  background-image: linear-gradient(90deg, transparent, var(--shittim-accent-hud) 30%, var(--shittim-accent-sub-soft) 70%, transparent) !important;",
                "  background-size: 100% 1px !important;",
                "  background-position: bottom center !important;",
                "  background-repeat: no-repeat !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border-bottom: 1px solid var(--shittim-hairline) !important;",
                "  box-shadow: var(--shittim-highlight-inset) !important;",
                "  backdrop-filter: var(--shittim-blur-chrome) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-chrome) !important;",
                "}",
                '[data-shittim-topbar="1"][data-shittim-topbar-empty-center="1"] {',
                "  position: relative !important;",
                "}",
                '[data-shittim-topbar="1"][data-shittim-topbar-empty-center="1"]::after {',
                '  content: "SHITTIM CHEST OS \\00B7  ARONA";',
                "  position: absolute;",
                "  left: 50%;",
                "  top: 50%;",
                "  transform: translate(-50%, -50%);",
                '  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;',
                "  font-size: 10px;",
                "  font-weight: 600;",
                "  letter-spacing: 2px;",
                "  color: var(--shittim-text-primary);",
                "  opacity: 0.55;",
                "  pointer-events: none;",
                "  white-space: nowrap;",
                "}",
                ':root[data-shittim-persona="plana"] [data-shittim-topbar="1"][data-shittim-topbar-empty-center="1"]::after {',
                '  content: "SHITTIM CHEST OS \\00B7  PLANA";',
                "}",
                '[data-shittim-topbar="1"] :is(button, a, [role="button"], [role="menuitem"]) {',
                "  color: var(--shittim-text-primary) !important;",
                "  border-radius: var(--shittim-radius-sm) !important;",
                "}",
                '[data-shittim-topbar="1"] :is(button, a, [role="button"], [role="menuitem"]):hover {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "}",
                ':is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell > header) :is([class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [class*="bg-background"], [class*="bg-sidebar"], [class*="bg-card"], [class*="bg-secondary"], [class*="bg-muted"], [style*="linear-gradient"]):not(button):not([role="button"]):not(a) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-topbar-controls="1"], [data-main-content-header]::before, [data-main-content-header]::after, [data-testid="pane-titlebar-toolbar"]::before, [data-testid="pane-titlebar-toolbar"]::after, [data-shittim-topbar-controls="1"]::before, [data-shittim-topbar-controls="1"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",
                ':is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell) :is(button, [role="button"]):is([aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i]), :is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"]) :is(div, span):has(> :is(button, [role="button"]):is([aria-label*="Side Panel" i], [title*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i])) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border-color: transparent !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border-radius: var(--shittim-radius-sm) !important;",
                "}",
                ':is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell) :is(button, [role="button"]):is([aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i]):is(:hover, :active, [data-state="open"]) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  background-image: none !important;",
                "}",

                /* 1. 左侧边栏（L3 Chrome 磨砂 + 顶部淡粉蓝渐变带 + 夏莱微水印 + 斜切 New Conversation + 左侧选中竖条） */
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]):not([role="navigation"] [data-testid="conversation-list-sidebar"]) {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                "  background-image: linear-gradient(180deg, var(--shittim-header-tint) 0px, transparent 52px) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  margin: 6px 0 6px 6px !important;",
                "  width: calc(100% - 6px) !important;",
                "  height: calc(100% - 12px) !important;",
                "  overflow: hidden !important;",
                "  contain: paint;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-edge-glow), var(--shittim-shadow-md) !important;",
                "  backdrop-filter: var(--shittim-blur-chrome) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-chrome) !important;",
                "}",
                schaleUrl
                  ? [
                      '[data-shittim-sidebar="1"]::after {',
                      '  content: "";',
                      "  position: absolute;",
                      "  right: 14px;",
                      "  bottom: 14px;",
                      "  width: 72px;",
                      "  height: 106px;",
                      "  background-color: var(--shittim-accent);",
                      "  -webkit-mask-image: var(--shittim-schale-url);",
                      "  mask-image: var(--shittim-schale-url);",
                      "  -webkit-mask-size: contain;",
                      "  mask-size: contain;",
                      "  -webkit-mask-repeat: no-repeat;",
                      "  mask-repeat: no-repeat;",
                      "  -webkit-mask-position: center;",
                      "  mask-position: center;",
                      "  opacity: 0.08;",
                      "  pointer-events: none;",
                      "  z-index: 0;",
                      "}"
                    ].join(" ")
                  : "",
                'div[role="navigation"][aria-label="Sidebar"] [class~="bg-sidebar"], [data-shittim-sidebar="1"] [class~="bg-sidebar"], [data-testid="conversation-list-sidebar"] [class~="bg-sidebar"], [data-testid="settings-sidebar"] [class~="bg-sidebar"] {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is(button, a, [role="button"]):is([class*="bg-primary"], [class*="bg-sidebar-primary"], [class*="bg-foreground"], [class*="bg-black"], [class*="bg-zinc-9"], [class*="bg-neutral-9"], [class*="bg-slate-9"], [data-testid*="new-chat"], [data-testid*="new-conversation"], [aria-label*="New Conversation" i], [aria-label*="New Chat" i]) {',
                "  position: relative !important;",
                "  isolation: isolate !important;",
                "  overflow: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-on-accent) !important;",
                "  border: none !important;",
                "  border-radius: 0 !important;",
                "  box-shadow: none !important;",
                "  font-weight: 600 !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is(button, a, [role="button"]):is([class*="bg-primary"], [class*="bg-sidebar-primary"], [class*="bg-foreground"], [class*="bg-black"], [class*="bg-zinc-9"], [class*="bg-neutral-9"], [class*="bg-slate-9"], [data-testid*="new-chat"], [data-testid*="new-conversation"], [aria-label*="New Conversation" i], [aria-label*="New Chat" i])::before {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 0 6px !important;",
                "  z-index: -1 !important;",
                "  background: linear-gradient(100deg, var(--shittim-accent) 0 86%, var(--shittim-accent-sub) 86% 100%) !important;",
                "  transform: skewX(var(--shittim-skew)) !important;",
                "  border-radius: 5px !important;",
                "  box-shadow: var(--shittim-highlight-inset), 0 4px 12px rgba(74, 174, 255, 0.28) !important;",
                "  transition: filter 0.15s ease, box-shadow 0.15s ease !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is(button, a, [role="button"]):is([class*="bg-primary"], [class*="bg-sidebar-primary"], [class*="bg-foreground"], [class*="bg-black"], [class*="bg-zinc-9"], [class*="bg-neutral-9"], [class*="bg-slate-9"], [data-testid*="new-chat"], [data-testid*="new-conversation"], [aria-label*="New Conversation" i], [aria-label*="New Chat" i]):hover::before {',
                "  filter: brightness(1.06) saturate(1.08) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is(button, a, [role="button"]):is([class*="bg-primary"], [class*="bg-sidebar-primary"], [class*="bg-foreground"], [class*="bg-black"], [class*="bg-zinc-9"], [class*="bg-neutral-9"], [class*="bg-slate-9"], [data-testid*="new-chat"], [data-testid*="new-conversation"], [aria-label*="New Conversation" i], [aria-label*="New Chat" i]):focus-visible::before {',
                "  box-shadow: var(--shittim-focus-ring) !important;",
                "}",
                ':is([data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-shittim-sidebar="1"] [class*="hover:bg-"], [data-testid="conversation-list-sidebar"] [class*="hover:bg-"], [data-testid="settings-sidebar"] [class*="hover:bg-"], div[role="navigation"][aria-label="Sidebar"] [class*="hover:bg-"]):not([class~="bg-sidebar-secondary"]):not([data-selected="true"]):not([aria-selected="true"]):not([class*="bg-primary"]):not([class*="bg-sidebar-primary"]):not([class*="bg-foreground"]):not([data-testid*="new-chat"]):not([data-testid*="new-conversation"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: 1px solid transparent !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  transition: background-color 0.15s ease, border-color 0.15s ease !important;",
                "}",
                ':is([data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-shittim-sidebar="1"] [class*="hover:bg-"], [data-testid="conversation-list-sidebar"] [class*="hover:bg-"], [data-testid="settings-sidebar"] [class*="hover:bg-"], div[role="navigation"][aria-label="Sidebar"] [class*="hover:bg-"]):not([class~="bg-sidebar-secondary"]):not([data-selected="true"]):not([aria-selected="true"]):not([class*="bg-primary"]):not([class*="bg-sidebar-primary"]):not([class*="bg-foreground"]):not([data-testid*="new-chat"]):not([data-testid*="new-conversation"]):is(:hover, :active) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  background-image: none !important;",
                "  border-color: transparent !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is([class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [style*="linear-gradient"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "}",
                '[data-shittim-sidebar-bg-clear="1"], [data-shittim-sidebar-bg-clear="1"]::before, [data-shittim-sidebar-bg-clear="1"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border-color: transparent !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-sidebar-actions="1"] {',
                "  background: var(--shittim-surface-frosted) !important;",
                "  background-color: var(--shittim-surface-frosted) !important;",
                "  background-image: none !important;",
                "  backdrop-filter: blur(16px) saturate(150%) !important;",
                "  -webkit-backdrop-filter: blur(16px) saturate(150%) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: 7px !important;",
                "  padding: 2px 4px !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",
                '[data-shittim-sidebar-actions="1"]::before, [data-shittim-sidebar-actions="1"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "}",
                '[data-shittim-sidebar-actions="1"] :is(button, [role="button"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: var(--shittim-radius-sm) !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-sidebar-actions="1"] :is(button, [role="button"]):is(:hover, :active, [data-state="open"]) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row) *, :is([data-shittim-sidebar="1"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row) *::before, :is([data-shittim-sidebar="1"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row) *::after {',
                "  -webkit-mask-image: none !important;",
                "  mask-image: none !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is([class~="bg-sidebar-secondary"], [data-selected="true"], [aria-selected="true"]) {',
                "  background: linear-gradient(90deg, var(--shittim-selected-start), var(--shittim-selected-end)) !important;",
                "  border: 1px solid transparent !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: inset 3px 0 0 var(--shittim-accent), var(--shittim-highlight-inset) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",

                /* 2. 输入框与交互接管卡片（L3 G2 磨砂 + 四角 HUD 括号 + 底部刻度线 + 聚焦防变灰） */
                ':is(.surface-composer, .agy-takeover-frame, [data-testid="interaction-takeover-card"], [data-testid="agent-input-box"] [class~="bg-card-border"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]):not([role="listbox"]):not([role="menu"]):not([role="dialog"]):not([data-radix-popper-content-wrapper])) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  padding: 0 !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  overflow: visible !important;",
                "  box-shadow: none !important;",
                "}",
                ':is(.surface-composer > .surface-composer-card, .agy-takeover-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]) > [class~="bg-card"]:not([role="listbox"]):not([role="menu"]):not([role="dialog"])) {',
                "  background-color: var(--shittim-surface-composer) !important;",
                "  background-image: linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)), linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)), linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)), linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)), linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)), linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)), linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)), linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)) !important;",
                "  background-size: 10px 1.5px, 1.5px 10px, 10px 1.5px, 1.5px 10px, 10px 1.5px, 1.5px 10px, 10px 1.5px, 1.5px 10px !important;",
                "  background-position: 0 0, 0 0, 100% 0, 100% 0, 0 100%, 0 100%, 100% 100%, 100% 100% !important;",
                "  background-repeat: no-repeat !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  overflow: visible !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-edge-glow), var(--shittim-shadow-md) !important;",
                "  backdrop-filter: var(--shittim-blur-composer) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-composer) !important;",
                "  transition: border-color 0.2s ease, box-shadow 0.2s ease !important;",
                "}",
                ':is(.surface-composer > .surface-composer-card, .agy-takeover-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]) > [class~="bg-card"]:not([role="listbox"]):not([role="menu"]):not([role="dialog"])):is(:hover, :active, :focus) {',
                "  background-color: var(--shittim-surface-composer) !important;",
                "}",
                ':is(.surface-composer > .surface-composer-card, .agy-takeover-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]) > [class~="bg-card"]:not([role="listbox"]):not([role="menu"]):not([role="dialog"])):focus-within {',
                "  background-color: var(--shittim-surface-composer) !important;",
                "  background-image: linear-gradient(var(--shittim-accent), var(--shittim-accent)), linear-gradient(var(--shittim-accent), var(--shittim-accent)), linear-gradient(var(--shittim-accent), var(--shittim-accent)), linear-gradient(var(--shittim-accent), var(--shittim-accent)), linear-gradient(var(--shittim-accent), var(--shittim-accent)), linear-gradient(var(--shittim-accent), var(--shittim-accent)), linear-gradient(var(--shittim-accent), var(--shittim-accent)), linear-gradient(var(--shittim-accent), var(--shittim-accent)) !important;",
                "  border-color: var(--shittim-border-active) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-focus-ring), var(--shittim-shadow-md) !important;",
                "}",
                '[data-testid="input-box-bottom-toolbar"] {',
                "  background-image: repeating-linear-gradient(90deg, var(--shittim-hairline) 0 1px, transparent 1px 8px) !important;",
                "  background-size: 100% 1px !important;",
                "  background-position: top center !important;",
                "  background-repeat: no-repeat !important;",
                "}",
                '.surface-composer [data-testid="running-items-panel"].grid-rows-\\[1fr\\] > div > div, .surface-composer > :has(> [data-testid="input-box-bottom-toolbar"]) {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  margin-bottom: 6px !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",
                '[data-testid="agent-input-box"] :is(form, [contenteditable="true"], textarea, input, [class*="bg-muted"]:not(button):not([role="button"]), [class*="bg-accent"]:not(button):not([role="button"])):is(*, :hover, :active, :focus) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "}",
                '[data-testid="agent-input-box"] :is(textarea, input, [contenteditable="true"]) {',
                "  color: var(--shittim-text-primary) !important;",
                "  caret-color: var(--shittim-accent) !important;",
                "}",
                '[data-testid="agent-input-box"] :is(textarea, input)::placeholder {',
                "  color: var(--shittim-text-muted) !important;",
                "}",

                /* 3. L1 壳层清透（2.32.2 .agy-inset-shell 等）与 L2 用户气泡（BA 右上切角） */
                'html body :is(.agy-shell, .agy-inset-shell, .agy-sheet, .agy-sheet[data-sheet-inset], .browser-hole-opaque, .browser-hole-ancestor, [data-main-content-header], [data-main-content-body], [data-tiling-pane], [data-pane-id], [data-testid="pane-titlebar-toolbar"], [data-split-sash], [data-testid="tiling-splitter"] > [data-splitter-band], .agy-home, [data-testid="conversation-view"], [data-testid="autoscroll-viewport"]), html body [class*="bg-background"]:not([role="dialog"]):not([role="menu"]):not([role="listbox"]):not([class*="bg-card"]):not(.agy-scroll-bottom), html body [class*="bg-content"], html body [class*="bg-editor"] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                '.agy-sheet[data-sheet-inset] [data-main-content-body]::before, .agy-sheet[data-sheet-inset] [data-main-content-body]::after, [data-split-panes] .agy-sheet[data-sheet-inset] [data-tiling-pane]::before, [data-split-panes] .agy-sheet[data-sheet-inset] [data-tiling-pane]::after, .agy-inset-shell [data-side-panel-body]::before, .agy-inset-shell [data-side-panel-body]::after {',
                "  display: none !important;",
                "  content: none !important;",
                "  background: none !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",
                'div[role="article"].sticky, div[role="article"][aria-label="User message"], .sticky.top-0, .md-sticky-message-bleed, div[data-testid="conversation-view"] :is([class*="sticky"], [class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-background"], [class*="via-background"], [style*="linear-gradient"]):not(button):not([role="button"]):not([data-testid="user-message-bubble"]):not([class~="bg-card"]):not(.agy-scroll-bottom) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",
                '.md-sticky-message-bleed::before, .md-sticky-message-bleed::after, [role="article"][aria-label="User message"]::before, [role="article"][aria-label="User message"]::after {',
                "  display: none !important;",
                "  content: none !important;",
                "  background: none !important;",
                "  background-image: none !important;",
                "}",
                '[class*="user-input-step"], [class*="user-input-step"] > div:not([data-testid="user-message-bubble"]):not([class~="bg-card"]), [data-testid="user-input-step"], [data-testid="user-input-step"] > div:not([data-testid="user-message-bubble"]):not([class~="bg-card"]), body .agy-user-bubble-frame, body [class*="group/user-input-step"] [class*="bg-card-border"], body [data-testid="user-input-step"] [class*="bg-card-border"], [data-testid="user-input-step"] [data-testid="lifted-context-menu-trigger"] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                ':is(.agy-user-bubble, [data-testid="user-message-bubble"], [data-testid="user-input-step"] [data-testid="lifted-context-menu-trigger"] > [class~="bg-card"], [class*="group/user-input-step"] [class*="bg-card-border"] > [class~="bg-card"], [data-testid="user-input-step"] [class*="bg-card-border"] > [class~="bg-card"]) {',
                "  background-color: var(--shittim-surface-bubble) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: 10px 3px 10px 10px !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                '.agy-user-bubble-card .user-input-buttons-container {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",

                /* 4. L2 AI 回复卡（无边框、零模糊、左上 HUD 角标）+ 右侧边栏（OS 双翼）+ 防嵌套双层 */
                ':is([data-markdown-root], div.leading-relaxed, article.leading-relaxed, section.leading-relaxed, [class*="prose"], [data-bubble-side="agent"] > div):not(label) {',
                "  background-color: var(--shittim-surface-read) !important;",
                "  background-image: linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)), linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)) !important;",
                "  background-size: 12px 1.5px, 1.5px 12px !important;",
                "  background-position: 0 0, 0 0 !important;",
                "  background-repeat: no-repeat !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: none !important;",
                "  border-radius: 10px !important;",
                "  padding: 12px 16px !important;",
                "  box-shadow: var(--shittim-edge-glow), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                ':is([data-markdown-root], .leading-relaxed, [class*="prose"], .agy-user-bubble, [data-testid="user-message-bubble"], [data-testid="user-input-step"], [class*="user-input-step"], [role="article"][aria-label="User message"], .agy-takeover-card, .artifact-card, .agy-card, .agy-callout, .agy-tip-card) :is([data-markdown-root], .leading-relaxed, [class*="prose"]), label.leading-relaxed {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  padding: 0 !important;",
                "}",
                ':is(.artifact-card, .agy-card, .agy-callout, .agy-tip-card, .agy-scroll-bottom, div[data-testid="conversation-view"] .agy-pill.surface-opaque) {',
                "  background-color: var(--shittim-surface-read) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  box-shadow: var(--shittim-edge-glow), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                ':is(.animate-overview-panel, .agy-inset-shell [data-side-panel-body]) {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                "  background-image: linear-gradient(180deg, var(--shittim-header-tint) 0px, transparent 52px) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-edge-glow), var(--shittim-shadow-md) !important;",
                "  backdrop-filter: var(--shittim-blur-chrome) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-chrome) !important;",
                "}",
                '[class~="bg-card"] [class~="bg-card"]:not(button):not([role="button"]):not(a):not(.agy-overlay):not(.surface-glass):not([role="menu"]):not([role="listbox"]):not([role="dialog"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",

                /* 4b. Worked / Thought / Files changed 折叠条：去 border soup，改为 OS 日志行（无边框 + 左侧 2px 竖线） */
                'div[data-testid="conversation-view"] :is(button, [role="button"], summary):is([aria-expanded], [data-state], [class*="hover:bg-"], [class*="justify-between"], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"]):not([data-testid="user-message-bubble"]):not(.agy-user-bubble) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: var(--shittim-radius-sm) !important;",
                "  box-shadow: inset 2px 0 0 var(--shittim-hairline) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  transition: background-color 0.15s ease, box-shadow 0.15s ease !important;",
                "}",
                'div[data-testid="conversation-view"] :is(button, [role="button"], summary):is([aria-expanded], [data-state], [class*="hover:bg-"], [class*="justify-between"], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"]):not([data-testid="user-message-bubble"]):not(.agy-user-bubble):is(:hover, :active) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  background-image: none !important;",
                "  box-shadow: inset 2px 0 0 var(--shittim-accent) !important;",
                "}",

                /* 5. 代码块与行内代码（高可读性底色 + 右上三段微刻度，不覆盖语法高亮） */
                ':is([class*="code-block"]:not(.code-block), pre > div[class*="rounded-xl"][class*="bg-muted"], pre > div[class*="rounded-lg"][class*="bg-muted"], .leading-relaxed div[class*="rounded-xl"][class*="bg-muted"], .leading-relaxed div[class*="rounded-lg"][class*="bg-muted"], pre > code:only-child) {',
                "  background-color: var(--shittim-surface-code) !important;",
                "  background-image: repeating-linear-gradient(90deg, var(--shittim-accent-hud) 0 6px, transparent 6px 10px) !important;",
                "  background-size: 26px 2px !important;",
                "  background-position: calc(100% - 10px) 8px !important;",
                "  background-repeat: no-repeat !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                'html body :is([class*="code-block"]:not(.code-block), div[class*="rounded-xl"][class*="bg-muted"], div[class*="rounded-lg"][class*="bg-muted"]) :is(pre, .code-block, pre > code:only-child) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                'div[data-testid="conversation-view"] :not(pre) > code {',
                "  background-color: var(--shittim-accent-sub-soft) !important;",
                "  color: var(--shittim-inline-code-text) !important;",
                "  border-radius: 4px !important;",
                "  padding: 1px 5px !important;",
                "}",

                /* 6. L4 浮层（高模糊磨砂玻璃 + 菜单左竖条悬停 + 弹窗 HUD 角标） */
                ':is([role="menu"]:not(:empty), [role="listbox"]:not(:empty), [role="dialog"], [role="alertdialog"], [role="tooltip"]:not(:empty), .surface-glass, [data-radix-popper-content-wrapper] > *:not(:empty), [data-side]:not(:empty), [class*="bg-popover"]:not(:empty)) {',
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  backdrop-filter: var(--shittim-blur-float) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-float) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-lg) !important;",
                "}",
                '[role="dialog"] {',
                "  background-image: linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)), linear-gradient(var(--shittim-accent-hud), var(--shittim-accent-hud)) !important;",
                "  background-size: 12px 1.5px, 1.5px 12px !important;",
                "  background-position: 0 0, 0 0 !important;",
                "  background-repeat: no-repeat !important;",
                "}",
                ':is([data-radix-popper-content-wrapper], [role="tooltip"], [data-side]) :is([class*="bg-popover"], [class*="bg-card"], [class*="bg-background"], [class*="bg-muted"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "}",
                ':is([role="menu"], [role="listbox"]) :is([role="menuitem"], [role="option"]):hover, :is([role="menu"], [role="listbox"]) :is([role="menuitem"], [role="option"])[data-highlighted] {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  box-shadow: inset 2px 0 0 var(--shittim-accent) !important;",
                "}",
                'html body [role="menu"]:empty, html body [role="listbox"]:empty, html body [role="tooltip"]:empty {',
                "  border: 0 !important;",
                "  padding: 0 !important;",
                "  box-shadow: none !important;",
                "  min-height: 0 !important;",
                "  height: 0 !important;",
                "}",
                'html body :is([data-radix-popper-content-wrapper], [role="listbox"]:not(:empty), [role="menu"]:not(:empty), [role="tooltip"]:not(:empty)) {',
                "  z-index: 2147483640 !important;",
                "}",

                /* 7. 主/次文字颜色与强制日/夜反向模式文字兜底（移除全局 text-shadow） */
                ':root[data-shittim-mismatch="1"] :is(div[data-testid="conversation-view"], [data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"], [data-side-panel-body], [data-testid="agent-input-box"]) :where(span, div, p, li, h1, h2, h3, h4, h5, h6, label, strong, em, td, th):not(pre *):not(code *) {',
                "  color: var(--shittim-text-primary) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"], div[data-testid="conversation-view"], [data-side-panel-body], [data-testid="agent-input-box"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [data-side]) :is([class*="text-foreground"], h1, h2, h3, h4, h5, h6, p, li, label) {',
                "  color: var(--shittim-text-primary) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"], div[data-testid="conversation-view"], [data-side-panel-body], [data-testid="agent-input-box"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [data-side]) :is([class*="text-muted-foreground"], [class*="text-secondary"]) {',
                "  color: var(--shittim-text-secondary) !important;",
                "}",
                'div[data-testid="conversation-view"] {',
                "  color: var(--shittim-text-primary) !important;",
                "  text-shadow: none;",
                "}"
              ];

              styleEl.textContent = rules.filter(Boolean).join(" ");
            };

            const detectIsDarkTheme = () => {
              const attrTheme = (
                document.documentElement.getAttribute("data-theme") ||
                document.documentElement.getAttribute("data-color-mode") ||
                document.documentElement.className ||
                document.body?.getAttribute("data-theme") ||
                document.body?.className ||
                ""
              ).toLowerCase();
              if (attrTheme.includes("light")) return false;
              if (attrTheme.includes("dark")) return true;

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
                if (rgba && rgba.a > 0.1) {
                  const lum = (0.299 * rgba.r + 0.587 * rgba.g + 0.114 * rgba.b) / 255;
                  return lum < 0.5;
                }
              }

              const fgSource = document.body || document.documentElement;
              if (fgSource) {
                const fgRgba = parseRgba(getComputedStyle(fgSource).color);
                if (fgRgba) {
                  const fgLum = (0.299 * fgRgba.r + 0.587 * fgRgba.g + 0.114 * fgRgba.b) / 255;
                  if (fgLum > 0.55) return true;
                  if (fgLum < 0.45) return false;
                }
              }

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
                  panelEl.setAttribute("data-shittim-sidebar", "1");
                  if (getComputedStyle(panelEl).position === "static") {
                    panelEl.style.position = "relative";
                  }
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
                const inSidebar = Boolean(el.closest('[data-testid="conversation-list-sidebar"], [role="navigation"][aria-label="Sidebar"]'));

                // 2.32.2 新增中间容器与主布局壳层：强制归入全透包装层，避免因 12px 圆角被误判为对话气泡
                if (
                  el.matches(
                    '.agy-shell, .agy-inset-shell, .agy-sheet, .browser-hole-opaque, .browser-hole-ancestor, [data-main-content-header], [data-main-content-body], [data-tiling-pane], [data-pane-id], [data-testid="pane-titlebar-toolbar"], [data-split-sash], .agy-home, [data-testid="conversation-view"], [data-testid="autoscroll-viewport"]'
                  )
                ) {
                  fullWrappers.add(el);
                  return;
                }

                // 对话区或顶栏内的渐变遮罩条 / sticky 吸顶条（无论侧边栏是否收起、无论是否全宽，全部清理）
                if (!inSidebar && (hasGradient || isStickyBar) && rect.width >= 180 && rect.height <= 240 && !el.matches('[data-testid="user-message-bubble"], .agy-user-bubble')) {
                  stickyWrappers.add(el);
                  if (isStickyBar) return;
                }

                // 右上角 Toggle Side Panel 及其外层渐变/实底控件区
                if (
                  !inSidebar &&
                  (rgba || hasGradient) &&
                  rect.top <= 64 &&
                  rect.height >= 20 &&
                  rect.height <= 64 &&
                  rect.right >= vw - 300 &&
                  rect.width <= 420 &&
                  !el.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper]')
                ) {
                  el.setAttribute("data-shittim-topbar-controls", "1");
                  if (hasGradient) stickyWrappers.add(el);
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
                  el.setAttribute("data-shittim-topbar", "1");
                  const centerLeft = vw * 0.5 - 110;
                  const centerRight = vw * 0.5 + 110;
                  let centerBusy = false;
                  el.querySelectorAll("button, a, input, [role='button'], [role='menuitem'], span, p").forEach((child) => {
                    if (centerBusy) return;
                    const cr = child.getBoundingClientRect();
                    if (cr.width <= 0 || cr.height <= 0) return;
                    if (cr.right < centerLeft || cr.left > centerRight) return;
                    if (child.matches("button, a, input, [role='button'], [role='menuitem']") || (child.textContent || "").trim()) {
                      centerBusy = true;
                    }
                  });
                  if (!centerBusy) {
                    el.setAttribute("data-shittim-topbar-empty-center", "1");
                  }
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
                  for (let d = 0; wp && d < 6 && wp !== document.body && wp.id !== "root"; d += 1, wp = wp.parentElement) {
                    const wpRect = wp.getBoundingClientRect();
                    if (wpRect.height <= rect.height + 160) {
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

              // 3. 精准清理用户消息（User message / user-input-step）外层全宽吸顶黑条与底部黑渐变遮罩层
              const convView = document.querySelector('div[data-testid="conversation-view"]');
              if (convView) {
                convView.querySelectorAll(".md-sticky-message-bleed").forEach((bleedEl) => {
                  targets.delete(bleedEl);
                  stickyWrappers.add(bleedEl);
                });
                const userAnchors = convView.querySelectorAll('[role="article"][aria-label="User message"], [data-testid="user-input-step"]');
                userAnchors.forEach((uEl) => {
                  const uRect = uEl.getBoundingClientRect();
                  let p = uEl;
                  for (let d = 0; p && d < 6 && p !== convView && p !== document.body; d += 1, p = p.parentElement) {
                    const pRect = p.getBoundingClientRect();
                    if (pRect.height <= uRect.height + 160) {
                      const isBubbleItself = p.matches('[data-testid="user-message-bubble"], .agy-user-bubble');
                      if (!isBubbleItself && p !== uEl) {
                        targets.delete(p);
                        stickyWrappers.add(p);
                      } else if (p === uEl && !isBubbleItself) {
                        targets.delete(p);
                        stickyWrappers.add(p);
                      }
                      Array.from(p.children).forEach((sib) => {
                        if (sib === uEl || sib.contains(uEl) || isSkippedTag(sib)) return;
                        const sRect = sib.getBoundingClientRect();
                        if (sRect.height <= 120 && sRect.width >= 120) {
                          const sCs = getComputedStyle(sib);
                          const isDecor =
                            sCs.pointerEvents === "none" ||
                            (sib.innerText || "").trim() === "" ||
                            (sCs.backgroundImage && sCs.backgroundImage !== "none");
                          if (isDecor) {
                            targets.delete(sib);
                            stickyWrappers.add(sib);
                          }
                        }
                      });
                    }
                  }
                });
              }

              const isProtectedSurface = (node) => {
                if (!node || node.nodeType !== 1) return false;
                if (
                  node.matches(
                    '.surface-composer, .surface-composer-card, .agy-takeover-frame, .agy-takeover-card, [data-testid="interaction-takeover-card"], [data-testid="agent-input-box"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-markdown-root], .leading-relaxed, [class*="prose"], .artifact-card, .agy-card, .agy-callout, .agy-tip-card, .agy-scroll-bottom, .animate-overview-panel, [data-side-panel-body], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-shittim-sidebar-actions="1"], [data-shittim-sidebar-bg-clear="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row, [class~="bg-sidebar"], [class~="bg-sidebar-secondary"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]'
                  )
                ) {
                  return true;
                }
                if (node.matches('[class~="bg-card"]') && node.closest('[data-testid="agent-input-box"], [data-testid="lifted-context-menu-trigger"], [data-testid="user-input-step"]')) {
                  return true;
                }
                return Boolean(node.closest('[data-testid="agent-input-box"] [class~="bg-card"], .surface-composer-card, .agy-takeover-card, [data-testid="user-message-bubble"], .agy-user-bubble, [data-markdown-root], .leading-relaxed, .artifact-card, .agy-card, .animate-overview-panel, [data-side-panel-body], [data-shittim-topbar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]'));
              };

              stickyWrappers.forEach((node) => {
                if (isProtectedSurface(node)) stickyWrappers.delete(node);
              });
              fullWrappers.forEach((node) => {
                if (isProtectedSurface(node)) fullWrappers.delete(node);
              });
              targets.forEach((node) => {
                if (isProtectedSurface(node)) targets.delete(node);
              });
              sidebarItems.forEach((node) => {
                if (isProtectedSurface(node)) sidebarItems.delete(node);
              });

              return { targets, sidebarItems, fullWrappers, stickyWrappers };
            };

            const applyLayer = (forceRescan = false) => {
              const cur = window.__shittimBgConfig;
              const layer = ensureLayer();
              if (!layer || !cur) return;

              const isBgEnabled = cur.mode !== "off";
              ensureStickyClearStyle(isBgEnabled);

              const theme = resolveShittimTheme(cur);
              const useNight = theme.isNight;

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
              const glassLevel = cur.glassLevel || "standard";
              ensureGlassThemeStyle(
                isBgEnabled || needUiAlpha,
                uiAlpha,
                theme,
                glassLevel,
                { schaleUrl: cur.schaleUrl || "", haloUrl: cur.haloUrl || "" }
              );
              applyGeminiAvatars(cur);

              const stateKey = [
                cur.mode,
                glassLevel,
                uiAlpha.toFixed(2),
                useNight ? 1 : 0,
                theme.hostIsDark ? 1 : 0
              ].join("|");
              if (!forceRescan && window.__shittimAppliedKey === stateKey) {
                return;
              }
              window.__shittimAppliedKey = stateKey;

              // 仅在配置/主题变化或显式重扫时才清理并重新采集目标
              clearPreviousOverrides();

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
                const chromeRgb = useNight ? [16, 26, 58] : [248, 252, 255];
                targets.forEach((el) => {
                  if (el.matches('button, [role="button"], [role="switch"]')) return;
                  const rgba = parseRgba(getComputedStyle(el).backgroundColor);
                  if (!rgba) return;
                  const finalAlpha = Math.max(0, Math.min(1, rgba.a * uiAlpha));
                  const isNeutral = Math.max(rgba.r, rgba.g, rgba.b) - Math.min(rgba.r, rgba.g, rgba.b) < 18;
                  const outR = isNeutral ? chromeRgb[0] : rgba.r;
                  const outG = isNeutral ? chromeRgb[1] : rgba.g;
                  const outB = isNeutral ? chromeRgb[2] : rgba.b;
                  el.setAttribute("data-shittim-ui-target", "1");
                  el.style.setProperty(
                    "background-color",
                    "rgba(" + outR + ", " + outG + ", " + outB + ", " + finalAlpha.toFixed(3) + ")",
                    "important"
                  );
                });

                const sideItemAlpha = Math.max(0.18, uiAlpha * 0.75);
                sidebarItems.forEach((el) => {
                  if (targets.has(el) || el.matches('button, [role="button"], [role="switch"]')) return;
                  const rgba = parseRgba(getComputedStyle(el).backgroundColor);
                  if (!rgba) return;
                  const finalAlpha = Math.max(0.18, Math.min(1, rgba.a * sideItemAlpha));
                  const isNeutral = Math.max(rgba.r, rgba.g, rgba.b) - Math.min(rgba.r, rgba.g, rgba.b) < 18;
                  const outR = isNeutral ? chromeRgb[0] : rgba.r;
                  const outG = isNeutral ? chromeRgb[1] : rgba.g;
                  const outB = isNeutral ? chromeRgb[2] : rgba.b;
                  el.setAttribute("data-shittim-ui-target", "1");
                  el.style.setProperty(
                    "background-color",
                    "rgba(" + outR + ", " + outG + ", " + outB + ", " + finalAlpha.toFixed(3) + ")",
                    "important"
                  );
                });
              }
            };

            const resolveShittimAvatarProfile = (latestCfg) => {
              if (!latestCfg) return { url: "", speakerName: "Arona" };
              const theme = resolveShittimTheme(latestCfg);
              return theme.isNight
                ? { url: latestCfg.planaUrl || latestCfg.aronaUrl || "", speakerName: "Plana" }
                : { url: latestCfg.aronaUrl || latestCfg.planaUrl || "", speakerName: "Arona" };
            };

            const ensureAvatarStyle = () => {
              let styleEl = document.getElementById("shittim-gemini-avatar-style");
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-gemini-avatar-style";
                styleEl.textContent = [
                  ".shittim-discord-turn {",
                  "  position: relative !important;",
                  "  min-height: 44px;",
                  "}",
                  'div[data-testid="conversation-view"]:not(.shittim-compact-mode) .shittim-discord-turn {',
                  "  overflow: visible !important;",
                  "}",
                  ".shittim-gemini-header {",
                  "  position: relative;",
                  "  display: block;",
                  "  width: 100%;",
                  "  align-self: stretch;",
                  "  flex-shrink: 0;",
                  "  overflow: visible !important;",
                  "  margin: 0 0 6px 0;",
                  "  text-align: left;",
                  "  user-select: none;",
                  "}",
                  ".shittim-gemini-avatar-col {",
                  "  position: absolute;",
                  "  left: -48px;",
                  "  top: 4px;",
                  "  width: 38px;",
                  "  height: 38px;",
                  "  pointer-events: none;",
                  "  z-index: 2;",
                  "  user-select: none;",
                  "}",
                  ".shittim-gemini-avatar-col::before {",
                  '  content: "";',
                  "  position: absolute;",
                  "  left: 6px;",
                  "  top: -7px;",
                  "  width: 24px;",
                  "  height: 6px;",
                  "  border-radius: 50%;",
                  "  border: 1.5px solid var(--shittim-persona-ring, #4AAEFF);",
                  "  box-shadow: 0 0 6px var(--shittim-persona-glow, rgba(74, 174, 255, 0.30));",
                  "  opacity: 0.88;",
                  "  pointer-events: none;",
                  "}",
                  ".shittim-gemini-avatar-img {",
                  "  width: 36px;",
                  "  height: 36px;",
                  "  border-radius: 50%;",
                  "  object-fit: cover;",
                  "  display: block;",
                  "  border: 2px solid var(--shittim-persona-ring, #4AAEFF);",
                  "  box-shadow: 0 0 0 3px var(--shittim-persona-glow, rgba(74, 174, 255, 0.20)), var(--shittim-shadow-sm, 0 2px 8px rgba(0, 0, 0, 0.28));",
                  "}",
                  ".shittim-gemini-meta {",
                  "  display: block;",
                  "  min-width: 0;",
                  "}",
                  ".shittim-gemini-name-row {",
                  "  font-size: 14px;",
                  "  font-weight: 700;",
                  "  line-height: 19px;",
                  "  margin: 2px 0 2px 0;",
                  "  color: var(--shittim-accent-strong, inherit) !important;",
                  "  letter-spacing: 0.6px;",
                  "  opacity: 0.98;",
                  "  user-select: none;",
                  "  text-align: left;",
                  "}",
                  ".shittim-gemini-model-row {",
                  "  position: relative;",
                  "  isolation: isolate;",
                  "  display: inline-block;",
                  '  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;',
                  "  font-size: 10.5px;",
                  "  font-weight: 600;",
                  "  line-height: 15px;",
                  "  letter-spacing: 0.4px;",
                  "  text-transform: uppercase;",
                  "  padding: 1px 8px;",
                  "  margin: 0;",
                  "  color: var(--shittim-text-secondary, inherit) !important;",
                  "  opacity: 0.92;",
                  "  user-select: none;",
                  "  text-align: left;",
                  "}",
                  ".shittim-gemini-model-row::before {",
                  '  content: "";',
                  "  position: absolute;",
                  "  inset: 0;",
                  "  z-index: -1;",
                  "  background: var(--shittim-accent-sub-soft, rgba(143, 211, 244, 0.16));",
                  "  border: 1px solid var(--shittim-hairline, rgba(143, 211, 244, 0.24));",
                  "  border-radius: 3px;",
                  "  transform: skewX(var(--shittim-skew, -12deg));",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-header {",
                  "  display: flex;",
                  "  flex-direction: row;",
                  "  align-items: center;",
                  "  gap: 10px;",
                  "  margin: 4px 0 8px 0;",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-avatar-col {",
                  "  position: relative;",
                  "  left: auto;",
                  "  top: auto;",
                  "  flex-shrink: 0;",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-meta {",
                  "  display: flex;",
                  "  flex-direction: column;",
                  "  align-items: flex-start;",
                  "  justify-content: center;",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-name-row {",
                  "  line-height: 19px;",
                  "  margin: 0 0 2px 0;",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-model-row {",
                  "  line-height: 15px;",
                  "  margin: 0;",
                  "}"
                ].join(" ");
                document.head.appendChild(styleEl);
              }
            };

            const detectModelName = () => {
              const inputBox = document.querySelector('[data-testid="agent-input-box"]');
              if (!inputBox) return "Gemini";
              const btns = inputBox.querySelectorAll("button, [role='button']");
              const modelPattern = /(gemini|claude|gpt|hydrogen|argon|sonnet|opus|flash|pro|thinking)/i;
              for (let i = 0; i < btns.length; i += 1) {
                const rawText = (btns[i].innerText || btns[i].textContent || "").replace(/\\s+/g, " ").trim();
                if (rawText.length >= 3 && rawText.length <= 64 && modelPattern.test(rawText)) {
                  return rawText;
                }
              }
              return "Gemini";
            };

            const isUserMessageNode = (node) => {
              if (!node || node.nodeType !== 1) return false;
              if (node.matches('[role="article"][aria-label="User message"], [data-testid="user-input-step"]')) {
                return true;
              }
              return Boolean(node.querySelector('[role="article"][aria-label="User message"], [data-testid="user-input-step"]'));
            };

            const isHorizontalLayoutNode = (el) => {
              if (!el || el.nodeType !== 1) return false;
              const cs = getComputedStyle(el);
              if (cs.display === "grid" || cs.display === "inline-grid") return true;
              if (cs.display.includes("flex") && cs.flexDirection.startsWith("row")) return true;
              return false;
            };

            const resolveSafeVerticalTurnContainer = (rootNode) => {
              let curr = rootNode;
              for (let depth = 0; curr && depth < 5; depth += 1) {
                if (!isHorizontalLayoutNode(curr)) {
                  return curr;
                }
                // 若命中横排 flex-row / grid 容器，向内下钻到真正承载 AI 回复卡片的垂直列容器，避免在左侧挤出一列
                const candidates = Array.from(curr.children).filter((child) => {
                  if (!child || child.nodeType !== 1) return false;
                  if (
                    child.classList.contains("shittim-gemini-header") ||
                    child.classList.contains("shittim-gemini-avatar-col")
                  ) {
                    return false;
                  }
                  if (isUserMessageNode(child) || child.querySelector('[data-testid="agent-input-box"], textarea, [contenteditable="true"]')) {
                    return false;
                  }
                  const r = child.getBoundingClientRect();
                  if (r.width < 160 || r.height < 20) return false;
                  return Boolean(
                    child.matches('[data-markdown-root], .leading-relaxed, [role="article"]') ||
                    child.querySelector('[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-markdown-root], .leading-relaxed, p, pre, ul, ol')
                  );
                });
                if (candidates.length === 1) {
                  curr = candidates[0];
                  continue;
                }
                if (candidates.length > 1) {
                  candidates.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
                  curr = candidates[0];
                  continue;
                }
                return null;
              }
              return isHorizontalLayoutNode(curr) ? null : curr;
            };

            const isAssistantTurnNode = (node) => {
              if (!node || node.nodeType !== 1) return false;
              if (
                node.classList.contains("shittim-gemini-header") ||
                node.classList.contains("shittim-gemini-meta") ||
                node.classList.contains("shittim-gemini-avatar-col") ||
                node.classList.contains("shittim-gemini-name-row") ||
                node.classList.contains("shittim-gemini-model-row")
              ) {
                return false;
              }
              const cs = getComputedStyle(node);
              if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed" || cs.position === "sticky") {
                return false;
              }
              // 排除用户消息及包含输入框的外层容器
              if (isUserMessageNode(node)) return false;
              if (node.querySelector('[data-testid="agent-input-box"], textarea, [contenteditable="true"]')) {
                return false;
              }
              if (node.querySelector('[data-testid="tool-group-collapsible"], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"]')) {
                return true;
              }
              const article = node.matches('[role="article"]') ? node : node.querySelector('[role="article"]');
              if (article && article.getAttribute("aria-label") !== "User message") {
                return true;
              }
              const rect = node.getBoundingClientRect();
              if (rect.width < 180 || rect.height < 24) return false;
              return Boolean(node.querySelector("p, pre, ul, ol, h1, h2, h3, blockquote"));
            };

            const resolveTurnRootFromAnchor = (anchor, conv, excludeSelector) => {
              let curr = anchor;
              let best = anchor;
              while (curr && curr.parentElement && curr.parentElement !== conv) {
                const parent = curr.parentElement;
                if (
                  parent.querySelector('[data-testid="agent-input-box"], textarea, [contenteditable="true"]') ||
                  isUserMessageNode(parent) ||
                  (excludeSelector && parent.querySelectorAll(excludeSelector).length > 1)
                ) {
                  break;
                }
                best = parent;
                curr = parent;
              }
              return best;
            };

            const collectAssistantTurnNodes = (conv) => {
              const rawTurnSet = new Set();

              // 1. 优先通过 AI 回复核心锚点（Worked / Thinking / Tool Group）自底向上精确反推所属回合根节点
              const aiAnchors = Array.from(
                conv.querySelectorAll('[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"]')
              );
              aiAnchors.forEach((anchor) => {
                if (anchor.closest('[data-testid="agent-input-box"]')) return;
                const turnRoot = resolveTurnRootFromAnchor(
                  anchor,
                  conv,
                  '[data-testid="worked-for-collapsible"]'
                );
                if (turnRoot && !isUserMessageNode(turnRoot) && !turnRoot.querySelector('[data-testid="agent-input-box"]')) {
                  rawTurnSet.add(turnRoot);
                }
              });

              // 2. 借助已识别出的回合节点（或用户消息节点）的父容器，补充纯文本 AI 回复回合
              let feedContainer = null;
              if (rawTurnSet.size > 0) {
                feedContainer = Array.from(rawTurnSet)[0].parentElement;
              } else {
                const userAnchor = conv.querySelector('[role="article"][aria-label="User message"], [data-testid="user-input-step"]');
                if (userAnchor) {
                  const userTurn = resolveTurnRootFromAnchor(userAnchor, conv, '[role="article"][aria-label="User message"]');
                  if (userTurn && userTurn.parentElement && userTurn.parentElement !== conv) {
                    feedContainer = userTurn.parentElement;
                  }
                }
              }

              if (feedContainer) {
                if (!feedContainer.dataset.shittimConvObserved) {
                  feedContainer.dataset.shittimConvObserved = "1";
                  const convObs = new MutationObserver(() => {
                    if (window.__shittimScheduleApply) {
                      window.__shittimScheduleApply();
                    }
                  });
                  convObs.observe(feedContainer, { childList: true });
                }

                Array.from(feedContainer.children).forEach((child) => {
                  if (rawTurnSet.has(child)) return;
                  if (isAssistantTurnNode(child)) {
                    rawTurnSet.add(child);
                  }
                });
              }

              // 3. 过滤横排 flex-row / grid 壳层，确保始终锚定在垂直列容器内
              const safeTurns = new Set();
              rawTurnSet.forEach((candidate) => {
                const safeNode = resolveSafeVerticalTurnContainer(candidate);
                if (safeNode && !isUserMessageNode(safeNode) && !safeNode.querySelector('[data-testid="agent-input-box"]')) {
                  safeTurns.add(safeNode);
                }
              });

              return Array.from(safeTurns);
            };

            const cleanupTurnAvatar = (turnEl) => {
              turnEl.classList.remove("shittim-discord-turn");
              turnEl.querySelectorAll(":scope > .shittim-gemini-header, :scope > .shittim-gemini-avatar-col, :scope > .shittim-gemini-name-row, :scope > .shittim-gemini-model-row").forEach((el) => el.remove());
            };

            const pickActiveConversationView = () => {
              const views = Array.from(document.querySelectorAll('div[data-testid="conversation-view"]'));
              let best = null;
              let bestArea = 0;
              for (const v of views) {
                const r = v.getBoundingClientRect();
                const cs = getComputedStyle(v);
                if (cs.display === "none" || cs.visibility === "hidden" || r.width < 200 || r.height < 150) {
                  continue;
                }
                const area = r.width * r.height;
                if (area > bestArea) {
                  bestArea = area;
                  best = v;
                }
              }
              return best;
            };

            const scheduleAvatarOnly = () => {
              if (window.__shittimAvatarTimer) return;
              const now = Date.now();
              if (!window.__shittimAvatarLastAt || now - window.__shittimAvatarLastAt >= 200) {
                window.__shittimAvatarLastAt = now;
                requestAnimationFrame(() => applyGeminiAvatars(window.__shittimBgConfig));
                return;
              }
              window.__shittimAvatarTimer = setTimeout(() => {
                window.__shittimAvatarTimer = null;
                window.__shittimAvatarLastAt = Date.now();
                requestAnimationFrame(() => applyGeminiAvatars(window.__shittimBgConfig));
              }, 200);
            };

            const applyGeminiAvatars = (latestCfg) => {
              const profile = resolveShittimAvatarProfile(latestCfg);
              const activeAvatarUrl = profile.url;
              const speakerName = profile.speakerName;

              if (!latestCfg || !latestCfg.showAvatar || !activeAvatarUrl) {
                document.querySelectorAll(".shittim-discord-turn").forEach((el) => el.classList.remove("shittim-discord-turn"));
                document.querySelectorAll(".shittim-gemini-header, .shittim-gemini-avatar-col, .shittim-gemini-name-row, .shittim-gemini-model-row").forEach((el) => el.remove());
                return;
              }

              ensureAvatarStyle();

              const conv = pickActiveConversationView();
              if (!conv) return;

              if (!conv.dataset.shittimConvRootObserved) {
                conv.dataset.shittimConvRootObserved = "1";
                const rootObs = new MutationObserver(scheduleAvatarOnly);
                rootObs.observe(conv, { childList: true, subtree: true });
                if (typeof ResizeObserver === "function") {
                  const rObs = new ResizeObserver(scheduleAvatarOnly);
                  rObs.observe(conv);
                }
              }

              if (!window.__shittimConvModels) {
                window.__shittimConvModels = {};
                window.__shittimSetConvModel = (key, modelName, foundDb) => {
                  window.__shittimConvModels[key] = {
                    pending: false,
                    modelName: modelName || "",
                    foundDb: Boolean(foundDb),
                  };
                  scheduleAvatarOnly();
                };
              }

              const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
              const urlMatch = (window.location.href || "").match(uuidRe);
              let convId = urlMatch ? urlMatch[0] : "";
              if (!convId) {
                const elWithId = conv.closest("[data-conversation-id]") || document.querySelector("[data-conversation-id]");
                if (elWithId) {
                  const m = (elWithId.getAttribute("data-conversation-id") || "").match(uuidRe);
                  if (m) convId = m[0];
                }
              }
              const firstUser = conv.querySelector('[role="article"][aria-label="User message"], [data-testid="user-input-step"]');
              const snippet = firstUser ? (firstUser.innerText || firstUser.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 48) : "";
              const convKey = convId || snippet || "__empty__";

              if (convKey !== "__empty__" && !window.__shittimConvModels[convKey]) {
                window.__shittimConvModels[convKey] = { pending: true, modelName: "", foundDb: false };
                console.log("__SHITTIM_AVATAR_QUERY__:" + JSON.stringify({ key: convKey, convId, snippet }));
              }

              const resolvedEntry = window.__shittimConvModels[convKey];
              let displayModelName = "Gemini";
              if (resolvedEntry && !resolvedEntry.pending) {
                displayModelName = resolvedEntry.modelName || "Gemini";
              } else {
                displayModelName = detectModelName();
              }

              const rawTurns = collectAssistantTurnNodes(conv);
              const turns = rawTurns.filter((node) => {
                for (const other of rawTurns) {
                  if (other !== node && other.contains(node)) return false;
                }
                const cs = getComputedStyle(node);
                if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed" || cs.position === "sticky") return false;
                const r = node.getBoundingClientRect();
                return r.width >= 160 && r.height >= 24;
              });

              if (turns.length > 0) {
                const vhNow = window.innerHeight || 1;
                const sampleTurn =
                  turns.find((t) => {
                    const tr = t.getBoundingClientRect();
                    return tr.bottom > 0 && tr.top < vhNow;
                  }) || turns[0];
                const sampleRect = sampleTurn.getBoundingClientRect();
                const viewportEl = conv.querySelector('[data-testid="autoscroll-viewport"]') || conv;
                let clipLeft = Math.max(conv.getBoundingClientRect().left, viewportEl.getBoundingClientRect().left);
                let anc = sampleTurn.parentElement;
                for (let d = 0; anc && d < 8 && anc !== conv; d += 1, anc = anc.parentElement) {
                  const ox = getComputedStyle(anc).overflowX;
                  if (ox === "hidden" || ox === "clip") {
                    clipLeft = Math.max(clipLeft, anc.getBoundingClientRect().left);
                  }
                }
                const leftSpace = sampleRect.left - clipLeft;
                conv.classList.toggle("shittim-compact-mode", leftSpace < 52);
              }

              const validTurnSet = new Set(turns);
              document.querySelectorAll(".shittim-discord-turn").forEach((oldEl) => {
                if (!validTurnSet.has(oldEl)) {
                  cleanupTurnAvatar(oldEl);
                }
              });

              turns.forEach((turnEl) => {
                if (
                  turnEl.classList.contains("shittim-gemini-header") ||
                  turnEl.classList.contains("shittim-gemini-meta") ||
                  turnEl.classList.contains("shittim-gemini-avatar-col") ||
                  turnEl.classList.contains("shittim-gemini-name-row") ||
                  turnEl.classList.contains("shittim-gemini-model-row")
                ) {
                  return;
                }
                if (isUserMessageNode(turnEl) || isHorizontalLayoutNode(turnEl)) {
                  cleanupTurnAvatar(turnEl);
                  return;
                }

                turnEl.classList.add("shittim-discord-turn");
                // 清理旧版直接散落注入的子节点，统一收拢进独立头栏 .shittim-gemini-header
                turnEl.querySelectorAll(":scope > .shittim-gemini-avatar-col, :scope > .shittim-gemini-name-row, :scope > .shittim-gemini-model-row").forEach((el) => el.remove());

                let headerEl = turnEl.querySelector(":scope > .shittim-gemini-header");
                if (!headerEl) {
                  headerEl = document.createElement("div");
                  headerEl.className = "shittim-gemini-header";

                  const avatarCol = document.createElement("div");
                  avatarCol.className = "shittim-gemini-avatar-col";
                  const img = document.createElement("img");
                  img.className = "shittim-gemini-avatar-img";
                  img.src = activeAvatarUrl;
                  img.alt = speakerName;
                  avatarCol.appendChild(img);

                  const metaCol = document.createElement("div");
                  metaCol.className = "shittim-gemini-meta";

                  const nameRow = document.createElement("div");
                  nameRow.className = "shittim-gemini-name-row";
                  nameRow.textContent = speakerName;

                  const modelRow = document.createElement("div");
                  modelRow.className = "shittim-gemini-model-row";
                  modelRow.textContent = displayModelName;

                  metaCol.appendChild(nameRow);
                  metaCol.appendChild(modelRow);
                  headerEl.appendChild(avatarCol);
                  headerEl.appendChild(metaCol);
                  turnEl.prepend(headerEl);
                } else {
                  const img = headerEl.querySelector(".shittim-gemini-avatar-img");
                  if (img && img.src !== activeAvatarUrl) {
                    img.src = activeAvatarUrl;
                  }
                  if (img && img.alt !== speakerName) {
                    img.alt = speakerName;
                  }
                  const nameRow = headerEl.querySelector(".shittim-gemini-name-row");
                  if (nameRow && nameRow.textContent !== speakerName) {
                    nameRow.textContent = speakerName;
                  }
                  const modelRow = headerEl.querySelector(".shittim-gemini-model-row");
                  if (modelRow && modelRow.textContent !== displayModelName) {
                    modelRow.textContent = displayModelName;
                  }
                }
              });
            };

            if (!window.__shittimBgObserverInstalled) {
              window.__shittimBgObserverInstalled = true;
              let rafPending = false;
              let lastRescanAt = 0;
              let rescanTimer = null;

              const scheduleApply = (force = false) => {
                if (force) {
                  window.__shittimForceNextRescan = true;
                }
                if (rafPending) return;
                rafPending = true;
                requestAnimationFrame(() => {
                  rafPending = false;
                  const doForce = Boolean(window.__shittimForceNextRescan);
                  window.__shittimForceNextRescan = false;
                  applyLayer(doForce);
                });
              };
              window.__shittimScheduleApply = scheduleApply;

              const scheduleDebouncedRescan = () => {
                if (rescanTimer) clearTimeout(rescanTimer);
                rescanTimer = setTimeout(() => {
                  rescanTimer = null;
                  const now = Date.now();
                  if (now - lastRescanAt >= 1500) {
                    lastRescanAt = now;
                    scheduleApply(true);
                  }
                }, 420);
              };

              const obs = new MutationObserver(() => scheduleApply(false));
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
                  mq.addEventListener("change", () => scheduleApply(true));
                }
              }

              // 仅在点击切换面板/会话或窗口缩放时低频补扫，待机与打字流式输出期间 0 消耗
              window.addEventListener("scroll", scheduleAvatarOnly, { capture: true, passive: true });
              window.addEventListener("click", scheduleDebouncedRescan, true);
              window.addEventListener("resize", scheduleDebouncedRescan, { passive: true });

              // 侧边栏悬停操作胶囊（归档 / 固定 / 更多）动态捕获：静止态零侵入，仅在悬停且按钮可见时精准套用单层磨砂
              let hoverRaf = 0;
              let hoverFollowTimer = null;
              let lastSidebarY = null;

              const clearSidebarActionTags = (keepCapsule, keepClearSet) => {
                document.querySelectorAll("[data-shittim-sidebar-actions='1']").forEach((el) => {
                  if (el !== keepCapsule) {
                    el.removeAttribute("data-shittim-sidebar-actions");
                  }
                });
                document.querySelectorAll("[data-shittim-sidebar-bg-clear='1']").forEach((el) => {
                  if (!keepClearSet || !keepClearSet.has(el)) {
                    el.removeAttribute("data-shittim-sidebar-bg-clear");
                  }
                });
              };

              const syncVisibleSidebarActionCapsule = (pointerY) => {
                const sidebar = document.querySelector('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"][aria-label="Sidebar"]');
                if (!sidebar) {
                  clearSidebarActionTags();
                  return;
                }
                const sRect = sidebar.getBoundingClientRect();
                if (sRect.width <= 0 || sRect.height <= 0) {
                  clearSidebarActionTags();
                  return;
                }

                const visibleBtns = [];
                sidebar.querySelectorAll("button, [role='button']").forEach((btn) => {
                  if (btn.closest('[role="menu"], [role="listbox"], [role="dialog"]')) return;
                  const cs = getComputedStyle(btn);
                  if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) <= 0.15) return;
                  const r = btn.getBoundingClientRect();
                  if (r.width < 14 || r.width > 44 || r.height < 14 || r.height > 44) return;
                  if (r.top < sRect.top + 48 || r.bottom > sRect.bottom + 4) return;
                  if (!btn.querySelector("svg") && !btn.getAttribute("aria-label") && !btn.getAttribute("title")) return;
                  visibleBtns.push({ btn, r });
                });

                if (visibleBtns.length < 2) {
                  clearSidebarActionTags();
                  return;
                }

                let seed = null;
                if (typeof pointerY === "number") {
                  let bestDist = 30;
                  for (const item of visibleBtns) {
                    const cy = (item.r.top + item.r.bottom) / 2;
                    const dist = Math.abs(cy - pointerY);
                    if (dist <= bestDist) {
                      bestDist = dist;
                      seed = item;
                    }
                  }
                }
                if (!seed) {
                  seed = visibleBtns.find((item) => item.btn.matches(":hover")) || null;
                }
                if (!seed) {
                  clearSidebarActionTags();
                  return;
                }

                const seedCy = (seed.r.top + seed.r.bottom) / 2;
                const group = visibleBtns
                  .filter((item) => Math.abs((item.r.top + item.r.bottom) / 2 - seedCy) <= 14)
                  .sort((a, b) => a.r.left - b.r.left);

                if (group.length < 2 || group.length > 5) {
                  clearSidebarActionTags();
                  return;
                }

                if (group[group.length - 1].r.right - group[0].r.left > 155) {
                  clearSidebarActionTags();
                  return;
                }

                const ancs = [];
                for (let p = group[0].btn.parentElement; p && p !== sidebar && p !== document.body; p = p.parentElement) {
                  ancs.push(p);
                }
                let capsule = null;
                for (const anc of ancs) {
                  if (group.every((g) => anc.contains(g.btn))) {
                    capsule = anc;
                    break;
                  }
                }
                if (!capsule) {
                  clearSidebarActionTags();
                  return;
                }

                const capRect = capsule.getBoundingClientRect();
                if (
                  capRect.width > 175 ||
                  capRect.height > 46 ||
                  capsule.matches('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, [role="button"], li, a')
                ) {
                  clearSidebarActionTags();
                  return;
                }

                const toClearSet = new Set();
                const overlapsCapsule = (r) =>
                  !(r.right < capRect.left - 4 || r.left > capRect.right + 4 || r.bottom < capRect.top - 4 || r.top > capRect.bottom + 4);

                capsule.querySelectorAll("div, span").forEach((ch) => {
                  if (ch.closest("button, [role='button']") || ch.querySelector("button, [role='button']")) return;
                  const cs = getComputedStyle(ch);
                  if (parseRgba(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage !== "none")) {
                    toClearSet.add(ch);
                  }
                });

                let wp = capsule.parentElement;
                for (let d = 0; wp && d < 4 && wp !== sidebar && wp !== document.body; d += 1, wp = wp.parentElement) {
                  const wpRect = wp.getBoundingClientRect();
                  const isRowRoot =
                    wp.matches('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-selected="true"], [aria-selected="true"]') ||
                    wpRect.width > sRect.width * 0.85;

                  Array.from(wp.children).forEach((sib) => {
                    if (sib === capsule || sib.contains(capsule) || capsule.contains(sib)) return;
                    if (sib.matches('[data-selected="true"], [aria-selected="true"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row')) return;
                    const sibRect = sib.getBoundingClientRect();
                    if (sibRect.height <= 48 && overlapsCapsule(sibRect)) {
                      const sibCs = getComputedStyle(sib);
                      const isOverlay =
                        sibCs.pointerEvents === "none" ||
                        sibRect.width <= 220 ||
                        (sibCs.backgroundImage && sibCs.backgroundImage.includes("gradient"));
                      if (isOverlay && (parseRgba(sibCs.backgroundColor) || (sibCs.backgroundImage && sibCs.backgroundImage !== "none"))) {
                        toClearSet.add(sib);
                      }
                    }
                  });

                  if (isRowRoot) break;
                  if (wpRect.width <= 220 && wpRect.height <= 48) {
                    const wpCs = getComputedStyle(wp);
                    if (parseRgba(wpCs.backgroundColor) || (wpCs.backgroundImage && wpCs.backgroundImage !== "none")) {
                      toClearSet.add(wp);
                    }
                  }
                }

                clearSidebarActionTags(capsule, toClearSet);
                if (capsule.getAttribute("data-shittim-sidebar-actions") !== "1") {
                  capsule.setAttribute("data-shittim-sidebar-actions", "1");
                }
                toClearSet.forEach((node) => {
                  if (node.getAttribute("data-shittim-sidebar-bg-clear") !== "1") {
                    node.setAttribute("data-shittim-sidebar-bg-clear", "1");
                  }
                });
              };

              const scheduleSidebarActionSync = (clientY) => {
                lastSidebarY = clientY;
                if (!hoverRaf) {
                  hoverRaf = requestAnimationFrame(() => {
                    hoverRaf = 0;
                    syncVisibleSidebarActionCapsule(lastSidebarY);
                  });
                }
                if (hoverFollowTimer) clearTimeout(hoverFollowTimer);
                hoverFollowTimer = setTimeout(() => {
                  hoverFollowTimer = null;
                  syncVisibleSidebarActionCapsule(lastSidebarY);
                }, 48);
              };

              document.addEventListener("pointermove", (ev) => {
                const targetEl = ev.target && ev.target.nodeType === 1 ? ev.target : null;
                if (!targetEl) return;
                if (targetEl.closest('[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')) {
                  return;
                }
                if (targetEl.closest('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"][aria-label="Sidebar"]')) {
                  scheduleSidebarActionSync(ev.clientY);
                } else if (document.querySelector("[data-shittim-sidebar-actions='1']")) {
                  if (hoverFollowTimer) {
                    clearTimeout(hoverFollowTimer);
                    hoverFollowTimer = null;
                  }
                  clearSidebarActionTags();
                }
              }, { capture: true, passive: true });

              document.addEventListener("mouseleave", () => {
                if (hoverFollowTimer) {
                  clearTimeout(hoverFollowTimer);
                  hoverFollowTimer = null;
                }
                clearSidebarActionTags();
              });
            }

            applyLayer(true);
          })();
        `;

        void win.webContents.executeJavaScript(script).catch(() => {});
    };

    const onConsoleMessage = (_ev, _level, message) => {
        if (typeof message !== "string" || !message.startsWith("__SHITTIM_AVATAR_QUERY__:")) {
            return;
        }
        try {
            const q = JSON.parse(message.slice("__SHITTIM_AVATAR_QUERY__:".length));
            const res = resolveConversationModel(q);
            if (!win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
                const call = `window.__shittimSetConvModel && window.__shittimSetConvModel(${JSON.stringify(q.key || "")}, ${JSON.stringify(res.modelName || "")}, ${Boolean(res.foundDb)});`;
                void win.webContents.executeJavaScript(call).catch(() => {});
            }
        } catch (_) {
            // Ignore malformed query
        }
    };
    win.webContents.on("console-message", onConsoleMessage);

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
                    win.webContents.off("console-message", onConsoleMessage);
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
 * @param {boolean} initialIsNight
 * @param {string} schaleUrl
 */
function buildSettingsPanelHtml(cfg, initialIsNight, schaleUrl) {
    const safeCfg = JSON.stringify(cfg);
    const safeHostIsDark = Boolean(
        electron_1.nativeTheme && typeof electron_1.nativeTheme.shouldUseDarkColors === "boolean"
            ? electron_1.nativeTheme.shouldUseDarkColors
            : initialIsNight
    );
    const safeSchaleUrl = JSON.stringify(schaleUrl || "");
    return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="${initialIsNight ? "night" : "day"}">
<head>
  <meta charset="UTF-8" />
  <title>SHITTIM_SETTINGS</title>
  <style>
    :root {
      --backdrop: rgba(191, 231, 251, 0.28);
      --panel-bg: rgba(255, 255, 255, 0.88);
      --panel-border: rgba(74, 174, 255, 0.34);
      --panel-shadow: 0 22px 54px rgba(28, 86, 150, 0.20), inset 0 1px 0 rgba(255, 255, 255, 0.90);
      --row-bg: rgba(242, 248, 255, 0.72);
      --row-border: rgba(74, 174, 255, 0.20);
      --accent: #4AAEFF;
      --accent-strong: #1E8FEA;
      --accent-sub: #FF9EC7;
      --accent-soft: rgba(74, 174, 255, 0.14);
      --text-primary: #14263D;
      --text-secondary: #4A6585;
      --text-muted: #7A91AB;
      --text-on-accent: #FFFFFF;
      --top-bar: linear-gradient(90deg, #4AAEFF, #FF9EC7);
    }
    :root[data-theme="night"] {
      --backdrop: rgba(6, 10, 30, 0.48);
      --panel-bg: rgba(16, 24, 54, 0.92);
      --panel-border: rgba(124, 200, 255, 0.30);
      --panel-shadow: 0 22px 54px rgba(0, 4, 18, 0.65), inset 0 1px 0 rgba(190, 225, 255, 0.14);
      --row-bg: rgba(22, 34, 72, 0.62);
      --row-border: rgba(124, 200, 255, 0.18);
      --accent: #6EE7FF;
      --accent-strong: #9CF0FF;
      --accent-sub: #B9A6FF;
      --accent-soft: rgba(110, 231, 255, 0.14);
      --text-primary: #E8F1FF;
      --text-secondary: #A9BEDD;
      --text-muted: #7489AD;
      --text-on-accent: #071230;
      --top-bar: linear-gradient(90deg, #6EE7FF, #B9A6FF);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      background: var(--backdrop);
      backdrop-filter: blur(6px);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      color: var(--text-primary);
      user-select: none;
    }
    .panel {
      position: relative;
      width: 452px;
      max-width: calc(100vw - 32px);
      background-color: var(--panel-bg);
      background-image:
        linear-gradient(var(--accent), var(--accent)), linear-gradient(var(--accent), var(--accent)),
        linear-gradient(var(--accent), var(--accent)), linear-gradient(var(--accent), var(--accent)),
        linear-gradient(var(--accent), var(--accent)), linear-gradient(var(--accent), var(--accent)),
        linear-gradient(var(--accent), var(--accent)), linear-gradient(var(--accent), var(--accent));
      background-size: 12px 2px, 2px 12px, 12px 2px, 2px 12px, 12px 2px, 2px 12px, 12px 2px, 2px 12px;
      background-position: 0 0, 0 0, 100% 0, 100% 0, 0 100%, 0 100%, 100% 100%, 100% 100%;
      background-repeat: no-repeat;
      border: 1px solid var(--panel-border);
      border-radius: 12px;
      box-shadow: var(--panel-shadow);
      padding: 20px 22px 16px;
      overflow: hidden;
      animation: popIn 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .panel::before {
      content: "";
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 4px;
      background: var(--top-bar);
    }
    @keyframes popIn {
      from { opacity: 0; transform: translateY(-8px) scale(0.97); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--row-border);
      margin-bottom: 14px;
    }
    .title-wrap { display: flex; flex-direction: column; gap: 3px; }
    .title-row { display: flex; align-items: center; gap: 8px; }
    .schale-icon {
      width: 18px;
      height: 22px;
      background-color: var(--accent-strong);
      -webkit-mask-size: contain;
      mask-size: contain;
      -webkit-mask-repeat: no-repeat;
      mask-repeat: no-repeat;
      -webkit-mask-position: center;
      mask-position: center;
      flex-shrink: 0;
      display: none;
    }
    .title {
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 0.5px;
      color: var(--text-primary);
    }
    .subtitle { font-size: 11px; color: var(--text-muted); }
    .close-btn {
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      color: var(--text-secondary);
      width: 28px;
      height: 28px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.15s ease;
    }
    .close-btn:hover { background: var(--accent-soft); color: var(--accent-strong); border-color: var(--panel-border); }
    .section { margin-bottom: 14px; }
    .section:last-of-type { margin-bottom: 8px; }
    .section-label {
      position: relative;
      isolation: isolate;
      display: inline-block;
      font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
      font-size: 10.5px;
      font-weight: 700;
      color: var(--accent-strong);
      letter-spacing: 0.8px;
      margin-bottom: 8px;
      padding: 2px 10px;
      text-transform: uppercase;
    }
    .section-label::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      background: var(--accent-soft);
      border: 1px solid var(--row-border);
      border-radius: 3px;
      transform: skewX(-12deg);
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      border-radius: 8px;
      padding: 9px 12px;
      margin-bottom: 8px;
    }
    .row-info { display: flex; flex-direction: column; gap: 2px; }
    .row-title { font-size: 13px; font-weight: 600; color: var(--text-primary); }
    .row-desc { font-size: 11px; color: var(--text-secondary); }
    .btn {
      border: 1px solid var(--accent);
      background: var(--accent);
      color: var(--text-on-accent);
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.15s ease;
    }
    .btn:hover { filter: brightness(1.06); }
    .btn.is-off {
      border-color: var(--row-border);
      background: transparent;
      color: var(--text-secondary);
    }
    .btn.is-off:hover { background: var(--accent-soft); color: var(--text-primary); }
    .seg-group {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 10px;
    }
    .seg-btn {
      position: relative;
      isolation: isolate;
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 8px 6px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s ease;
      text-align: center;
    }
    .seg-btn::before {
      content: "";
      position: absolute;
      inset: 0 2px;
      z-index: -1;
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      border-radius: 4px;
      transform: skewX(-12deg);
      transition: all 0.15s ease;
    }
    .seg-btn:hover { color: var(--text-primary); }
    .seg-btn:hover::before { background: var(--accent-soft); }
    .seg-btn.active {
      color: var(--text-on-accent);
      font-weight: 700;
    }
    .seg-btn.active::before {
      border-color: var(--accent);
      background: linear-gradient(100deg, var(--accent) 0 85%, var(--accent-sub) 85% 100%);
    }
    .slider-wrap {
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      border-radius: 8px;
      padding: 9px 12px 7px;
      margin-bottom: 8px;
    }
    .slider-head {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 500;
      margin-bottom: 6px;
      color: var(--text-primary);
    }
    input[type="range"] {
      width: 100%;
      accent-color: var(--accent);
      cursor: pointer;
    }
    .ticks {
      display: flex;
      justify-content: space-between;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 9.5px;
      color: var(--text-muted);
      margin-top: 2px;
    }
    .footer {
      text-align: right;
      font-size: 11px;
      color: var(--text-muted);
      padding-top: 4px;
    }
  </style>
</head>
<body>
  <div class="panel" id="panelCard">
    <div class="header">
      <div class="title-wrap">
        <div class="title-row">
          <div class="schale-icon" id="schaleIcon"></div>
          <div class="title">SHITTIM CHEST OS // 控制面板</div>
        </div>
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
      <div class="section-label">主题与背景</div>
      <div class="seg-group" id="modeGroup">
        <button class="seg-btn" data-mode="auto">跟随主题</button>
        <button class="seg-btn" data-mode="day">指定白天</button>
        <button class="seg-btn" data-mode="night">指定黑夜</button>
        <button class="seg-btn" data-mode="off">关闭背景</button>
      </div>
      <div class="slider-wrap">
        <div class="slider-head">
          <span>阿罗娜背景透明度（实时预览）</span>
          <span id="opacityValue">42%</span>
        </div>
        <input type="range" id="opacityRange" min="5" max="100" step="1" />
        <div class="ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>
      </div>
      <div class="slider-wrap">
        <div class="slider-head">
          <span>UI 组件背景透明度（侧边栏 / Overview / 输入框 / 气泡）</span>
          <span id="uiOpacityValue">78%</span>
        </div>
        <input type="range" id="uiOpacityRange" min="0" max="100" step="1" />
        <div class="ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>
      </div>
      <div class="row">
        <div class="row-info">
          <div class="row-title">磨砂质感</div>
          <div class="row-desc">标准为分层磨砂玻璃；轻量关闭模糊以获最高帧率</div>
        </div>
        <button class="btn" id="toggleGlassBtn"></button>
      </div>
    </div>

    <div class="section">
      <div class="section-label">对话外观</div>
      <div class="row">
        <div class="row-info">
          <div class="row-title">显示 Gemini 头像</div>
          <div class="row-desc">在 AI 回复上方显示光环头像与斜切模型标签</div>
        </div>
        <button class="btn" id="toggleAvatarBtn"></button>
      </div>
    </div>

    <div class="footer">按 Esc 或点击空白区域关闭</div>
  </div>

  <script>
    const state = ${safeCfg};
    const hostIsDark = ${safeHostIsDark};
    const schaleUrl = ${safeSchaleUrl};

    if (schaleUrl) {
      const iconEl = document.getElementById("schaleIcon");
      iconEl.style.display = "block";
      iconEl.style.webkitMaskImage = 'url("' + schaleUrl + '")';
      iconEl.style.maskImage = 'url("' + schaleUrl + '")';
    }

    const sendCmd = (cmd, payload = {}) => {
      console.log("__SHITTIM_CMD__:" + JSON.stringify({ cmd, ...payload }));
    };

    const syncThemeAttr = () => {
      const isNight = state.backgroundMode === "night" ? true : state.backgroundMode === "day" ? false : hostIsDark;
      document.documentElement.setAttribute("data-theme", isNight ? "night" : "day");
    };

    const renderState = () => {
      syncThemeAttr();
      document.getElementById("shortcutLabel").textContent = state.shortcut || "Ctrl+Shift+A";

      const toggleBtn = document.getElementById("toggleBootBtn");
      toggleBtn.textContent = state.bootEnabled ? "已启用" : "已禁用";
      toggleBtn.classList.toggle("is-off", !state.bootEnabled);

      const toggleGlassBtn = document.getElementById("toggleGlassBtn");
      const isLite = state.glassLevel === "lite";
      toggleGlassBtn.textContent = isLite ? "轻量无模糊" : "标准磨砂";
      toggleGlassBtn.classList.toggle("is-off", isLite);

      const toggleAvatarBtn = document.getElementById("toggleAvatarBtn");
      const avatarOn = state.showGeminiAvatar !== false;
      toggleAvatarBtn.textContent = avatarOn ? "已启用" : "已禁用";
      toggleAvatarBtn.classList.toggle("is-off", !avatarOn);

      document.querySelectorAll("#modeGroup .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.mode === state.backgroundMode);
      });

      const pct = Math.round((state.backgroundOpacity ?? 0.42) * 100);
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
    document.getElementById("toggleGlassBtn").addEventListener("click", () => {
      state.glassLevel = state.glassLevel === "lite" ? "standard" : "lite";
      renderState();
      sendCmd("updateConfig", { glassLevel: state.glassLevel });
    });
    document.getElementById("toggleAvatarBtn").addEventListener("click", () => {
      state.showGeminiAvatar = state.showGeminiAvatar === false;
      renderState();
      sendCmd("updateConfig", { showGeminiAvatar: state.showGeminiAvatar });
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

        const html = buildSettingsPanelHtml(cfg, resolveEffectiveIsNight(cfg), getDecorDataUrls().schale);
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
