"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initShittimRuntime = initShittimRuntime;
exports.attachLoadingOverlay = attachLoadingOverlay;
exports.getSessionWindowIcon = getSessionWindowIcon;
exports.getSessionWindowIconPath = getSessionWindowIconPath;
exports.getSessionTrayIcon = getSessionTrayIcon;
exports.getLocalizedAppDisplayName = getLocalizedAppDisplayName;
exports.applyRandomTaskbarIcon = applyRandomTaskbarIcon;
exports.healPollutedStartMenuShortcut = healPollutedStartMenuShortcut;

const electron_1 = require("electron");
const fs = require("fs");
const path = require("path");
const os = require("os");

/**
 * 推导默认运行时目录与素材目录：
 * - 生产插件布局（runtime/loadingOverlay.js）：同级存在 shittim-chest.html 与 assets/
 * - 仓库开发布局（src/loadingOverlay.patch.js）：同级存在 shittim-chest.html，上级存在 assets/
 */
function resolveDefaultRuntimePaths() {
    const prodHtml = path.join(__dirname, "shittim-chest.html");
    const prodAssets = path.join(__dirname, "assets");
    if (fs.existsSync(prodAssets)) {
        return {
            runtimeDir: __dirname,
            htmlPath: prodHtml,
            assetsDir: prodAssets,
        };
    }
    return {
        runtimeDir: __dirname,
        htmlPath: prodHtml,
        assetsDir: path.resolve(__dirname, "..", "assets"),
    };
}

const defaultPaths = resolveDefaultRuntimePaths();

/**
 * 运行时上下文：由 ASAR 引导垫片（loader-shim.js）在确认插件已启用后通过 initShittimRuntime 注入。
 */
const runtimeContext = {
    pluginRoot: "",
    runtimeDir: defaultPaths.runtimeDir,
    htmlPath: defaultPaths.htmlPath,
    assetsDir: defaultPaths.assetsDir,
    isDevMode: false,
    devRepoRoot: "",
    loaderVersion: 1,
    version: "1.8.1",
    hostBridge: null,
};

/**
 * Antigravity 原生进程 AUMID（与安装包快捷方式一致）。
 * Electron 44 的 windows_toast_activator.cc 在触发通知时会将进程级 AUMID 同步写入开始菜单 Antigravity.lnk；
 * 因此进程级必须始终保持原版 AUMID，绝不能传入什亭窗口级 AUMID，避免开始菜单彩虹 A 快捷方式劫持任务栏。
 */
const OFFICIAL_PROCESS_APP_USER_MODEL_ID = "com.google.antigravity";

/** 进程级 AUMID 解耦幂等标记 */
let processAumidDecoupled = false;

/** 开始菜单受污染快捷方式洗白幂等标记 */
let pollutedStartMenuShortcutHealed = false;

/** 记录所有已挂载的窗口同步回调，修改设置后可实时广播至所有打开的窗口 */
const activeWindowControllers = new Set();

/** 记录所有已打开的 Ctrl+Shift+A 悬浮面板同步回调（外部 Sidecar 改配置时联动刷新） */
const activePanelSyncers = new Set();

/** 最近一次已广播的配置序列化指纹，防止外部 fs.watch 产生重复广播 */
let lastBroadcastConfigJson = "";

/** 外部配置文件监听器幂等标志 */
let configWatcherStarted = false;

/** 缓存已解析的背景图 Data URL，避免重复读取大文件 */
let cachedBgDataUrls = null;

/** 缓存已解析的 Arona / Plana 头像 Data URL */
let cachedAvatarDataUrls = null;

/** 缓存已解析的夏莱徽标 / 光环 Data URL */
let cachedDecorDataUrls = null;

/** 缓存已读取的光标特效精简运行时源码（避免每次同步配置重复读盘） */
let cachedCursorFxRuntimeScript = null;

/** 当前进程会话级随机任务栏与托盘图标信息（同一次启动内多窗口保持一致） */
let cachedSessionTaskbarIconInfo = undefined;

/** 缓存已解析的本地化软件显示名（仅在 app ready 后固化，避免过早读取空 locale） */
let cachedLocalizedAppDisplayName = "";

/**
 * 解析外置素材文件的绝对路径
 * @param {string} fileName
 * @returns {string}
 */
function resolveAssetPath(fileName) {
    if (!fileName) return "";
    const baseDir = runtimeContext.assetsDir || defaultPaths.assetsDir;
    return path.join(baseDir, fileName);
}

/**
 * 由 loader-shim.js 调用：注入外置插件上下文并按需触发早期 Win32 AppUserModelID 绑定
 * @param {object} ctx
 */
function initShittimRuntime(ctx) {
    if (ctx && typeof ctx === "object") {
        const prevAssetsDir = runtimeContext.assetsDir;
        if (typeof ctx.pluginRoot === "string") runtimeContext.pluginRoot = ctx.pluginRoot;
        if (typeof ctx.runtimeDir === "string" && ctx.runtimeDir) runtimeContext.runtimeDir = ctx.runtimeDir;
        if (typeof ctx.htmlPath === "string" && ctx.htmlPath) runtimeContext.htmlPath = ctx.htmlPath;
        if (typeof ctx.assetsDir === "string" && ctx.assetsDir) runtimeContext.assetsDir = ctx.assetsDir;
        if (typeof ctx.isDevMode === "boolean") runtimeContext.isDevMode = ctx.isDevMode;
        if (typeof ctx.devRepoRoot === "string") runtimeContext.devRepoRoot = ctx.devRepoRoot;
        if (typeof ctx.loaderVersion === "number") runtimeContext.loaderVersion = ctx.loaderVersion;
        if (typeof ctx.version === "string" && ctx.version) runtimeContext.version = ctx.version;
        if (ctx.hostBridge && typeof ctx.hostBridge === "object") runtimeContext.hostBridge = ctx.hostBridge;

        // 若运行期素材目录发生切换，清空 Data URL 缓存以确保读取最新目录
        if (prevAssetsDir !== runtimeContext.assetsDir) {
            cachedBgDataUrls = null;
            cachedAvatarDataUrls = null;
            cachedDecorDataUrls = null;
        }
        cachedCursorFxRuntimeScript = null;
    }

    // 仅在确认插件启用且完成 initShittimRuntime 后解耦进程级 AUMID、洗白受污染快捷方式并初始化窗口级 v5 图标信息
    if (process.platform === "win32") {
        try {
            ensureProcessAumidDecoupled();
            resolveSessionTaskbarIconInfo();
        }
        catch (_) {
            // Ignore non-Electron or standalone syntax checks
        }
    }
}

const DEFAULT_CONFIG = {
    bootEnabled: true,
    shortcut: "Ctrl+Shift+A",
    shortcutVersion: 2,
    backgroundMode: "auto", // "auto" | "day" | "night" | "off"
    backgroundOpacity: 0.60,
    uiPanelOpacity: 0.88,
    glassLevel: "standard", // "standard" | "lite"
    showGeminiAvatar: true,
    showComposerDoodles: true,
    showThemeDecorations: true,
    sidebarAnimation: "lite", // "lite" | "full"
    cursorFxEnabled: true,
    cursorFxClickEnabled: true,
    cursorFxTrailEnabled: true,
    cursorFxTrailAlways: false,
    cursorFxColorMode: "auto", // "auto" | "arona" | "plana" | "custom"
    cursorFxCustomColor: "#4ca7ff",
    cursorFxScale: 1.0,
    cursorFxOpacity: 0.90,
};

/**
 * 读取任务栏图标二进制数据
 * @param {string} fileName
 */
function loadTaskbarIconBuffer(fileName) {
    const filePath = resolveAssetPath(fileName);
    if (filePath && fs.existsSync(filePath)) {
        try {
            return fs.readFileSync(filePath);
        }
        catch (_) {
            // Ignore read failure
        }
    }
    return null;
}

/**
 * 将 NativeImage 转为标准 Windows 32bpp 透明 DIB/BMP 帧（BITMAPINFOHEADER + 底向上 BGRA + 1bpp AND 掩码）
 * 供 16~128px 任务栏/壳层图标使用，确保 Win10 Explorer 与 RelaunchIconResource 100% 兼容。
 * @param {import('electron').NativeImage} img
 * @param {number} w
 * @param {number} h
 * @returns {Buffer | null}
 */
function buildDibFrameFromNativeImage(img, w, h) {
    try {
        if (!img || typeof img.toBitmap !== "function") {
            return null;
        }
        const bmp = img.toBitmap();
        if (!Buffer.isBuffer(bmp) || bmp.length !== w * h * 4) {
            return null;
        }
        const headerSize = 40;
        const xorSize = w * h * 4;
        const andRowBytes = Math.ceil(w / 32) * 4;
        const andSize = andRowBytes * h;
        const out = Buffer.alloc(headerSize + xorSize + andSize);

        out.writeUInt32LE(headerSize, 0); // biSize
        out.writeInt32LE(w, 4); // biWidth
        out.writeInt32LE(h * 2, 8); // biHeight = XOR + AND
        out.writeUInt16LE(1, 12); // biPlanes
        out.writeUInt16LE(32, 14); // biBitCount
        out.writeUInt32LE(0, 16); // biCompression = BI_RGB
        out.writeUInt32LE(xorSize + andSize, 20); // biSizeImage

        for (let y = 0; y < h; y += 1) {
            const srcY = h - 1 - y;
            for (let x = 0; x < w; x += 1) {
                const srcOff = (srcY * w + x) * 4;
                const dstOff = headerSize + (y * w + x) * 4;
                let b = bmp[srcOff];
                let g = bmp[srcOff + 1];
                let r = bmp[srcOff + 2];
                const a = bmp[srcOff + 3];
                if (a > 0 && a < 255) {
                    b = Math.min(255, Math.round((b * 255) / a));
                    g = Math.min(255, Math.round((g * 255) / a));
                    r = Math.min(255, Math.round((r * 255) / a));
                }
                out[dstOff] = b;
                out[dstOff + 1] = g;
                out[dstOff + 2] = r;
                out[dstOff + 3] = a;
                if (a === 0) {
                    const andOff = headerSize + xorSize + y * andRowBytes + (x >> 3);
                    out[andOff] |= 0x80 >> (x & 7);
                }
            }
        }
        return out;
    }
    catch (_) {
        return null;
    }
}

/**
 * 将多个分辨率的 DIB/PNG 帧封装为标准 Windows 多帧 .ico Buffer（16~128px DIB + 256px PNG）
 * @param {Array<Buffer | { w: number, h: number, buf: Buffer, isDib?: boolean }>} frameItems
 * @returns {Buffer}
 */
function buildMultiResIcoBuffer(frameItems) {
    const validEntries = [];
    for (let i = 0; i < frameItems.length; i += 1) {
        const item = frameItems[i];
        if (Buffer.isBuffer(item)) {
            if (item.length < 24) continue;
            if (item[0] !== 0x89 || item[1] !== 0x50 || item[2] !== 0x4e || item[3] !== 0x47) continue;
            const w = item.readUInt32BE(16);
            const h = item.readUInt32BE(20);
            if (w <= 0 || h <= 0) continue;
            validEntries.push({ w, h, buf: item });
        }
        else if (item && Buffer.isBuffer(item.buf) && item.w > 0 && item.h > 0) {
            if (item.isDib) {
                if (item.buf.length < 40) continue;
                validEntries.push({ w: item.w, h: item.h, buf: item.buf });
            }
            else {
                if (item.buf.length < 24) continue;
                if (item.buf[0] !== 0x89 || item.buf[1] !== 0x50 || item.buf[2] !== 0x4e || item.buf[3] !== 0x47) continue;
                validEntries.push({ w: item.w, h: item.h, buf: item.buf });
            }
        }
    }
    if (validEntries.length === 0) {
        return Buffer.alloc(0);
    }

    const header = Buffer.alloc(6);
    header.writeUInt16LE(0, 0); // Reserved
    header.writeUInt16LE(1, 2); // Resource Type: 1 = ICON
    header.writeUInt16LE(validEntries.length, 4); // Image count

    const dirBuffers = [];
    let dataOffset = 6 + validEntries.length * 16;
    for (let i = 0; i < validEntries.length; i += 1) {
        const entry = validEntries[i];
        const dir = Buffer.alloc(16);
        dir.writeUInt8(entry.w >= 256 ? 0 : entry.w & 0xff, 0);
        dir.writeUInt8(entry.h >= 256 ? 0 : entry.h & 0xff, 1);
        dir.writeUInt8(0, 2); // ColorCount
        dir.writeUInt8(0, 3); // Reserved
        dir.writeUInt16LE(1, 4); // Planes
        dir.writeUInt16LE(32, 6); // BitCount (32bpp ARGB)
        dir.writeUInt32LE(entry.buf.length, 8); // BytesInRes
        dir.writeUInt32LE(dataOffset, 12); // ImageOffset
        dirBuffers.push(dir);
        dataOffset += entry.buf.length;
    }

    return Buffer.concat([header, ...dirBuffers, ...validEntries.map((e) => e.buf)]);
}

/**
 * 为指定 PNG Buffer 生成 Win10 混合多帧 .ico（16~128px DIB + 256px PNG）并落盘
 * @param {string} fileName
 * @param {Buffer} sourcePngBuf
 * @returns {string}
 */
function ensureIcoFileOnDisk(fileName, sourcePngBuf) {
    try {
        let baseDir = os.tmpdir();
        try {
            if (electron_1.app && typeof electron_1.app.getPath === "function") {
                baseDir = electron_1.app.getPath("userData") || baseDir;
            }
        }
        catch (_) {
            // Fallback to tmpdir
        }
        const iconDir = path.join(baseDir, "shittim-icons");
        const icoPath = path.join(iconDir, fileName);

        const baseImg = electron_1.nativeImage && typeof electron_1.nativeImage.createFromBuffer === "function"
            ? electron_1.nativeImage.createFromBuffer(sourcePngBuf)
            : null;
        const targetSizes = [16, 32, 48, 64, 128, 256];
        const icoFrames = [];

        if (baseImg && typeof baseImg.isEmpty === "function" && !baseImg.isEmpty() && typeof baseImg.resize === "function") {
            for (let i = 0; i < targetSizes.length; i += 1) {
                const sz = targetSizes[i];
                try {
                    const resized = baseImg.resize({ width: sz, height: sz, quality: "best" });
                    if (resized && !resized.isEmpty()) {
                        // 256px 用 PNG 压缩，16~128px 优先用标准 32bpp DIB 以兼容 Win10 任务栏与壳层提取
                        if (sz < 256) {
                            const dib = buildDibFrameFromNativeImage(resized, sz, sz);
                            if (dib) {
                                icoFrames.push({ w: sz, h: sz, buf: dib, isDib: true });
                                continue;
                            }
                        }
                        const png = resized.toPNG();
                        if (Buffer.isBuffer(png) && png.length >= 24) {
                            icoFrames.push({ w: sz, h: sz, buf: png, isDib: false });
                        }
                    }
                }
                catch (_) {
                    // Skip failed size and keep other resolutions
                }
            }
        }
        if (icoFrames.length === 0) {
            icoFrames.push(sourcePngBuf);
        }

        const icoBuf = buildMultiResIcoBuffer(icoFrames);
        if (!icoBuf || icoBuf.length === 0) {
            return "";
        }

        fs.mkdirSync(iconDir, { recursive: true });
        let needWrite = true;
        if (fs.existsSync(icoPath)) {
            try {
                const existingBuf = fs.readFileSync(icoPath);
                if (existingBuf.equals(icoBuf)) {
                    needWrite = false;
                }
            }
            catch (_) {
                needWrite = true;
            }
        }
        if (needWrite) {
            fs.writeFileSync(icoPath, icoBuf);
        }
        return icoPath;
    }
    catch (_) {
        return "";
    }
}

/**
 * 判断快捷方式中记录的 AppUserModelID 是否为旧版什亭之匣写入的污染值
 * @param {unknown} appId
 * @returns {boolean}
 */
function isPollutedShittimAppUserModelId(appId) {
    return typeof appId === "string"
        && /^(?:Google\.Antigravity\.Shittim|com\.google\.antigravity\.shittim)\./i.test(appId.trim());
}

/**
 * 清理旧版因进程级 AUMID 与窗口级共用导致被 Electron ToastActivator 自动改写的开始菜单快捷方式：
 * 仅当检测到目标 .lnk 的 appUserModelId 确实为什亭旧版 ID 时，才通过 read-merge-write 还原为官方 com.google.antigravity，
 * 保留原有的 target、cwd、args、description、icon 与 toastActivatorClsid，绝不触碰未被污染的快捷方式。
 * @returns {boolean} 是否实际执行了洗白写入
 */
function healPollutedStartMenuShortcut() {
    if (process.platform !== "win32" || pollutedStartMenuShortcutHealed) {
        return false;
    }
    const shellApi = electron_1 && electron_1.shell;
    if (!shellApi
        || typeof shellApi.readShortcutLink !== "function"
        || typeof shellApi.writeShortcutLink !== "function") {
        return false;
    }
    pollutedStartMenuShortcutHealed = true;

    let appDataDir = typeof process.env.APPDATA === "string" ? process.env.APPDATA.trim() : "";
    if (!appDataDir) {
        try {
            if (electron_1.app && typeof electron_1.app.getPath === "function") {
                appDataDir = electron_1.app.getPath("appData") || "";
            }
        }
        catch (_) {
            appDataDir = "";
        }
    }
    if (!appDataDir) {
        appDataDir = path.join(os.homedir(), "AppData", "Roaming");
    }

    const candidates = [
        path.join(appDataDir, "Microsoft", "Windows", "Start Menu", "Programs", "Antigravity.lnk"),
        path.join(appDataDir, "Microsoft", "Windows", "Start Menu", "Programs", "Antigravity", "Antigravity.lnk"),
    ];

    let healedAny = false;
    for (let i = 0; i < candidates.length; i += 1) {
        const lnkPath = candidates[i];
        if (!fs.existsSync(lnkPath)) continue;
        try {
            const existing = shellApi.readShortcutLink(lnkPath);
            if (!existing || !isPollutedShittimAppUserModelId(existing.appUserModelId)) {
                continue;
            }
            const updateDetails = {
                target: existing.target || process.execPath,
                appUserModelId: OFFICIAL_PROCESS_APP_USER_MODEL_ID,
            };
            if (typeof existing.cwd === "string" && existing.cwd) {
                updateDetails.cwd = existing.cwd;
            }
            if (typeof existing.args === "string") {
                updateDetails.args = existing.args;
            }
            if (typeof existing.description === "string") {
                updateDetails.description = existing.description;
            }
            if (typeof existing.icon === "string" && existing.icon.trim()) {
                updateDetails.icon = existing.icon;
                if (typeof existing.iconIndex === "number") {
                    updateDetails.iconIndex = existing.iconIndex;
                }
            }
            if (typeof existing.toastActivatorClsid === "string" && existing.toastActivatorClsid) {
                updateDetails.toastActivatorClsid = existing.toastActivatorClsid;
            }
            if (shellApi.writeShortcutLink(lnkPath, "update", updateDetails)) {
                healedAny = true;
            }
        }
        catch (_) {
            // Ignore shortcut read/write errors so startup is never blocked
        }
    }
    return healedAny;
}

/**
 * 将进程级 AUMID 固定解耦为官方 com.google.antigravity，并洗白旧版污染的开始菜单快捷方式。
 * 这样即使后续任意模块触发 Windows Toast 通知，Electron 也只会把原版 ID 写入 .lnk，永不劫持窗口级 v5 图标。
 */
function ensureProcessAumidDecoupled() {
    if (process.platform !== "win32") return;
    if (!processAumidDecoupled && electron_1 && electron_1.app && typeof electron_1.app.setAppUserModelId === "function") {
        try {
            electron_1.app.setAppUserModelId(OFFICIAL_PROCESS_APP_USER_MODEL_ID);
            processAumidDecoupled = true;
        }
        catch (_) {
            // Ignore AppUserModelId override failures
        }
    }
    healPollutedStartMenuShortcut();
}

/**
 * 在主进程每次启动时 50/50 随机择一初始化窗口与托盘图标信息（并生成 Win10 混合多帧 .ico 与原生 NativeImage）
 */
function resolveSessionTaskbarIconInfo() {
    if (cachedSessionTaskbarIconInfo !== undefined) {
        return cachedSessionTaskbarIconInfo;
    }
    ensureProcessAumidDecoupled();
    const candidates = [
        {
            idx: 0,
            fileName: "WorldRaid_Icon_Siddim_01.png",
            icoName: "siddim_01_v5.ico",
            appId: "Google.Antigravity.Shittim.Siddim01.v5",
        },
        {
            idx: 1,
            fileName: "WorldRaid_Icon_Siddim_02.png",
            icoName: "siddim_02_v5.ico",
            appId: "Google.Antigravity.Shittim.Siddim02.v5",
        },
    ];
    const firstIdx = Math.random() < 0.5 ? 0 : 1;
    const ordered = [candidates[firstIdx], candidates[1 - firstIdx]];

    for (let i = 0; i < ordered.length; i += 1) {
        const item = ordered[i];
        const buf = loadTaskbarIconBuffer(item.fileName);
        if (!buf || buf.length === 0) continue;
        try {
            if (!electron_1.nativeImage || typeof electron_1.nativeImage.createFromBuffer !== "function") {
                continue;
            }
            const baseImg = electron_1.nativeImage.createFromBuffer(buf);
            if (!baseImg || typeof baseImg.isEmpty !== "function" || baseImg.isEmpty()) {
                continue;
            }
            const icoPath = ensureIcoFileOnDisk(item.icoName, buf);

            let iconImg = null;
            if (icoPath && typeof electron_1.nativeImage.createFromPath === "function") {
                try {
                    const fromIco = electron_1.nativeImage.createFromPath(icoPath);
                    if (fromIco && typeof fromIco.isEmpty === "function" && !fromIco.isEmpty()) {
                        iconImg = fromIco;
                    }
                }
                catch (_) {
                    iconImg = null;
                }
            }
            if (!iconImg) {
                iconImg = baseImg;
            }

            let trayImg = baseImg;
            if (typeof baseImg.resize === "function") {
                try {
                    const resizedTray = baseImg.resize({ width: 32, height: 32, quality: "best" });
                    if (resizedTray && !resizedTray.isEmpty()) {
                        trayImg = resizedTray;
                    }
                }
                catch (_) {
                    trayImg = baseImg;
                }
            }

            ensureProcessAumidDecoupled();

            cachedSessionTaskbarIconInfo = {
                idx: item.idx,
                appId: item.appId,
                icoPath,
                iconImg,
                trayImg,
            };
            return cachedSessionTaskbarIconInfo;
        }
        catch (_) {
            // Try next candidate
        }
    }

    cachedSessionTaskbarIconInfo = null;
    return null;
}

/**
 * 供 dist/utils.js 在创建 BaseWindow 时直接传入多分辨率 .ico 路径（win32）或 NativeImage
 * @returns {import('electron').NativeImage | string}
 */
function getSessionWindowIcon() {
    const info = resolveSessionTaskbarIconInfo();
    if (!info) return "";
    if (process.platform === "win32" && info.icoPath) {
        return info.icoPath;
    }
    return info.iconImg || info.icoPath || "";
}

/**
 * 供 dist/utils.js 在创建 BaseWindow 时读取本次会话随机多分辨率 .ico 路径
 * @returns {string}
 */
function getSessionWindowIconPath() {
    const info = resolveSessionTaskbarIconInfo();
    return info && info.icoPath ? info.icoPath : "";
}

/**
 * 供 dist/tray.js 创建系统托盘时同步获取本次会话随机蓝匣/紫匣图标
 */
function getSessionTrayIcon() {
    const info = resolveSessionTaskbarIconInfo();
    return info && info.trayImg ? info.trayImg : null;
}

/**
 * 解析面向 Windows 壳层的本地化软件显示名称（中文系统显示「什亭之匣」，其余语言显示「Shittim Chest」）。
 * 注意：仅用于窗口标题、任务栏属性与系统托盘提示，绝不修改 app.setName()，以免影响 userData 路径与协议注册。
 * @returns {string}
 */
function getLocalizedAppDisplayName() {
    if (cachedLocalizedAppDisplayName) {
        return cachedLocalizedAppDisplayName;
    }

    const isAppReady = !electron_1.app
        || typeof electron_1.app.isReady !== "function"
        || electron_1.app.isReady();
    let detectedLocale = "";

    // 1. 优先读取 Windows 系统显示语言（避免仅修改区域格式时误判）
    try {
        if (electron_1.app && typeof electron_1.app.getPreferredSystemLanguages === "function") {
            const preferredList = electron_1.app.getPreferredSystemLanguages();
            if (Array.isArray(preferredList)) {
                const firstValid = preferredList.find((item) => typeof item === "string" && item.trim());
                if (firstValid) {
                    detectedLocale = firstValid.trim();
                }
            }
        }
    }
    catch (_) {
        // Ignore unavailable preferred system language API
    }

    // 2. 仅在 app ready 后读取 Electron 系统/应用区域设置，避免早期启动阶段返回空字符串并固化
    if (!detectedLocale && isAppReady) {
        try {
            if (electron_1.app && typeof electron_1.app.getSystemLocale === "function") {
                const sysLocale = electron_1.app.getSystemLocale();
                if (typeof sysLocale === "string" && sysLocale.trim()) {
                    detectedLocale = sysLocale.trim();
                }
            }
        }
        catch (_) {
            // Ignore unavailable getSystemLocale API
        }
        if (!detectedLocale) {
            try {
                if (electron_1.app && typeof electron_1.app.getLocale === "function") {
                    const appLocale = electron_1.app.getLocale();
                    if (typeof appLocale === "string" && appLocale.trim()) {
                        detectedLocale = appLocale.trim();
                    }
                }
            }
            catch (_) {
                // Ignore unavailable getLocale API
            }
        }
    }

    // 3. 回退到 V8 Intl 与常见 POSIX 语言环境变量
    if (!detectedLocale) {
        try {
            const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
            if (typeof intlLocale === "string" && intlLocale.trim()) {
                detectedLocale = intlLocale.trim();
            }
        }
        catch (_) {
            // Ignore Intl fallback failure
        }
    }
    if (!detectedLocale) {
        detectedLocale = String(
            process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || ""
        ).trim();
    }

    const localizedName = /^zh(?:[-_]|$)/i.test(detectedLocale) ? "什亭之匣" : "Shittim Chest";
    if (isAppReady) {
        cachedLocalizedAppDisplayName = localizedName;
    }
    return localizedName;
}

/**
 * 将本次启动随机选定的什亭图标、独立 AppUserModelID 与本地化名称应用到 Windows 任务栏 / 窗口
 * @param {import('electron').BaseWindow | import('electron').BrowserWindow} win
 */
function applyRandomTaskbarIcon(win) {
    if (!win || win.isDestroyed()) return;
    if (win.__shittimTaskbarIconHooked) return;
    win.__shittimTaskbarIconHooked = true;

    const info = resolveSessionTaskbarIconInfo();
    const displayName = getLocalizedAppDisplayName();
    const applyOnce = () => {
        if (!win || win.isDestroyed()) return;
        const currentDisplayName = getLocalizedAppDisplayName() || displayName;
        // 兜底同步窗口标题：即便底层 dist/utils.js 标题补丁因结构变更被跳过，仍可修正初始或带后缀的标题
        try {
            if (typeof win.getTitle === "function" && typeof win.setTitle === "function") {
                const curTitle = String(win.getTitle() || "");
                const rawAppName = (electron_1.app && typeof electron_1.app.getName === "function" ? electron_1.app.getName() : "Antigravity") || "Antigravity";
                if (!curTitle || curTitle === rawAppName) {
                    win.setTitle(currentDisplayName);
                }
                else if (curTitle.startsWith(`${rawAppName} (`)) {
                    win.setTitle(`${currentDisplayName}${curTitle.slice(rawAppName.length)}`);
                }
            }
        }
        catch (_) {
            // Ignore unsupported window title overrides
        }
        if (!info) return;
        try {
            if (process.platform === "win32" && typeof win.setAppDetails === "function" && info.icoPath) {
                win.setAppDetails({
                    appId: info.appId,
                    appIconPath: info.icoPath,
                    appIconIndex: 0,
                    relaunchCommand: `"${process.execPath}"`,
                    relaunchDisplayName: currentDisplayName,
                });
            }
        }
        catch (_) {
            // Ignore unsupported setAppDetails call
        }
        try {
            if (typeof win.setIcon === "function") {
                // Windows 下优先使用磁盘多帧 DIB+PNG .ico 路径，确保 ICON_SMALL(16) 与 ICON_BIG(32/48) 同时就绪
                const iconCandidates = process.platform === "win32"
                    ? [info.icoPath, info.iconImg]
                    : [info.iconImg, info.icoPath];
                for (let i = 0; i < iconCandidates.length; i += 1) {
                    const candidate = iconCandidates[i];
                    if (!candidate) continue;
                    try {
                        win.setIcon(candidate);
                        break;
                    }
                    catch (_) {
                        // Try next icon representation
                    }
                }
            }
            if (process.platform === "darwin" && info.iconImg && electron_1.app && electron_1.app.dock && typeof electron_1.app.dock.setIcon === "function") {
                electron_1.app.dock.setIcon(info.iconImg);
            }
        }
        catch (_) {
            // Ignore unsupported window icon overrides
        }
    };
    applyOnce();
    if (typeof win.once === "function") {
        win.once("ready-to-show", applyOnce);
        win.once("show", applyOnce);
    }
    setTimeout(applyOnce, 600);
}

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
    cfg.showComposerDoodles = typeof cfg.showComposerDoodles === "boolean" ? cfg.showComposerDoodles : DEFAULT_CONFIG.showComposerDoodles;
    cfg.showThemeDecorations = typeof cfg.showThemeDecorations === "boolean" ? cfg.showThemeDecorations : DEFAULT_CONFIG.showThemeDecorations;
    cfg.sidebarAnimation = ["lite", "full"].includes(cfg.sidebarAnimation)
        ? cfg.sidebarAnimation
        : DEFAULT_CONFIG.sidebarAnimation;

    cfg.cursorFxEnabled = typeof cfg.cursorFxEnabled === "boolean"
        ? cfg.cursorFxEnabled
        : DEFAULT_CONFIG.cursorFxEnabled;
    cfg.cursorFxClickEnabled = typeof cfg.cursorFxClickEnabled === "boolean"
        ? cfg.cursorFxClickEnabled
        : DEFAULT_CONFIG.cursorFxClickEnabled;
    cfg.cursorFxTrailEnabled = typeof cfg.cursorFxTrailEnabled === "boolean"
        ? cfg.cursorFxTrailEnabled
        : DEFAULT_CONFIG.cursorFxTrailEnabled;
    cfg.cursorFxTrailAlways = typeof cfg.cursorFxTrailAlways === "boolean"
        ? cfg.cursorFxTrailAlways
        : DEFAULT_CONFIG.cursorFxTrailAlways;
    cfg.cursorFxColorMode = ["auto", "arona", "plana", "custom"].includes(cfg.cursorFxColorMode)
        ? cfg.cursorFxColorMode
        : DEFAULT_CONFIG.cursorFxColorMode;
    cfg.cursorFxCustomColor = typeof cfg.cursorFxCustomColor === "string" && /^#[0-9a-fA-F]{6}$/.test(cfg.cursorFxCustomColor.trim())
        ? cfg.cursorFxCustomColor.trim().toLowerCase()
        : DEFAULT_CONFIG.cursorFxCustomColor;
    const cursorScaleNum = Number(cfg.cursorFxScale);
    cfg.cursorFxScale = Number.isFinite(cursorScaleNum)
        ? Math.max(0.5, Math.min(1.8, Math.round(cursorScaleNum * 100) / 100))
        : DEFAULT_CONFIG.cursorFxScale;
    const cursorOpacityNum = Number(cfg.cursorFxOpacity);
    cfg.cursorFxOpacity = Number.isFinite(cursorOpacityNum)
        ? Math.max(0.2, Math.min(1.0, Math.round(cursorOpacityNum * 100) / 100))
        : DEFAULT_CONFIG.cursorFxOpacity;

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
 * 广播已规范化的配置到所有打开窗口与悬浮面板（不写盘，供外部文件监听调用）
 * @param {object} nextConfig
 */
function broadcastConfigToAll(nextConfig) {
    lastBroadcastConfigJson = JSON.stringify(nextConfig);
    for (const ctrl of activeWindowControllers) {
        try {
            ctrl.applyConfig(nextConfig);
        }
        catch (_) {
            // Ignore destroyed windows
        }
    }
    for (const syncFn of activePanelSyncers) {
        try {
            syncFn(nextConfig);
        }
        catch (_) {
            // Ignore closed panel
        }
    }
}

/**
 * 解析 Antigravity ~/.gemini/config 目录与联动插件 antigravity-geminichat-avatar 状态
 */
function getGeminiConfigDir() {
    const envCfg = process.env.AG_SHITTIM_CONFIG_DIR;
    if (envCfg && envCfg.trim()) {
        return envCfg.trim();
    }
    return path.join(os.homedir(), ".gemini", "config");
}

function getCustomAvatarConfigPath() {
    const envDir = process.env.AG_GEMINICHAT_USER_DATA_DIR;
    if (envDir && envDir.trim()) {
        return path.join(envDir.trim(), "config.json");
    }
    return path.join(path.dirname(getConfigFilePath()), "geminichat-avatar", "config.json");
}

function readCustomAvatarStatus() {
    const fallback = {
        installed: false,
        pluginEnabled: false,
        enabled: false,
        downloadUrl: "https://github.com/LLYSH-HANNARI/antigravity-geminichat-avatar/releases/latest",
    };
    try {
        const cfgDir = getGeminiConfigDir();
        const pluginRoot = process.env.AG_GEMINICHAT_PLUGIN_ROOT && process.env.AG_GEMINICHAT_PLUGIN_ROOT.trim()
            ? process.env.AG_GEMINICHAT_PLUGIN_ROOT.trim()
            : path.join(cfgDir, "plugins", "antigravity-geminichat-avatar");
        const installed = fs.existsSync(path.join(pluginRoot, "plugin.json"));
        if (!installed) {
            return fallback;
        }
        let pluginEnabled = true;
        const rootCfgPath = path.join(cfgDir, "config.json");
        if (fs.existsSync(rootCfgPath)) {
            const rootCfg = JSON.parse(fs.readFileSync(rootCfgPath, "utf-8"));
            if (rootCfg?.plugins?.["antigravity-geminichat-avatar"]?.enabled === false) {
                pluginEnabled = false;
            }
        }
        let enabled = false;
        if (pluginEnabled) {
            const customCfgPath = getCustomAvatarConfigPath();
            if (fs.existsSync(customCfgPath)) {
                const parsed = JSON.parse(fs.readFileSync(customCfgPath, "utf-8"));
                enabled = parsed.enabled !== false;
            }
            else {
                enabled = true;
            }
        }
        return {
            installed,
            pluginEnabled,
            enabled,
            downloadUrl: fallback.downloadUrl,
        };
    }
    catch (_) {
        return fallback;
    }
}

function writeCustomAvatarEnabled(enabled) {
    try {
        const cfgPath = getCustomAvatarConfigPath();
        let data = {
            enabled: Boolean(enabled),
            avatarSize: 42,
            speakerName: "Gemini",
            showModelName: true,
            perModelEnabled: false,
            defaultAvatarFile: "",
            modelSettings: {},
        };
        if (fs.existsSync(cfgPath)) {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
            if (parsed && typeof parsed === "object") {
                data = { ...data, ...parsed, enabled: Boolean(enabled) };
            }
        }
        const dir = path.dirname(cfgPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(cfgPath, JSON.stringify(data, null, 2), "utf-8");
        return true;
    }
    catch (_) {
        return false;
    }
}

/**
 * 联动插件 antigravity-shittim-quota-widget 的路径解析、状态读取与部分字段写入
 */
function getQuotaWidgetConfigPath() {
    const envDir = process.env.AG_SHITTIM_WIDGET_USER_DATA_DIR;
    if (envDir && envDir.trim()) {
        return path.join(envDir.trim(), "config.json");
    }
    return path.join(path.dirname(getConfigFilePath()), "shittim-quota-widget", "config.json");
}

function readQuotaWidgetStatus() {
    const fallback = {
        installed: false,
        pluginEnabled: false,
        enabled: false,
        characterMode: "auto",
        displayMode: "host",
        downloadUrl: "https://github.com/LLYSH-HANNARI/antigravity-shittim-quota-widget/releases/latest",
    };
    try {
        const cfgDir = getGeminiConfigDir();
        const pluginRoot = process.env.AG_SHITTIM_WIDGET_PLUGIN_ROOT && process.env.AG_SHITTIM_WIDGET_PLUGIN_ROOT.trim()
            ? process.env.AG_SHITTIM_WIDGET_PLUGIN_ROOT.trim()
            : path.join(cfgDir, "plugins", "antigravity-shittim-quota-widget");
        const installed = fs.existsSync(path.join(pluginRoot, "plugin.json"));
        if (!installed) {
            return fallback;
        }
        let pluginEnabled = true;
        const rootCfgPath = path.join(cfgDir, "config.json");
        if (fs.existsSync(rootCfgPath)) {
            const rootCfg = JSON.parse(fs.readFileSync(rootCfgPath, "utf-8"));
            if (rootCfg?.plugins?.["antigravity-shittim-quota-widget"]?.enabled === false) {
                pluginEnabled = false;
            }
        }
        let enabled = false;
        let characterMode = "auto";
        let displayMode = "host";
        if (pluginEnabled) {
            const qwCfgPath = getQuotaWidgetConfigPath();
            if (fs.existsSync(qwCfgPath)) {
                const parsed = JSON.parse(fs.readFileSync(qwCfgPath, "utf-8"));
                enabled = parsed.enabled !== false;
                if (["auto", "arona", "plana"].includes(parsed.characterMode)) {
                    characterMode = parsed.characterMode;
                }
                if (["host", "desktop"].includes(parsed.displayMode)) {
                    displayMode = parsed.displayMode;
                }
            }
            else {
                enabled = true;
            }
        }
        return {
            installed,
            pluginEnabled,
            enabled,
            characterMode,
            displayMode,
            downloadUrl: fallback.downloadUrl,
        };
    }
    catch (_) {
        return fallback;
    }
}

function writeQuotaWidgetPartial(partial) {
    try {
        const cfgPath = getQuotaWidgetConfigPath();
        let data = {
            enabled: true,
            characterMode: "auto",
            displayMode: "host",
        };
        if (fs.existsSync(cfgPath)) {
            const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
            if (parsed && typeof parsed === "object") {
                data = { ...data, ...parsed };
            }
        }
        if (partial && typeof partial === "object") {
            if (typeof partial.enabled === "boolean") {
                data.enabled = partial.enabled;
            }
            if (["auto", "arona", "plana"].includes(partial.characterMode)) {
                data.characterMode = partial.characterMode;
            }
            if (["host", "desktop"].includes(partial.displayMode)) {
                data.displayMode = partial.displayMode;
            }
        }
        const dir = path.dirname(cfgPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(cfgPath, JSON.stringify(data, null, 2), "utf-8");
        return true;
    }
    catch (_) {
        return false;
    }
}

/**
 * 监听外部（如右侧 Overview -> Plugins Sidecar 面板）对 shittim-config.json 的修改并实时热同步
 */
function ensureExternalConfigWatcher() {
    if (configWatcherStarted) {
        return;
    }
    configWatcherStarted = true;
    try {
        const filePath = getConfigFilePath();
        const dir = path.dirname(filePath);
        const targetBase = path.basename(filePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        let debounceTimer = null;
        const watcher = fs.watch(dir, (_eventType, filename) => {
            if (filename && String(filename) !== targetBase) {
                return;
            }
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                try {
                    if (!fs.existsSync(filePath)) return;
                    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
                    const normalized = normalizeConfig(parsed);
                    const serialized = JSON.stringify(normalized);
                    if (serialized !== lastBroadcastConfigJson) {
                        broadcastConfigToAll(normalized);
                    }
                }
                catch (_) {
                    // Ignore partial write mid-flush
                }
            }, 40);
        });
        if (typeof watcher.unref === "function") {
            watcher.unref();
        }
        // 只读监听联动插件 geminichat-avatar/config.json，同步刷新已打开的悬浮面板状态（绝不反写）
        const customDir = path.dirname(getCustomAvatarConfigPath());
        if (fs.existsSync(customDir)) {
            let customTimer = null;
            const cw = fs.watch(customDir, (_ev, filename) => {
                if (filename && String(filename) !== "config.json") return;
                if (customTimer) clearTimeout(customTimer);
                customTimer = setTimeout(() => {
                    broadcastConfigToAll(loadConfig());
                }, 60);
            });
            if (typeof cw.unref === "function") {
                cw.unref();
            }
        }
        // 只读监听联动插件 shittim-quota-widget/config.json，同步刷新已打开的悬浮面板状态（绝不反写）
        const qwDir = path.dirname(getQuotaWidgetConfigPath());
        if (fs.existsSync(qwDir)) {
            let qwTimer = null;
            const qww = fs.watch(qwDir, (_ev, filename) => {
                if (filename && String(filename) !== "config.json") return;
                if (qwTimer) clearTimeout(qwTimer);
                qwTimer = setTimeout(() => {
                    broadcastConfigToAll(loadConfig());
                }, 60);
            });
            if (typeof qww.unref === "function") {
                qww.unref();
            }
        }
    }
    catch (_) {
        // Ignore fs.watch unsupported environment
    }
}

/**
 * 保存配置到本地文件并广播到所有已打开窗口
 * @param {object} partial
 */
function updateAndBroadcastConfig(partial) {
    const nextConfig = normalizeConfig({ ...loadConfig(), ...partial });
    lastBroadcastConfigJson = JSON.stringify(nextConfig);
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

    if (partial && partial.showGeminiAvatar === true) {
        const customStatus = readCustomAvatarStatus();
        if (customStatus.installed && customStatus.pluginEnabled) {
            writeCustomAvatarEnabled(false);
        }
    }

    broadcastConfigToAll(nextConfig);
    return nextConfig;
}

/**
 * 从外置运行目录读取图片文件并转为 Data URL
 * @param {string} fileName
 * @param {string} mimeType
 */
function resolveImageDataUrl(fileName, mimeType = "image/jpeg") {
    try {
        const localPath = resolveAssetPath(fileName);
        if (localPath && fs.existsSync(localPath)) {
            const b64 = fs.readFileSync(localPath).toString("base64");
            return `data:${mimeType};base64,${b64}`;
        }
    }
    catch (_) {
        // Ignore read error
    }
    return "";
}

/**
 * 获取白天与黑夜背景图 Data URL
 */
function getBackgroundDataUrls() {
    if (!cachedBgDataUrls) {
        cachedBgDataUrls = {
            day: resolveImageDataUrl("BG_AronaRoom.jpg", "image/jpeg"),
            night: resolveImageDataUrl("BG_AronaRoom_Night.jpg", "image/jpeg"),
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
            day: resolveImageDataUrl("A.R.O.N.A-Arona-avatar.png", "image/png"),
            night: resolveImageDataUrl("A.R.O.N.A-Plana-avatar.png", "image/png"),
        };
    }
    return cachedAvatarDataUrls;
}

/**
 * 获取夏莱徽标、光环与各主题官方装饰素材 Data URL
 */
function getDecorDataUrls() {
    if (!cachedDecorDataUrls) {
        cachedDecorDataUrls = {
            schale: resolveImageDataUrl("schale-mark.png", "image/png"),
            halo: resolveImageDataUrl("arona-halo.png", "image/png"),
            composerDecor: resolveImageDataUrl("Image_Attend_Event20Days_1015.png", "image/png"),
            fieldCampaign: resolveImageDataUrl("Field_Campaign_Result_Bg.png", "image/png"),
            battlePass: resolveImageDataUrl("Emblem_BG_BattlePass_1.png", "image/png"),
            battlePass2: resolveImageDataUrl("Emblem_BG_BattlePass_2.png", "image/png"),
            clueDeco: resolveImageDataUrl("Img_ClueSearch_BgComplete_Deco_857.png", "image/png"),
            schaleLogin: resolveImageDataUrl("Login_Image_SCHALE.png", "image/png"),
            gscMark: resolveImageDataUrl("联邦学生会.png", "image/png"),
            crayonSmall01: resolveImageDataUrl("Event_CgCollection_836_Deco_Small_01.png", "image/png"),
            crayonSmall02: resolveImageDataUrl("Event_CgCollection_836_Deco_Small_02.png", "image/png"),
            crayonSmall03: resolveImageDataUrl("Event_CgCollection_836_Deco_Small_03.png", "image/png"),
            crayonSmall04: resolveImageDataUrl("Event_CgCollection_836_Deco_Small_04.png", "image/png"),
            crayonCatSmile: resolveImageDataUrl("crayon-deco-cat-smile.png", "image/png"),
            crayonCatWink: resolveImageDataUrl("crayon-deco-cat-wink.png", "image/png"),
            crayonCatLove: resolveImageDataUrl("crayon-deco-cat-love.png", "image/png"),
            crayonCatSleep: resolveImageDataUrl("crayon-deco-cat-sleep.png", "image/png"),
            crayonCatHappy: resolveImageDataUrl("crayon-deco-cat-happy.png", "image/png"),
            crayonChickNotes: resolveImageDataUrl("crayon-deco-chick-notes.png", "image/png"),
            crayonCherryCone: resolveImageDataUrl("crayon-deco-cherry-cone.png", "image/png"),
        };
    }
    return cachedDecorDataUrls;
}

/**
 * 读取并缓存光标特效精简运行时脚本（cursor-fx.runtime.js）
 * @returns {string}
 */
function getCursorFxRuntimeScript() {
    if (typeof cachedCursorFxRuntimeScript === "string") {
        return cachedCursorFxRuntimeScript;
    }
    const candidates = [
        path.join(runtimeContext.runtimeDir || defaultPaths.runtimeDir, "cursor-fx.runtime.js"),
        path.join(__dirname, "cursor-fx.runtime.js"),
    ];
    for (let i = 0; i < candidates.length; i += 1) {
        const p = candidates[i];
        try {
            if (p && fs.existsSync(p)) {
                cachedCursorFxRuntimeScript = fs.readFileSync(p, "utf8");
                return cachedCursorFxRuntimeScript;
            }
        }
        catch (_) {
            // Try next candidate
        }
    }
    cachedCursorFxRuntimeScript = "";
    return "";
}

/**
 * 组装下发给浏览器端 __shittimCursorFx.apply(...) 的标准配置载荷
 * @param {object} cfg
 * @param {boolean} isNight
 */
function buildCursorFxPayload(cfg, isNight) {
    return {
        enabled: cfg.cursorFxEnabled !== false,
        clickEnabled: cfg.cursorFxClickEnabled !== false,
        trailEnabled: cfg.cursorFxTrailEnabled !== false,
        trailAlways: Boolean(cfg.cursorFxTrailAlways),
        colorMode: cfg.cursorFxColorMode || "auto",
        customColor: cfg.cursorFxCustomColor || "#4ca7ff",
        scale: Number.isFinite(Number(cfg.cursorFxScale)) ? Number(cfg.cursorFxScale) : 1.0,
        opacity: Number.isFinite(Number(cfg.cursorFxOpacity)) ? Number(cfg.cursorFxOpacity) : 0.90,
        isNight: Boolean(isNight),
        lazy: true,
    };
}

/**
 * 直接读取 Antigravity 本身的主题配置（~/.gemini/config/config.json 中的 userSettings.themeMode）
 * 并兼容 THEME_MODE_INHERIT 回退至 Electron nativeTheme，避免系统深浅色与 IDE 设置不一致时误判。
 * @returns {boolean}
 */
function readAntigravitySettingsIsDark() {
    try {
        const utilsMod = require("./utils");
        if (utilsMod && typeof utilsMod.isLightTheme === "function") {
            return !utilsMod.isLightTheme();
        }
    }
    catch (_) {
        // Ignore when ./utils is unavailable (e.g. standalone test)
    }
    try {
        const settingsPath = path.join(os.homedir(), ".gemini", "config", "config.json");
        if (fs.existsSync(settingsPath)) {
            const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf-8"));
            const themeMode = String(parsed && parsed.userSettings && parsed.userSettings.themeMode || "");
            if (themeMode) {
                if (themeMode.includes("INHERIT")) {
                    if (electron_1.nativeTheme && typeof electron_1.nativeTheme.shouldUseDarkColors === "boolean") {
                        return electron_1.nativeTheme.shouldUseDarkColors;
                    }
                    return true;
                }
                if (themeMode.includes("LIGHT")) {
                    return false;
                }
                return true;
            }
        }
    }
    catch (_) {
        // Ignore malformed config.json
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

/**
 * 在主进程侧统一解析当前生效的日/夜模式（供标题栏图标色与设置面板使用）
 * @param {object} cfg
 * @param {boolean} [hostIsDarkOverride] 来自宿主主窗口渲染层的实时主题判定结果
 */
function resolveEffectiveIsNight(cfg, hostIsDarkOverride) {
    if (cfg && cfg.backgroundMode === "night") {
        return true;
    }
    if (cfg && cfg.backgroundMode === "day") {
        return false;
    }
    if (typeof hostIsDarkOverride === "boolean") {
        return hostIsDarkOverride;
    }
    return readAntigravitySettingsIsDark();
}

/**
 * 探测宿主主窗口渲染层当前真实的明/暗主题（优先读取 <html> --background 与属性，兜底读取 Antigravity themeMode 设置）
 * @param {import('electron').BrowserWindow | import('electron').BaseWindow} win
 * @returns {Promise<boolean>}
 */
async function detectWindowHostIsDark(win) {
    const fallback = readAntigravitySettingsIsDark();
    let targetWc = null;
    try {
        if (win && !win.isDestroyed()) {
            if (win.webContents && typeof win.webContents.executeJavaScript === "function" && !win.webContents.isDestroyed()) {
                targetWc = win.webContents;
            }
            else {
                const utilsMod = require("./utils");
                if (utilsMod && typeof utilsMod.getHubWebContents === "function") {
                    const hubWc = utilsMod.getHubWebContents(win);
                    if (hubWc && typeof hubWc.executeJavaScript === "function" && !hubWc.isDestroyed()) {
                        targetWc = hubWc;
                    }
                }
            }
        }
    }
    catch (_) {
        targetWc = null;
    }
    if (!targetWc) {
        return fallback;
    }
    try {
        const res = await targetWc.executeJavaScript(`(() => {
            try {
                const rootEl = document.documentElement;
                const attrTheme = (
                    rootEl.getAttribute("data-theme") ||
                    rootEl.getAttribute("data-color-mode") ||
                    rootEl.className ||
                    (document.body && (document.body.getAttribute("data-theme") || document.body.className)) ||
                    ""
                ).toLowerCase();
                if (attrTheme.includes("light")) return false;
                if (attrTheme.includes("dark")) return true;

                // 读取 Antigravity preload 同步使用的根级 --background 变量（不受背景透明化影响）
                const rootStyle = getComputedStyle(rootEl);
                const bgVar = (rootStyle.getPropertyValue("--background") || "").trim();
                if (bgVar) {
                    const hexM = bgVar.match(/^#([0-9a-f]{6})$/i);
                    if (hexM) {
                        const n = parseInt(hexM[1], 16);
                        const luma = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
                        return luma < 140;
                    }
                    const rgbM = bgVar.match(/rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)/i);
                    if (rgbM) {
                        const luma = 0.2126 * Number(rgbM[1]) + 0.7152 * Number(rgbM[2]) + 0.0722 * Number(rgbM[3]);
                        return luma < 140;
                    }
                }
                const scheme = (rootStyle.colorScheme || "").toLowerCase();
                if (scheme === "light") return false;
                if (scheme === "dark") return true;

                const candidates = [
                    document.getElementById("root") && document.getElementById("root").firstElementChild,
                    document.getElementById("root"),
                    document.body && document.body.firstElementChild,
                    document.body
                ].filter(Boolean);
                for (let i = 0; i < candidates.length; i += 1) {
                    const bg = getComputedStyle(candidates[i]).backgroundColor;
                    const m = bg && bg.match(/rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)(?:[,/\\s]+([\\d.]+))?\\s*\\)/i);
                    if (!m) continue;
                    const a = m[4] === undefined ? 1 : parseFloat(m[4]);
                    if (a < 0.25) continue;
                    const luma = 0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3]);
                    return luma < 140;
                }
            } catch (_) {}
            return null;
        })();`);
        if (typeof res === "boolean") {
            return res;
        }
    }
    catch (_) {
        // Fallback to Antigravity settings when executeJavaScript fails
    }
    return fallback;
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
 * 读取什亭之匣启动动画 HTML 源码（从外置运行目录或开发源码目录读取）
 * @param {string} foregroundColor 宿主前景色
 * @param {string} backgroundColor 宿主背景色
 * @returns {string} 完整的 HTML 字符串
 */
function resolveShittimHtml(foregroundColor, backgroundColor) {
    try {
        const htmlPath = runtimeContext.htmlPath || defaultPaths.htmlPath;
        if (htmlPath && fs.existsSync(htmlPath)) {
            return fs.readFileSync(htmlPath, "utf-8");
        }
    }
    catch (err) {
        console.warn("[ShittimOverlay] Failed to read shittim-chest.html, using emergency fallback:", err);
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
            ? "#F1EAFF"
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
 * 获取主窗口实际承载 Hub UI 的 WebContents（兼容 BaseWindow + WebContentsView 架构）。
 *
 * @param {import('electron').BrowserWindow | import('electron').BaseWindow} win
 * @returns {import('electron').WebContents | null}
 */
function getTargetHubWebContents(win) {
    if (!win) {
        return null;
    }
    try {
        const utilsMod = require("./utils");
        if (utilsMod && typeof utilsMod.getHubWebContents === "function") {
            const hubWc = utilsMod.getHubWebContents(win);
            if (hubWc) {
                return hubWc;
            }
        }
    }
    catch (_) {
        // Ignore when ./utils is unavailable
    }
    return win.webContents || null;
}

/**
 * 判断 WebContents 当前 URL 是否已进入真实应用页面（排除尚未导航前的空白页）。
 *
 * @param {string} url
 * @returns {boolean}
 */
function isRealAppUrl(url) {
    if (typeof url !== "string") {
        return false;
    }
    const trimmed = url.trim().toLowerCase();
    if (!trimmed) {
        return false;
    }
    return !trimmed.startsWith("about:");
}

/**
 * 探测底层 Antigravity 主界面 (#root) 是否已经真正完成了异步初始化、转圈加载消退与首帧渲染。
 * 返回 { promise, cancel }，支持在提前跳过或关闭窗口时及时解绑所有主进程监听。
 *
 * @param {import('electron').BrowserWindow} win 主窗口实例
 * @param {{ expectThemeReady?: boolean, expectBgImage?: boolean }} [options]
 * @returns {{ promise: Promise<void>, cancel: () => void }}
 */
function waitForMainAppRootRendered(win, options = {}) {
    const targetWc = getTargetHubWebContents(win);
    if (!win || win.isDestroyed() || !targetWc || targetWc.isDestroyed()) {
        return {
            promise: Promise.resolve(),
            cancel() {},
        };
    }

    const expectThemeReady = Boolean(options && options.expectThemeReady);
    const expectBgImage = Boolean(options && options.expectBgImage);

    const probeScript = `
      new Promise((resolve) => {
        let settled = false;
        let obs = null;
        let pollId = null;
        let checkTimer = null;
        const probeCreatedAt = Date.now();
        let firstNonBlockingAt = 0;
        let stableSince = 0;
        let themeWaitStartAt = 0;

        const done = (ok) => {
          if (settled) return;
          settled = true;
          if (obs) {
            obs.disconnect();
            obs = null;
          }
          if (pollId) {
            clearInterval(pollId);
            pollId = null;
          }
          if (checkTimer) {
            clearTimeout(checkTimer);
            checkTimer = null;
          }
          if (!ok) {
            resolve(false);
            return;
          }
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
        };

        const isElementVisible = (el) => {
          if (!el || !el.isConnected) return false;
          const rect = el.getBoundingClientRect();
          if (!rect || rect.width <= 0.5 || rect.height <= 0.5) return false;
          const vw = window.innerWidth || document.documentElement.clientWidth || 0;
          const vh = window.innerHeight || document.documentElement.clientHeight || 0;
          if (vw > 0 && vh > 0) {
            if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) {
              return false;
            }
          }
          const style = window.getComputedStyle(el);
          if (!style || style.display === "none" || style.visibility === "hidden") return false;
          const op = parseFloat(style.opacity);
          if (Number.isFinite(op) && op <= 0.05) return false;
          return true;
        };

        const hasMainShellAnchor = () => {
          const strongSelectors = [
            '[data-testid="conversation-list-sidebar"]',
            '[data-testid="settings-sidebar"]',
            'div[role="navigation"][aria-label="Sidebar"]',
            '[data-testid="agent-input-box"]',
            '.agy-home',
            '[data-testid="conversation-view"]',
            '[data-main-content-header]',
            '[data-testid="pane-titlebar-toolbar"]'
          ];
          for (let i = 0; i < strongSelectors.length; i += 1) {
            const list = document.querySelectorAll(strongSelectors[i]);
            for (let j = 0; j < list.length; j += 1) {
              if (isElementVisible(list[j])) return true;
            }
          }
          const shells = document.querySelectorAll('.agy-shell, .agy-inset-shell');
          for (let i = 0; i < shells.length; i += 1) {
            if (isElementVisible(shells[i])) {
              const interactive = shells[i].querySelector('button, textarea, [contenteditable="true"], a[href]');
              if (interactive && isElementVisible(interactive)) return true;
            }
          }
          return false;
        };

        const hasAuthOrErrorUi = (root) => {
          const interactiveList = root.querySelectorAll('button, input, form, a[href]');
          let hasInteractive = false;
          for (let i = 0; i < interactiveList.length; i += 1) {
            if (isElementVisible(interactiveList[i])) {
              hasInteractive = true;
              break;
            }
          }
          if (!hasInteractive) return false;
          const textLen = (root.innerText || "").trim().length;
          return textLen >= 10;
        };

        const hasSubstantialContent = (root) => {
          const textLen = (root.innerText || "").trim().length;
          if (textLen >= 20) return true;
          const els = root.querySelectorAll('div, section, main, nav, header, button, svg');
          let visibleCount = 0;
          for (let i = 0; i < els.length; i += 1) {
            if (isElementVisible(els[i])) {
              visibleCount += 1;
              if (visibleCount >= 8) return true;
            }
          }
          return false;
        };

        const hasBlockingLoadingSpinner = (root, hasShell) => {
          const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
          const vh = window.innerHeight || document.documentElement.clientHeight || 800;
          const candidates = root.querySelectorAll(
            'svg, [role="progressbar"], [aria-busy="true"], [data-loading="true"], [class*="animate-spin"], [class*="spinner" i], [class*="loading" i], [data-testid*="loading" i], [data-testid*="spinner" i]'
          );
          for (let i = 0; i < candidates.length; i += 1) {
            const el = candidates[i];
            if (!el) continue;
            if (el.id && el.id.startsWith("shittim-")) continue;
            if (el.closest('[id^="shittim-"], .shittim-composer-doodles, .shittim-menu-crayon-layer, .shittim-panel-crayon-peek, .shittim-gemini-header, .shittim-avatar-badge')) continue;
            if (!isElementVisible(el)) continue;

            // 排除侧边栏与对话流内后台运行中的局部小转圈
            if (el.closest('[data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]')) continue;
            if (el.closest('[data-testid="running-items-panel"], [data-testid="tool-group-collapsible"], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [role="article"], [data-markdown-root], [data-testid="agent-input-box"]')) continue;
            if (hasShell && el.closest('button, a, [role="button"], [role="menuitem"], [role="tab"]')) continue;

            const cls = typeof el.className === "string" ? el.className : (el.getAttribute("class") || "");
            const testId = el.getAttribute("data-testid") || "";
            const role = el.getAttribute("role") || "";
            const ariaBusy = el.getAttribute("aria-busy") === "true";
            const dataLoading = el.getAttribute("data-loading") === "true";
            const explicitSpinner =
              role === "progressbar" ||
              ariaBusy ||
              dataLoading ||
              cls.includes("animate-spin") ||
              /spinner/i.test(cls) ||
              /loading|spinner/i.test(testId);

            const style = window.getComputedStyle(el);
            const animName = (style && style.animationName) || "none";
            const animState = (style && style.animationPlayState) || "running";
            const animIter = (style && style.animationIterationCount) || "";
            const isInfiniteAnim = animName !== "none" && animState !== "paused" && animIter === "infinite";
            const rect = el.getBoundingClientRect();
            const maxDim = Math.max(rect.width, rect.height);
            const isSquareIcon = maxDim >= 14 && maxDim <= 140 && Math.abs(rect.width - rect.height) <= 16;
            const animSpinner = isInfiniteAnim && (/spin|rotat|load|dash|circle/i.test(animName) || isSquareIcon);
            const smilSpinner = el.tagName.toLowerCase() === "svg" && Boolean(el.querySelector("animateTransform, animate"));
            const pulsePreShell = !hasShell && isInfiniteAnim && /pulse/i.test(animName) && el.tagName.toLowerCase() === "svg";

            if (!explicitSpinner && !animSpinner && !smilSpinner && !pulsePreShell) {
              continue;
            }

            if (!hasShell) {
              return true;
            }

            // 已有主壳层时，仅拦截全屏或主内容区居中的加载转圈/遮罩
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const inMainViewportBand = cx >= vw * 0.15 && cx <= vw * 0.90 && cy >= vh * 0.12 && cy <= vh * 0.88;

            let hasCenteredOverlayParent = false;
            let p = el.parentElement;
            for (let depth = 0; p && p !== root && depth < 5; depth += 1) {
              const pRect = p.getBoundingClientRect();
              if (
                pRect.width >= 200 &&
                pRect.height >= 140 &&
                !p.querySelector('[data-testid="agent-input-box"], [role="article"], [data-markdown-root]') &&
                (p.innerText || "").trim().length < 100
              ) {
                const pStyle = window.getComputedStyle(p);
                if (
                  pStyle &&
                  (pStyle.position === "fixed" || pStyle.position === "absolute" || pStyle.display === "flex" || pStyle.display === "grid")
                ) {
                  hasCenteredOverlayParent = true;
                  break;
                }
              }
              p = p.parentElement;
            }

            if (hasCenteredOverlayParent && maxDim >= 14) {
              return true;
            }
            if ((role === "progressbar" || ariaBusy) && (rect.width >= 200 || rect.height >= 140)) {
              return true;
            }
            if (maxDim >= 24 && inMainViewportBand && explicitSpinner) {
              return true;
            }
          }
          return false;
        };

        const isThemeFirstPaintReady = () => {
          if (!${expectThemeReady}) return true;
          if (window.__shittimFirstPaintReady === true) return true;
          const styleEl = document.getElementById("shittim-arona-glass-style");
          if (!styleEl) return false;
          if (${expectBgImage}) {
            const bgLayer = document.getElementById("shittim-arona-bg-layer");
            if (!bgLayer || !bgLayer.style.backgroundImage) return false;
          }
          return true;
        };

        const evaluate = () => {
          if (settled) return;
          const now = Date.now();
          const root = document.getElementById("root");
          const hasRootChild = Boolean(root && root.childElementCount > 0 && root.firstElementChild);
          const firstRect = hasRootChild ? root.firstElementChild.getBoundingClientRect() : null;
          const rootSized = Boolean(firstRect && (firstRect.width > 0 || firstRect.height > 0));

          if (document.readyState !== "complete" || !hasRootChild || !rootSized) {
            firstNonBlockingAt = 0;
            stableSince = 0;
            themeWaitStartAt = 0;
            return;
          }

          const hasShell = hasMainShellAnchor();
          if (hasBlockingLoadingSpinner(root, hasShell)) {
            firstNonBlockingAt = 0;
            stableSince = 0;
            themeWaitStartAt = 0;
            return;
          }

          if (!firstNonBlockingAt) {
            firstNonBlockingAt = now;
          }
          const unknownDomFallback = hasSubstantialContent(root) && (now - firstNonBlockingAt >= 2500 || now - probeCreatedAt >= 4500);
          if (!hasShell && !hasAuthOrErrorUi(root) && !unknownDomFallback) {
            stableSince = 0;
            themeWaitStartAt = 0;
            return;
          }

          if (!stableSince) {
            stableSince = now;
            return;
          }
          if (now - stableSince < 180) {
            return;
          }

          if (!themeWaitStartAt) {
            themeWaitStartAt = now;
          }
          if (isThemeFirstPaintReady() || now - themeWaitStartAt >= 500) {
            done(true);
          }
        };

        const scheduleEvaluate = () => {
          if (settled || checkTimer) return;
          checkTimer = setTimeout(() => {
            checkTimer = null;
            evaluate();
          }, 30);
        };

        obs = new MutationObserver(scheduleEvaluate);
        obs.observe(document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class", "style", "aria-busy", "data-loading"]
        });

        pollId = setInterval(evaluate, 60);
        evaluate();
      });
    `;

    let settled = false;
    let probeSeq = 0;
    let failReleaseTimer = null;
    let resolvePromise = null;

    const promise = new Promise((resolve) => {
        resolvePromise = resolve;
    });

    const cleanupListeners = () => {
        if (failReleaseTimer) {
            clearTimeout(failReleaseTimer);
            failReleaseTimer = null;
        }
        try {
            if (!targetWc.isDestroyed()) {
                targetWc.off("did-start-navigation", onStartNavigation);
                targetWc.off("did-finish-load", onFinishLoad);
                targetWc.off("did-fail-load", onFailLoad);
                targetWc.off("destroyed", finish);
            }
        }
        catch (_) {
            // Ignore destroyed webContents
        }
        try {
            if (!win.isDestroyed()) {
                win.off("closed", finish);
            }
        }
        catch (_) {
            // Ignore destroyed window
        }
    };

    const finish = () => {
        if (settled) {
            return;
        }
        settled = true;
        cleanupListeners();
        if (resolvePromise) {
            resolvePromise();
        }
    };

    const runProbe = (seq) => {
        if (settled || win.isDestroyed() || targetWc.isDestroyed()) {
            return Promise.resolve(false);
        }
        // 页面导航中断或重载会导致 executeJavaScript reject，此时绝不能误判为已就绪
        return targetWc.executeJavaScript(probeScript).catch(() => false).then((ok) => {
            if (settled || seq !== probeSeq) {
                return false;
            }
            if (ok === true && !win.isDestroyed() && !targetWc.isDestroyed() && !targetWc.isLoading()) {
                finish();
                return true;
            }
            return false;
        });
    };

    const onStartNavigation = (_event, _url, isInPlace, isMainFrame) => {
        if (settled || !isMainFrame || isInPlace) {
            return;
        }
        // 主文档发生真实跳转时，使此前未完成的探针失效并等待新文档 did-finish-load
        probeSeq += 1;
        if (failReleaseTimer) {
            clearTimeout(failReleaseTimer);
            failReleaseTimer = null;
        }
    };

    const onFinishLoad = () => {
        if (settled || win.isDestroyed() || targetWc.isDestroyed()) {
            return;
        }
        if (!isRealAppUrl(targetWc.getURL())) {
            return;
        }
        if (failReleaseTimer) {
            clearTimeout(failReleaseTimer);
            failReleaseTimer = null;
        }
        probeSeq += 1;
        void runProbe(probeSeq);
    };

    const onFailLoad = (_event, errorCode, _errorDescription, _validatedURL, isMainFrame) => {
        // 忽略子框架及正常的重定向中止（ERR_ABORTED = -3）
        if (settled || !isMainFrame || errorCode === -3) {
            return;
        }
        if (failReleaseTimer) {
            clearTimeout(failReleaseTimer);
        }
        failReleaseTimer = setTimeout(finish, 300);
    };

    targetWc.on("did-start-navigation", onStartNavigation);
    targetWc.on("did-finish-load", onFinishLoad);
    targetWc.on("did-fail-load", onFailLoad);
    targetWc.once("destroyed", finish);
    win.once("closed", finish);

    if (!targetWc.isLoading() && isRealAppUrl(targetWc.getURL())) {
        onFinishLoad();
    }

    return {
        promise,
        cancel() {
            if (settled) {
                return;
            }
            settled = true;
            probeSeq += 1;
            cleanupListeners();
        },
    };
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
    let rootRenderWaiter = null;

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
        if (rootRenderWaiter && typeof rootRenderWaiter.cancel === "function") {
            rootRenderWaiter.cancel();
        }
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
            titleBarCamouflage.transitionTo("#000000", "#c7e5f9", 550);
        }
        else if (title === "SHITTIM_BG_BLACK") {
            titleBarCamouflage.transitionTo("#c7e5f9", "#000000", 280);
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

    const bootCfg = loadConfig();
    const expectBgImage = bootCfg.backgroundMode !== "off";
    const expectThemeReady = expectBgImage || bootCfg.uiPanelOpacity < 0.999;
    rootRenderWaiter = waitForMainAppRootRendered(win, { expectThemeReady, expectBgImage });
    void rootRenderWaiter.promise.then(() => {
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
    const avatarUrls = getAvatarDataUrls();
    const targetWc = getTargetHubWebContents(win);
    let rendererAssetsSynced = false;
    let rendererCursorFxInjected = false;

    const buildAssetBankScript = () => {
        const assetBankPayload = JSON.stringify({
            dayUrl: bgUrls.day,
            nightUrl: bgUrls.night,
            schaleUrl: decorUrls.schale,
            haloUrl: decorUrls.halo,
            composerDecorUrl: decorUrls.composerDecor,
            fieldCampaignUrl: decorUrls.fieldCampaign,
            battlePassUrl: decorUrls.battlePass,
            battlePass2Url: decorUrls.battlePass2,
            clueDecoUrl: decorUrls.clueDeco,
            schaleLoginUrl: decorUrls.schaleLogin,
            gscMarkUrl: decorUrls.gscMark,
            crayonDecorUrls: {
                small01: decorUrls.crayonSmall01,
                small02: decorUrls.crayonSmall02,
                small03: decorUrls.crayonSmall03,
                small04: decorUrls.crayonSmall04,
                catSmile: decorUrls.crayonCatSmile,
                catWink: decorUrls.crayonCatWink,
                catLove: decorUrls.crayonCatLove,
                catSleep: decorUrls.crayonCatSleep,
                catHappy: decorUrls.crayonCatHappy,
                chickNotes: decorUrls.crayonChickNotes,
                cherryCone: decorUrls.crayonCherryCone,
            },
            aronaUrl: avatarUrls.day,
            planaUrl: avatarUrls.night,
        });
        return `window.__shittimAssetBank = ${assetBankPayload};`;
    };

    const syncBackgroundToRenderer = (cfg) => {
        if (win.isDestroyed() || !targetWc || targetWc.isDestroyed()) {
            return;
        }
        // 仅在窗口首次挂载或页面重载时下发大体积静态素材，避免拖拽滑杆重复序列化 Base64
        const needAssets = !rendererAssetsSynced;
        const assetInitScript = needAssets ? `${buildAssetBankScript()}\n` : "";
        if (needAssets) {
            rendererAssetsSynced = true;
        }
        const customAvatarStatus = readCustomAvatarStatus();
        const effectiveShowAvatar =
            cfg.showGeminiAvatar !== false &&
            !(customAvatarStatus.installed && customAvatarStatus.pluginEnabled && customAvatarStatus.enabled);
        const payload = JSON.stringify({
            mode: cfg.backgroundMode,
            opacity: cfg.backgroundOpacity,
            uiOpacity: cfg.uiPanelOpacity,
            glassLevel: cfg.glassLevel || "standard",
            showAvatar: effectiveShowAvatar,
            showComposerDoodles: cfg.showComposerDoodles !== false,
            showThemeDecorations: cfg.showThemeDecorations !== false,
            sidebarAnimation: cfg.sidebarAnimation === "full" ? "full" : "lite",
            hostIsDarkHint: readAntigravitySettingsIsDark(),
            cursorFx: buildCursorFxPayload(cfg, false),
        });

        // 仅在光标特效开启且尚未向当前页面注入运行时时按需下发一次，避免每次拖动滑杆重复序列化
        const needCursorFxInject = cfg.cursorFxEnabled !== false && !rendererCursorFxInjected;
        let cursorFxRuntimePromise = Promise.resolve();
        if (needCursorFxInject) {
            const fxRuntimeCode = getCursorFxRuntimeScript();
            if (fxRuntimeCode) {
                rendererCursorFxInjected = true;
                cursorFxRuntimePromise = targetWc.executeJavaScript(fxRuntimeCode).catch(() => {
                    rendererCursorFxInjected = false;
                });
            }
        }

        const script = `
          ${assetInitScript}(() => {
            const rawCfg = ${payload};
            const bank = window.__shittimAssetBank || {};
            const cfg = { ...bank, ...rawCfg };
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
              document.querySelectorAll("[data-shittim-topbar-host='1']").forEach((el) => {
                el.removeAttribute("data-shittim-topbar-host");
              });
              document.querySelectorAll("[data-shittim-topbar-controls='1']").forEach((el) => {
                el.removeAttribute("data-shittim-topbar-controls");
              });
              document.querySelectorAll("[data-shittim-sidebar='1']").forEach((el) => {
                el.removeAttribute("data-shittim-sidebar");
              });
              document.querySelectorAll("[data-shittim-dialog-backdrop='1']").forEach((el) => {
                el.removeAttribute("data-shittim-dialog-backdrop");
              });
              document.querySelectorAll("[data-shittim-settings-modal='1']").forEach((el) => {
                el.removeAttribute("data-shittim-settings-modal");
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
                  "  box-shadow: none !important;",
                  "}",
                  "[data-shittim-bg-cleared='1'],",
                  "[data-shittim-bg-cleared='1']::before,",
                  "[data-shittim-bg-cleared='1']::after {",
                  "  background-image: none !important;",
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

            const getProcessedThemeAssets = (bank) => {
              if (!bank) return null;
              const fcUrl = bank.fieldCampaignUrl || "";
              const bpUrl = bank.battlePassUrl || "";
              const bp2Url = bank.battlePass2Url || "";
              const cdUrl = bank.clueDecoUrl || "";
              const slUrl = bank.schaleLoginUrl || "";
              const gsUrl = bank.gscMarkUrl || "";
              const sig = ["v2", fcUrl.length, bpUrl.length, bp2Url.length, cdUrl.length, slUrl.length, gsUrl.length].join(":");
              if (sig === "v2:0:0:0:0:0:0") return null;

              const cache = window.__shittimProcessedAssets;
              if (cache && cache.sig === sig) {
                return cache.status === "ready" ? cache.data : null;
              }

              const entry = { sig, status: "pending", data: null };
              window.__shittimProcessedAssets = entry;

              const loadImg = (url) =>
                new Promise((resolve) => {
                  if (!url) {
                    resolve(null);
                    return;
                  }
                  const img = new Image();
                  img.onload = () => resolve(img);
                  img.onerror = () => resolve(null);
                  img.src = url;
                });

              const cropImg = (img, sx, sy, sw, sh, dw, dh, mime, quality) => {
                if (!img) return "";
                try {
                  const cvs = document.createElement("canvas");
                  cvs.width = dw;
                  cvs.height = dh;
                  const ctx = cvs.getContext("2d");
                  if (!ctx) return "";
                  const iw = img.naturalWidth || img.width;
                  const ih = img.naturalHeight || img.height;
                  const canExact = iw >= sx + sw && ih >= sy + sh;
                  const rx = canExact ? sx : 0;
                  const ry = canExact ? sy : 0;
                  const rw = canExact ? sw : iw;
                  const rh = canExact ? sh : ih;
                  ctx.drawImage(img, rx, ry, rw, rh, 0, 0, dw, dh);
                  return quality !== undefined ? cvs.toDataURL(mime, quality) : cvs.toDataURL(mime);
                } catch (_) {
                  return "";
                }
              };

              const tintMono = (img, dw, dh, fillStyle, transformMode) => {
                if (!img) return "";
                try {
                  const cvs = document.createElement("canvas");
                  cvs.width = dw;
                  cvs.height = dh;
                  const ctx = cvs.getContext("2d");
                  if (!ctx) return "";
                  ctx.save();
                  if (transformMode === "flipX") {
                    ctx.translate(dw, 0);
                    ctx.scale(-1, 1);
                  } else if (transformMode === "rotate180") {
                    ctx.translate(dw, dh);
                    ctx.rotate(Math.PI);
                  }
                  ctx.drawImage(img, 0, 0, dw, dh);
                  ctx.restore();
                  ctx.globalCompositeOperation = "source-in";
                  ctx.fillStyle = fillStyle;
                  ctx.fillRect(0, 0, dw, dh);
                  return cvs.toDataURL("image/png");
                } catch (_) {
                  return "";
                }
              };

              void Promise.all([
                loadImg(fcUrl),
                loadImg(bpUrl),
                loadImg(bp2Url),
                loadImg(cdUrl),
                loadImg(slUrl),
                loadImg(gsUrl)
              ]).then(([fcImg, bpImg, bp2Img, cdImg, slImg, gsImg]) => {
                if (window.__shittimProcessedAssets !== entry) return;
                entry.data = {
                  fieldBannerUrl: cropImg(fcImg, 420, 80, 1628, 520, 1024, 326, "image/jpeg", 0.90),
                  fieldBtnUrl: cropImg(fcImg, 960, 240, 1088, 360, 544, 180, "image/jpeg", 0.90),
                  /* 收紧 BattlePass_1/2 通用裁切，消除原图四周深蓝圆角边框与外阴影残影 */
                  battlePassBannerUrl: cropImg(bpImg, 16, 10, 524, 78, 524, 78, "image/png"),
                  battlePass2BannerUrl: cropImg(bp2Img, 16, 10, 524, 78, 524, 78, "image/png"),
                  /* 专为白天顶栏裁切中下部桃粉紫云海纹理区，避免宽屏 cover 仅铺出最白的天际线 */
                  battlePass2TopbarUrl: cropImg(bp2Img, 16, 30, 524, 58, 524, 58, "image/png"),
                  clueTlDayUrl: tintMono(cdImg, 402, 325, "rgba(18, 138, 250, 0.58)", "none"),
                  clueTlNightUrl: tintMono(cdImg, 402, 325, "rgba(194, 168, 255, 0.52)", "none"),
                  clueTrDayUrl: tintMono(cdImg, 402, 325, "rgba(18, 138, 250, 0.58)", "flipX"),
                  clueTrNightUrl: tintMono(cdImg, 402, 325, "rgba(194, 168, 255, 0.52)", "flipX"),
                  clueBrDayUrl: tintMono(cdImg, 402, 325, "rgba(18, 138, 250, 0.58)", "rotate180"),
                  clueBrNightUrl: tintMono(cdImg, 402, 325, "rgba(194, 168, 255, 0.52)", "rotate180"),
                  schaleLoginDayUrl: tintMono(slImg, 240, 283, "rgba(18, 138, 250, 0.13)", "none"),
                  schaleLoginNightUrl: tintMono(slImg, 240, 283, "rgba(194, 168, 255, 0.16)", "none"),
                  gscMarkDayUrl: tintMono(gsImg, 240, 218, "rgba(18, 138, 250, 0.12)", "none"),
                  gscMarkNightUrl: tintMono(gsImg, 240, 218, "rgba(194, 168, 255, 0.16)", "none")
                };
                entry.status = "ready";
                if (window.__shittimScheduleApply) {
                  window.__shittimScheduleApply(false);
                }
              });

              return null;
            };

            const ensureGlassThemeStyle = (enabled, uiAlpha, theme, glassLevel, decor, showDecorations, processedAssets, sidebarAnimation) => {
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
              const useDecor = showDecorations !== false;
              const isFullSidebarAnim = sidebarAnimation === "full";
              const schaleUrl = decor && decor.schaleUrl ? decor.schaleUrl : "";
              const haloUrl = decor && decor.haloUrl ? decor.haloUrl : "";
              const pa = processedAssets || {};
              const processedReady = Boolean(processedAssets);

              const activeBannerUrl = useDecor
                ? (isNight ? (pa.battlePassBannerUrl || "") : (pa.battlePass2TopbarUrl || pa.battlePass2BannerUrl || ""))
                : "";
              const activeDayBtnBannerUrl = useDecor ? (pa.battlePass2BannerUrl || "") : "";
              const activeBtnTexUrl = activeDayBtnBannerUrl;
              const activeClueTlUrl = useDecor ? (isNight ? (pa.clueTlNightUrl || "") : (pa.clueTlDayUrl || "")) : "";
              const activeClueTrUrl = useDecor ? (isNight ? (pa.clueTrNightUrl || "") : (pa.clueTrDayUrl || "")) : "";
              const activeClueBrUrl = useDecor ? (isNight ? (pa.clueBrNightUrl || "") : (pa.clueBrDayUrl || "")) : "";
              const activeWingLeftUrl = useDecor ? (isNight ? (pa.schaleLoginNightUrl || "") : (pa.schaleLoginDayUrl || "")) : "";
              const activeWingRightUrl = useDecor ? (isNight ? (pa.gscMarkNightUrl || "") : (pa.gscMarkDayUrl || "")) : "";

              document.documentElement.setAttribute("data-shittim-persona", persona);
              if (mismatch) {
                document.documentElement.setAttribute("data-shittim-mismatch", "1");
              } else {
                document.documentElement.removeAttribute("data-shittim-mismatch");
              }

              const modeKey = [
                "ba10",
                isNight ? "night" : "day",
                mismatch ? "m1" : "m0",
                uiAlpha.toFixed(2),
                isLite ? "lite" : "std",
                useDecor ? "d1" : "d0",
                isFullSidebarAnim ? "sf" : "sl",
                processedReady ? "p1" : "p0",
                schaleUrl ? "s1" : "s0",
                haloUrl ? "h1" : "h0"
              ].join(":");
              if (styleEl.dataset.modeKey === modeKey) return;
              styleEl.dataset.modeKey = modeKey;

              // 定制什亭之匣双色几何档案夹矢量图标（展开/收起双态 × 日/夜双生）
              const buildShittimFolderSvgUri = (nightMode, isOpen) => {
                const bodyFill = nightMode ? "#2C1E5C" : "#DCEFFF";
                const bodyFill2 = nightMode ? "#3B2878" : "#F0F8FF";
                const stroke = nightMode ? "#C2A8FF" : "#128AFA";
                const tabFill = nightMode ? "#6EE7FF" : "#2CA8FF";
                const subAccent = nightMode ? "#6EE7FF" : "#FF88BC";
                const starFill = nightMode ? "#E5DAFF" : "#0B6ED6";
                const sheetFill = nightMode ? "#F2EBFF" : "#FFFFFF";
                const inner = isOpen
                  ? '<path d="M2.3 5.0 C2.3 4.1 3.0 3.5 3.9 3.5 L7.6 3.5 L9.1 5.0 L15.6 5.0 C16.3 5.0 16.9 5.6 16.9 6.3 L16.9 15.6 L2.3 15.6 Z" fill="' + bodyFill + '" stroke="' + stroke + '" stroke-width="1.15" stroke-linejoin="round"/>' +
                    '<rect x="4.5" y="6.2" width="10.8" height="6.2" rx="1" fill="' + sheetFill + '" stroke="' + stroke + '" stroke-opacity="0.65" stroke-width="0.85"/>' +
                    '<rect x="12.2" y="5.6" width="2.6" height="1.4" rx="0.5" fill="' + subAccent + '"/>' +
                    '<line x1="6.1" y1="8.1" x2="11.2" y2="8.1" stroke="' + stroke + '" stroke-opacity="0.55" stroke-width="0.9" stroke-linecap="round"/>' +
                    '<line x1="6.1" y1="9.6" x2="9.6" y2="9.6" stroke="' + subAccent + '" stroke-opacity="0.8" stroke-width="0.9" stroke-linecap="round"/>' +
                    '<path d="M2.2 16.5 L4.1 9.8 L18.4 9.8 L16.7 16.5 Z" fill="' + bodyFill2 + '" stroke="' + stroke + '" stroke-width="1.25" stroke-linejoin="round"/>' +
                    '<path d="M10.4 11.4 L11.0 12.7 L12.3 13.3 L11.0 13.9 L10.4 15.2 L9.8 13.9 L8.5 13.3 L9.8 12.7 Z" fill="' + starFill + '"/>'
                  : '<path d="M2.5 5.2 C2.5 4.3 3.2 3.6 4.1 3.6 L7.8 3.6 L9.3 5.2 L16.2 5.2 C16.9 5.2 17.5 5.8 17.5 6.5 L17.5 8.5 L2.5 8.5 Z" fill="' + tabFill + '" fill-opacity="0.35" stroke="' + stroke + '" stroke-width="1.15" stroke-linejoin="round"/>' +
                    '<path d="M2.5 6.6 L16.4 6.6 C17.1 6.6 17.6 7.1 17.6 7.8 L17.6 14.3 L15.5 16.4 L3.7 16.4 C3.0 16.4 2.5 15.9 2.5 15.2 Z" fill="' + bodyFill + '" stroke="' + stroke + '" stroke-width="1.25" stroke-linejoin="round"/>' +
                    '<line x1="3.8" y1="8.3" x2="15.8" y2="8.3" stroke="' + sheetFill + '" stroke-opacity="0.72" stroke-width="0.9" stroke-linecap="round"/>' +
                    '<rect x="13.8" y="7.8" width="2.2" height="1.2" rx="0.5" fill="' + subAccent + '"/>' +
                    '<path d="M10 9.0 L10.7 10.9 L12.6 11.6 L10.7 12.3 L10 14.2 L9.3 12.3 L7.4 11.6 L9.3 10.9 Z" fill="' + starFill + '"/>';
                const svg =
                  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none">' +
                  inner +
                  "</svg>";
                return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
              };

              // 复刻开屏动画同源的四向等边三角矩阵 SVG 平铺纹（Layer 0 大三角 / Layer 1 小三角 + 微星点）
              const buildSidebarTriangleSvgUri = (nightMode, layerIdx) => {
                const tile = layerIdx === 0 ? 240 : 180;
                const makeRand = (seed) => {
                  let s = seed;
                  return () => {
                    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
                    return s / 0x7fffffff;
                  };
                };
                const fmt = (n) => n.toFixed(1);
                const triPath = (cx, cy, size, dir) => {
                  const h = size * 0.866;
                  const half = size / 2;
                  const halfH = h / 2;
                  if (dir === 0) {
                    return "M" + fmt(cx - half) + "," + fmt(cy + halfH) + " L" + fmt(cx) + "," + fmt(cy - halfH) + " L" + fmt(cx + half) + "," + fmt(cy + halfH) + " Z";
                  }
                  if (dir === 2) {
                    return "M" + fmt(cx - half) + "," + fmt(cy - halfH) + " L" + fmt(cx) + "," + fmt(cy + halfH) + " L" + fmt(cx + half) + "," + fmt(cy - halfH) + " Z";
                  }
                  if (dir === 1) {
                    return "M" + fmt(cx - halfH) + "," + fmt(cy - half) + " L" + fmt(cx + halfH) + "," + fmt(cy) + " L" + fmt(cx - halfH) + "," + fmt(cy + half) + " Z";
                  }
                  return "M" + fmt(cx + halfH) + "," + fmt(cy - half) + " L" + fmt(cx - halfH) + "," + fmt(cy) + " L" + fmt(cx + halfH) + "," + fmt(cy + half) + " Z";
                };
                const wrapOffsets = (coord, margin) => {
                  const out = [0];
                  if (coord < margin) out.push(tile);
                  if (coord > tile - margin) out.push(-tile);
                  return out;
                };

                const rand = makeRand(layerIdx === 0 ? 17 : 61);
                const fillPalette = nightMode ? ["#C2A8FF", "#9F7BFF", "#6EE7FF"] : ["#128AFA", "#4DC2FF", "#FF88BC"];
                const strokePalette = nightMode ? ["#C2A8FF", "#6EE7FF"] : ["#128AFA", "#FF88BC"];
                const count = layerIdx === 0 ? 7 : 6;
                const pieces = [];

                for (let i = 0; i < count; i += 1) {
                  const cx = rand() * tile;
                  const cy = rand() * tile;
                  const size = layerIdx === 0 ? 22 + rand() * 22 : 11 + rand() * 11;
                  const dir = Math.floor(rand() * 4);
                  const isStroke = layerIdx === 0 ? i >= 5 : i >= 3;
                  const xs = wrapOffsets(cx, size * 0.65);
                  const ys = wrapOffsets(cy, size * 0.65);

                  if (isStroke) {
                    const sc = strokePalette[i % strokePalette.length];
                    const sw = layerIdx === 0 ? "1.1" : "1";
                    const so = layerIdx === 0
                      ? (nightMode ? "0.20" : "0.18")
                      : (0.16 + rand() * 0.06).toFixed(2);
                    for (let xi = 0; xi < xs.length; xi += 1) {
                      for (let yi = 0; yi < ys.length; yi += 1) {
                        pieces.push('<path d="' + triPath(cx + xs[xi], cy + ys[yi], size, dir) + '" stroke="' + sc + '" stroke-opacity="' + so + '" stroke-width="' + sw + '" stroke-linejoin="round"/>');
                      }
                    }
                  } else {
                    const fc = fillPalette[i % fillPalette.length];
                    const fo = layerIdx === 0
                      ? (0.08 + rand() * 0.06).toFixed(2)
                      : (0.11 + rand() * 0.07).toFixed(2);
                    for (let xi = 0; xi < xs.length; xi += 1) {
                      for (let yi = 0; yi < ys.length; yi += 1) {
                        pieces.push('<path d="' + triPath(cx + xs[xi], cy + ys[yi], size, dir) + '" fill="' + fc + '" fill-opacity="' + fo + '"/>');
                      }
                    }
                  }
                }

                if (layerIdx === 1) {
                  for (let s = 0; s < 6; s += 1) {
                    const sx = rand() * tile;
                    const sy = rand() * tile;
                    const sr = (0.9 + rand() * 0.8).toFixed(2);
                    const sf = fillPalette[s % fillPalette.length];
                    const so = (0.18 + rand() * 0.12).toFixed(2);
                    const sxs = wrapOffsets(sx, 3);
                    const sys = wrapOffsets(sy, 3);
                    for (let xi = 0; xi < sxs.length; xi += 1) {
                      for (let yi = 0; yi < sys.length; yi += 1) {
                        pieces.push('<circle cx="' + fmt(sx + sxs[xi]) + '" cy="' + fmt(sy + sys[yi]) + '" r="' + sr + '" fill="' + sf + '" fill-opacity="' + so + '"/>');
                      }
                    }
                  }
                }

                const svg =
                  '<svg xmlns="http://www.w3.org/2000/svg" width="' + tile + '" height="' + tile + '" viewBox="0 0 ' + tile + " " + tile + '" fill="none">' +
                  pieces.join("") +
                  "</svg>";
                return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
              };

              // 选中态对话卡片右侧微型等边三角几何微簇
              const buildSelectedRowTriSvgUri = (nightMode) => {
                const mainColor = nightMode ? "#C2A8FF" : "#128AFA";
                const subColor = nightMode ? "#6EE7FF" : "#FF88BC";
                const sparkColor = nightMode ? "#F3EEFF" : "#4DC2FF";
                const svg =
                  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32" viewBox="0 0 64 32" fill="none">' +
                  '<path d="M40.0,19.9 L44.5,12.1 L49.0,19.9 Z" fill="' + mainColor + '" fill-opacity="0.16"/>' +
                  '<path d="M51.2,11.0 L58.4,15.2 L51.2,19.4 Z" stroke="' + subColor + '" stroke-opacity="0.22" stroke-width="1" stroke-linejoin="round"/>' +
                  '<circle cx="33.5" cy="10.5" r="1.3" fill="' + sparkColor + '" fill-opacity="0.20"/>' +
                  "</svg>";
                return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
              };

              // 参考 Field_Campaign_Result_Bg.png 的右侧 ▲▼▲▼ 晶格等边三角阵（由右向左平滑渐隐透明）
              const buildFolderLatticeSvgUri = (nightMode, isActive) => {
                const s = 12;
                const h = s * 0.866;
                const halfS = s / 2;
                const fmt = (n) => n.toFixed(1);
                let seed = 73;
                const nextRand = () => {
                  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
                  return seed / 0x7fffffff;
                };
                const palette = nightMode ? ["#C2A8FF", "#9F7BFF", "#6EE7FF"] : ["#128AFA", "#4DC2FF", "#FF88BC"];
                const maxFillOp = isActive ? 0.26 : 0.15;
                const maxStrokeOp = nightMode ? (isActive ? 0.28 : 0.16) : (isActive ? 0.24 : 0.14);
                const cells = [];

                for (let row = 0; row < 3; row += 1) {
                  const y0 = row * h + 1.4;
                  const y1 = y0 + h;
                  for (let col = 6; col <= 23; col += 1) {
                    const cx = col * halfS;
                    const t = Math.max(0, Math.min(1, (cx - 34) / 106));
                    const fade = Math.pow(t, 1.55);
                    const rnd = nextRand();
                    if (t <= 0.04 || fade * (0.55 + rnd * 0.75) < 0.09) {
                      continue;
                    }
                    const pointUp = (row + col) % 2 === 0;
                    const xL = cx - halfS;
                    const xR = cx + halfS;
                    const d = pointUp
                      ? "M" + fmt(cx) + "," + fmt(y0) + " L" + fmt(xR) + "," + fmt(y1) + " L" + fmt(xL) + "," + fmt(y1) + " Z"
                      : "M" + fmt(xL) + "," + fmt(y0) + " L" + fmt(xR) + "," + fmt(y0) + " L" + fmt(cx) + "," + fmt(y1) + " Z";
                    const color = rnd > 0.84 ? palette[2] : (row + col) % 3 === 0 ? palette[1] : palette[0];
                    const fillOp = (maxFillOp * fade * (0.48 + rnd * 0.62)).toFixed(3);
                    let strokeAttr = "";
                    if (t > 0.56 && rnd > 0.35) {
                      const sOp = (maxStrokeOp * fade).toFixed(3);
                      strokeAttr = ' stroke="' + color + '" stroke-opacity="' + sOp + '" stroke-width="0.6" stroke-linejoin="round"';
                    }
                    cells.push('<path d="' + d + '" fill="' + color + '" fill-opacity="' + fillOp + '"' + strokeAttr + "/>");
                  }
                }

                const svg =
                  '<svg xmlns="http://www.w3.org/2000/svg" width="140" height="34" viewBox="0 0 140 34" preserveAspectRatio="xMaxYMid slice" fill="none">' +
                  cells.join("") +
                  "</svg>";
                return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
              };

              // 多层 background 组装辅助：确保 background-image/size/position/repeat 数量严格对齐
              const buildLayeredBgProps = (layers) => {
                const valid = layers.filter(Boolean);
                if (valid.length === 0) {
                  return ["  background-image: none !important;"];
                }
                return [
                  "  background-image: " + valid.map((l) => l.image).join(", ") + " !important;",
                  "  background-size: " + valid.map((l) => l.size).join(", ") + " !important;",
                  "  background-position: " + valid.map((l) => l.pos).join(", ") + " !important;",
                  "  background-repeat: " + valid.map((l) => l.repeat).join(", ") + " !important;"
                ];
              };

              const k = Math.max(0, Math.min(1, uiAlpha));
              const calcAlpha = (floorVal, ceilVal, liteBoost = 0) => {
                const base = floorVal + (ceilVal - floorVal) * k;
                return Math.min(0.98, base + (isLite ? liteBoost : 0)).toFixed(3);
              };

              // 主次材质反差：外框双翼高实利落 BA 卡，中央 AI 对话流轻卡片通透流，产物卡/气泡/代码块实卡浮出
              const chromeAlpha = calcAlpha(isNight ? 0.60 : 0.62, isNight ? 0.92 : 0.94, isNight ? 0.05 : 0.04);
              const topbarAlpha = calcAlpha(isNight ? 0.72 : 0.70, 0.90, 0.04);
              const composerAlpha = calcAlpha(isNight ? 0.70 : 0.72, isNight ? 0.94 : 0.96, isNight ? 0.04 : 0.03);
              const readAlpha = calcAlpha(isNight ? 0.36 : 0.38, isNight ? 0.68 : 0.72, 0.06);
              const cardSolidAlpha = calcAlpha(isNight ? 0.74 : 0.76, isNight ? 0.92 : 0.94, isNight ? 0.04 : 0.03);
              const bubbleAlpha = calcAlpha(isNight ? 0.56 : 0.60, isNight ? 0.80 : 0.84, isNight ? 0.04 : 0.03);
              const codeAlpha = calcAlpha(isNight ? 0.80 : 0.82, isNight ? 0.94 : 0.96, isNight ? 0.03 : 0.02);

              const blurChrome = isLite ? "none" : "blur(14px) saturate(155%)";
              const blurComposer = isLite ? "none" : "blur(18px) saturate(165%)";
              const blurFloat = isLite ? "none" : "blur(24px) saturate(170%)";

              const tokens = isNight
                ? [
                    "--shittim-base-top: #100E2E;",
                    "--shittim-base-bottom: #23184A;",
                    "--shittim-accent: #C2A8FF;",
                    "--shittim-accent-strong: #E1D4FF;",
                    "--shittim-accent-light: #A98BFF;",
                    "--shittim-accent-sub: #6EE7FF;",
                    "--shittim-accent-sub-soft: rgba(110, 231, 255, 0.16);",
                    "--shittim-accent-soft: rgba(194, 168, 255, 0.16);",
                    "--shittim-accent-hud: rgba(194, 168, 255, 0.56);",
                    "--shittim-warm: rgba(255, 217, 194, 0.55);",
                    "--shittim-persona-ring: #C2A8FF;",
                    "--shittim-persona-glow: rgba(194, 168, 255, 0.30);",
                    "--shittim-surface-chrome: rgba(24, 18, 54, " + chromeAlpha + ");",
                    "--shittim-surface-topbar: rgba(22, 16, 50, " + topbarAlpha + ");",
                    "--shittim-surface-composer: rgba(28, 20, 62, " + composerAlpha + ");",
                    "--shittim-surface-read: rgba(20, 15, 46, " + readAlpha + ");",
                    "--shittim-surface-card-solid: rgba(29, 21, 64, " + cardSolidAlpha + ");",
                    "--shittim-surface-bubble: rgba(54, 38, 108, " + bubbleAlpha + ");",
                    "--shittim-surface-code: rgba(16, 12, 38, " + codeAlpha + ");",
                    "--shittim-surface-popup: rgba(24, 18, 54, 0.94);",
                    "--shittim-surface-frosted: rgba(32, 24, 70, 0.84);",
                    "--shittim-surface-hover: rgba(194, 168, 255, 0.14);",
                    "--shittim-surface-active: rgba(194, 168, 255, 0.24);",
                    "--shittim-text-primary: #F3EEFF;",
                    "--shittim-text-secondary: #C4B8E4;",
                    "--shittim-text-muted: #8E82B4;",
                    "--shittim-text-on-accent: #140D2E;",
                    "--shittim-inline-code-bg: rgba(194, 168, 255, 0.20);",
                    "--shittim-inline-code-text: #DFD2FF;",
                    "--shittim-hairline: rgba(194, 168, 255, 0.24);",
                    "--shittim-border: rgba(194, 168, 255, 0.42);",
                    "--shittim-border-active: rgba(214, 194, 255, 0.84);",
                    "--shittim-highlight-inset: inset 0 1px 0 rgba(226, 210, 255, 0.18);",
                    "--shittim-edge-glow: 0 0 0 1px rgba(194, 168, 255, 0.12);",
                    "--shittim-shadow-sm: 0 2px 0 rgba(10, 6, 28, 0.56), 0 4px 14px rgba(8, 4, 24, 0.44);",
                    "--shittim-shadow-md: 0 3px 0 rgba(10, 6, 28, 0.64), 0 10px 26px rgba(8, 4, 24, 0.54);",
                    "--shittim-shadow-lg: 0 4px 0 rgba(10, 6, 28, 0.72), 0 18px 42px rgba(4, 2, 16, 0.68);",
                    "--shittim-focus-ring: 0 0 0 3px rgba(194, 168, 255, 0.28);",
                    "--shittim-header-tint: rgba(194, 168, 255, 0.13);",
                    "--shittim-selected-start: rgba(194, 168, 255, 0.24);",
                    "--shittim-selected-end: rgba(110, 231, 255, 0.07);",
                    "--shittim-section-title: #D2BEFF;",
                    "--shittim-folder-text-closed: #CFC2ED;",
                    "--shittim-folder-text-open: #F7F2FF;",
                    "--shittim-folder-edge-closed: rgba(194, 168, 255, 0.46);",
                    "--shittim-folder-slant-bg: rgba(194, 168, 255, 0.05);",
                    "--shittim-folder-slant-bg-open: rgba(194, 168, 255, 0.11);",
                    "--shittim-folder-slant-tint: rgba(194, 168, 255, 0.07);",
                    "--shittim-folder-slant-tint-open: rgba(194, 168, 255, 0.16);",
                    "--shittim-folder-slant-border-idle: rgba(194, 168, 255, 0.18);",
                    "--shittim-folder-slant-border-open: rgba(194, 168, 255, 0.40);",
                    "--shittim-surface-sticky-mask: rgba(24, 18, 54, 0.94);"
                  ]
                : [
                    "--shittim-base-top: #C9ECFF;",
                    "--shittim-base-bottom: #F4FAFF;",
                    "--shittim-accent: #128AFA;",
                    "--shittim-accent-strong: #0B6ED6;",
                    "--shittim-accent-light: #4DC2FF;",
                    "--shittim-accent-sub: #FF88BC;",
                    "--shittim-accent-sub-soft: rgba(255, 136, 188, 0.16);",
                    "--shittim-accent-soft: rgba(18, 138, 250, 0.12);",
                    "--shittim-accent-hud: rgba(18, 138, 250, 0.55);",
                    "--shittim-warm: #FFD9C2;",
                    "--shittim-persona-ring: #128AFA;",
                    "--shittim-persona-glow: rgba(18, 138, 250, 0.24);",
                    "--shittim-surface-chrome: rgba(248, 252, 255, " + chromeAlpha + ");",
                    "--shittim-surface-topbar: rgba(244, 250, 255, " + topbarAlpha + ");",
                    "--shittim-surface-composer: rgba(252, 254, 255, " + composerAlpha + ");",
                    "--shittim-surface-read: rgba(255, 255, 255, " + readAlpha + ");",
                    "--shittim-surface-card-solid: rgba(250, 253, 255, " + cardSolidAlpha + ");",
                    "--shittim-surface-bubble: rgba(223, 242, 255, " + bubbleAlpha + ");",
                    "--shittim-surface-code: rgba(244, 249, 255, " + codeAlpha + ");",
                    "--shittim-surface-popup: rgba(250, 253, 255, 0.94);",
                    "--shittim-surface-frosted: rgba(246, 251, 255, 0.86);",
                    "--shittim-surface-hover: rgba(18, 138, 250, 0.10);",
                    "--shittim-surface-active: rgba(18, 138, 250, 0.18);",
                    "--shittim-text-primary: #132844;",
                    "--shittim-text-secondary: #436185;",
                    "--shittim-text-muted: #728CA8;",
                    "--shittim-text-on-accent: #FFFFFF;",
                    "--shittim-inline-code-bg: rgba(255, 136, 188, 0.16);",
                    "--shittim-inline-code-text: #C23676;",
                    "--shittim-hairline: rgba(18, 138, 250, 0.24);",
                    "--shittim-border: rgba(18, 138, 250, 0.42);",
                    "--shittim-border-active: rgba(18, 138, 250, 0.85);",
                    "--shittim-highlight-inset: inset 0 1px 0 rgba(255, 255, 255, 0.94);",
                    "--shittim-edge-glow: 0 0 0 1px rgba(255, 255, 255, 0.65);",
                    "--shittim-shadow-sm: 0 2px 0 rgba(18, 96, 176, 0.14), 0 4px 12px rgba(24, 90, 160, 0.10);",
                    "--shittim-shadow-md: 0 3px 0 rgba(18, 96, 176, 0.16), 0 8px 22px rgba(24, 90, 160, 0.14);",
                    "--shittim-shadow-lg: 0 4px 0 rgba(18, 96, 176, 0.18), 0 16px 38px rgba(18, 72, 138, 0.20);",
                    "--shittim-focus-ring: 0 0 0 3px rgba(18, 138, 250, 0.22);",
                    "--shittim-header-tint: rgba(18, 138, 250, 0.10);",
                    "--shittim-selected-start: rgba(18, 138, 250, 0.16);",
                    "--shittim-selected-end: rgba(18, 138, 250, 0.05);",
                    "--shittim-section-title: #1472CE;",
                    "--shittim-folder-text-closed: #284970;",
                    "--shittim-folder-text-open: #0C2545;",
                    "--shittim-folder-edge-closed: rgba(18, 138, 250, 0.44);",
                    "--shittim-folder-slant-bg: rgba(18, 138, 250, 0.04);",
                    "--shittim-folder-slant-bg-open: rgba(18, 138, 250, 0.09);",
                    "--shittim-folder-slant-tint: rgba(18, 138, 250, 0.055);",
                    "--shittim-folder-slant-tint-open: rgba(18, 138, 250, 0.13);",
                    "--shittim-folder-slant-border-idle: rgba(18, 138, 250, 0.17);",
                    "--shittim-folder-slant-border-open: rgba(18, 138, 250, 0.36);",
                    "--shittim-surface-sticky-mask: rgba(244, 250, 255, 0.94);"
                  ];

              const cssUrlOrNone = (u) => (u ? 'url("' + u + '")' : "none");

              // 共用几何、磨砂分级、官方素材 URL 与向后兼容旧变量别名
              tokens.push(
                "--shittim-blur-chrome: " + blurChrome + ";",
                "--shittim-blur-composer: " + blurComposer + ";",
                "--shittim-blur-float: " + blurFloat + ";",
                "--shittim-radius-lg: 8px;",
                "--shittim-radius-md: 6px;",
                "--shittim-radius-sm: 4px;",
                "--shittim-skew: -12deg;",
                "--shittim-folder-closed-svg: " + buildShittimFolderSvgUri(isNight, false) + ";",
                "--shittim-folder-open-svg: " + buildShittimFolderSvgUri(isNight, true) + ";",
                "--shittim-tri-layer-a: " + (useDecor ? buildSidebarTriangleSvgUri(isNight, 0) : "none") + ";",
                "--shittim-tri-layer-b: " + (useDecor ? buildSidebarTriangleSvgUri(isNight, 1) : "none") + ";",
                "--shittim-selected-tri-svg: " + (useDecor ? buildSelectedRowTriSvgUri(isNight) : "none") + ";",
                "--shittim-folder-lattice-idle: " + (useDecor ? buildFolderLatticeSvgUri(isNight, false) : "none") + ";",
                "--shittim-folder-lattice-active: " + (useDecor ? buildFolderLatticeSvgUri(isNight, true) : "none") + ";",
                "--shittim-schale-url: " + cssUrlOrNone(schaleUrl) + ";",
                "--shittim-halo-url: " + cssUrlOrNone(haloUrl) + ";",
                "--shittim-banner-url: " + cssUrlOrNone(activeBannerUrl) + ";",
                "--shittim-btn-tex-url: " + cssUrlOrNone(activeBtnTexUrl) + ";",
                "--shittim-clue-tl-url: " + cssUrlOrNone(activeClueTlUrl) + ";",
                "--shittim-clue-tr-url: " + cssUrlOrNone(activeClueTrUrl) + ";",
                "--shittim-clue-br-url: " + cssUrlOrNone(activeClueBrUrl) + ";",
                "--shittim-wing-left-url: " + cssUrlOrNone(activeWingLeftUrl) + ";",
                "--shittim-wing-right-url: " + cssUrlOrNone(activeWingRightUrl) + ";",
                "--shittim-campaign-text: " + (isNight ? "#F2F8FF" : (activeDayBtnBannerUrl ? "#16325C" : "#FFFFFF")) + ";",
                "--shittim-surface-sidebar: var(--shittim-surface-chrome);",
                "--shittim-surface-card: var(--shittim-surface-read);",
                "--shittim-border-subtle: var(--shittim-hairline);",
                "--shittim-cta-bg: var(--shittim-accent);",
                "--shittim-cta-bg-hover: var(--shittim-accent-strong);",
                "--shittim-cta-border: var(--shittim-border);",
                "--shittim-cta-text: var(--shittim-text-on-accent);"
              );

              const baseLayerBg = isNight
                ? "radial-gradient(62% 42% at 78% 4%, rgba(194, 168, 255, 0.24), transparent), radial-gradient(48% 36% at 14% 86%, rgba(110, 231, 255, 0.12), transparent), linear-gradient(180deg, var(--shittim-base-top) 0%, var(--shittim-base-bottom) 100%)"
                : "linear-gradient(180deg, var(--shittim-base-top) 0%, var(--shittim-base-bottom) 100%)";

              const sidebarRootSelector =
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]):not([role="navigation"] [data-testid="conversation-list-sidebar"]):not([data-shittim-sidebar="1"] [data-shittim-sidebar="1"])';

              const newConvBtnSelector =
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is(button, a, [role="button"]):is([class*="bg-primary"], [class*="bg-sidebar-primary"], [class*="bg-foreground"], [class*="bg-black"], [class*="bg-zinc-9"], [class*="bg-neutral-9"], [class*="bg-slate-9"], [data-testid*="new-chat"], [data-testid*="new-conversation"], [aria-label*="New Conversation" i], [aria-label*="New Chat" i]):not([aria-label*="in Project" i]):not([aria-label*="in Folder" i]):not([aria-label*="in Workspace" i]):not([title*="in Project" i]):not([data-testid*="in-project" i]):not([data-testid*="project-new" i]):not([data-shittim-project-action="1"]):not([data-shittim-project-folder="1"] *)';

              const sidePanelBtnMatch =
                ':is(button, [role="button"]):is([aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i])';

              const maximizeBtnMatch =
                ':is(button, [role="button"]):is([aria-label*="Maximize" i], [title*="Maximize" i], [data-tooltip*="Maximize" i], [aria-label*="Restore" i], [title*="Restore" i], [data-tooltip*="Restore" i], [aria-label*="最大化"], [aria-label*="还原"])';

              const rightCtrlBtnMatch = ":is(" + sidePanelBtnMatch + ", " + maximizeBtnMatch + ")";

              const chromeHostScope =
                ':is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell > header)';

              const paneChromeScope =
                ':is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell, [data-tiling-pane], [data-pane-id], [data-main-content-body])';

              const popupAndCtrlExclude =
                ':not(button):not([role="button"]):not(a):not(input):not(textarea):not([role="menu"]):not([role="menu"] *):not([role="listbox"]):not([role="listbox"] *):not([role="dialog"]):not([role="dialog"] *):not([role="alertdialog"]):not([role="alertdialog"] *):not([role="tooltip"]):not([role="tooltip"] *):not([data-radix-popper-content-wrapper]):not([data-radix-popper-content-wrapper] *):not([class*="bg-popover"]):not([class*="bg-popover"] *):not([data-testid="custom-window-controls"]):not([data-testid="custom-window-controls"] *):not([data-window-controls]):not([data-window-controls] *):not([id^="shittim-"]):not([class*="shittim-"])';

              const shellBoundaryExclude =
                ':not([data-shittim-topbar="1"]):not([data-shittim-sidebar="1"]):not([data-testid="conversation-list-sidebar"]):not([data-testid="settings-sidebar"]):not([role="navigation"]):not(.agy-shell):not(.agy-inset-shell):not(.agy-sheet):not(.agy-home):not([data-tiling-pane]):not([data-pane-id]):not([data-main-content-body]):not([data-side-panel-body]):not(.animate-overview-panel):not([data-testid="conversation-view"]):not([data-testid="autoscroll-viewport"])';

              const rightCtrlWrapSelector =
                paneChromeScope +
                " :is(div, span)" +
                popupAndCtrlExclude +
                shellBoundaryExclude +
                ":is(:has(> " +
                rightCtrlBtnMatch +
                "), :has(> :is(div, span)" +
                popupAndCtrlExclude +
                " > " +
                rightCtrlBtnMatch +
                "), :has(> :is(div, span)" +
                popupAndCtrlExclude +
                " > :is(div, span)" +
                popupAndCtrlExclude +
                " > " +
                rightCtrlBtnMatch +
                "))";

              const topbarMenuBtnBaseSelector =
                ':is([data-shittim-topbar="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell > header) :is(button, a, [role="button"], [role="menuitem"]):not([data-shittim-topbar-controls="1"] *):not([aria-label*="Side Panel" i]):not([title*="Side Panel" i]):not([data-tooltip*="Side Panel" i]):not([aria-label*="侧边面板"]):not([data-testid*="side-panel" i]):not([data-testid*="right-panel" i]):not([data-testid="custom-window-controls"] *):not([data-window-controls] *):not(.shittim-avatar-badge):not([id*="shittim-"]):not([role="menu"] *):not([role="listbox"] *):not([data-radix-popper-content-wrapper] *):not([data-side] *):not([class*="bg-popover"] *):not([class*="absolute"] *):not([class*="fixed"] *):not(ul *)';

              const topbarMaximizeBtnSelector =
                ':is([data-shittim-topbar="1"], [data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell) :is(button, [role="button"]):is([aria-label*="Maximize" i], [title*="Maximize" i], [data-tooltip*="Maximize" i], [aria-label*="Restore" i], [title*="Restore" i], [data-tooltip*="Restore" i], [aria-label*="最大化"], [aria-label*="还原"]):not([data-testid="custom-window-controls"] *):not([data-window-controls] *):not([role="menu"] *):not([role="listbox"] *):not([data-radix-popper-content-wrapper] *):not([class*="bg-popover"] *)';

              const topbarMenuBtnSelector = ":is(" + topbarMenuBtnBaseSelector + ", " + topbarMaximizeBtnSelector + ")";

              const topbarRightBtnSelector =
                ':is([data-shittim-topbar-controls="1"] :is(button, a, [role="button"], [role="menuitem"]):not([aria-label*="Maximize" i]):not([title*="Maximize" i]):not([data-tooltip*="Maximize" i]):not([aria-label*="Restore" i]):not([title*="Restore" i]):not([data-tooltip*="Restore" i]):not([aria-label*="最大化"]):not([aria-label*="还原"]):not([class*="absolute"] *):not([class*="fixed"] *), html body :is(button, [role="button"]):is([aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i])):not(.shittim-avatar-badge):not([id*="shittim-"]):not([data-testid="custom-window-controls"] *):not([data-window-controls] *):not([role="menu"] *):not([role="listbox"] *):not([data-radix-popper-content-wrapper] *):not([data-side] *):not([class*="bg-popover"] *):not(ul *)';

              const topbarBgLayers = [
                {
                  image: "linear-gradient(90deg, transparent 0%, var(--shittim-accent) 26%, var(--shittim-accent-sub) 74%, transparent 100%)",
                  size: "100% 1.5px",
                  pos: "bottom center",
                  repeat: "no-repeat"
                }
              ];
              if (activeBannerUrl) {
                topbarBgLayers.push(
                  {
                    image: isNight
                      ? "linear-gradient(90deg, rgba(22, 15, 52, 0.68) 0%, rgba(28, 18, 64, 0.36) 50%, rgba(22, 15, 52, 0.66) 100%)"
                      : "linear-gradient(90deg, rgba(232, 246, 255, 0.78) 0%, rgba(244, 249, 255, 0.46) 24%, rgba(255, 248, 252, 0.26) 50%, rgba(244, 249, 255, 0.46) 76%, rgba(232, 246, 255, 0.76) 100%)",
                    size: "100% 100%",
                    pos: "0 0",
                    repeat: "no-repeat"
                  },
                  {
                    image: 'url("' + activeBannerUrl + '")',
                    size: "cover",
                    pos: "center center",
                    repeat: "no-repeat"
                  }
                );
              }

              const leftSidebarBgLayers = [
                {
                  image: "linear-gradient(90deg, var(--shittim-accent) 0%, var(--shittim-accent-light) 74%, var(--shittim-accent-sub) 100%)",
                  size: "100% 3px",
                  pos: "0 0",
                  repeat: "no-repeat"
                },
                {
                  image: "linear-gradient(180deg, var(--shittim-header-tint) 0px, transparent 56px)",
                  size: "100% 56px",
                  pos: "0 3px",
                  repeat: "no-repeat"
                },
                activeClueTlUrl
                  ? {
                      image: 'url("' + activeClueTlUrl + '")',
                      size: "148px auto",
                      pos: "0 3px",
                      repeat: "no-repeat"
                    }
                  : null,
                activeWingLeftUrl
                  ? {
                      image: 'url("' + activeWingLeftUrl + '")',
                      size: "118px auto",
                      pos: "right 12px bottom 12px",
                      repeat: "no-repeat"
                    }
                  : null
              ];

              const rightPanelBgLayers = [
                {
                  image: "linear-gradient(90deg, var(--shittim-accent-sub) 0%, var(--shittim-accent-light) 30%, var(--shittim-accent) 100%)",
                  size: "100% 3px",
                  pos: "0 0",
                  repeat: "no-repeat"
                },
                {
                  image: "linear-gradient(180deg, var(--shittim-header-tint) 0px, transparent 56px)",
                  size: "100% 56px",
                  pos: "0 3px",
                  repeat: "no-repeat"
                },
                activeClueTrUrl
                  ? {
                      image: 'url("' + activeClueTrUrl + '")',
                      size: "148px auto",
                      pos: "right 0 top 3px",
                      repeat: "no-repeat"
                    }
                  : null,
                activeWingRightUrl
                  ? {
                      image: 'url("' + activeWingRightUrl + '")',
                      size: "112px auto",
                      pos: "right 14px bottom 14px",
                      repeat: "no-repeat"
                    }
                  : null
              ];

              const dialogBgLayers = [
                {
                  image: "linear-gradient(90deg, var(--shittim-accent) 0%, var(--shittim-accent-light) 74%, var(--shittim-accent-sub) 100%)",
                  size: "100% 3px",
                  pos: "0 0",
                  repeat: "no-repeat"
                },
                activeClueBrUrl
                  ? {
                      image: 'url("' + activeClueBrUrl + '")',
                      size: "136px auto",
                      pos: "right bottom",
                      repeat: "no-repeat"
                    }
                  : null
              ];

              const newBtnBeforeBg = isNight
                ? activeBannerUrl
                  ? [
                      "  background-color: #261B5C !important;",
                      '  background-image: linear-gradient(110deg, rgba(22, 14, 58, 0.48) 0%, rgba(40, 24, 88, 0.28) 55%, rgba(56, 28, 98, 0.42) 100%), url("' + activeBannerUrl + '") !important;',
                      "  background-size: 100% 100%, cover !important;",
                      "  background-position: 0 0, center center !important;",
                      "  background-repeat: no-repeat, no-repeat !important;",
                      "  border: 1px solid rgba(194, 168, 255, 0.66) !important;",
                      "  box-shadow: inset 0 1px 0 rgba(232, 218, 255, 0.38), 0 3px 0 #10092A, 0 6px 16px rgba(138, 92, 246, 0.38) !important;"
                    ].join(" ")
                  : [
                      "  background: linear-gradient(108deg, #322178 0%, #5638B8 60%, #7C52D8 100%) !important;",
                      "  border: 1px solid rgba(194, 168, 255, 0.60) !important;",
                      "  box-shadow: inset 0 1px 0 rgba(232, 218, 255, 0.34), 0 3px 0 #10092A, 0 6px 14px rgba(138, 92, 246, 0.34) !important;"
                    ].join(" ")
                : activeDayBtnBannerUrl
                  ? [
                      "  background-color: #FCE6DE !important;",
                      '  background-image: linear-gradient(108deg, rgba(255, 250, 248, 0.14) 0%, rgba(255, 236, 232, 0.06) 55%, rgba(210, 234, 255, 0.16) 100%), url("' + activeDayBtnBannerUrl + '") !important;',
                      "  background-size: 100% 100%, cover !important;",
                      "  background-position: 0 0, center center !important;",
                      "  background-repeat: no-repeat, no-repeat !important;",
                      "  border: 1px solid rgba(18, 138, 250, 0.44) !important;",
                      "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.88), 0 3px 0 rgba(164, 114, 136, 0.46), 0 6px 14px rgba(196, 138, 162, 0.24) !important;"
                    ].join(" ")
                  : [
                      "  background: linear-gradient(108deg, #128AFA 0%, #2CA8FF 74%, #5AC2FF 100%) !important;",
                      "  border: 1px solid rgba(255, 255, 255, 0.58) !important;",
                      "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.68), 0 3px 0 #0B63C4, 0 6px 14px rgba(18, 138, 250, 0.30) !important;"
                    ].join(" ");

              const newBtnAfterProps = [
                "  background-image: linear-gradient(105deg, transparent 0%, transparent 36%, " +
                  (isNight ? "rgba(224, 206, 255, 0.40)" : (activeDayBtnBannerUrl ? "rgba(255, 255, 255, 0.62)" : "rgba(255, 255, 255, 0.42)")) +
                  " 50%, transparent 64%, transparent 100%) !important;",
                "  background-size: 220% 100% !important;",
                "  background-position: 140% 0 !important;",
                "  background-repeat: no-repeat !important;",
                "  opacity: 0.85 !important;"
              ].join(" ");

              const newBtnAfterHoverProps =
                "opacity: 1 !important; filter: brightness(1.08) !important; background-position: -35% 0 !important;";

              const popupOpenGuard =
                ':not([data-state="closed"]):not([data-closed]):not([hidden]):not([aria-hidden="true"]):not([data-shittim-popup-empty="1"]):not([data-shittim-popup-stale="1"]):not([data-shittim-dialog-backdrop="1"])';

              const rules = [
                ":root {",
                tokens.join(" "),
                "}",

                /* 00. L0 澄澈品牌色基座（晴空蓝白 / 星海钴靛） */
                "html, body {",
                "  background: " + baseLayerBg + " fixed !important;",
                "}",

                /* 0. 顶部导航栏（日夜双生横幅底条 + 洁净无框菜单 + 右侧精致功能胶囊） */
                '[data-shittim-topbar="1"] {',
                "  position: relative !important;",
                "  z-index: 900 !important;",
                "  overflow: visible !important;",
                "  background-color: var(--shittim-surface-topbar) !important;",
                buildLayeredBgProps(topbarBgLayers).join(" "),
                "  color: var(--shittim-text-primary) !important;",
                "  border-bottom: 1px solid var(--shittim-hairline) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: var(--shittim-blur-chrome) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-chrome) !important;",
                "}",
                '[data-shittim-topbar-host="1"] {',
                "  position: relative !important;",
                "  z-index: 900 !important;",
                "  overflow: visible !important;",
                "}",
                '[data-shittim-topbar="1"][data-shittim-topbar-empty-center="1"] {',
                "  position: relative !important;",
                "}",
                /* 使用 UTF-8 实字符 ◆ 与 ·，避免外层模板字符串与 executeJavaScript 二次求值将 \\25 / \\00 吞为八进制控制字符并残留 C6 / B7，同时保留对称间距 */
                '[data-shittim-topbar="1"][data-shittim-topbar-empty-center="1"]::after {',
                '  content: "◆  SHITTIM CHEST OS  ·  ARONA  ◆";',
                "  position: absolute;",
                "  left: 50%;",
                "  top: 50%;",
                "  transform: translate(-50%, -50%);",
                '  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;',
                "  font-size: 10.5px;",
                "  font-weight: 700;",
                "  letter-spacing: 2px;",
                "  color: var(--shittim-text-primary);",
                "  opacity: 0.72;",
                "  pointer-events: none;",
                "  white-space: nowrap;",
                "}",
                ':root[data-shittim-persona="plana"] [data-shittim-topbar="1"][data-shittim-topbar-empty-center="1"]::after {',
                '  content: "◆  SHITTIM CHEST OS  ·  PLANA  ◆";',
                "}",
                topbarMenuBtnSelector + " {",
                "  position: relative !important;",
                "  isolation: isolate !important;",
                "  overflow: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: 0 !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  transition: color 0.14s ease !important;",
                "}",
                topbarMenuBtnSelector + "::before {",
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 1px 3px !important;",
                "  z-index: -1 !important;",
                "  pointer-events: none !important;",
                "  border-radius: 4px !important;",
                "  transform: skewX(-10deg) !important;",
                "  background-color: transparent !important;",
                "  border: 1px solid transparent !important;",
                "  box-shadow: none !important;",
                "  transition: background-color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease !important;",
                "}",
                topbarMaximizeBtnSelector + "::before {",
                "  inset: 1px 0px !important;",
                "}",
                topbarMenuBtnSelector + ':is(:hover, :active, [data-state="open"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "}",
                topbarMenuBtnSelector + ':is(:hover, :active, [data-state="open"])::before {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  border-color: var(--shittim-hairline) !important;",
                "  box-shadow: inset 0 -2px 0 var(--shittim-accent), var(--shittim-highlight-inset) !important;",
                "}",
                ':is([data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell > header), :is([data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell > header) :is(div, nav):has(> :is(button, a, [role="button"])) {',
                "  overflow: visible !important;",
                "}",
                topbarRightBtnSelector + " {",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: none !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: 5px !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, transform 0.12s ease !important;",
                "}",
                topbarRightBtnSelector + ':is(:hover, [data-state="open"]) {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  border-color: var(--shittim-accent) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",
                topbarRightBtnSelector + ":active {",
                "  transform: translateY(1px) scale(0.98) !important;",
                "}",
                chromeHostScope + ' :is([class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [class*="bg-background"], [class*="bg-sidebar"], [class*="bg-card"], [class*="bg-secondary"], [class*="bg-muted"], [class*="bg-accent"], [class*="bg-zinc"], [class*="bg-neutral"], [class*="bg-slate"], [class*="bg-black"], [class*="bg-["], [style*="linear-gradient"], [style*="background"], [class*="pointer-events-none"])' + popupAndCtrlExclude + ",",
                '[data-shittim-topbar-controls="1"] :is(div, span)' + popupAndCtrlExclude + ",",
                rightCtrlWrapSelector + ",",
                rightCtrlWrapSelector + " :is(div, span)" + popupAndCtrlExclude + ",",
                rightCtrlWrapSelector + "::before, " + rightCtrlWrapSelector + "::after,",
                rightCtrlWrapSelector + " :is(div, span)" + popupAndCtrlExclude + "::before, " + rightCtrlWrapSelector + " :is(div, span)" + popupAndCtrlExclude + "::after,",
                paneChromeScope + ' :is([class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [style*="linear-gradient"])' + popupAndCtrlExclude + shellBoundaryExclude + ":has(~ :is(div, span):has(" + rightCtrlBtnMatch + ")) {",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border-color: transparent !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-topbar="1"] > :is(div, nav, header):not([role="menu"]):not([role="listbox"]):not([role="dialog"]),',
                '[data-shittim-topbar="1"] [data-testid="legacy-window-controls-reserve"] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-testid="custom-window-controls"], [data-window-controls] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-testid="custom-window-controls"] button, [data-window-controls] button {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: 5px !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  opacity: 0.84 !important;",
                "  transition: background-color 0.14s ease, color 0.14s ease, opacity 0.14s ease, box-shadow 0.14s ease !important;",
                "}",
                '[data-testid="custom-window-controls"] button:hover, [data-window-controls] button:hover {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  opacity: 1 !important;",
                "  box-shadow: inset 0 0 0 1px var(--shittim-hairline) !important;",
                "}",
                '[data-testid="custom-window-controls"] [data-testid="window-control-close"]:hover, [data-window-controls] [data-testid="window-control-close"]:hover {',
                "  background-color: rgba(232, 65, 92, 0.88) !important;",
                "  color: #FFFFFF !important;",
                "  box-shadow: 0 0 8px rgba(232, 65, 92, 0.36) !important;",
                "}",
                '[data-shittim-topbar-controls="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], [data-main-content-header]::before, [data-main-content-header]::after, [data-testid="pane-titlebar-toolbar"]::before, [data-testid="pane-titlebar-toolbar"]::after, [data-shittim-topbar-controls="1"]::before, [data-shittim-topbar-controls="1"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",

                /* 1. 左侧双翼导航栏（8px 利落高实 BA 卡片 + 顶部节奏条 + 左上 ClueSearch 角纹 + 右下夏莱水印 + 交互唤醒开屏同源三角视差 + 立体斜切主按钮） */
                sidebarRootSelector + " {",
                "  z-index: 1 !important;",
                "  isolation: isolate !important;",
                "  background-color: var(--shittim-surface-chrome) !important;",
                buildLayeredBgProps(leftSidebarBgLayers).join(" "),
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  margin: 6px 0 6px 6px !important;",
                "  width: calc(100% - 6px) !important;",
                "  height: calc(100% - 12px) !important;",
                "  overflow: hidden !important;",
                "  contain: paint;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-md) !important;",
                "  backdrop-filter: var(--shittim-blur-chrome) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-chrome) !important;",
                "}",
                useDecor
                  ? [
                      "@keyframes shittimTriDriftA { from { transform: translate3d(0px, 0px, 0px); } to { transform: translate3d(240px, 240px, 0px); } }",
                      "@keyframes shittimTriDriftB { from { transform: translate3d(0px, 0px, 0px); } to { transform: translate3d(-180px, 180px, 0px); } }",
                      sidebarRootSelector + "::before {",
                      '  content: "" !important;',
                      "  position: absolute !important;",
                      "  inset: -240px !important;",
                      "  z-index: -1 !important;",
                      "  pointer-events: none !important;",
                      "  background-image: var(--shittim-tri-layer-a) !important;",
                      "  background-repeat: repeat !important;",
                      "  background-size: 240px 240px !important;",
                      "  opacity: 0.86 !important;",
                      "  will-change: transform;",
                      "  animation: shittimTriDriftA 38s linear infinite !important;",
                      "  animation-play-state: " + (isFullSidebarAnim ? "running" : "paused") + " !important;",
                      "  transition: opacity 0.32s ease !important;",
                      "}",
                      sidebarRootSelector + "::after {",
                      '  content: "" !important;',
                      "  position: absolute !important;",
                      "  inset: -180px !important;",
                      "  z-index: -1 !important;",
                      "  pointer-events: none !important;",
                      "  background-image: var(--shittim-tri-layer-b) !important;",
                      "  background-repeat: repeat !important;",
                      "  background-size: 180px 180px !important;",
                      "  opacity: 0.88 !important;",
                      "  will-change: transform;",
                      "  animation: shittimTriDriftB 26s linear infinite !important;",
                      "  animation-play-state: " + (isFullSidebarAnim ? "running" : "paused") + " !important;",
                      "  transition: opacity 0.32s ease !important;",
                      "}",
                      sidebarRootSelector + ":hover::before, " + sidebarRootSelector + ":hover::after {",
                      "  animation-play-state: running !important;",
                      "  opacity: 1 !important;",
                      "}",
                      isFullSidebarAnim
                        ? ""
                        : "@media (prefers-reduced-motion: reduce) { " + sidebarRootSelector + ":hover::before, " + sidebarRootSelector + ":hover::after { animation-play-state: paused !important; } }"
                    ].join(" ")
                  : "",
                'div[role="navigation"][aria-label="Sidebar"] [class~="bg-sidebar"]:not([data-shittim-sticky-pinned="1"]), [data-shittim-sidebar="1"] [class~="bg-sidebar"]:not([data-shittim-sticky-pinned="1"]), [data-testid="conversation-list-sidebar"] [class~="bg-sidebar"]:not([data-shittim-sticky-pinned="1"]), [data-testid="settings-sidebar"] [class~="bg-sidebar"]:not([data-shittim-sticky-pinned="1"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                newConvBtnSelector + " {",
                "  position: relative !important;",
                "  isolation: isolate !important;",
                "  overflow: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-campaign-text) !important;",
                "  border: none !important;",
                "  border-radius: 0 !important;",
                "  box-shadow: none !important;",
                "  font-weight: 700 !important;",
                "  letter-spacing: 0.3px !important;",
                "  transition: transform 0.14s ease, color 0.15s ease !important;",
                "}",
                newConvBtnSelector + ":active {",
                "  transform: translateY(2px) scale(0.992) !important;",
                "}",
                newConvBtnSelector + "::before {",
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 0 6px !important;",
                "  z-index: -2 !important;",
                newBtnBeforeBg,
                "  transform: skewX(var(--shittim-skew)) !important;",
                "  border-radius: 5px !important;",
                "  transition: filter 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease !important;",
                "}",
                newConvBtnSelector + "::after {",
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 1px 4px !important;",
                "  z-index: -1 !important;",
                "  pointer-events: none !important;",
                "  clip-path: polygon(7.5px 0, calc(100% - 1px) 0, calc(100% - 8.5px) 100%, 0 100%) !important;",
                "  border-radius: 4px !important;",
                newBtnAfterProps,
                "  transition: background-position 0.55s cubic-bezier(0.22, 1, 0.36, 1), filter 0.2s ease, opacity 0.2s ease !important;",
                "}",
                newConvBtnSelector + ":hover::before {",
                "  filter: brightness(1.06) saturate(1.05) !important;",
                "}",
                newConvBtnSelector + ":hover::after {",
                "  " + newBtnAfterHoverProps,
                "}",
                newConvBtnSelector + ":focus-visible::before {",
                "  box-shadow: var(--shittim-focus-ring) !important;",
                "}",
                ':is([data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-shittim-sidebar="1"] [class*="hover:bg-"], [data-testid="conversation-list-sidebar"] [class*="hover:bg-"], [data-testid="settings-sidebar"] [class*="hover:bg-"], div[role="navigation"][aria-label="Sidebar"] [class*="hover:bg-"]):not([class~="bg-sidebar-secondary"]):not([data-selected="true"]):not([aria-selected="true"]):not([class*="bg-primary"]):not([class*="bg-sidebar-primary"]):not([class*="bg-foreground"]):not([data-testid*="new-chat"]):not([data-testid*="new-conversation"]):not([data-shittim-project-folder="1"]):not([data-shittim-project-folder="1"] *):not([data-shittim-project-action="1"]):not([data-shittim-section-header="1"]):not([data-shittim-section-btn="1"]):not([data-shittim-sidebar-actions="1"]):not([data-shittim-sidebar-actions="1"] *):not([data-shittim-sidebar-action-btn="1"]):not([data-shittim-sidebar-bg-clear="1"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: 1px solid transparent !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  transition: background-color 0.15s ease, border-color 0.15s ease !important;",
                "}",
                ':is([data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-shittim-sidebar="1"] [class*="hover:bg-"], [data-testid="conversation-list-sidebar"] [class*="hover:bg-"], [data-testid="settings-sidebar"] [class*="hover:bg-"], div[role="navigation"][aria-label="Sidebar"] [class*="hover:bg-"]):not([class~="bg-sidebar-secondary"]):not([data-selected="true"]):not([aria-selected="true"]):not([class*="bg-primary"]):not([class*="bg-sidebar-primary"]):not([class*="bg-foreground"]):not([data-testid*="new-chat"]):not([data-testid*="new-conversation"]):not([data-shittim-project-folder="1"]):not([data-shittim-project-folder="1"] *):not([data-shittim-project-action="1"]):not([data-shittim-section-header="1"]):not([data-shittim-section-btn="1"]):not([data-shittim-sidebar-actions="1"]):not([data-shittim-sidebar-actions="1"] *):not([data-shittim-sidebar-action-btn="1"]):not([data-shittim-sidebar-bg-clear="1"]):is(:hover, :active) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  background-image: none !important;",
                "  border-color: var(--shittim-hairline) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is([class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [style*="linear-gradient"]):not([data-shittim-project-folder="1"]):not([data-shittim-section-header="1"]):not([data-shittim-sticky-pinned="1"]):not([data-shittim-sidebar-actions="1"]):not([data-shittim-sidebar-action-btn="1"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "}",
                ':is([data-testid="conversation-row-sidebar"], .agy-sidebar-row) :is(div, span):not(button):not([role="button"]):not([data-shittim-sidebar-actions="1"]):not([data-shittim-sidebar-actions="1"] *):not([data-shittim-sidebar-action-btn="1"]):not(.agy-row-shortcut-badge):not(.agy-shortcut-keycap):not([data-testid="sidebar-row-shortcut-badge"]):not([data-selected="true"]):not([aria-selected="true"]):is([class~="bg-sidebar"], [class*="bg-sidebar/"], [class*="bg-background"], [class*="bg-popover"], [class*="bg-card"], [class*="bg-muted"], [class*="bg-secondary"], [class*="bg-accent"], [class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-"], [class*="via-"], [class*="to-"], [class*="pointer-events-none"], [style*="linear-gradient"], [style*="background"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-sidebar-bg-clear="1"], [data-shittim-sidebar-bg-clear="1"]::before, [data-shittim-sidebar-bg-clear="1"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border-color: transparent !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-sidebar-actions="1"] {',
                "  isolation: isolate !important;",
                "  background: var(--shittim-surface-popup) !important;",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: 0 0 0 1px var(--shittim-border), var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",
                '[data-shittim-sidebar-actions="1"]:not([data-shittim-sidebar-actions-fit="1"])::before, [data-shittim-sidebar-actions="1"]::after {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "}",
                '[data-shittim-sidebar-actions="1"][data-shittim-sidebar-actions-rel="1"] {',
                "  position: relative !important;",
                "}",
                '[data-shittim-sidebar-actions="1"][data-shittim-sidebar-actions-fit="1"] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-sidebar-actions="1"][data-shittim-sidebar-actions-fit="1"]::before {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  left: var(--shittim-cap-left, 0px) !important;",
                "  top: var(--shittim-cap-top, 0px) !important;",
                "  width: var(--shittim-cap-w, 100%) !important;",
                "  height: var(--shittim-cap-h, 100%) !important;",
                "  z-index: -1 !important;",
                "  pointer-events: none !important;",
                "  background: var(--shittim-surface-popup) !important;",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: 0 0 0 1px var(--shittim-border), var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",
                '[data-shittim-sidebar-actions="1"] :is(button, [role="button"]) {',
                "  position: relative !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: 5px !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  transition: background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease !important;",
                "}",
                '[data-shittim-sidebar-actions="1"] :is(button, [role="button"]):is(:hover, :active, [data-state="open"], [aria-expanded="true"]) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  box-shadow: inset 0 0 0 1px var(--shittim-hairline), var(--shittim-highlight-inset) !important;",
                "}",
                '[data-shittim-sidebar-actions="1"] [data-shittim-sidebar-action-next="1"]::before {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  left: 0 !important;",
                "  top: 50% !important;",
                "  transform: translateY(-50%) !important;",
                "  width: 1px !important;",
                "  height: 14px !important;",
                "  background-color: var(--shittim-hairline) !important;",
                "  pointer-events: none !important;",
                "  transition: opacity 0.14s ease !important;",
                "}",
                '[data-shittim-sidebar-actions="1"] [data-shittim-sidebar-action-next="1"]:is(:hover, :active, [data-state="open"], [aria-expanded="true"])::before {',
                "  opacity: 0.2 !important;",
                "}",
                '[data-shittim-sidebar-action-btn="1"] {',
                "  background: var(--shittim-surface-popup) !important;",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: var(--shittim-radius-sm) !important;",
                "  box-shadow: 0 0 0 1px var(--shittim-border), var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",
                '[data-shittim-sidebar-action-btn="1"]:is(:hover, :active, [data-state="open"], [aria-expanded="true"]) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "}",
                '[data-sidebar-modifier-held="true"] :is([data-shittim-sidebar-actions="1"]:has(.agy-shortcut-masked-actions), .agy-shortcut-masked-actions[data-shittim-sidebar-actions="1"], .agy-shortcut-masked-actions [data-shittim-sidebar-action-btn="1"], .agy-shortcut-masked-actions[data-shittim-sidebar-action-btn="1"]) {',
                "  opacity: 0 !important;",
                "  visibility: hidden !important;",
                "  pointer-events: none !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is(.agy-row-shortcut-badge, [data-testid="sidebar-row-shortcut-badge"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  padding-left: 0 !important;",
                "  padding-right: 2px !important;",
                "  transition: opacity 0.12s ease !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) .agy-shortcut-keycap {',
                '  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace !important;',
                "  height: 18px !important;",
                "  padding: 0 6px !important;",
                "  border-radius: 4px !important;",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.12) 0%, transparent 100%) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 1.5px 0 var(--shittim-hairline), 0 2px 6px rgba(8, 16, 48, 0.16) !important;",
                "  font-size: 10.5px !important;",
                "  font-weight: 700 !important;",
                "  letter-spacing: 0.03em !important;",
                "  line-height: 1 !important;",
                "}",
                newConvBtnSelector + ' :is(.agy-shortcut-keycap, .agy-sidebar-shortcut-hint, [data-testid="new-conversation-shortcut"]) {',
                "  position: relative !important;",
                "  z-index: 2 !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  border-color: var(--shittim-border) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row) *, :is([data-shittim-sidebar="1"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row) *::before, :is([data-shittim-sidebar="1"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row) *::after {',
                "  -webkit-mask-image: none !important;",
                "  mask-image: none !important;",
                "}",
                '[data-sidebar-modifier-held="true"] :is([data-testid="conversation-row-sidebar"], .agy-sidebar-row) > div.grow.min-w-0 {',
                "  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent 100%) !important;",
                "  mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent 100%) !important;",
                "}",
                ':is([data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]) :is([class~="bg-sidebar-secondary"], [data-selected="true"], [aria-selected="true"]) {',
                useDecor
                  ? [
                      "  background-color: transparent !important;",
                      "  background-image: var(--shittim-selected-tri-svg), linear-gradient(90deg, var(--shittim-selected-start), var(--shittim-selected-end)) !important;",
                      "  background-size: 64px 32px, 100% 100% !important;",
                      "  background-position: right 8px center, 0 0 !important;",
                      "  background-repeat: no-repeat, no-repeat !important;"
                    ].join(" ")
                  : "  background: linear-gradient(90deg, var(--shittim-selected-start), var(--shittim-selected-end)) !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: inset 4px 0 0 var(--shittim-accent), var(--shittim-highlight-inset) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",

                /* 1b. 侧边栏分组标题栏（无框等宽小字 + 极细渐隐底线）与项目文件夹（极客微标流：无底板 + 发光菱形状态点 + 定制双色夏莱图标） */
                '[data-shittim-section-header="1"] {',
                "  background-color: transparent !important;",
                "  background-image: linear-gradient(90deg, var(--shittim-hairline) 0%, transparent 88%) !important;",
                "  background-size: 100% 1px !important;",
                "  background-position: left bottom !important;",
                "  background-repeat: no-repeat !important;",
                "}",
                '[data-shittim-section-label="1"] {',
                "  display: inline-flex !important;",
                "  align-items: center !important;",
                "  gap: 5px !important;",
                "  padding: 0 !important;",
                '  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace !important;',
                "  font-size: 10.5px !important;",
                "  font-weight: 700 !important;",
                "  letter-spacing: 1.1px !important;",
                "  text-transform: uppercase !important;",
                "  color: var(--shittim-section-title) !important;",
                "  background: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                useDecor
                  ? [
                      '[data-shittim-section-label="1"]::before {',
                      '  content: "" !important;',
                      "  display: inline-block !important;",
                      "  width: 6px !important;",
                      "  height: 7px !important;",
                      "  flex-shrink: 0 !important;",
                      "  background: linear-gradient(135deg, var(--shittim-accent) 0%, var(--shittim-accent-sub) 100%) !important;",
                      "  clip-path: polygon(0 0, 100% 50%, 0 100%) !important;",
                      "  filter: drop-shadow(0 0 3px var(--shittim-persona-glow)) !important;",
                      "}"
                    ].join(" ")
                  : "",
                '[data-shittim-section-btn="1"] {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: 1px solid transparent !important;",
                "  border-radius: 5px !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease !important;",
                "}",
                '[data-shittim-section-btn="1"]:is(:hover, :focus-visible, [data-state="open"]) {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  border-color: var(--shittim-border) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "  box-shadow: var(--shittim-highlight-inset), 0 0 8px var(--shittim-persona-glow) !important;",
                "}",
                '[data-shittim-project-folder="1"] {',
                "  isolation: isolate !important;",
                "  overflow: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-folder-text-closed) !important;",
                "  font-weight: 600 !important;",
                "  transition: color 0.14s ease !important;",
                "}",
                '[data-shittim-pos-rel="1"] {',
                "  position: relative !important;",
                "}",
                '[data-shittim-project-folder="1"]:is(:hover, :active) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-project-folder="1"] :is(button, [role="button"], div, span):not([data-shittim-project-action="1"]):not([data-shittim-folder-icon="1"]),',
                '[data-shittim-project-folder="1"] :is(button, [role="button"], div, span):not([data-shittim-project-action="1"]):not([data-shittim-folder-icon="1"]):is(:hover, :active, :focus) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                '[data-shittim-project-folder="1"]::before {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  inset: 1px 4px !important;",
                "  z-index: -1 !important;",
                "  pointer-events: none !important;",
                "  border-radius: 4px !important;",
                "  transform: skewX(-10deg) !important;",
                "  overflow: hidden !important;",
                "  background-color: var(--shittim-folder-slant-bg) !important;",
                useDecor
                  ? [
                      "  background-image: var(--shittim-folder-lattice-idle), linear-gradient(90deg, var(--shittim-folder-slant-tint) 0%, transparent 72%) !important;",
                      "  background-size: 136px 100%, 100% 100% !important;",
                      "  background-position: right center, 0 0 !important;",
                      "  background-repeat: no-repeat, no-repeat !important;"
                    ].join(" ")
                  : "  background-image: linear-gradient(90deg, var(--shittim-folder-slant-tint) 0%, transparent 72%) !important;",
                "  border: 1px solid var(--shittim-folder-slant-border-idle) !important;",
                "  box-shadow: inset 3px 0 0 var(--shittim-folder-edge-closed) !important;",
                "  transition: background-color 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease !important;",
                "}",
                '[data-shittim-project-folder="1"][data-shittim-folder-open="1"]::before {',
                "  background-color: var(--shittim-folder-slant-bg-open) !important;",
                useDecor
                  ? [
                      "  background-image: var(--shittim-folder-lattice-active), linear-gradient(90deg, var(--shittim-folder-slant-tint-open) 0%, transparent 76%) !important;",
                      "  background-size: 136px 100%, 100% 100% !important;",
                      "  background-position: right center, 0 0 !important;",
                      "  background-repeat: no-repeat, no-repeat !important;"
                    ].join(" ")
                  : "  background-image: linear-gradient(90deg, var(--shittim-folder-slant-tint-open) 0%, transparent 76%) !important;",
                "  border-color: var(--shittim-folder-slant-border-open) !important;",
                "  box-shadow: inset 3px 0 0 var(--shittim-accent), var(--shittim-highlight-inset), 0 0 10px var(--shittim-persona-glow) !important;",
                "}",
                '[data-shittim-project-folder="1"]:is(:hover, :active)::before {',
                "  background-color: var(--shittim-surface-hover) !important;",
                useDecor
                  ? [
                      "  background-image: var(--shittim-folder-lattice-active), linear-gradient(90deg, var(--shittim-folder-slant-tint-open) 0%, transparent 82%) !important;",
                      "  background-size: 136px 100%, 100% 100% !important;",
                      "  background-position: right center, 0 0 !important;",
                      "  background-repeat: no-repeat, no-repeat !important;"
                    ].join(" ")
                  : "  background-image: linear-gradient(90deg, var(--shittim-folder-slant-tint-open) 0%, transparent 82%) !important;",
                "  border-color: var(--shittim-border) !important;",
                "  box-shadow: inset 3px 0 0 var(--shittim-accent), inset 0 -1.5px 0 var(--shittim-accent-hud), var(--shittim-highlight-inset), 0 0 10px var(--shittim-persona-glow) !important;",
                "}",
                '[data-shittim-folder-icon="1"] {',
                "  width: 18px !important;",
                "  height: 18px !important;",
                "  min-width: 18px !important;",
                "  min-height: 18px !important;",
                "  flex-shrink: 0 !important;",
                "  background-color: transparent !important;",
                "  background-image: var(--shittim-folder-closed-svg) !important;",
                "  background-size: contain !important;",
                "  background-position: center center !important;",
                "  background-repeat: no-repeat !important;",
                "  filter: drop-shadow(0 0 3px var(--shittim-persona-glow)) !important;",
                "  transition: transform 0.16s ease, filter 0.16s ease !important;",
                "}",
                '[data-shittim-project-folder="1"] [data-shittim-folder-icon="1"] {',
                "  margin-left: 4px !important;",
                "}",
                '[data-shittim-folder-icon="1"] > * {',
                "  opacity: 0 !important;",
                "  visibility: hidden !important;",
                "}",
                '[data-shittim-project-folder="1"][data-shittim-folder-open="1"] [data-shittim-folder-icon="1"] {',
                "  background-image: var(--shittim-folder-open-svg) !important;",
                "  filter: drop-shadow(0 0 5px var(--shittim-persona-glow)) !important;",
                "}",
                '[data-shittim-project-folder="1"]:hover [data-shittim-folder-icon="1"] {',
                "  transform: scale(1.06) !important;",
                "}",
                '[data-shittim-project-action="1"] {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: 1px solid transparent !important;",
                "  border-radius: 4px !important;",
                "  box-shadow: none !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease !important;",
                "}",
                '[data-shittim-project-action="1"]::before, [data-shittim-project-action="1"]::after {',
                "  content: none !important;",
                "  display: none !important;",
                "}",
                '[data-shittim-project-action="1"]:is(:hover, :focus-visible, [data-state="open"]) {',
                "  background-color: var(--shittim-surface-active) !important;",
                "  border-color: var(--shittim-hairline) !important;",
                "  color: var(--shittim-accent-strong) !important;",
                "}",
                '[data-shittim-sticky-pinned="1"], [data-shittim-sticky-pinned="1"][data-shittim-project-folder="1"], [data-shittim-sticky-pinned="1"][data-shittim-section-header="1"] {',
                "  background-color: var(--shittim-surface-sticky-mask) !important;",
                (isLite ? "" : "  backdrop-filter: blur(12px) saturate(140%) !important; -webkit-backdrop-filter: blur(12px) saturate(140%) !important;"),
                "  box-shadow: 0 2px 8px rgba(4, 10, 32, 0.16), inset 0 -1px 0 var(--shittim-hairline) !important;",
                "  z-index: 6 !important;",
                "}",

                /* 2. 底部输入框与交互接管卡片（8px 利落高实 BA 卡，移除四角 HUD 括号与刻度，让位 15 枚手绘涂鸦） */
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
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1.5px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  overflow: visible !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-md) !important;",
                "  backdrop-filter: var(--shittim-blur-composer) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-composer) !important;",
                "  transition: border-color 0.18s ease, box-shadow 0.18s ease !important;",
                "}",
                ':is(.surface-composer > .surface-composer-card, .agy-takeover-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]) > [class~="bg-card"]:not([role="listbox"]):not([role="menu"]):not([role="dialog"])):is(:hover, :active, :focus) {',
                "  background-color: var(--shittim-surface-composer) !important;",
                "}",
                ':is(.surface-composer > .surface-composer-card, .agy-takeover-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"], [class~="p-px"][class~="bg-card-border"]:not(.agy-user-bubble-frame):not([data-testid="lifted-context-menu-trigger"]) > [class~="bg-card"]:not([role="listbox"]):not([role="menu"]):not([role="dialog"])):focus-within {',
                "  background-color: var(--shittim-surface-composer) !important;",
                "  background-image: linear-gradient(90deg, var(--shittim-accent) 0%, var(--shittim-accent-light) 72%, var(--shittim-accent-sub) 100%) !important;",
                "  background-size: 100% 2px !important;",
                "  background-position: top center !important;",
                "  background-repeat: no-repeat !important;",
                "  border-color: var(--shittim-border-active) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-focus-ring), var(--shittim-shadow-md) !important;",
                "}",
                '[data-testid="input-box-bottom-toolbar"] {',
                "  background-image: none !important;",
                "  border-top: 1px solid var(--shittim-hairline) !important;",
                "}",
                '.surface-composer [data-testid="running-items-panel"].grid-rows-\\[1fr\\] > div > div, .surface-composer > :has(> [data-testid="input-box-bottom-toolbar"]) {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  border: 1px solid var(--shittim-border) !important;",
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

                /* 3. L1 壳层清透（2.32.2 .agy-inset-shell 等）+ 新会话主页夏莱水印 + L2 用户气泡（BA 实卡右上尖角） */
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
                'div[role="article"].sticky, div[role="article"][aria-label="User message"], div[data-testid="conversation-view"] .sticky.top-0, .md-sticky-message-bleed, div[data-testid="conversation-view"] :is([class*="sticky"], [class*="bg-gradient-"], [class*="bg-linear-"], [class*="from-background"], [class*="via-background"], [style*="linear-gradient"]):not(button):not([role="button"]):not([data-testid="user-message-bubble"]):not([class~="bg-card"]):not(.agy-scroll-bottom) {',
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
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: 8px 2px 8px 8px !important;",
                "  box-shadow: inset -3px 0 0 var(--shittim-accent), var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                '.agy-user-bubble-card .user-input-buttons-container {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "}",

                /* 4. 轻卡片通透流（AI 回复轻底无框 + 左侧 3px 引导线）+ 产物实卡 + 右侧双翼面板（联邦学生会水印） */
                ':is([data-markdown-root], div.leading-relaxed, article.leading-relaxed, section.leading-relaxed, [class*="prose"], [data-bubble-side="agent"] > div):not(label) {',
                "  background-color: var(--shittim-surface-read) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: none !important;",
                "  border-radius: 4px 8px 8px 4px !important;",
                "  padding: 12px 16px 12px 18px !important;",
                "  box-shadow: inset 3px 0 0 var(--shittim-persona-ring) !important;",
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

                /* 4a. Markdown 表格：收进回复卡片内对齐（通透透明底 + 细发丝边框，超宽时内部横向滚动，绝不切穿左紫线） */
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) :is(div, section):has(table) {',
                "  margin-left: 0 !important;",
                "  margin-right: 0 !important;",
                "  padding-left: 0 !important;",
                "  padding-right: 0 !important;",
                "  left: auto !important;",
                "  right: auto !important;",
                "  transform: none !important;",
                "  width: 100% !important;",
                "  min-width: 0 !important;",
                "  max-width: 100% !important;",
                "  overflow-x: auto !important;",
                "  overflow-y: visible !important;",
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  box-sizing: border-box !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table {',
                "  width: 100% !important;",
                "  min-width: 100% !important;",
                "  max-width: none !important;",
                "  margin: 8px 0 !important;",
                "  left: auto !important;",
                "  right: auto !important;",
                "  transform: none !important;",
                "  table-layout: auto !important;",
                "  border-collapse: separate !important;",
                "  border-spacing: 0 !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  background-color: transparent !important;",
                "  box-shadow: none !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(th, td) {',
                "  border-top: none !important;",
                "  border-left: none !important;",
                "  border-right: 1px solid var(--shittim-hairline) !important;",
                "  border-bottom: 1px solid var(--shittim-hairline) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(th, td):last-child {',
                "  border-right: none !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(thead th, tr:first-child > th) {',
                "  background-color: transparent !important;",
                "  border-bottom: 1px solid var(--shittim-hairline) !important;",
                "  font-weight: 600 !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table tbody tr:last-child :is(th, td), div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table > tr:last-child > :is(th, td) {',
                "  border-bottom: none !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(thead tr:first-child > th:first-child, > tr:first-child > th:first-child) {',
                "  border-top-left-radius: calc(var(--shittim-radius-md) - 1px) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(thead tr:first-child > th:last-child, > tr:first-child > th:last-child) {',
                "  border-top-right-radius: calc(var(--shittim-radius-md) - 1px) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(tbody tr:last-child > :is(th, td):first-child, > tr:last-child > :is(th, td):first-child) {',
                "  border-bottom-left-radius: calc(var(--shittim-radius-md) - 1px) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table :is(tbody tr:last-child > :is(th, td):last-child, > tr:last-child > :is(th, td):last-child) {',
                "  border-bottom-right-radius: calc(var(--shittim-radius-md) - 1px) !important;",
                "}",
                'div[data-testid="conversation-view"] :is([data-markdown-root], .leading-relaxed, [class*="prose"]) table tbody tr:hover td {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "}",
                ':is(.artifact-card, .agy-card, .agy-callout, .agy-tip-card, .agy-scroll-bottom, div[data-testid="conversation-view"] .agy-pill.surface-opaque) {',
                "  background-color: var(--shittim-surface-card-solid) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-sm) !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                activeClueBrUrl
                  ? [
                      ":is(.artifact-card, .agy-card, .agy-callout, .agy-tip-card) {",
                      '  background-image: url("' + activeClueBrUrl + '") !important;',
                      "  background-size: 96px auto !important;",
                      "  background-position: right bottom !important;",
                      "  background-repeat: no-repeat !important;",
                      "}"
                    ].join(" ")
                  : "",
                ':is(.animate-overview-panel, .agy-inset-shell [data-side-panel-body]) {',
                "  background-color: var(--shittim-surface-chrome) !important;",
                buildLayeredBgProps(rightPanelBgLayers).join(" "),
                "  color: var(--shittim-text-primary) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-md) !important;",
                "  backdrop-filter: var(--shittim-blur-chrome) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-chrome) !important;",
                "}",
                '[class~="bg-card"] [class~="bg-card"]:not(button):not([role="button"]):not(a):not(.agy-overlay):not(.surface-glass):not([role="menu"]):not([role="listbox"]):not([role="dialog"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",

                /* 4b. Worked / Thought / Files changed 折叠条：洁净 OS 日志行 */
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

                /* 5. 代码块与行内代码（高实 BA 代码块 + 顶部 2px 强调线） */
                ':is([class*="code-block"]:not(.code-block), pre > div[class*="rounded-xl"][class*="bg-muted"], pre > div[class*="rounded-lg"][class*="bg-muted"], .leading-relaxed div[class*="rounded-xl"][class*="bg-muted"], .leading-relaxed div[class*="rounded-lg"][class*="bg-muted"], pre > code:only-child) {',
                "  background-color: var(--shittim-surface-code) !important;",
                "  background-image: none !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-md) !important;",
                "  box-shadow: inset 0 2px 0 var(--shittim-accent), var(--shittim-shadow-sm) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                'html body :is([class*="code-block"]:not(.code-block), div[class*="rounded-xl"][class*="bg-muted"], div[class*="rounded-lg"][class*="bg-muted"]) :is(pre, .code-block, pre > code:only-child) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "}",
                'div[data-testid="conversation-view"] :not(pre) > code {',
                "  background-color: var(--shittim-inline-code-bg) !important;",
                "  color: var(--shittim-inline-code-text) !important;",
                "  border-radius: 4px !important;",
                "  padding: 1px 5px !important;",
                "}",

                /* 6. L4 浮层（高实磨砂玻璃 + 菜单左竖条悬停 + 弹窗顶部节奏条与 ClueSearch 角纹 + 空壳/关闭态强制隔离） */
                ':is([role="menu"]:not(:empty), [role="listbox"]:not(:empty), [role="dialog"], [role="alertdialog"], [role="tooltip"]:not(span):not(:empty), .surface-glass, [data-radix-popper-content-wrapper] > *:not(:empty), [data-side]:not(:empty), [class*="bg-popover"]:not(:empty))' + popupOpenGuard + ' {',
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: none !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  backdrop-filter: var(--shittim-blur-float) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-float) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-lg) !important;",
                "}",
                '[role="dialog"]' + popupOpenGuard + ', [data-shittim-settings-modal="1"] {',
                buildLayeredBgProps(dialogBgLayers).join(" "),
                "}",
                '[data-shittim-settings-modal="1"] {',
                "  background-color: var(--shittim-surface-popup) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "  backdrop-filter: var(--shittim-blur-float) !important;",
                "  -webkit-backdrop-filter: var(--shittim-blur-float) !important;",
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-lg) !important;",
                "}",
                ':is([data-radix-popper-content-wrapper], [role="tooltip"], [data-side]) :is([class*="bg-popover"], [class*="bg-card"], [class*="bg-background"], [class*="bg-muted"], [data-side]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                '[data-radix-popper-content-wrapper] span[role="tooltip"] {',
                "  background: transparent !important;",
                "  border: 0 !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "}",
                ':is([role="menu"], [role="listbox"]) :is([role="menuitem"], [role="option"]):hover, :is([role="menu"], [role="listbox"]) :is([role="menuitem"], [role="option"])[data-highlighted] {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  box-shadow: inset 2px 0 0 var(--shittim-accent) !important;",
                "}",
                ':is([role="menu"], [role="listbox"], [role="tooltip"]:not(span), [data-radix-popper-content-wrapper] > *, [data-side], [class*="bg-popover"]):is(:empty, [data-state="closed"], [data-closed], [hidden], [aria-hidden="true"], [data-shittim-popup-empty="1"]) {',
                "  background: transparent !important;",
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  border: 0 !important;",
                "  box-shadow: none !important;",
                "}",
                ':is([role="menu"], [role="listbox"], [role="tooltip"]:not(span), [data-radix-popper-content-wrapper] > *, [data-side], [class*="bg-popover"]):is(:empty, [data-shittim-popup-empty="1"]) {',
                "  padding: 0 !important;",
                "  min-height: 0 !important;",
                "  height: 0 !important;",
                "  overflow: hidden !important;",
                "  pointer-events: none !important;",
                "}",
                '[data-shittim-popup-stale="1"] {',
                "  display: none !important;",
                "  pointer-events: none !important;",
                "}",
                'html body :is([data-radix-popper-content-wrapper], [role="listbox"]:not(:empty), [role="menu"]:not(:empty), [role="tooltip"]:not(span):not(:empty))' + popupOpenGuard + ' {',
                "  z-index: 2147483640 !important;",
                "}",
                '[data-shittim-topbar="1"] :is([role="menu"], [role="listbox"], [class*="absolute"][class*="rounded"], [class*="fixed"][class*="rounded"], [class*="shadow-"][class*="rounded"]):not(button):not([role="button"]):not(a):not(svg):not([aria-haspopup]):not(:empty) {',
                "  z-index: 2147483640 !important;",
                "  background-color: var(--shittim-surface-popup) !important;",
                "  background-image: none !important;",
                (isLite ? "" : "  backdrop-filter: var(--shittim-blur-float) !important; -webkit-backdrop-filter: var(--shittim-blur-float) !important;"),
                "  border: 1px solid var(--shittim-border) !important;",
                "  border-radius: var(--shittim-radius-lg) !important;",
                "  box-shadow: var(--shittim-highlight-inset), var(--shittim-shadow-lg) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                '[data-shittim-topbar="1"] :is([role="menu"], [role="listbox"], [class*="absolute"][class*="rounded"], [class*="fixed"][class*="rounded"], [class*="shadow-"][class*="rounded"]):not(button):not([role="button"]):not(a):not(svg):not([aria-haspopup]) :is(button, a, [role="button"], [role="menuitem"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border: none !important;",
                "  box-shadow: none !important;",
                "  backdrop-filter: none !important;",
                "  -webkit-backdrop-filter: none !important;",
                "  border-radius: var(--shittim-radius-sm) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                '[data-shittim-topbar="1"] :is([role="menu"], [role="listbox"], [class*="absolute"][class*="rounded"], [class*="fixed"][class*="rounded"], [class*="shadow-"][class*="rounded"]):not(button):not([role="button"]):not(a):not(svg):not([aria-haspopup]) :is(button, a, [role="button"], [role="menuitem"]):is(:hover, [data-highlighted], :focus-visible) {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  background-image: none !important;",
                "  box-shadow: inset 2px 0 0 var(--shittim-accent) !important;",
                "}",

                /* 7. 主/次文字颜色与强制日/夜反向模式文字兜底 */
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
                "}",
                '[data-shittim-section-label="1"] {',
                "  color: var(--shittim-section-title) !important;",
                "}",
                '[data-shittim-project-folder="1"], [data-shittim-project-folder="1"] :is(button, span, div):not([data-shittim-project-action="1"]):not([data-shittim-project-action="1"] *) {',
                "  color: var(--shittim-folder-text-closed) !important;",
                "  font-weight: 600 !important;",
                "}",
                '[data-shittim-project-folder="1"][data-shittim-folder-open="1"], [data-shittim-project-folder="1"][data-shittim-folder-open="1"] :is(button, span, div):not([data-shittim-project-action="1"]):not([data-shittim-project-action="1"] *) {',
                "  color: var(--shittim-folder-text-open) !important;",
                "  font-weight: 600 !important;",
                "}",
                newConvBtnSelector + ", " + newConvBtnSelector + " :is(span, div, svg, path) {",
                "  color: var(--shittim-campaign-text) !important;",
                "}",

                /* 8. Settings 分段胶囊切换按钮（日间晴空蓝 / 夜间星海紫高实主题胶囊） */
                '[data-shittim-capsule-track="1"] {',
                "  background-color: " + (isNight ? "rgba(18, 12, 46, 0.72)" : "rgba(18, 138, 250, 0.10)") + " !important;",
                "  background-image: none !important;",
                "  border: 1px solid var(--shittim-hairline) !important;",
                "  border-radius: 9999px !important;",
                "  box-shadow: inset 0 1px 2px " + (isNight ? "rgba(4, 2, 16, 0.45)" : "rgba(18, 96, 176, 0.10)") + " !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"]:not([data-shittim-capsule-active="1"]) {',
                "  background-color: transparent !important;",
                "  background-image: none !important;",
                "  border-color: transparent !important;",
                "  box-shadow: none !important;",
                "  border-radius: 9999px !important;",
                "  color: var(--shittim-text-secondary) !important;",
                "  transition: background-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"]:not([data-shittim-capsule-active="1"]):is(button, [role="radio"], [role="tab"]) :is(span, svg, div) {',
                "  color: inherit !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"]:not([data-shittim-capsule-active="1"]):hover {',
                "  background-color: var(--shittim-surface-hover) !important;",
                "  color: var(--shittim-text-primary) !important;",
                "}",
                '[data-shittim-capsule-track="1"]:not([data-shittim-capsule-has-thumb="1"]) [data-shittim-capsule-item="1"][data-shittim-capsule-active="1"], [data-shittim-capsule-track="1"] [data-shittim-capsule-thumb="1"] {',
                "  background-color: " + (isNight ? "#8E6BFF" : "#128AFA") + " !important;",
                "  background-image: " + (isNight ? "linear-gradient(135deg, #A384FF 0%, #7C5CE6 100%)" : "linear-gradient(135deg, #2CA8FF 0%, #128AFA 100%)") + " !important;",
                "  border: 1px solid " + (isNight ? "rgba(226, 210, 255, 0.36)" : "rgba(255, 255, 255, 0.45)") + " !important;",
                "  border-radius: 9999px !important;",
                "  box-shadow: " + (isNight ? "inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 2px 8px rgba(124, 92, 230, 0.42)" : "inset 0 1px 0 rgba(255, 255, 255, 0.48), 0 2px 6px rgba(18, 138, 250, 0.30)") + " !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"][data-shittim-capsule-active="1"] {',
                "  color: #FFFFFF !important;",
                "  font-weight: 600 !important;",
                "}",
                '[data-shittim-capsule-track="1"] [data-shittim-capsule-item="1"][data-shittim-capsule-active="1"] :is(span, svg, div) {',
                "  color: #FFFFFF !important;",
                "}"
              ];

              const nextCss = rules.filter(Boolean).join(" ");
              if (styleEl.textContent !== nextCss) {
                styleEl.textContent = nextCss;
              }
            };

            const detectIsDarkTheme = () => {
              const rootEl = document.documentElement;
              const attrTheme = (
                rootEl.getAttribute("data-theme") ||
                rootEl.getAttribute("data-color-mode") ||
                rootEl.className ||
                document.body?.getAttribute("data-theme") ||
                document.body?.className ||
                ""
              ).toLowerCase();
              if (attrTheme.includes("light")) return false;
              if (attrTheme.includes("dark")) return true;

              const rootStyle = getComputedStyle(rootEl);
              const bgVar = (rootStyle.getPropertyValue("--background") || "").trim();
              if (bgVar) {
                const hexM = bgVar.match(/^#([0-9a-f]{6})$/i);
                if (hexM) {
                  const n = parseInt(hexM[1], 16);
                  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
                  return lum < 0.5;
                }
                const bgRgba = parseRgba(bgVar);
                if (bgRgba && bgRgba.a > 0.1) {
                  const lum = (0.299 * bgRgba.r + 0.587 * bgRgba.g + 0.114 * bgRgba.b) / 255;
                  return lum < 0.5;
                }
              }
              const scheme = (rootStyle.colorScheme || "").toLowerCase();
              if (scheme === "light") return false;
              if (scheme === "dark") return true;

              const candidates = [
                document.getElementById("root")?.firstElementChild,
                document.getElementById("root"),
                document.body?.firstElementChild,
                document.body,
                rootEl
              ];
              for (const el of candidates) {
                if (!el || el.id === "shittim-arona-bg-layer") continue;
                const rgba = parseRgba(getComputedStyle(el).backgroundColor);
                if (rgba && rgba.a > 0.1) {
                  const lum = (0.299 * rgba.r + 0.587 * rgba.g + 0.114 * rgba.b) / 255;
                  return lum < 0.5;
                }
              }

              if (latestCfg && typeof latestCfg.hostIsDarkHint === "boolean") {
                return latestCfg.hostIsDarkHint;
              }

              const fgSource = document.body || rootEl;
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

            const CONVERSATION_CONTENT_EXCLUDE_SEL =
              '[data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-main-content-body], [data-side-panel-body], .animate-overview-panel, [role="article"], [data-markdown-root], [data-testid="user-input-step"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-testid="agent-input-box"]';
            const SIDEBAR_SEMANTIC_SEL =
              '[data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]';
            const TOPBAR_HOST_BOUNDARY_SEL =
              '.agy-shell, .agy-inset-shell, .agy-sheet, .agy-home, [data-tiling-pane], [data-pane-id], [data-main-content-body], [data-side-panel-body], .animate-overview-panel, [data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], [role="navigation"]';
            const FLOATING_OVERLAY_EXCLUDE_SEL =
              '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper]';

            const isInsideScrollableContainer = (node) => {
              let p = node ? node.parentElement : null;
              for (let d = 0; p && d < 8 && p !== document.body && p !== document.documentElement; d += 1, p = p.parentElement) {
                const oy = getComputedStyle(p).overflowY;
                if (oy === "auto" || oy === "scroll" || oy === "overlay") {
                  return true;
                }
              }
              return false;
            };

            const isValidTopbarCandidate = (el, rect, vw) => {
              if (!el || el.nodeType !== 1 || !rect) return false;
              if (el.id === "root" || el.id === "shittim-arona-bg-layer" || el.classList.contains("agy-shell")) return false;
              // 必须位于视口顶部正区间，防止滚出视口上方导致 rect.top < 0 的历史对话短消息被误判为顶栏
              if (rect.top < -4 || rect.top > 10 || rect.bottom <= 12) return false;
              if (rect.height < 24 || rect.height > 56 || rect.width < vw * 0.55) return false;
              if (el.matches(CONVERSATION_CONTENT_EXCLUDE_SEL) || el.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) return false;
              if (el.matches(SIDEBAR_SEMANTIC_SEL) || el.closest(SIDEBAR_SEMANTIC_SEL)) return false;
              if (el.closest(FLOATING_OVERLAY_EXCLUDE_SEL)) return false;
              if (isInsideScrollableContainer(el)) return false;
              return true;
            };

            const markTopbarHostWrappers = (topbarTarget) => {
              document.querySelectorAll("[data-shittim-topbar-host='1']").forEach((node) => {
                node.removeAttribute("data-shittim-topbar-host");
              });
              if (!topbarTarget || !topbarTarget.isConnected) return;
              // 仅给顶栏上方最多 2 层、高度 ≤64px 且非外壳/非滚动区的薄包装层抬升 z-index，避免污染 .agy-shell 或滚动容器
              let host = topbarTarget.parentElement;
              for (let d = 0; host && d < 2 && host !== document.body && host !== document.documentElement && host.id !== "root"; d += 1, host = host.parentElement) {
                if (host.matches(TOPBAR_HOST_BOUNDARY_SEL)) break;
                if (
                  host.querySelector(SIDEBAR_SEMANTIC_SEL) ||
                  host.querySelector('[data-shittim-sidebar="1"], [data-main-content-body], [data-testid="conversation-view"], [data-testid="autoscroll-viewport"]')
                ) {
                  break;
                }
                const hCs = getComputedStyle(host);
                if (hCs.overflowY === "auto" || hCs.overflowY === "scroll" || hCs.overflowY === "overlay") break;
                const hr = host.getBoundingClientRect();
                if (hr.top < -4 || hr.top > 12 || hr.height < 24 || hr.height > 64) break;
                host.setAttribute("data-shittim-topbar-host", "1");
              }
            };

            const isValidSidebarFallbackCandidate = (el, rect, vh) => {
              if (!el || el.nodeType !== 1 || !rect) return false;
              if (rect.left > 32 || rect.left < -16) return false;
              if (rect.top < -4 || rect.top > 96) return false;
              if (rect.width < 150 || rect.width > 480 || rect.height < vh * 0.45) return false;
              if (el.matches(CONVERSATION_CONTENT_EXCLUDE_SEL) || el.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) return false;
              if (
                el.matches(
                  '.agy-shell, .agy-inset-shell, .agy-sheet, .agy-home, [data-tiling-pane], [data-pane-id], [data-shittim-topbar="1"], [data-shittim-topbar-host="1"]'
                )
              ) {
                return false;
              }
              if (el.querySelector('[data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-testid="agent-input-box"]')) {
                return false;
              }
              if (el.closest(FLOATING_OVERLAY_EXCLUDE_SEL)) return false;
              return true;
            };

            const collectUiTargets = () => {
              const vw = window.innerWidth || 1;
              const vh = window.innerHeight || 1;
              const targets = new Set();
              const sidebarItems = new Set();
              const fullWrappers = new Set();
              const stickyWrappers = new Set();
              let topbarAssigned = false;
              let hasVisibleSemanticSidebar = false;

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

              // 0. 优先按官方语义锚点识别可见左侧边栏，避免窄竖屏/侧栏收起态下几何扫描误伤对话流
              document.querySelectorAll(SIDEBAR_SEMANTIC_SEL).forEach((sb) => {
                if (sb.parentElement && sb.parentElement.closest(SIDEBAR_SEMANTIC_SEL)) return;
                const sbCs = getComputedStyle(sb);
                if (sbCs.display === "none" || sbCs.visibility === "hidden") return;
                const sbRect = sb.getBoundingClientRect();
                if (sbRect.width < 120 || sbRect.height < vh * 0.35 || sbRect.right <= 0) return;
                addPanelAndInnerLayers(sb, sbRect, true);
                hasVisibleSemanticSidebar = true;
              });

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
                if (
                  isSkippedTag(el) ||
                  el.tagName === "TEXTAREA" ||
                  el.id === "shittim-arona-bg-layer" ||
                  el.classList.contains("shittim-composer-doodles") ||
                  el.classList.contains("shittim-doodle-item") ||
                  el.classList.contains("shittim-menu-crayon-layer") ||
                  el.classList.contains("shittim-crayon-sticker") ||
                  el.classList.contains("shittim-panel-crayon-peek") ||
                  el.closest('[data-testid="custom-window-controls"], [data-window-controls]') ||
                  el.closest('[data-shittim-topbar="1"]')
                ) {
                  return;
                }
                const rect = el.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;

                const cs = getComputedStyle(el);
                const rgba = parseRgba(cs.backgroundColor);
                const hasGradient = Boolean(cs.backgroundImage && cs.backgroundImage.includes("gradient"));
                const isStickyBar = cs.position === "sticky" && rect.height <= 220 && rect.width >= 180;
                const inSidebar = Boolean(el.closest(SIDEBAR_SEMANTIC_SEL) || el.closest('[data-shittim-sidebar="1"]'));
                const inConvContent = Boolean(el.matches(CONVERSATION_CONTENT_EXCLUDE_SEL) || el.closest(CONVERSATION_CONTENT_EXCLUDE_SEL));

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
                if (!inSidebar && (hasGradient || isStickyBar) && (rect.width >= 180 || (hasGradient && rect.top >= -4 && rect.top <= 96 && rect.height <= 64 && rect.right >= vw - 480)) && rect.height <= 240 && !el.matches('[data-testid="user-message-bubble"], .agy-user-bubble')) {
                  stickyWrappers.add(el);
                  if (isStickyBar) return;
                }

                // 右上角 Toggle Side Panel / Maximize Pane 及其外层渐变/实底控件区（排除新版自定义窗口控制按钮预留位与对话正文）
                const hasRightCtrlBtn = Boolean(
                  !inConvContent &&
                  el.querySelector(':is([aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i], [aria-label*="Maximize" i], [title*="Maximize" i], [data-tooltip*="Maximize" i], [aria-label*="Restore" i], [title*="Restore" i], [data-tooltip*="Restore" i], [aria-label*="最大化"], [aria-label*="还原"])')
                );
                if (
                  !inSidebar &&
                  !inConvContent &&
                  (rgba || hasGradient || hasRightCtrlBtn) &&
                  rect.top >= -4 &&
                  rect.top <= 96 &&
                  rect.bottom > 0 &&
                  rect.height >= 20 &&
                  rect.height <= 64 &&
                  (hasRightCtrlBtn || rect.right >= vw - 480) &&
                  rect.width <= 380 &&
                  !el.matches('[data-shittim-topbar="1"], [data-shittim-topbar-host="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell, [data-tiling-pane], [data-pane-id], [data-main-content-body], [data-side-panel-body], .animate-overview-panel, [data-testid="legacy-window-controls-reserve"], [data-testid="custom-window-controls"], [data-window-controls]') &&
                  !el.closest('[data-testid="custom-window-controls"], [data-window-controls], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper]')
                ) {
                  el.setAttribute("data-shittim-topbar-controls", "1");
                  if (hasGradient) stickyWrappers.add(el);
                }

                if (!rgba) return;

                // 全屏/准全屏底色包装层：透出底层阿罗娜房间背景
                if (!inSidebar && rect.width >= vw * 0.85 && rect.height >= vh * 0.85) {
                  fullWrappers.add(el);
                  return;
                }

                // 顶部标题栏 / 菜单栏（Antigravity / File / View / Window）
                // 严格限制单一顶栏命中 + 视口正区间 + 排除对话区与滚动容器，防止竖屏下滚出顶部的消息卡被误标并摧毁滚动
                if (!topbarAssigned && !inSidebar && isValidTopbarCandidate(el, rect, vw)) {
                  let topbarTarget = el;
                  const parentEl = el.parentElement;
                  if (
                    parentEl &&
                    parentEl !== document.body &&
                    parentEl.id !== "root" &&
                    !parentEl.matches(TOPBAR_HOST_BOUNDARY_SEL)
                  ) {
                    const pRect = parentEl.getBoundingClientRect();
                    if (
                      pRect.top >= -4 &&
                      pRect.top <= 10 &&
                      pRect.bottom > 12 &&
                      pRect.height >= 24 &&
                      pRect.height <= 56 &&
                      pRect.width >= vw * 0.95 &&
                      Math.abs(pRect.height - rect.height) <= 4
                    ) {
                      topbarTarget = parentEl;
                    }
                  }
                  topbarAssigned = true;
                  topbarTarget.setAttribute("data-shittim-topbar", "1");
                  topbarTarget.removeAttribute("data-shittim-topbar-controls");
                  if (topbarTarget !== el) {
                    el.removeAttribute("data-shittim-topbar");
                    el.removeAttribute("data-shittim-topbar-empty-center");
                    el.removeAttribute("data-shittim-topbar-controls");
                  }
                  markTopbarHostWrappers(topbarTarget);
                  const centerLeft = vw * 0.5 - 110;
                  const centerRight = vw * 0.5 + 110;
                  let centerBusy = false;
                  topbarTarget.querySelectorAll("button, a, input, [role='button'], [role='menuitem'], span, p").forEach((child) => {
                    if (centerBusy) return;
                    const cr = child.getBoundingClientRect();
                    if (cr.width <= 0 || cr.height <= 0) return;
                    if (cr.right < centerLeft || cr.left > centerRight) return;
                    if (child.matches("button, a, input, [role='button'], [role='menuitem']") || (child.textContent || "").trim()) {
                      centerBusy = true;
                    }
                  });
                  if (!centerBusy) {
                    topbarTarget.setAttribute("data-shittim-topbar-empty-center", "1");
                  }
                  return;
                }

                // 左侧边栏 / 历史窗口（仅在未命中语义侧栏时启用受限几何兜底，且严禁命中对话流与外壳）
                if (!hasVisibleSemanticSidebar && !inSidebar && isValidSidebarFallbackCandidate(el, rect, vh)) {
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
                    '.surface-composer, .surface-composer-card, .shittim-composer-doodles, .shittim-doodle-item, .shittim-menu-crayon-layer, .shittim-crayon-sticker, .shittim-panel-crayon-peek, .agy-takeover-frame, .agy-takeover-card, [data-testid="interaction-takeover-card"], [data-testid="agent-input-box"], [data-testid="user-message-bubble"], .agy-user-bubble, [data-markdown-root], .leading-relaxed, [class*="prose"], .artifact-card, .agy-card, .agy-callout, .agy-tip-card, .agy-scroll-bottom, .animate-overview-panel, [data-side-panel-body], [data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-shittim-topbar="1"], [data-shittim-sidebar-actions="1"], [data-shittim-sidebar-action-btn="1"], [data-shittim-sidebar-bg-clear="1"], [data-shittim-section-header="1"], [data-shittim-section-label="1"], [data-shittim-section-btn="1"], [data-shittim-project-folder="1"], [data-shittim-project-action="1"], [data-shittim-project-children="1"], [data-shittim-folder-icon="1"], [data-shittim-sticky-pinned="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row, [class~="bg-sidebar"], [class~="bg-sidebar-secondary"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]'
                  )
                ) {
                  return true;
                }
                if (node.matches('[class~="bg-card"]') && node.closest('[data-testid="agent-input-box"], [data-testid="lifted-context-menu-trigger"], [data-testid="user-input-step"]')) {
                  return true;
                }
                return Boolean(node.closest('[data-testid="agent-input-box"] [class~="bg-card"], .surface-composer-card, .agy-takeover-card, [data-testid="user-message-bubble"], .agy-user-bubble, [data-markdown-root], .leading-relaxed, .artifact-card, .agy-card, .animate-overview-panel, [data-side-panel-body], [data-shittim-topbar="1"], [data-shittim-project-folder="1"], [data-shittim-project-action="1"], [data-shittim-section-header="1"], [data-shittim-sticky-pinned="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]'));
              };

              const isTopbarOrPaneGradientOverlay = (node) => {
                if (!node || node.nodeType !== 1) return false;
                if (node.matches('button, [role="button"], a, [data-shittim-topbar="1"], [data-shittim-topbar-host="1"], .animate-overview-panel, [data-side-panel-body], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper], [class*="bg-popover"], [data-testid="custom-window-controls"], [data-window-controls]')) {
                  return false;
                }
                if (node.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper], [class*="bg-popover"], [data-testid="custom-window-controls"], [data-window-controls]')) {
                  return false;
                }
                if (node.matches(CONVERSATION_CONTENT_EXCLUDE_SEL) || node.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) {
                  return false;
                }
                if (node.getAttribute("data-shittim-topbar-controls") === "1") return true;
                const r = node.getBoundingClientRect();
                if (r.top < -4 || r.top > 96 || r.height > 64) return false;
                return Boolean(node.closest('[data-shittim-topbar="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-inset-shell, [data-tiling-pane], [data-pane-id], .animate-overview-panel'));
              };

              stickyWrappers.forEach((node) => {
                if (isProtectedSurface(node) && !isTopbarOrPaneGradientOverlay(node)) stickyWrappers.delete(node);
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

            /**
             * 轻量即时同步顶栏与右上角窗格工具栏（Toggle Side Panel / Maximize Pane）：
             * 仅查询固定锚点，毫秒级补标并清理新挂载的渐变/实色遮罩，避免切换会话或展开右侧面板时出现短暂黑块。
             */
            const syncTopbarAndPaneControls = (themeEnabled, isBgEnabled) => {
              if (!themeEnabled) return;
              const vw = window.innerWidth || 1;
              if (isBgEnabled) {
                const shellSel = '.agy-shell, .agy-inset-shell, .agy-sheet, [data-main-content-header], [data-main-content-body], [data-tiling-pane], [data-pane-id], [data-testid="pane-titlebar-toolbar"]';
                document.querySelectorAll(shellSel).forEach((el) => {
                  if (el.getAttribute("data-shittim-bg-cleared") !== "1") {
                    el.setAttribute("data-shittim-bg-cleared", "1");
                    el.style.setProperty("background-color", "transparent", "important");
                  }
                });
              }

              const existingTopbars = Array.from(document.querySelectorAll('[data-shittim-topbar="1"]'));
              let validTopbar = null;
              existingTopbars.forEach((tb) => {
                if (!validTopbar && tb.isConnected && isValidTopbarCandidate(tb, tb.getBoundingClientRect(), vw)) {
                  validTopbar = tb;
                } else {
                  tb.removeAttribute("data-shittim-topbar");
                  tb.removeAttribute("data-shittim-topbar-empty-center");
                }
              });
              if (validTopbar) {
                if (!document.querySelector('[data-shittim-topbar-host="1"]')) {
                  markTopbarHostWrappers(validTopbar);
                }
              } else {
                const topCandidates = document.querySelectorAll("header, nav, div");
                for (let i = 0; i < topCandidates.length && i < 160; i += 1) {
                  const el = topCandidates[i];
                  const rect = el.getBoundingClientRect();
                  if (!isValidTopbarCandidate(el, rect, vw)) continue;
                  if (!parseRgba(getComputedStyle(el).backgroundColor)) continue;
                  let topbarTarget = el;
                  const parentEl = el.parentElement;
                  if (
                    parentEl &&
                    parentEl !== document.body &&
                    parentEl.id !== "root" &&
                    !parentEl.matches(TOPBAR_HOST_BOUNDARY_SEL)
                  ) {
                    const pRect = parentEl.getBoundingClientRect();
                    if (pRect.top >= -4 && pRect.top <= 10 && pRect.bottom > 12 && pRect.height >= 24 && pRect.height <= 56 && pRect.width >= vw * 0.95 && Math.abs(pRect.height - rect.height) <= 4) {
                      topbarTarget = parentEl;
                    }
                  }
                  topbarTarget.setAttribute("data-shittim-topbar", "1");
                  markTopbarHostWrappers(topbarTarget);
                  break;
                }
              }

              const ctrlBtns = document.querySelectorAll(
                ':is(button, [role="button"]):is([aria-label*="Side Panel" i], [title*="Side Panel" i], [data-tooltip*="Side Panel" i], [aria-label*="侧边面板"], [data-testid*="side-panel" i], [data-testid*="right-panel" i], [aria-label*="Maximize" i], [title*="Maximize" i], [data-tooltip*="Maximize" i], [aria-label*="Restore" i], [title*="Restore" i], [data-tooltip*="Restore" i], [aria-label*="最大化"], [aria-label*="还原"])'
              );
              const skipCtrlBoundary = '[data-shittim-topbar="1"], [data-shittim-topbar-host="1"], [data-main-content-header], [data-testid="pane-titlebar-toolbar"], .agy-shell, .agy-inset-shell, [data-tiling-pane], [data-pane-id], [data-main-content-body], [data-side-panel-body], .animate-overview-panel, [data-testid="conversation-view"], [data-testid="autoscroll-viewport"], [data-testid="legacy-window-controls-reserve"], [data-testid="custom-window-controls"], [data-window-controls], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper]';
              const isClearableChromeNode = (node) =>
                Boolean(
                  node &&
                  node.nodeType === 1 &&
                  !node.matches('button, [role="button"], a, input, textarea, [data-shittim-topbar="1"], [data-shittim-topbar-host="1"], .animate-overview-panel, [data-side-panel-body], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [class*="bg-popover"], [data-testid="custom-window-controls"], [data-window-controls]') &&
                  !node.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [class*="bg-popover"], [data-testid="custom-window-controls"], [data-window-controls]') &&
                  !node.matches(CONVERSATION_CONTENT_EXCLUDE_SEL) &&
                  !node.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)
                );

              ctrlBtns.forEach((btn) => {
                if (btn.closest('[data-testid="custom-window-controls"], [data-window-controls], [role="menu"], [role="listbox"], [role="dialog"], [data-radix-popper-content-wrapper]') || btn.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) {
                  return;
                }
                const br = btn.getBoundingClientRect();
                if (br.width <= 0 || br.height <= 0 || br.top < -4 || br.top > 96 || br.bottom <= 0) return;

                let p = btn.parentElement;
                for (let d = 0; p && d < 3 && p !== document.body && p.id !== "root"; d += 1, p = p.parentElement) {
                  if (p.matches(skipCtrlBoundary) || p.matches(CONVERSATION_CONTENT_EXCLUDE_SEL) || p.closest(CONVERSATION_CONTENT_EXCLUDE_SEL)) break;
                  const pr = p.getBoundingClientRect();
                  if (pr.top >= -4 && pr.top <= 96 && pr.bottom > 0 && pr.height >= 20 && pr.height <= 64 && pr.width <= 380) {
                    if (p.getAttribute("data-shittim-topbar-controls") !== "1") {
                      p.setAttribute("data-shittim-topbar-controls", "1");
                    }
                    if (isBgEnabled) {
                      const pcs = getComputedStyle(p);
                      if (parseRgba(pcs.backgroundColor) || (pcs.backgroundImage && pcs.backgroundImage.includes("gradient"))) {
                        p.setAttribute("data-shittim-bg-cleared", "1");
                        p.style.setProperty("background-color", "transparent", "important");
                        p.style.setProperty("background-image", "none", "important");
                        p.style.setProperty("box-shadow", "none", "important");
                      }
                      p.querySelectorAll("div, span").forEach((ch) => {
                        if (!isClearableChromeNode(ch)) return;
                        const ccs = getComputedStyle(ch);
                        if (parseRgba(ccs.backgroundColor) || (ccs.backgroundImage && ccs.backgroundImage.includes("gradient"))) {
                          ch.setAttribute("data-shittim-bg-cleared", "1");
                          ch.style.setProperty("background-color", "transparent", "important");
                          ch.style.setProperty("background-image", "none", "important");
                          ch.style.setProperty("box-shadow", "none", "important");
                        }
                      });
                    }
                  }
                  if (isBgEnabled && p.parentElement && p.parentElement !== document.body) {
                    Array.from(p.parentElement.children).forEach((sib) => {
                      if (sib === p || !isClearableChromeNode(sib)) return;
                      const sr = sib.getBoundingClientRect();
                      if (sr.height > 64 || sr.top < -4 || sr.top > 96 || sr.bottom <= 0) return;
                      const scs = getComputedStyle(sib);
                      if (scs.backgroundImage && scs.backgroundImage.includes("gradient")) {
                        sib.setAttribute("data-shittim-bg-cleared", "1");
                        sib.style.setProperty("background-color", "transparent", "important");
                        sib.style.setProperty("background-image", "none", "important");
                        sib.style.setProperty("box-shadow", "none", "important");
                      }
                    });
                  }
                }
              });
            };
            window.__shittimSyncTopbarControls = () => {
              const c = window.__shittimBgConfig;
              if (!c) return;
              const bgOn = c.mode !== "off";
              const uiOn = bgOn || (typeof c.uiOpacity === "number" ? c.uiOpacity : 0.88) < 0.999;
              syncTopbarAndPaneControls(uiOn, bgOn);
            };

            const markFirstPaintReady = (bgUrl) => {
              if (!bgUrl) {
                window.__shittimFirstPaintReady = true;
                return;
              }
              if (window.__shittimDecodedBgUrl === bgUrl) {
                window.__shittimFirstPaintReady = true;
                return;
              }
              if (window.__shittimDecodingBgUrl === bgUrl) {
                return;
              }
              window.__shittimDecodingBgUrl = bgUrl;
              const finishDecode = () => {
                if (window.__shittimDecodingBgUrl === bgUrl) {
                  window.__shittimDecodedBgUrl = bgUrl;
                  window.__shittimFirstPaintReady = true;
                }
              };
              try {
                const bgImg = new Image();
                bgImg.onload = () => {
                  if (typeof bgImg.decode === "function") {
                    bgImg.decode().then(finishDecode, finishDecode);
                  } else {
                    finishDecode();
                  }
                };
                bgImg.onerror = finishDecode;
                bgImg.src = bgUrl;
              } catch (_) {
                finishDecode();
              }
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

              const uiAlpha = typeof cur.uiOpacity === "number" ? cur.uiOpacity : 0.88;
              const needUiAlpha = uiAlpha < 0.999;
              const glassLevel = cur.glassLevel || "standard";
              const showThemeDecorations = cur.showThemeDecorations !== false;
              const showComposerDoodles = cur.showComposerDoodles !== false;
              const sidebarAnimation = cur.sidebarAnimation === "full" ? "full" : "lite";
              const themeEnabled = isBgEnabled || needUiAlpha;
              const processedAssets = themeEnabled && showThemeDecorations ? getProcessedThemeAssets(cur) : null;
              ensureGlassThemeStyle(
                themeEnabled,
                uiAlpha,
                theme,
                glassLevel,
                { schaleUrl: cur.schaleUrl || "", haloUrl: cur.haloUrl || "" },
                showThemeDecorations,
                processedAssets,
                sidebarAnimation
              );
              syncComposerDoodles(themeEnabled && showComposerDoodles, cur.composerDecorUrl || "");
              syncMenuCrayonDoodles(themeEnabled && showComposerDoodles, cur.crayonDecorUrls || null);
              applyShittimHomeHero(cur);
              applyGeminiAvatars(cur);
              if (window.__shittimCursorFx && cur.cursorFx) {
                window.__shittimCursorFx.apply({ ...cur.cursorFx, isNight: useNight });
              }

              const stateKey = [
                cur.mode,
                glassLevel,
                uiAlpha.toFixed(2),
                useNight ? 1 : 0,
                theme.hostIsDark ? 1 : 0
              ].join("|");
              const startupNeedAnchors = themeEnabled && Boolean(window.__shittimStartupHydrating) && (
                !document.querySelector('[data-shittim-topbar="1"]') ||
                !document.querySelector('[data-shittim-sidebar="1"]')
              );
              if (!forceRescan && !startupNeedAnchors && window.__shittimAppliedKey === stateKey) {
                syncTopbarAndPaneControls(themeEnabled, isBgEnabled);
                syncSidebarFolders(themeEnabled);
                syncSettingsCapsuleToggles(themeEnabled);
                if (typeof window.__shittimCheckStartupHydration === "function") {
                  window.__shittimCheckStartupHydration();
                }
                markFirstPaintReady(isBgEnabled ? targetUrl : "");
                return;
              }
              const stateChanged = window.__shittimAppliedKey !== stateKey;
              window.__shittimAppliedKey = stateKey;

              // 仅在关闭主题或主题状态实质变化时才全量清理，防止点击重扫撕裂顶栏与设置弹窗引起闪烁
              if (!themeEnabled || stateChanged) {
                clearPreviousOverrides();
              }

              if (!themeEnabled) {
                syncSidebarFolders(false);
                syncSettingsCapsuleToggles(false);
                if (typeof window.__shittimClearSidebarActions === "function") {
                  window.__shittimClearSidebarActions();
                }
                markFirstPaintReady(isBgEnabled ? targetUrl : "");
                return;
              }

              const { targets, sidebarItems, fullWrappers, stickyWrappers } = collectUiTargets();

              if (isBgEnabled) {
                fullWrappers.forEach((el) => {
                  if (el.getAttribute("data-shittim-bg-cleared") === "1") return;
                  el.setAttribute("data-shittim-bg-cleared", "1");
                  el.style.setProperty("background-color", "transparent", "important");
                });
                stickyWrappers.forEach((el) => {
                  if (targets.has(el) || el.getAttribute("data-shittim-bg-cleared") === "1") return;
                  el.setAttribute("data-shittim-bg-cleared", "1");
                  el.style.setProperty("background-color", "transparent", "important");
                  el.style.setProperty("background-image", "none", "important");
                  el.style.setProperty("box-shadow", "none", "important");
                });
              }

              if (needUiAlpha) {
                const chromeRgb = useNight ? [24, 18, 54] : [248, 252, 255];
                targets.forEach((el) => {
                  if (el.getAttribute("data-shittim-ui-target") === "1" || el.matches('button, [role="button"], [role="switch"]')) return;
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
                  if (targets.has(el) || el.getAttribute("data-shittim-ui-target") === "1" || el.matches('button, [role="button"], [role="switch"]')) return;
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

              // 必须在 collectUiTargets() 为侧栏打上 data-shittim-sidebar="1" 之后运行
              syncTopbarAndPaneControls(themeEnabled, isBgEnabled);
              ensureTopbarMenuObserver();
              syncSidebarFolders(themeEnabled);
              syncSettingsCapsuleToggles(themeEnabled);
              if (typeof window.__shittimSyncSidebarActions === "function") {
                window.__shittimSyncSidebarActions();
              }
              if (typeof window.__shittimCheckStartupHydration === "function") {
                window.__shittimCheckStartupHydration();
              }
              markFirstPaintReady(isBgEnabled ? targetUrl : "");
            };

            const COMPOSER_DOODLE_SPECS = [
              { id: "popperL", sx: 38, sy: 0, sw: 236, sh: 178, h: 34, pos: "top:-17px;left:-12px;", tier: "" },
              { id: "topFlowers", sx: 284, sy: 72, sw: 152, sh: 94, h: 19, pos: "top:-9px;left:46px;", tier: "sm" },
              { id: "topHearts", sx: 888, sy: 108, sw: 96, sh: 76, h: 18, pos: "top:-10px;left:50%;transform:translateX(-50%);", tier: "xs" },
              { id: "topStars", sx: 1240, sy: 108, sw: 120, sh: 68, h: 17, pos: "top:-8px;right:48px;", tier: "sm" },
              { id: "popperR", sx: 1408, sy: 0, sw: 236, sh: 176, h: 34, pos: "top:-17px;right:-12px;", tier: "" },
              { id: "shootingStar", sx: 16, sy: 440, sw: 136, sh: 276, h: 40, pos: "top:50%;left:-20px;transform:translateY(-50%);", tier: "short" },
              { id: "rightHearts", sx: 1612, sy: 328, sw: 50, sh: 88, h: 20, pos: "bottom:-11px;right:-14px;", tier: "short" },
              { id: "plana", sx: 1448, sy: 556, sw: 214, sh: 216, h: 42, pos: "top:18px;right:-22px;", tier: "" },
              { id: "gun", sx: 64, sy: 740, sw: 178, sh: 178, h: 30, pos: "bottom:-13px;left:-16px;", tier: "sm" },
              { id: "peroro", sx: 252, sy: 808, sw: 108, sh: 120, h: 24, pos: "bottom:-12px;left:30%;", tier: "md" },
              { id: "peach", sx: 384, sy: 824, sw: 104, sh: 105, h: 21, pos: "bottom:-11px;left:37%;", tier: "lg" },
              { id: "notes", sx: 536, sy: 788, sw: 160, sh: 132, h: 24, pos: "bottom:-12px;left:43%;", tier: "md" },
              { id: "botFlowers", sx: 848, sy: 824, sw: 148, sh: 88, h: 17, pos: "bottom:-10px;left:51%;", tier: "md" },
              { id: "arona", sx: 1080, sy: 736, sw: 216, sh: 193, h: 38, pos: "bottom:-12px;right:196px;", tier: "" },
              { id: "whale", sx: 1364, sy: 772, sw: 180, sh: 124, h: 24, pos: "bottom:-12px;left:59%;", tier: "lg" }
            ];

            const ensureComposerDoodleStyle = (enabled) => {
              let styleEl = document.getElementById("shittim-composer-doodle-style");
              if (!enabled) {
                if (styleEl) styleEl.remove();
                return;
              }
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-composer-doodle-style";
                styleEl.textContent = [
                  ".shittim-composer-doodles {",
                  "  position: absolute;",
                  "  inset: 0;",
                  "  pointer-events: none;",
                  "  overflow: visible;",
                  "  z-index: 3;",
                  "  opacity: 0.76;",
                  "  transition: opacity 0.2s ease, filter 0.2s ease;",
                  "}",
                  ':root:not([data-shittim-persona="plana"]) .shittim-composer-doodles {',
                  "  filter: saturate(1.42) contrast(1.16) drop-shadow(0 1px 2px rgba(18, 92, 170, 0.22));",
                  "}",
                  ':root[data-shittim-persona="plana"] .shittim-composer-doodles {',
                  "  opacity: 0.80;",
                  "  filter: brightness(1.18) saturate(1.24) contrast(1.06) drop-shadow(0 0 4px rgba(194, 168, 255, 0.42)) drop-shadow(0 1px 3px rgba(12, 6, 34, 0.55));",
                  "}",
                  ':is(.surface-composer-card, [class~="bg-card"]):is(:hover, :focus-within) > .shittim-composer-doodles {',
                  "  opacity: 0.94;",
                  "}",
                  ':root[data-shittim-persona="plana"] :is(.surface-composer-card, [class~="bg-card"]):is(:hover, :focus-within) > .shittim-composer-doodles {',
                  "  opacity: 0.96;",
                  "}",
                  ".shittim-doodle-item {",
                  "  position: absolute;",
                  "  pointer-events: none;",
                  "  user-select: none;",
                  "  background-repeat: no-repeat;",
                  "  background-size: 100% 100%;",
                  "}",
                  '[data-doodle-w="xs"] .shittim-doodle-tier-xs, [data-doodle-w="xs"] .shittim-doodle-tier-sm, [data-doodle-w="xs"] .shittim-doodle-tier-md, [data-doodle-w="xs"] .shittim-doodle-tier-lg,',
                  '[data-doodle-w="sm"] .shittim-doodle-tier-sm, [data-doodle-w="sm"] .shittim-doodle-tier-md, [data-doodle-w="sm"] .shittim-doodle-tier-lg,',
                  '[data-doodle-w="md"] .shittim-doodle-tier-md, [data-doodle-w="md"] .shittim-doodle-tier-lg,',
                  '[data-doodle-w="lg"] .shittim-doodle-tier-lg,',
                  '[data-doodle-h="short"] .shittim-doodle-tier-short {',
                  "  display: none;",
                  "}",
                  '[data-doodle-w="xs"] .shittim-doodle-arona,',
                  '[data-doodle-w="sm"] .shittim-doodle-arona {',
                  "  left: 52% !important;",
                  "  right: auto !important;",
                  "  transform: translateX(-50%);",
                  "}"
                ].join(" ");
                document.head.appendChild(styleEl);
              }
            };

            const getSlicedDoodleSprites = (srcUrl) => {
              if (!srcUrl) return Promise.resolve(null);
              const cache = window.__shittimDoodleCache;
              if (cache && cache.srcUrl === srcUrl) {
                return cache.promise;
              }
              const promise = new Promise((resolve) => {
                const img = new Image();
                img.onload = () => {
                  try {
                    const out = {};
                    const cvs = document.createElement("canvas");
                    const ctx = cvs.getContext("2d");
                    if (!ctx) {
                      resolve(null);
                      return;
                    }
                    for (const spec of COMPOSER_DOODLE_SPECS) {
                      cvs.width = spec.sw;
                      cvs.height = spec.sh;
                      ctx.clearRect(0, 0, spec.sw, spec.sh);
                      ctx.drawImage(img, spec.sx, spec.sy, spec.sw, spec.sh, 0, 0, spec.sw, spec.sh);
                      out[spec.id] = {
                        url: cvs.toDataURL("image/png"),
                        w: Math.max(8, Math.round((spec.h * spec.sw) / spec.sh)),
                        h: spec.h
                      };
                    }
                    resolve(out);
                  } catch (_) {
                    resolve(null);
                  }
                };
                img.onerror = () => resolve(null);
                img.src = srcUrl;
              });
              window.__shittimDoodleCache = { srcUrl, promise };
              return promise;
            };

            const updateComposerDoodleViewport = (cardEl) => {
              if (!cardEl || !cardEl.isConnected) return;
              const r = cardEl.getBoundingClientRect();
              const wTier = r.width < 360 ? "xs" : r.width < 480 ? "sm" : r.width < 620 ? "md" : r.width < 760 ? "lg" : "xl";
              const hTier = r.height < 96 ? "short" : "tall";
              if (cardEl.getAttribute("data-doodle-w") !== wTier) {
                cardEl.setAttribute("data-doodle-w", wTier);
              }
              if (cardEl.getAttribute("data-doodle-h") !== hTier) {
                cardEl.setAttribute("data-doodle-h", hTier);
              }
            };

            const syncComposerDoodles = (enabled, srcUrl) => {
              if (!enabled || !srcUrl) {
                ensureComposerDoodleStyle(false);
                document.querySelectorAll(".shittim-composer-doodles").forEach((el) => el.remove());
                return;
              }
              ensureComposerDoodleStyle(true);

              const cardSel = '.surface-composer > .surface-composer-card, [data-testid="agent-input-box"] [class~="bg-card-border"] > [class~="bg-card"], [data-testid="agent-input-box"] > div[class~="bg-card"]';
              const cards = Array.from(document.querySelectorAll(cardSel)).filter((card) => {
                if (card.closest('[role="menu"], [role="listbox"], [role="dialog"], .agy-takeover-card')) return false;
                if (card.matches('.agy-takeover-card')) return false;
                if (card.querySelector(cardSel)) return false;
                const r = card.getBoundingClientRect();
                return r.width >= 180 && r.height >= 44;
              });
              if (cards.length === 0) return;

              void getSlicedDoodleSprites(srcUrl).then((sprites) => {
                if (!sprites) return;
                cards.forEach((card) => {
                  if (!card.isConnected) return;
                  if (getComputedStyle(card).position === "static") {
                    card.style.position = "relative";
                  }
                  updateComposerDoodleViewport(card);
                  if (!card.dataset.shittimDoodleObserved && typeof ResizeObserver === "function") {
                    card.dataset.shittimDoodleObserved = "1";
                    const dObs = new ResizeObserver(() => updateComposerDoodleViewport(card));
                    dObs.observe(card);
                  }
                  if (card.querySelector(":scope > .shittim-composer-doodles")) return;

                  const wrap = document.createElement("div");
                  wrap.className = "shittim-composer-doodles";
                  wrap.setAttribute("aria-hidden", "true");
                  for (const spec of COMPOSER_DOODLE_SPECS) {
                    const sprite = sprites[spec.id];
                    if (!sprite) continue;
                    const item = document.createElement("div");
                    item.className = "shittim-doodle-item shittim-doodle-" + spec.id + (spec.tier ? " shittim-doodle-tier-" + spec.tier : "");
                    item.style.cssText = spec.pos + "width:" + sprite.w + "px;height:" + sprite.h + 'px;background-image:url("' + sprite.url + '");';
                    wrap.appendChild(item);
                  }
                  card.appendChild(wrap);
                });
              });
            };

            const ensureMenuCrayonStyle = (enabled) => {
              let styleEl = document.getElementById("shittim-menu-crayon-style");
              if (!enabled) {
                if (styleEl) styleEl.remove();
                return;
              }
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-menu-crayon-style";
                styleEl.textContent = [
                  "@keyframes shittimCrayonIn {",
                  "  from { opacity: 0; transform: translateY(3px) scale(0.96); }",
                  "  to { opacity: 1; transform: translateY(0) scale(1); }",
                  "}",
                  '[data-shittim-crayon-host="1"] {',
                  "  isolation: isolate !important;",
                  "}",
                  '[data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]::after {',
                  '  content: "" !important;',
                  "  position: absolute !important;",
                  "  inset: 0 !important;",
                  "  margin: 0 !important;",
                  "  padding: 0 !important;",
                  "  border: 0 !important;",
                  "  width: auto !important;",
                  "  height: auto !important;",
                  "  min-height: 0 !important;",
                  "  pointer-events: none !important;",
                  "  user-select: none !important;",
                  "  border-radius: inherit !important;",
                  "  z-index: -1 !important;",
                  "  background-image: var(--shittim-crayon-bg, none) !important;",
                  "  background-size: var(--shittim-crayon-size, auto) !important;",
                  "  background-position: var(--shittim-crayon-pos, right 8px bottom 5px) !important;",
                  "  background-repeat: no-repeat !important;",
                  "  opacity: 0.54 !important;",
                  "  transition: opacity 0.22s ease, filter 0.22s ease !important;",
                  "}",
                  '[data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]:hover::after {',
                  "  opacity: 0.66 !important;",
                  "}",
                  ':root:not([data-shittim-persona="plana"]) [data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]::after {',
                  "  filter: saturate(1.38) contrast(1.12) !important;",
                  "}",
                  ':root[data-shittim-persona="plana"] [data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]::after {',
                  "  opacity: 0.50 !important;",
                  "  filter: brightness(1.16) saturate(1.24) contrast(1.06) drop-shadow(0 0 4px rgba(194, 168, 255, 0.36)) !important;",
                  "}",
                  ':root[data-shittim-persona="plana"] [data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]:hover::after {',
                  "  opacity: 0.62 !important;",
                  "}",
                  '[data-shittim-crayon-host="1"][data-shittim-crayon-mode="pseudo"]:is(:empty, [data-state="closed"], [data-closed], [hidden], [aria-hidden="true"], [data-shittim-popup-empty="1"], [data-shittim-popup-stale="1"])::after {',
                  "  display: none !important;",
                  "  background-image: none !important;",
                  "}",
                  ".shittim-menu-crayon-layer {",
                  "  position: absolute !important;",
                  "  inset: 0 !important;",
                  "  margin: 0 !important;",
                  "  padding: 0 !important;",
                  "  border: 0 !important;",
                  "  min-height: 0 !important;",
                  "  height: auto !important;",
                  "  flex: none !important;",
                  "  pointer-events: none !important;",
                  "  user-select: none !important;",
                  "  overflow: hidden !important;",
                  "  border-radius: inherit !important;",
                  "  z-index: -1 !important;",
                  "  opacity: 0.54;",
                  "  transition: opacity 0.22s ease, filter 0.22s ease;",
                  "}",
                  ".shittim-menu-crayon-layer.shittim-crayon-large {",
                  "  opacity: 0.60;",
                  "}",
                  ".shittim-menu-crayon-layer.shittim-crayon-panel {",
                  "  opacity: 0.56;",
                  "}",
                  '[data-shittim-crayon-host="1"]:hover > .shittim-menu-crayon-layer {',
                  "  opacity: 0.66;",
                  "}",
                  ':root:not([data-shittim-persona="plana"]) .shittim-menu-crayon-layer {',
                  "  filter: saturate(1.38) contrast(1.12);",
                  "}",
                  ':root[data-shittim-persona="plana"] .shittim-menu-crayon-layer {',
                  "  opacity: 0.50;",
                  "  filter: brightness(1.16) saturate(1.24) contrast(1.06) drop-shadow(0 0 4px rgba(194, 168, 255, 0.36));",
                  "}",
                  ':root[data-shittim-persona="plana"] .shittim-menu-crayon-layer.shittim-crayon-large {',
                  "  opacity: 0.56;",
                  "}",
                  ':root[data-shittim-persona="plana"] [data-shittim-crayon-host="1"]:hover > .shittim-menu-crayon-layer {',
                  "  opacity: 0.62;",
                  "}",
                  ".shittim-crayon-sticker {",
                  "  position: absolute;",
                  "  pointer-events: none;",
                  "  user-select: none;",
                  "  background-repeat: no-repeat;",
                  "  background-size: contain;",
                  "  background-position: center;",
                  "  animation: shittimCrayonIn 0.18s ease-out both;",
                  "}",
                  ".shittim-panel-crayon-peek {",
                  "  position: absolute;",
                  "  pointer-events: none;",
                  "  user-select: none;",
                  "  z-index: 4;",
                  "  overflow: visible;",
                  "  background-repeat: no-repeat;",
                  "  background-size: contain;",
                  "  background-position: center;",
                  "  opacity: 0.84;",
                  "  transition: opacity 0.22s ease, filter 0.22s ease;",
                  "  animation: shittimCrayonIn 0.22s ease-out both;",
                  "}",
                  ':root:not([data-shittim-persona="plana"]) .shittim-panel-crayon-peek {',
                  "  filter: saturate(1.36) contrast(1.12) drop-shadow(0 1px 2px rgba(18, 92, 170, 0.18));",
                  "}",
                  ':root[data-shittim-persona="plana"] .shittim-panel-crayon-peek {',
                  "  opacity: 0.86;",
                  "  filter: brightness(1.18) saturate(1.26) contrast(1.06) drop-shadow(0 0 5px rgba(194, 168, 255, 0.44)) drop-shadow(0 1px 3px rgba(12, 6, 34, 0.55));",
                  "}"
                ].join(" ");
                document.head.appendChild(styleEl);
              }
            };

            const clearCrayonHostDecor = (el) => {
              if (!el || el.nodeType !== 1) return;
              el.querySelectorAll(":scope > .shittim-menu-crayon-layer, :scope > .shittim-panel-crayon-peek").forEach((c) => c.remove());
              el.removeAttribute("data-shittim-crayon-host");
              el.removeAttribute("data-shittim-crayon-preset");
              el.removeAttribute("data-shittim-crayon-mode");
              el.style.removeProperty("--shittim-crayon-bg");
              el.style.removeProperty("--shittim-crayon-size");
              el.style.removeProperty("--shittim-crayon-pos");
              if (el.getAttribute("data-shittim-crayon-rel") === "1") {
                el.style.removeProperty("position");
                el.removeAttribute("data-shittim-crayon-rel");
              }
            };

            const clearAllMenuCrayonDoodles = () => {
              ensureMenuCrayonStyle(false);
              document.querySelectorAll(".shittim-menu-crayon-layer, .shittim-panel-crayon-peek").forEach((el) => el.remove());
              document.querySelectorAll('[data-shittim-crayon-host="1"]').forEach((el) => {
                el.removeAttribute("data-shittim-crayon-host");
                el.removeAttribute("data-shittim-crayon-preset");
                el.removeAttribute("data-shittim-crayon-mode");
                el.style.removeProperty("--shittim-crayon-bg");
                el.style.removeProperty("--shittim-crayon-size");
                el.style.removeProperty("--shittim-crayon-pos");
              });
              document.querySelectorAll('[data-shittim-crayon-rel="1"]').forEach((el) => {
                el.style.removeProperty("position");
                el.removeAttribute("data-shittim-crayon-rel");
              });
            };

            const hashCrayonString = (str) => {
              let h = 5381;
              for (let i = 0; i < str.length; i += 1) {
                h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
              }
              return h;
            };

            const CRAYON_MENU_PRESETS = {
              model: {
                main: { key: "catWink", w: 72, h: 38, pos: "right:10px;top:8px;", bgPos: "right 10px top 8px" },
                top: null
              },
              antigravity: {
                main: { key: "catSmile", w: 68, h: 32, pos: "right:8px;bottom:5px;transform:rotate(-4deg);", bgPos: "right 8px bottom 5px" },
                top: { key: "small01", w: 28, h: 28, pos: "right:8px;top:6px;transform:rotate(6deg);", bgPos: "right 8px top 6px" }
              },
              workspace: {
                main: { key: "small02", w: 88, h: 58, pos: "right:6px;bottom:4px;transform:rotate(-2deg);", bgPos: "right 6px bottom 4px" },
                top: { key: "small03", w: 28, h: 28, pos: "right:8px;top:6px;transform:rotate(8deg);", bgPos: "right 8px top 6px" }
              },
              view: {
                main: { key: "catSleep", w: 72, h: 46, pos: "right:8px;bottom:5px;transform:rotate(-3deg);", bgPos: "right 8px bottom 5px" },
                top: { key: "small04", w: 34, h: 54, pos: "right:8px;top:6px;transform:rotate(4deg);", bgPos: "right 8px top 6px" }
              },
              plugins: {
                main: { key: "chickNotes", w: 84, h: 36, pos: "right:8px;bottom:5px;transform:rotate(-2deg);", bgPos: "right 8px bottom 5px" },
                top: { key: "small01", w: 28, h: 28, pos: "right:8px;top:6px;transform:rotate(-6deg);", bgPos: "right 8px top 6px" }
              },
              sidepanel: {
                main: { key: "catWink", w: 74, h: 40, pos: "right:8px;bottom:5px;transform:rotate(-3deg);", bgPos: "right 8px bottom 5px" },
                top: { key: "cherryCone", w: 34, h: 26, pos: "right:8px;top:6px;transform:rotate(5deg);", bgPos: "right 8px top 6px" }
              },
              general: [
                {
                  main: { key: "catLove", w: 70, h: 42, pos: "right:8px;bottom:5px;transform:rotate(-3deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small01", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(6deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "catHappy", w: 70, h: 40, pos: "right:8px;bottom:5px;transform:rotate(-4deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small03", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(-5deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "cherryCone", w: 68, h: 46, pos: "right:8px;bottom:5px;transform:rotate(3deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small01", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(-6deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "small02", w: 84, h: 54, pos: "right:6px;bottom:4px;transform:rotate(-2deg);", bgPos: "right 6px bottom 4px" },
                  top: { key: "small03", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(6deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "small04", w: 42, h: 68, pos: "right:8px;bottom:5px;transform:rotate(4deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small01", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(-5deg);", bgPos: "right 8px top 6px" }
                },
                {
                  main: { key: "catWink", w: 72, h: 38, pos: "right:8px;bottom:5px;transform:rotate(-3deg);", bgPos: "right 8px bottom 5px" },
                  top: { key: "small03", w: 26, h: 26, pos: "right:8px;top:6px;transform:rotate(5deg);", bgPos: "right 8px top 6px" }
                }
              ]
            };

            const classifyMenuCrayonPreset = (el, rect) => {
              const items = Array.from(el.querySelectorAll('[role="menuitem"], [role="option"], button, a')).slice(0, 10);
              const sampleText = (items.map((n) => (n.textContent || "").trim()).filter(Boolean).join(" | ") || (el.innerText || "").slice(0, 260)).toLowerCase();
              const vw = window.innerWidth || 1280;

              let category = "general";
              let preset = null;
              if (
                /(gemini|claude|gpt|sonnet|opus|haiku|flash|reasoning|effort|google ai ultra|upgrade to.{0,24}ultra|升级.{0,12}ultra|ultra.{0,8}套餐|选择模型|model)/.test(sampleText)
              ) {
                category = "model";
                preset = CRAYON_MENU_PRESETS.model;
              } else if (/(about antigravity|check for updates|preferences|sign out|quit antigravity|设置|偏好|检查更新|退出)/.test(sampleText)) {
                category = "antigravity";
                preset = CRAYON_MENU_PRESETS.antigravity;
              } else if (/(workspace|open folder|new window|close folder|add folder|recent|工作区|打开文件夹|新建窗口)/.test(sampleText)) {
                category = "workspace";
                preset = CRAYON_MENU_PRESETS.workspace;
              } else if (/(appearance|zoom in|zoom out|fullscreen|toggle.*sidebar|layout|theme|外观|缩放|全屏|侧边栏)/.test(sampleText)) {
                category = "view";
                preset = CRAYON_MENU_PRESETS.view;
              } else if (/(plugin|extension|marketplace|mcp server|install.*plugin|插件|扩展|市场)/.test(sampleText)) {
                category = "plugins";
                preset = CRAYON_MENU_PRESETS.plugins;
              } else if (
                /(side panel|overview|terminal|artifacts|changes|files|browser|inspect|侧边面板|概览|终端)/.test(sampleText) ||
                (rect.right > vw * 0.65 && rect.top < 96 && rect.height < 360)
              ) {
                category = "sidepanel";
                preset = CRAYON_MENU_PRESETS.sidepanel;
              } else {
                const seedText = items.slice(0, 2).map((n) => (n.textContent || "").trim()).join("|") || sampleText.slice(0, 60);
                const pool = CRAYON_MENU_PRESETS.general;
                const idx = hashCrayonString(seedText || "shittim") % pool.length;
                category = "general-" + idx;
                preset = pool[idx];
              }

              const compact = rect.height < 130 || rect.width < 180;
              const scale = compact ? (category === "model" ? 0.82 : 0.78) : 1;
              const stickers = [
                {
                  key: preset.main.key,
                  w: Math.round(preset.main.w * scale),
                  h: Math.round(preset.main.h * scale),
                  pos: preset.main.pos,
                  bgPos: preset.main.bgPos || "right 8px bottom 5px"
                }
              ];
              if (!compact && rect.height >= 180 && rect.width >= 190 && preset.top) {
                stickers.push({
                  key: preset.top.key,
                  w: preset.top.w,
                  h: preset.top.h,
                  pos: preset.top.pos,
                  bgPos: preset.top.bgPos || "right 8px top 6px"
                });
              }
              return { id: category + (compact ? ":c" : ":n"), stickers };
            };

            const mountMenuCrayonPseudo = (hostEl, presetId, stickers, crayonUrls) => {
              if (!hostEl || !hostEl.isConnected || !crayonUrls) return;
              if (
                hostEl.getAttribute("data-shittim-crayon-host") === "1" &&
                hostEl.getAttribute("data-shittim-crayon-mode") === "pseudo" &&
                hostEl.getAttribute("data-shittim-crayon-preset") === presetId
              ) {
                return;
              }

              hostEl.querySelectorAll(":scope > .shittim-menu-crayon-layer, :scope > .shittim-panel-crayon-peek").forEach((n) => n.remove());

              const bgImages = [];
              const bgSizes = [];
              const bgPositions = [];
              for (let i = 0; i < stickers.length; i += 1) {
                const s = stickers[i];
                const url = crayonUrls[s.key];
                if (!url) continue;
                bgImages.push('url("' + url + '")');
                bgSizes.push(s.w + "px " + s.h + "px");
                bgPositions.push(s.bgPos || "right 8px bottom 5px");
              }

              if (bgImages.length === 0) {
                clearCrayonHostDecor(hostEl);
                return;
              }

              const cs = getComputedStyle(hostEl);
              if (cs.position === "static") {
                hostEl.style.setProperty("position", "relative", "important");
                hostEl.setAttribute("data-shittim-crayon-rel", "1");
              }

              hostEl.style.setProperty("--shittim-crayon-bg", bgImages.join(", "));
              hostEl.style.setProperty("--shittim-crayon-size", bgSizes.join(", "));
              hostEl.style.setProperty("--shittim-crayon-pos", bgPositions.join(", "));
              hostEl.setAttribute("data-shittim-crayon-host", "1");
              hostEl.setAttribute("data-shittim-crayon-mode", "pseudo");
              hostEl.setAttribute("data-shittim-crayon-preset", presetId);
            };

            const mountCrayonStickers = (hostEl, presetId, stickers, crayonUrls, layerVariantClass, peekSpec) => {
              if (!hostEl || !hostEl.isConnected || !crayonUrls) return;
              const existingLayer = hostEl.querySelector(":scope > .shittim-menu-crayon-layer");
              if (
                hostEl.getAttribute("data-shittim-crayon-host") === "1" &&
                hostEl.getAttribute("data-shittim-crayon-preset") === presetId &&
                existingLayer
              ) {
                return;
              }

              const cs = getComputedStyle(hostEl);
              if (cs.position === "static") {
                hostEl.style.setProperty("position", "relative", "important");
                hostEl.setAttribute("data-shittim-crayon-rel", "1");
              }

              if (existingLayer) existingLayer.remove();
              hostEl.querySelectorAll(":scope > .shittim-panel-crayon-peek").forEach((n) => n.remove());

              const layer = document.createElement("div");
              layer.className = "shittim-menu-crayon-layer" + (layerVariantClass ? " " + layerVariantClass : "");
              layer.setAttribute("aria-hidden", "true");

              let mountedCount = 0;
              for (let i = 0; i < stickers.length; i += 1) {
                const s = stickers[i];
                const url = crayonUrls[s.key];
                if (!url) continue;
                const item = document.createElement("div");
                item.className = "shittim-crayon-sticker";
                item.style.cssText = s.pos + "width:" + s.w + "px;height:" + s.h + 'px;background-image:url("' + url + '");';
                layer.appendChild(item);
                mountedCount += 1;
              }

              if (mountedCount === 0) {
                clearCrayonHostDecor(hostEl);
                return;
              }

              hostEl.setAttribute("data-shittim-crayon-host", "1");
              hostEl.setAttribute("data-shittim-crayon-preset", presetId);
              hostEl.appendChild(layer);

              if (peekSpec && crayonUrls[peekSpec.key]) {
                const peekEl = document.createElement("div");
                peekEl.className = "shittim-panel-crayon-peek";
                peekEl.setAttribute("aria-hidden", "true");
                peekEl.style.cssText = peekSpec.pos + "width:" + peekSpec.w + "px;height:" + peekSpec.h + 'px;background-image:url("' + crayonUrls[peekSpec.key] + '");';
                hostEl.appendChild(peekEl);
              }
            };

            const isPopupClosedOrEmpty = (node) => {
              if (!node || node.nodeType !== 1 || !node.isConnected) return true;
              if (node.id && node.id.startsWith("shittim-")) return true;
              if (node.closest('[id^="shittim-"]')) return true;
              const ds = node.getAttribute("data-state");
              if (
                ds === "closed" ||
                node.hasAttribute("data-closed") ||
                node.hasAttribute("hidden") ||
                node.getAttribute("aria-hidden") === "true" ||
                node.getAttribute("data-shittim-popup-empty") === "1" ||
                node.getAttribute("data-shittim-popup-stale") === "1"
              ) {
                return true;
              }
              const cs = getComputedStyle(node);
              return cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) <= 0.02;
            };

            const syncMenuCrayonDoodles = (enabled, crayonUrls) => {
              if (!enabled || !crayonUrls) {
                clearAllMenuCrayonDoodles();
                return;
              }
              ensureMenuCrayonStyle(true);

              const decoratedThisPass = new Set();

              syncSettingsModalShell();
              const settingsMainPanel = resolveSettingsContentPanel();

              // 1. 居中弹窗 [role="dialog"] / [role="alertdialog"]（排除全屏遮罩包装层与已由 Settings 接管的弹窗）
              const vw = window.innerWidth || 1;
              const vh = window.innerHeight || 1;
              document.querySelectorAll('[role="dialog"], [role="alertdialog"]').forEach((dlg) => {
                if (isPopupClosedOrEmpty(dlg)) {
                  clearCrayonHostDecor(dlg);
                  return;
                }
                if (settingsMainPanel && dlg === settingsMainPanel) {
                  return;
                }
                const rect = dlg.getBoundingClientRect();
                if (
                  rect.width < 260 ||
                  rect.height < 150 ||
                  dlg.getAttribute("data-shittim-dialog-backdrop") === "1" ||
                  (rect.width >= vw * 0.88 && rect.height >= vh * 0.88) ||
                  dlg.querySelector('[data-testid="settings-sidebar"]')
                ) {
                  clearCrayonHostDecor(dlg);
                  return;
                }
                if (dlg.parentElement && dlg.parentElement.closest('[data-shittim-crayon-host="1"]')) return;
                const cs = getComputedStyle(dlg);
                const canPeekTop = cs.overflow !== "hidden" && cs.overflowY !== "hidden" && rect.top >= 34;
                const stickers = [
                  { key: "catHappy", w: 86, h: 48, pos: "left:10px;bottom:8px;transform:rotate(-3deg);" },
                  { key: "cherryCone", w: 44, h: 34, pos: "right:12px;top:10px;transform:rotate(5deg);" }
                ];
                let peekSpec = null;
                if (canPeekTop) {
                  peekSpec = { key: "catSmile", w: 64, h: 30, pos: "top:-20px;right:28px;transform:rotate(-3deg);" };
                } else {
                  stickers.push({ key: "small01", w: 30, h: 30, pos: "left:10px;top:10px;transform:rotate(-6deg);" });
                }
                decoratedThisPass.add(dlg);
                mountCrayonStickers(dlg, canPeekTop ? "dialog:peek" : "dialog:in", stickers, crayonUrls, "shittim-crayon-large", peekSpec);
              });

              // 2. 下拉二级菜单与选择浮层（覆盖顶栏菜单、Side Panel 菜单、右键/模型选择菜单等，排除 Tooltip 与纯预览）
              const menuNodes = Array.from(
                document.querySelectorAll(
                  '[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper] > *, [data-shittim-topbar="1"] :is([class*="absolute"][class*="rounded"], [class*="fixed"][class*="rounded"], [class*="shadow-"][class*="rounded"])'
                )
              );
              menuNodes.forEach((node) => {
                if (!node || node.nodeType !== 1 || !node.isConnected) return;
                if (node.matches('button, [role="button"], a, svg, input, textarea, [role="tooltip"], [role="dialog"], [role="alertdialog"]')) return;
                if (isPopupClosedOrEmpty(node)) {
                  clearCrayonHostDecor(node);
                  return;
                }
                if (node.closest('[role="dialog"], [role="alertdialog"], [data-shittim-crayon-host="1"]')) {
                  if (node.closest('[data-shittim-crayon-host="1"]') !== node) return;
                }
                // 若外层容器内部直接包着语义 [role="menu"] / [role="listbox"]，优先装饰内层菜单本身
                if (!node.matches('[role="menu"], [role="listbox"]') && node.querySelector('[role="menu"], [role="listbox"]')) {
                  return;
                }
                const hasInteractiveControls = Boolean(
                  node.querySelector('[role="menuitem"], [role="option"], [role="menuitemcheckbox"], [role="menuitemradio"], button, a, input')
                );
                if (!hasInteractiveControls) return;
                const rect = node.getBoundingClientRect();
                if (rect.width < 116 || rect.height < 56) {
                  clearCrayonHostDecor(node);
                  return;
                }
                const spec = classifyMenuCrayonPreset(node, rect);
                decoratedThisPass.add(node);
                mountMenuCrayonPseudo(node, "menu:" + spec.id, spec.stickers, crayonUrls);
              });

              // 3. Settings 设置界面侧栏与主内容区（含安全卡片压边探头）
              const settingsSidebar = document.querySelector('[data-testid="settings-sidebar"]');
              if (settingsSidebar && !isPopupClosedOrEmpty(settingsSidebar)) {
                const sRect = settingsSidebar.getBoundingClientRect();
                if (sRect.width >= 140 && sRect.height >= 200) {
                  decoratedThisPass.add(settingsSidebar);
                  mountCrayonStickers(
                    settingsSidebar,
                    "settings:sidebar",
                    [
                      { key: "catSleep", w: 86, h: 56, pos: "left:12px;bottom:14px;transform:rotate(-2deg);" },
                      { key: "small03", w: 28, h: 28, pos: "right:12px;top:14px;transform:rotate(8deg);" }
                    ],
                    crayonUrls,
                    "shittim-crayon-panel",
                    null
                  );
                }

                // 查找 Settings 主内容区：复用顶部解析出的可见设置面板
                const settingsMain = settingsMainPanel;
                const mainHost = settingsMain ? settingsMain.closest('[data-shittim-crayon-host="1"]') : null;
                if (settingsMain && (!mainHost || mainHost === settingsMain)) {
                  decoratedThisPass.add(settingsMain);
                  mountCrayonStickers(
                    settingsMain,
                    "settings:main",
                    [
                      { key: "catLove", w: 124, h: 74, pos: "right:20px;bottom:14px;transform:rotate(-3deg);" },
                      { key: "chickNotes", w: 112, h: 48, pos: "left:22px;bottom:16px;transform:rotate(2deg);" },
                      { key: "small04", w: 56, h: 92, pos: "right:20px;top:18px;transform:rotate(5deg);" }
                    ],
                    crayonUrls,
                    "shittim-crayon-large",
                    null
                  );

                  // 为首个安全设置分区/卡片加 1 枚压边探头主角贴纸
                  const mainRect = settingsMain.getBoundingClientRect();
                  const cardCandidates = settingsMain.querySelectorAll('section, [class*="rounded-xl"], [class*="rounded-lg"], [class~="bg-card"]');
                  for (let i = 0; i < cardCandidates.length; i += 1) {
                    const card = cardCandidates[i];
                    const cardHost = card.closest('[data-shittim-crayon-host="1"]');
                    if (isPopupClosedOrEmpty(card) || (cardHost && cardHost !== settingsMain && cardHost !== card)) {
                      continue;
                    }
                    const cr = card.getBoundingClientRect();
                    const cCs = getComputedStyle(card);
                    if (
                      cr.width >= 300 &&
                      cr.height >= 90 &&
                      cr.top >= 48 &&
                      cr.top - mainRect.top >= 22 &&
                      cCs.overflow !== "hidden" &&
                      cCs.overflowY !== "hidden"
                    ) {
                      decoratedThisPass.add(card);
                      mountCrayonStickers(
                        card,
                        "settings:card-peek",
                        [{ key: "small01", w: 28, h: 28, pos: "right:12px;bottom:8px;transform:rotate(-5deg);" }],
                        crayonUrls,
                        "shittim-crayon-panel",
                        { key: "catWink", w: 64, h: 35, pos: "top:-21px;right:24px;transform:rotate(-3deg);" }
                      );
                      break;
                    }
                  }
                }
              }

              // 4. 右侧 Side Panel / Overview 主体（避开右上 activeClueTrUrl 与右下联邦学生会水印）
              document.querySelectorAll('.animate-overview-panel, .agy-inset-shell [data-side-panel-body]').forEach((panel) => {
                if (isPopupClosedOrEmpty(panel)) {
                  clearCrayonHostDecor(panel);
                  return;
                }
                if (panel.closest('[data-shittim-crayon-host="1"]') && panel.closest('[data-shittim-crayon-host="1"]') !== panel) return;
                const pr = panel.getBoundingClientRect();
                if (pr.width < 220 || pr.height < 240) return;
                decoratedThisPass.add(panel);
                mountCrayonStickers(
                  panel,
                  "sidepanel:body",
                  [
                    { key: "small02", w: 94, h: 62, pos: "left:12px;bottom:10px;transform:rotate(-2deg);" },
                    { key: "small03", w: 30, h: 30, pos: "left:12px;top:12px;transform:rotate(-6deg);" }
                  ],
                  crayonUrls,
                  "shittim-crayon-panel",
                  null
                );
              });

              // 5. 清理已消失或不再符合条件的旧宿主
              document.querySelectorAll('[data-shittim-crayon-host="1"]').forEach((host) => {
                if (!decoratedThisPass.has(host)) {
                  clearCrayonHostDecor(host);
                }
              });
            };

            let menuCrayonRaf = 0;
            const scheduleMenuCrayonSync = () => {
              if (menuCrayonRaf) return;
              menuCrayonRaf = requestAnimationFrame(() => {
                menuCrayonRaf = 0;
                const cur = window.__shittimBgConfig;
                if (!cur) return;
                const uiAlphaNow = typeof cur.uiOpacity === "number" ? cur.uiOpacity : 0.88;
                const active = cur.mode !== "off" || uiAlphaNow < 0.999;
                syncMenuCrayonDoodles(active && cur.showComposerDoodles !== false, cur.crayonDecorUrls || null);
              });
            };
            window.__shittimSyncMenuCrayonDoodles = scheduleMenuCrayonSync;

            const ensureTopbarMenuObserver = () => {
              const tb = document.querySelector('[data-shittim-topbar="1"]');
              if (!tb || tb.dataset.shittimMenuObserved === "1" || typeof MutationObserver !== "function") return;
              tb.dataset.shittimMenuObserved = "1";
              const tbObs = new MutationObserver((mutations) => {
                for (let i = 0; i < mutations.length; i += 1) {
                  const m = mutations[i];
                  const t = m.target && m.target.nodeType === 1 ? m.target : null;
                  if (t && (t.closest(".shittim-menu-crayon-layer, .shittim-panel-crayon-peek") || (t.id && t.id.startsWith("shittim-")))) {
                    continue;
                  }
                  scheduleMenuCrayonSync();
                  break;
                }
              });
              tbObs.observe(tb, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ["data-state", "aria-expanded", "hidden"]
              });
            };

            const resolveSettingsContentPanel = () => {
              const settingsSidebar = document.querySelector('[data-testid="settings-sidebar"]');
              if (!settingsSidebar || isPopupClosedOrEmpty(settingsSidebar)) return null;
              const vw = window.innerWidth || 1;
              const vh = window.innerHeight || 1;
              const hasSettingsContent = (el) =>
                Boolean(el && el.querySelector('h1, h2, h3, button, input, select, [role="switch"], [role="radiogroup"]'));

              const drillToVisibleBox = (root) => {
                let cur = root;
                for (let depth = 0; depth < 6 && cur; depth += 1) {
                  const r = cur.getBoundingClientRect();
                  const cs = getComputedStyle(cur);
                  const bg = parseRgba(cs.backgroundColor);
                  const borderW = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderLeftWidth) || 0);
                  const isFull = r.width >= vw * 0.90 && r.height >= vh * 0.90;
                  const isTransparent = (!bg || bg.a < 0.08) && borderW === 0;
                  if (!isFull && !isTransparent) break;

                  const children = Array.from(cur.children).filter((ch) => {
                    if (ch === settingsSidebar || ch.contains(settingsSidebar) || isPopupClosedOrEmpty(ch)) return false;
                    const cr = ch.getBoundingClientRect();
                    return cr.width >= 320 && cr.height >= 240 && hasSettingsContent(ch);
                  });
                  if (children.length !== 1) break;
                  const ch = children[0];
                  const cr = ch.getBoundingClientRect();
                  const cCs = getComputedStyle(ch);
                  const cBg = parseRgba(cCs.backgroundColor);
                  const cBorder = (parseFloat(cCs.borderTopWidth) || 0) + (parseFloat(cCs.borderLeftWidth) || 0);
                  const cRadius = parseFloat(cCs.borderTopLeftRadius) || 0;
                  const isSmaller = cr.width < r.width - 12 || cr.height < r.height - 12;
                  const hasSurface = (cBg && cBg.a >= 0.25) || cBorder > 0 || cRadius >= 6;
                  if (!isFull && !isSmaller && !hasSurface) break;
                  cur = ch;
                }
                return cur;
              };

              const candidates = [];
              if (settingsSidebar.parentElement) {
                Array.from(settingsSidebar.parentElement.children).forEach((sib) => {
                  if (sib !== settingsSidebar && !isPopupClosedOrEmpty(sib)) {
                    candidates.push(sib);
                  }
                });
              }
              document.querySelectorAll('[role="dialog"]:not([data-state="closed"]):not([hidden])').forEach((dlg) => {
                if (!isPopupClosedOrEmpty(dlg)) candidates.push(dlg);
              });
              const mainCand = document.querySelector('[data-main-content-body]');
              if (mainCand && !isPopupClosedOrEmpty(mainCand)) {
                candidates.push(mainCand);
              }

              for (let i = 0; i < candidates.length; i += 1) {
                const cand = candidates[i];
                const cr = cand.getBoundingClientRect();
                if (cr.width < 320 || cr.height < 240 || !hasSettingsContent(cand)) continue;
                const box = drillToVisibleBox(cand);
                if (!box) continue;
                const br = box.getBoundingClientRect();
                const bCs = getComputedStyle(box);
                const bBg = parseRgba(bCs.backgroundColor);
                const isTransparentFull = br.width >= vw * 0.94 && br.height >= vh * 0.94 && (!bBg || bBg.a < 0.1);
                if (!isTransparentFull && br.width >= 320 && br.height >= 240 && hasSettingsContent(box)) {
                  return box;
                }
              }
              return null;
            };

            const syncSettingsModalShell = () => {
              const vw = window.innerWidth || 1;
              const vh = window.innerHeight || 1;
              const backdropSet = new Set();
              const modalSet = new Set();
              const settingsPanel = resolveSettingsContentPanel();

              document.querySelectorAll('[role="dialog"], [role="alertdialog"]').forEach((dlg) => {
                if (isPopupClosedOrEmpty(dlg)) return;
                const dr = dlg.getBoundingClientRect();
                const isFullViewport = dr.width >= vw * 0.88 && dr.height >= vh * 0.88;
                const wrapsSettingsPanel = Boolean(settingsPanel && dlg !== settingsPanel && dlg.contains(settingsPanel));
                if (isFullViewport || wrapsSettingsPanel) {
                  backdropSet.add(dlg);
                }
              });

              if (settingsPanel) {
                modalSet.add(settingsPanel);
              }

              document.querySelectorAll("[data-shittim-dialog-backdrop='1']").forEach((el) => {
                if (!backdropSet.has(el)) el.removeAttribute("data-shittim-dialog-backdrop");
              });
              backdropSet.forEach((el) => {
                if (el.getAttribute("data-shittim-dialog-backdrop") !== "1") {
                  el.setAttribute("data-shittim-dialog-backdrop", "1");
                }
              });
              document.querySelectorAll("[data-shittim-settings-modal='1']").forEach((el) => {
                if (!modalSet.has(el)) el.removeAttribute("data-shittim-settings-modal");
              });
              modalSet.forEach((el) => {
                if (el.getAttribute("data-shittim-settings-modal") !== "1") {
                  el.setAttribute("data-shittim-settings-modal", "1");
                }
              });
            };

            const clearSettingsCapsuleTags = () => {
              document.querySelectorAll("[data-shittim-settings-main='1']").forEach((el) => el.removeAttribute("data-shittim-settings-main"));
              document.querySelectorAll("[data-shittim-capsule-track='1']").forEach((el) => {
                el.removeAttribute("data-shittim-capsule-track");
                el.removeAttribute("data-shittim-capsule-has-thumb");
              });
              document.querySelectorAll("[data-shittim-capsule-item='1']").forEach((el) => {
                el.removeAttribute("data-shittim-capsule-item");
                el.removeAttribute("data-shittim-capsule-active");
              });
              document.querySelectorAll("[data-shittim-capsule-thumb='1']").forEach((el) => el.removeAttribute("data-shittim-capsule-thumb"));
            };

            const syncSettingsCapsuleToggles = (enabled) => {
              if (!enabled) {
                clearSettingsCapsuleTags();
                return;
              }
              syncSettingsModalShell();
              const roots = [];
              const settingsMain = resolveSettingsContentPanel();
              if (settingsMain) {
                settingsMain.setAttribute("data-shittim-settings-main", "1");
                roots.push(settingsMain);
              }
              document.querySelectorAll('[role="dialog"]:not([data-state="closed"]):not([hidden])').forEach((dlg) => {
                if (!roots.some((r) => r === dlg || r.contains(dlg))) {
                  const dr = dlg.getBoundingClientRect();
                  if (dr.width >= 320 && dr.height >= 200) roots.push(dlg);
                }
              });
              if (roots.length === 0) return;

              const trackedSet = new Set();
              const itemSet = new Set();
              const activeSet = new Set();
              const thumbSet = new Set();
              const hasThumbSet = new Set();

              const attachSettingsObserver = (root) => {
                if (!root || root.dataset.shittimSettingsObserved === "1" || typeof MutationObserver !== "function") return;
                root.dataset.shittimSettingsObserved = "1";
                let sRaf = 0;
                // 仅监听结构与交互状态属性，绝不监听 data-shittim-* 或 style 防止自触发循环
                const sObs = new MutationObserver(() => {
                  if (sRaf) return;
                  sRaf = requestAnimationFrame(() => {
                    sRaf = 0;
                    syncSettingsCapsuleToggles(resolveFolderThemeActive());
                  });
                });
                sObs.observe(root, {
                  childList: true,
                  subtree: true,
                  attributes: true,
                  attributeFilter: ["class", "aria-checked", "aria-selected", "aria-pressed", "data-state", "data-selected", "data-active", "data-checked"]
                });
              };

              const resolveActiveCapsuleOption = (trackEl, btns) => {
                for (let i = 0; i < btns.length; i += 1) {
                  const b = btns[i];
                  const ds = b.getAttribute("data-state");
                  if (
                    b.getAttribute("aria-checked") === "true" ||
                    b.getAttribute("aria-selected") === "true" ||
                    b.getAttribute("aria-pressed") === "true" ||
                    ds === "active" ||
                    ds === "checked" ||
                    ds === "on" ||
                    b.getAttribute("data-selected") === "true" ||
                    b.getAttribute("data-active") === "true" ||
                    (b.hasAttribute("data-checked") && b.getAttribute("data-checked") !== "false")
                  ) {
                    return { activeBtn: b, thumbEl: null };
                  }
                }

                // 若使用绝对定位滑动胶囊指示器，按水平中心最近原则匹配当前选中项
                const childEls = Array.from(trackEl.children);
                for (let i = 0; i < childEls.length; i += 1) {
                  const ch = childEls[i];
                  if (ch.matches('button, [role="radio"], [role="tab"]') || ch.querySelector('button, [role="radio"], [role="tab"]')) {
                    continue;
                  }
                  const chCs = getComputedStyle(ch);
                  const chRect = ch.getBoundingClientRect();
                  const chBg = parseRgba(chCs.backgroundColor);
                  if (
                    chCs.position === "absolute" &&
                    chRect.width >= 16 &&
                    chRect.height >= 16 &&
                    ((chBg && chBg.a > 0.05) || (chCs.boxShadow && chCs.boxShadow !== "none"))
                  ) {
                    const thumbCx = (chRect.left + chRect.right) / 2;
                    let bestBtn = null;
                    let bestDist = Infinity;
                    for (let j = 0; j < btns.length; j += 1) {
                      const br = btns[j].getBoundingClientRect();
                      const dist = Math.abs((br.left + br.right) / 2 - thumbCx);
                      if (dist < bestDist) {
                        bestDist = dist;
                        bestBtn = btns[j];
                      }
                    }
                    return { activeBtn: bestBtn, thumbEl: ch };
                  }
                }

                // 纯 React + Tailwind 胶囊按钮：暂时剥离本插件属性以读取原生背景与阴影差异
                const prevStates = btns.map((b) => ({
                  btn: b,
                  hadItem: b.hasAttribute("data-shittim-capsule-item"),
                  hadActive: b.hasAttribute("data-shittim-capsule-active")
                }));
                prevStates.forEach((s) => {
                  if (s.hadItem) s.btn.removeAttribute("data-shittim-capsule-item");
                  if (s.hadActive) s.btn.removeAttribute("data-shittim-capsule-active");
                });

                let bestScore = -1;
                let bestBtn = null;
                const scores = btns.map((b) => {
                  const bCs = getComputedStyle(b);
                  const bg = parseRgba(bCs.backgroundColor);
                  let score = 0;
                  if (bg && bg.a > 0.04) {
                    score += bg.a * 100;
                    const lum = (0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b) / 255;
                    score += lum * 12;
                  }
                  if (bCs.boxShadow && bCs.boxShadow !== "none") {
                    score += 30;
                  }
                  const cls = typeof b.className === "string" ? b.className : "";
                  if (/\\b(bg-card|bg-background|bg-popover|bg-accent|bg-secondary|bg-primary|shadow-sm|shadow)\\b/.test(cls) && !/\\bbg-transparent\\b/.test(cls)) {
                    score += 20;
                  }
                  return score;
                });

                prevStates.forEach((s) => {
                  if (s.hadItem) s.btn.setAttribute("data-shittim-capsule-item", "1");
                  if (s.hadActive) s.btn.setAttribute("data-shittim-capsule-active", "1");
                });

                const minScore = Math.min(...scores);
                const maxScore = Math.max(...scores);
                if (maxScore > minScore + 2) {
                  for (let i = 0; i < scores.length; i += 1) {
                    if (scores[i] > bestScore) {
                      bestScore = scores[i];
                      bestBtn = btns[i];
                    }
                  }
                }
                return { activeBtn: bestBtn, thumbEl: null };
              };

              roots.forEach((root) => {
                attachSettingsObserver(root);
                const candidates = root.querySelectorAll('[role="radiogroup"], [role="tablist"], div');
                for (let i = 0; i < candidates.length; i += 1) {
                  const el = candidates[i];
                  if (el.closest('[data-shittim-topbar="1"], [data-shittim-sidebar="1"], [data-testid="settings-sidebar"], [data-testid="conversation-list-sidebar"], [data-shittim-sidebar-actions="1"], [data-testid="agent-input-box"], [data-testid="conversation-view"], [role="menu"], [role="listbox"]')) {
                    continue;
                  }
                  const rect = el.getBoundingClientRect();
                  if (rect.width < 60 || rect.width > 540 || rect.height < 22 || rect.height > 48) continue;

                  const cs = getComputedStyle(el);
                  const disp = cs.display;
                  if (disp !== "flex" && disp !== "inline-flex" && disp !== "grid" && disp !== "inline-grid") continue;

                  const radiusPx = parseFloat(cs.borderTopLeftRadius) || 0;
                  const cls = typeof el.className === "string" ? el.className : "";
                  if (radiusPx < 12 && !/\\brounded-full\\b/.test(cls)) continue;

                  const rawBtns = Array.from(el.querySelectorAll('button, [role="radio"], [role="tab"]')).filter((b) => {
                    const br = b.getBoundingClientRect();
                    return br.width >= 16 && br.height >= 18;
                  });
                  if (rawBtns.length < 2 || rawBtns.length > 6) continue;

                  // 确保当前节点是最内层包裹这组按钮的胶囊轨道，避免外层容器误打标
                  const childHasAll = Array.from(el.children).some((ch) =>
                    rawBtns.every((b) => ch === b || ch.contains(b))
                  );
                  if (childHasAll) continue;

                  let minTop = Infinity;
                  let maxTop = -Infinity;
                  let validBtns = true;
                  const btnRects = [];
                  for (let j = 0; j < rawBtns.length; j += 1) {
                    const b = rawBtns[j];
                    const br = b.getBoundingClientRect();
                    if (br.height > 44 || br.height < rect.height * 0.5) {
                      validBtns = false;
                      break;
                    }
                    if (((b.textContent || "").trim()).length > 45) {
                      validBtns = false;
                      break;
                    }
                    if (br.top < minTop) minTop = br.top;
                    if (br.top > maxTop) maxTop = br.top;
                    btnRects.push(br);
                  }
                  if (!validBtns || maxTop - minTop > 8) continue;
                  if (btnRects[1].left < btnRects[0].right - 6) continue;

                  trackedSet.add(el);
                  rawBtns.forEach((b) => itemSet.add(b));
                  const { activeBtn, thumbEl } = resolveActiveCapsuleOption(el, rawBtns);
                  if (activeBtn) activeSet.add(activeBtn);
                  if (thumbEl) {
                    thumbSet.add(thumbEl);
                    hasThumbSet.add(el);
                  }
                }
              });

              document.querySelectorAll("[data-shittim-capsule-track='1']").forEach((el) => {
                if (!trackedSet.has(el)) {
                  el.removeAttribute("data-shittim-capsule-track");
                  el.removeAttribute("data-shittim-capsule-has-thumb");
                }
              });
              document.querySelectorAll("[data-shittim-capsule-item='1']").forEach((el) => {
                if (!itemSet.has(el)) {
                  el.removeAttribute("data-shittim-capsule-item");
                  el.removeAttribute("data-shittim-capsule-active");
                }
              });
              document.querySelectorAll("[data-shittim-capsule-active='1']").forEach((el) => {
                if (!activeSet.has(el)) el.removeAttribute("data-shittim-capsule-active");
              });
              document.querySelectorAll("[data-shittim-capsule-thumb='1']").forEach((el) => {
                if (!thumbSet.has(el)) el.removeAttribute("data-shittim-capsule-thumb");
              });

              trackedSet.forEach((el) => {
                if (el.getAttribute("data-shittim-capsule-track") !== "1") {
                  el.setAttribute("data-shittim-capsule-track", "1");
                }
                if (hasThumbSet.has(el)) {
                  if (el.getAttribute("data-shittim-capsule-has-thumb") !== "1") {
                    el.setAttribute("data-shittim-capsule-has-thumb", "1");
                  }
                } else if (el.hasAttribute("data-shittim-capsule-has-thumb")) {
                  el.removeAttribute("data-shittim-capsule-has-thumb");
                }
              });
              itemSet.forEach((el) => {
                if (el.getAttribute("data-shittim-capsule-item") !== "1") {
                  el.setAttribute("data-shittim-capsule-item", "1");
                }
              });
              activeSet.forEach((el) => {
                if (el.getAttribute("data-shittim-capsule-active") !== "1") {
                  el.setAttribute("data-shittim-capsule-active", "1");
                }
              });
              thumbSet.forEach((el) => {
                if (el.getAttribute("data-shittim-capsule-thumb") !== "1") {
                  el.setAttribute("data-shittim-capsule-thumb", "1");
                }
              });
            };
            window.__shittimSyncSettingsCapsules = () => syncSettingsCapsuleToggles(resolveFolderThemeActive());

            const clearSidebarFolderTags = () => {
              document.querySelectorAll("[data-shittim-section-header='1']").forEach((el) => el.removeAttribute("data-shittim-section-header"));
              document.querySelectorAll("[data-shittim-section-label='1']").forEach((el) => el.removeAttribute("data-shittim-section-label"));
              document.querySelectorAll("[data-shittim-section-btn='1']").forEach((el) => el.removeAttribute("data-shittim-section-btn"));
              document.querySelectorAll("[data-shittim-project-folder='1']").forEach((el) => {
                el.removeAttribute("data-shittim-project-folder");
                el.removeAttribute("data-shittim-folder-open");
              });
              document.querySelectorAll("[data-shittim-project-action='1']").forEach((el) => el.removeAttribute("data-shittim-project-action"));
              document.querySelectorAll("[data-shittim-folder-icon='1']").forEach((el) => el.removeAttribute("data-shittim-folder-icon"));
              document.querySelectorAll("[data-shittim-project-children='1']").forEach((el) => {
                el.removeAttribute("data-shittim-project-children");
                el.style.removeProperty("--shittim-tree-rail-x");
              });
              document.querySelectorAll("[data-shittim-project-child-item='1']").forEach((el) => {
                el.removeAttribute("data-shittim-project-child-item");
                el.removeAttribute("data-shittim-project-child-last");
                el.style.removeProperty("--shittim-tree-rail-x");
              });
              document.querySelectorAll("[data-shittim-pos-rel='1']").forEach((el) => el.removeAttribute("data-shittim-pos-rel"));
              document.querySelectorAll("[data-shittim-sticky-watch='1']").forEach((el) => el.removeAttribute("data-shittim-sticky-watch"));
              document.querySelectorAll("[data-shittim-sticky-pinned='1']").forEach((el) => el.removeAttribute("data-shittim-sticky-pinned"));
            };

            const resolveFolderThemeActive = () => {
              const curCfg = window.__shittimBgConfig;
              if (!curCfg) return false;
              const uiAlphaNow = typeof curCfg.uiOpacity === "number" ? curCfg.uiOpacity : 0.88;
              return curCfg.mode !== "off" || uiAlphaNow < 0.999;
            };

            const updateSidebarStickyPins = (sidebarEl) => {
              const sb = sidebarEl || document.querySelector('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"][aria-label="Sidebar"]');
              if (!sb) return;
              const watched = sb.querySelectorAll("[data-shittim-sticky-watch='1']");
              for (let i = 0; i < watched.length; i += 1) {
                const host = watched[i];
                const hCs = getComputedStyle(host);
                if (hCs.position !== "sticky") {
                  if (host.hasAttribute("data-shittim-sticky-pinned")) {
                    host.removeAttribute("data-shittim-sticky-pinned");
                  }
                  continue;
                }
                let sp = host.parentElement;
                while (sp && sp !== document.body && sp !== document.documentElement) {
                  const spCs = getComputedStyle(sp);
                  const ov = spCs.overflowY;
                  if ((ov === "auto" || ov === "scroll" || ov === "overlay") && sp.scrollHeight > sp.clientHeight + 2) {
                    break;
                  }
                  if (sp === sb) break;
                  sp = sp.parentElement;
                }
                if (!sp || sp === document.body || sp === document.documentElement || sp.scrollTop <= 2) {
                  if (host.hasAttribute("data-shittim-sticky-pinned")) {
                    host.removeAttribute("data-shittim-sticky-pinned");
                  }
                  continue;
                }
                const rawTop = parseFloat(hCs.top);
                const stickyTop = Number.isFinite(rawTop) ? rawTop : 0;
                const hostRect = host.getBoundingClientRect();
                const spRect = sp.getBoundingClientRect();
                const pinned = hostRect.height > 0 && hostRect.top <= spRect.top + stickyTop + 3;
                if (pinned) {
                  if (host.getAttribute("data-shittim-sticky-pinned") !== "1") {
                    host.setAttribute("data-shittim-sticky-pinned", "1");
                  }
                } else if (host.hasAttribute("data-shittim-sticky-pinned")) {
                  host.removeAttribute("data-shittim-sticky-pinned");
                }
              }
            };

            const syncSidebarFolders = (enabled) => {
              if (!enabled) {
                clearSidebarFolderTags();
                return;
              }
              let sidebar = document.querySelector('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], [data-testid="settings-sidebar"], div[role="navigation"][aria-label="Sidebar"]');
              if (!sidebar) {
                const vhNow = window.innerHeight || 1;
                const candidates = document.querySelectorAll("div, aside, nav");
                for (let i = 0; i < candidates.length; i += 1) {
                  const cand = candidates[i];
                  const cr = cand.getBoundingClientRect();
                  if (isValidSidebarFallbackCandidate(cand, cr, vhNow) && cand.querySelector("button, [role='button']")) {
                    sidebar = cand;
                    break;
                  }
                }
              }
              if (!sidebar) {
                clearSidebarFolderTags();
                return;
              }

              // 监听侧栏子树变化与折叠状态（绝不监听 data-shittim-* 或 style 防止自触发循环）
              if (!sidebar.dataset.shittimFolderObserved) {
                sidebar.dataset.shittimFolderObserved = "1";
                let folderRaf = 0;
                const folderObs = new MutationObserver(() => {
                  if (folderRaf) return;
                  folderRaf = requestAnimationFrame(() => {
                    folderRaf = 0;
                    syncSidebarFolders(resolveFolderThemeActive());
                  });
                });
                folderObs.observe(sidebar, {
                  childList: true,
                  subtree: true,
                  attributes: true,
                  attributeFilter: ["aria-expanded", "data-state"]
                });
                let stickyScrollRaf = 0;
                sidebar.addEventListener("scroll", () => {
                  if (stickyScrollRaf) return;
                  stickyScrollRaf = requestAnimationFrame(() => {
                    stickyScrollRaf = 0;
                    updateSidebarStickyPins(sidebar);
                  });
                }, { capture: true, passive: true });
              }

              const sRect = sidebar.getBoundingClientRect();
              if (sRect.width <= 0 || sRect.height <= 0) {
                return;
              }

              const nextHeaders = new Set();
              const nextLabels = new Set();
              const nextSectionBtns = new Set();
              const nextFolders = new Map();
              const nextProjectActions = new Set();
              const nextFolderIcons = new Set();

              // 1. 识别侧栏分组标题栏（Projects 及同级 Pinned / Recents / Conversations 等）
              const sectionTitleRe = /^(projects|pinned|recents?|recent chats?|conversations?|workspaces?|folders?|archived|favorites?|starred|all chats?|history|项目|置顶|最近|会话|对话|工作区|文件夹|归档)$/i;
              const projectSectionRe = /^(projects|workspaces?|folders?|项目|工作区|文件夹)$/i;
              let projectsHeaderBottom = -1;

              const getDirectText = (node) => {
                let txt = "";
                for (let i = 0; i < node.childNodes.length; i += 1) {
                  if (node.childNodes[i].nodeType === 3) {
                    txt += node.childNodes[i].nodeValue || "";
                  }
                }
                return txt.replace(/\\s+/g, " ").trim();
              };

              sidebar.querySelectorAll("span, div, p, h2, h3, h4, label, button").forEach((el) => {
                if (el.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row')) return;
                if (el.childElementCount > 2) return;
                const rawTxt = el.childElementCount === 0
                  ? (el.textContent || "").replace(/\\s+/g, " ").trim()
                  : getDirectText(el);
                if (!rawTxt || rawTxt.length > 24 || !sectionTitleRe.test(rawTxt)) return;
                const r = el.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0 || r.height > 36) return;

                let headerRow = null;
                let p = el;
                for (let d = 0; p && d <= 2 && p !== sidebar && p !== document.body; d += 1, p = p.parentElement) {
                  const pr = p.getBoundingClientRect();
                  if (pr.width >= sRect.width * 0.42 && pr.height >= 14 && pr.height <= 48 && !p.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row')) {
                    const totalTxt = (p.textContent || "").replace(/\\s+/g, " ").trim();
                    if (totalTxt.length <= 48) {
                      headerRow = p;
                      if (p.querySelector("button, [role='button'], svg")) {
                        break;
                      }
                    }
                  }
                }
                if (!headerRow) return;

                nextHeaders.add(headerRow);
                nextLabels.add(el);
                if (projectSectionRe.test(rawTxt)) {
                  projectsHeaderBottom = Math.max(projectsHeaderBottom, headerRow.getBoundingClientRect().bottom);
                }
                headerRow.querySelectorAll("button, [role='button']").forEach((btn) => {
                  if (btn === el || btn.contains(el)) return;
                  const br = btn.getBoundingClientRect();
                  if (br.width < 12 || br.width > 38 || br.height < 12 || br.height > 38) return;
                  const bTxt = (btn.textContent || "").replace(/\\s+/g, " ").trim();
                  if (bTxt.length <= 2) {
                    nextSectionBtns.add(btn);
                  }
                });
              });

              const isInsideHeader = (node) => {
                for (const h of nextHeaders) {
                  if (h === node || h.contains(node)) return true;
                }
                return false;
              };

              // 2. 识别项目文件夹行、定制双态图标与行内 + / ⋮ 操作按钮（3 级稳健识别）
              const classifyFolderSvg = (svg) => {
                const meta = [
                  svg.getAttribute("class") || "",
                  svg.getAttribute("data-lucide") || "",
                  svg.getAttribute("data-icon") || "",
                  svg.getAttribute("aria-label") || ""
                ].join(" ").toLowerCase();
                if (/(folder-plus|folder-add|folder-minus|folder-x|folder-search|file-plus|plus|more|dots|ellipsis|chevron|arrow|trash|edit|pencil)/.test(meta)) {
                  return null;
                }
                if (/folder-open/.test(meta)) return "open";
                if (/\\bfolder\\b/.test(meta)) return "closed";

                const paths = Array.from(svg.querySelectorAll("path")).map((p) => p.getAttribute("d") || "").join(" ");
                const lines = Array.from(svg.querySelectorAll("line")).map((l) => [l.getAttribute("x1"), l.getAttribute("y1"), l.getAttribute("x2"), l.getAttribute("y2")].join(",")).join(" ");
                const circles = svg.querySelectorAll("circle").length;
                if (circles >= 3 && !paths) return null;
                if (!paths || paths.length < 24) return null;
                // 排除纯折线小箭头 chevron（如 "M9 18 6-6" / "m6 9 6 6 6-6"）
                if (/^\\s*m\\s*[\\d.]+[,\\s]+[\\d.]+(?:\\s*l?\\s*[-\\d.]+[,\\s]+[-\\d.]+){2,3}\\s*$/i.test(paths)) {
                  return null;
                }
                if (/(m12\\s*10v6|m9\\s*13h6|m12\\s*11v6|m9\\s*14h6|m15\\s*19v-6|m12\\s*16h6)/i.test(paths) || /12,10,12,16|9,13,15,13/.test(lines)) {
                  return null;
                }
                if (/(m6\\s*14|1\\.5-2\\.9|1\\.45-2\\.9|1\\.94\\s*2\\.86|20a2\\s+2\\s+0\\s+0\\s+1-1\\.94|9\\.24\\s*10h20)/i.test(paths)) {
                  return "open";
                }
                if (/(h4a2\\s+2\\s+0\\s+0\\s+1-2-2v5|v5a2\\s+2\\s+0\\s+0\\s+1\\s+2-2h3\\.9|h3\\.93a2|20a2\\s+2\\s+0\\s+0\\s+0\\s+2-2v8|m4\\s+20h16a2|m2\\s+6a2\\s+2\\s+0\\s+0\\s+1\\s+2-2h5l2\\s+2|m10\\s*4h4|m14\\.5\\s*3|m20\\s*6h-8)/i.test(paths)) {
                  return "closed";
                }
                return "unknown";
              };

              const isLayoutPositionedWrapper = (node) => {
                if (!node || node.nodeType !== 1) return false;
                if (node.style && (node.style.transform || node.style.top || node.style.bottom)) {
                  return true;
                }
                const nPos = getComputedStyle(node).position;
                return nPos === "absolute" || nPos === "fixed" || nPos === "sticky";
              };

              const resolveFolderRowFromChild = (childEl, allowLeftIconOnly) => {
                const candidates = [];
                let curr = childEl.parentElement;
                const childRect = childEl.getBoundingClientRect();
                for (let d = 0; curr && d < 6 && curr !== sidebar && curr !== document.body; d += 1, curr = curr.parentElement) {
                  if (isInsideHeader(curr)) break;
                  if (candidates.length > 0 && isLayoutPositionedWrapper(curr)) break;
                  if (curr.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row')) continue;
                  const cr = curr.getBoundingClientRect();
                  if (cr.width < sRect.width * 0.42 || cr.height < 20 || cr.height > 52) continue;
                  if (allowLeftIconOnly && childRect.left - cr.left > 52) continue;
                  const txt = (curr.textContent || "").replace(/\\s+/g, " ").trim();
                  if (!txt || txt.length > 180) continue;
                  candidates.push({ el: curr, rect: cr });
                }
                if (candidates.length === 0) return null;
                const baseHeight = candidates[0].rect.height;
                let chosen = candidates[0];
                for (let i = 1; i < candidates.length; i += 1) {
                  const cand = candidates[i];
                  if (cand.rect.height <= Math.min(52, baseHeight + 12) && cand.rect.width >= chosen.rect.width - 2) {
                    chosen = cand;
                  }
                }
                return chosen.el;
              };

              const pickLeftFolderSvg = (row, rowRect) => {
                const svgs = Array.from(row.querySelectorAll("svg"));
                let fallbackSvg = null;
                for (let i = 0; i < svgs.length; i += 1) {
                  const svg = svgs[i];
                  if (nextProjectActions.has(svg) || svg.closest("[data-shittim-project-action='1']")) continue;
                  const nearActionBtn = svg.closest("button, [role='button']");
                  if (nearActionBtn && nearActionBtn !== row && nextProjectActions.has(nearActionBtn)) continue;
                  const sr = svg.getBoundingClientRect();
                  if (sr.width < 11 || sr.width > 24 || sr.height < 11 || sr.height > 24) continue;
                  if (sr.left - rowRect.left > 48) continue;
                  const kind = classifyFolderSvg(svg);
                  if (kind === "open" || kind === "closed") {
                    return { svg, svgRect: sr, kind };
                  }
                  if (kind === "unknown" && !fallbackSvg) {
                    fallbackSvg = { svg, svgRect: sr, kind };
                  }
                }
                return fallbackSvg;
              };

              const collectRowActions = (row, rowRect) => {
                row.querySelectorAll("button, [role='button']").forEach((btn) => {
                  if (btn === row || btn.contains(row)) return;
                  const br = btn.getBoundingClientRect();
                  if (br.width < 12 || br.width > 38 || br.height < 12 || br.height > 38) return;
                  if (br.left > rowRect.left + rowRect.width * 0.45) {
                    nextProjectActions.add(btn);
                  }
                });
              };

              // 锚点 1：精确命中带有 "New Conversation in Project" 等语义标签的文件夹行内 + 按钮
              const projectActionSel = '[aria-label*="New Conversation in Project" i], [title*="New Conversation in Project" i], [data-tooltip*="New Conversation in Project" i], [aria-label*="in Project" i], [aria-label*="in Workspace" i], [aria-label*="in Folder" i]';
              sidebar.querySelectorAll(projectActionSel).forEach((btn) => {
                if (btn.closest('[role="menu"], [role="listbox"], [role="dialog"]')) return;
                if (isInsideHeader(btn)) return;
                nextProjectActions.add(btn);
                const row = resolveFolderRowFromChild(btn, false);
                if (!row) return;
                const rowRect = row.getBoundingClientRect();
                collectRowActions(row, rowRect);
                const iconInfo = pickLeftFolderSvg(row, rowRect);
                if (iconInfo && !nextFolders.has(row)) {
                  nextFolders.set(row, {
                    svg: iconInfo.svg,
                    svgRect: iconInfo.svgRect,
                    kind: iconInfo.kind,
                    rowRect,
                    fromActionAnchor: true
                  });
                }
              });

              // 锚点 2：多库 SVG 路径 + Projects 分组下方结构兜底识别
              sidebar.querySelectorAll("svg").forEach((svg) => {
                if (svg.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row')) return;
                if (isInsideHeader(svg)) return;
                const nearBtn = svg.closest("button, a, [role='button']");
                if (nearBtn) {
                  if (nextProjectActions.has(nearBtn)) return;
                  const lbl = (nearBtn.getAttribute("aria-label") || nearBtn.textContent || "").trim();
                  if (/new\\s+(conversation|chat)/i.test(lbl)) return;
                }
                const svgRect = svg.getBoundingClientRect();
                if (svgRect.width < 11 || svgRect.width > 24 || svgRect.height < 11 || svgRect.height > 24) return;

                const svgKind = classifyFolderSvg(svg);
                if (svgKind === null) return;

                const row = resolveFolderRowFromChild(svg, true);
                if (!row) return;
                const rowRect = row.getBoundingClientRect();
                const inProjectsZone = projectsHeaderBottom > 0 && rowRect.top >= projectsHeaderBottom - 2;

                const rowExpHost = row.matches("[aria-expanded], [data-state]")
                  ? row
                  : row.querySelector("[aria-expanded], [data-state]") || row.closest("[aria-expanded], [data-state]");
                const hasProjectMeta = Boolean(
                  rowExpHost ||
                  row.matches('[data-testid*="project" i], [data-testid*="folder" i]') ||
                  row.closest('[data-testid*="project" i], [data-testid*="folder" i]')
                );
                if (svgKind === "unknown" && !hasProjectMeta && !inProjectsZone) return;

                collectRowActions(row, rowRect);
                const existing = nextFolders.get(row);
                if (existing && svgKind === "unknown" && existing.kind !== "unknown") return;
                if (existing && existing.fromActionAnchor) return;

                nextFolders.set(row, { svg, svgRect, kind: svgKind, rowRect, fromActionAnchor: false });
              });

              // 双重去重防线 1：消解同一文件夹行同时命中外层 div 与内层 button 的祖先/后代嵌套
              Array.from(nextFolders.keys()).forEach((rowA) => {
                if (!nextFolders.has(rowA)) return;
                const infoA = nextFolders.get(rowA);
                Array.from(nextFolders.keys()).forEach((rowB) => {
                  if (rowA === rowB || !nextFolders.has(rowA) || !nextFolders.has(rowB)) return;
                  if (!rowA.contains(rowB)) return;

                  let wrapsMultipleFolders = (infoA && infoA.rowRect && infoA.rowRect.height > 56) || rowA.getBoundingClientRect().height > 56;
                  if (!wrapsMultipleFolders) {
                    for (const rowC of nextFolders.keys()) {
                      if (rowC !== rowA && rowC !== rowB && rowA.contains(rowC) && !rowB.contains(rowC) && !rowC.contains(rowB)) {
                        wrapsMultipleFolders = true;
                        break;
                      }
                    }
                  }

                  if (wrapsMultipleFolders) {
                    nextFolders.delete(rowA);
                  } else {
                    const infoB = nextFolders.get(rowB);
                    if (infoA && infoB && infoA.kind === "unknown" && infoB.kind !== "unknown") {
                      infoA.svg = infoB.svg;
                      infoA.svgRect = infoB.svgRect;
                      infoA.kind = infoB.kind;
                    }
                    nextFolders.delete(rowB);
                  }
                });
              });

              // 双重去重防线 2：确保同一个左侧文件夹 SVG 仅归属唯一一条规范行
              const svgOwnerMap = new Map();
              nextFolders.forEach((info, row) => {
                if (!info || !info.svg) return;
                const prevRow = svgOwnerMap.get(info.svg);
                if (!prevRow || !nextFolders.has(prevRow)) {
                  svgOwnerMap.set(info.svg, row);
                  return;
                }
                const prevInfo = nextFolders.get(prevRow);
                const keepCurr =
                  (info.fromActionAnchor && (!prevInfo || !prevInfo.fromActionAnchor)) ||
                  (info.fromActionAnchor === Boolean(prevInfo && prevInfo.fromActionAnchor) &&
                    info.rowRect &&
                    prevInfo &&
                    prevInfo.rowRect &&
                    info.rowRect.width > prevInfo.rowRect.width);
                if (keepCurr) {
                  nextFolders.delete(prevRow);
                  svgOwnerMap.set(info.svg, row);
                } else {
                  nextFolders.delete(row);
                }
              });

              nextFolders.forEach((info, row) => {
                if (info && info.svg) {
                  nextFolderIcons.add(info.svg);
                }
                collectRowActions(row, info && info.rowRect ? info.rowRect : row.getBoundingClientRect());
              });

              // 3. 精确判定展开/收起状态（严禁越界读外层或右侧 Tooltip 的 data-state）
              const isSectionOrFolderBlock = (el) => {
                if (!el || el.nodeType !== 1) return false;
                if (nextHeaders.has(el) || nextFolders.has(el)) return true;
                for (const h of nextHeaders) {
                  if (el.contains(h)) return true;
                }
                for (const f of nextFolders.keys()) {
                  if (el.contains(f)) return true;
                }
                return false;
              };

              const parseExplicitState = (node) => {
                if (!node || node.nodeType !== 1) return null;
                const ariaExp = node.getAttribute("aria-expanded");
                if (ariaExp === "true") return true;
                if (ariaExp === "false") return false;
                const ds = node.getAttribute("data-state");
                if (ds === "open") return true;
                if (ds === "closed") return false;
                return null;
              };

              const readRowExpandedState = (row, rowRect) => {
                const selfState = parseExplicitState(row);
                if (selfState !== null) return selfState;

                const triggers = row.querySelectorAll("button, [role='button'], [role='treeitem'], summary");
                for (let i = 0; i < triggers.length; i += 1) {
                  const trg = triggers[i];
                  if (nextProjectActions.has(trg) || trg.closest("[data-shittim-project-action='1']")) continue;
                  const tr = trg.getBoundingClientRect();
                  if (tr.left > rowRect.left + rowRect.width * 0.45 && tr.width <= 42) continue;
                  const st = parseExplicitState(trg);
                  if (st !== null) return st;
                }

                const p1 = row.parentElement;
                if (p1 && p1 !== sidebar && p1 !== document.body) {
                  let wrapsOther = false;
                  for (const h of nextHeaders) {
                    if (p1.contains(h)) {
                      wrapsOther = true;
                      break;
                    }
                  }
                  if (!wrapsOther) {
                    for (const f of nextFolders.keys()) {
                      if (f !== row && p1.contains(f)) {
                        wrapsOther = true;
                        break;
                      }
                    }
                  }
                  if (!wrapsOther) {
                    const p1State = parseExplicitState(p1);
                    if (p1State !== null) return p1State;
                  }
                }
                return null;
              };

              const hasVisibleFolderChildren = (row, rowRect) => {
                const anchors = [row];
                const p1 = row.parentElement;
                if (p1 && p1 !== sidebar && p1 !== document.body && p1.children.length <= 2) {
                  let wrapsOther = false;
                  for (const f of nextFolders.keys()) {
                    if (f !== row && p1.contains(f)) {
                      wrapsOther = true;
                      break;
                    }
                  }
                  if (!wrapsOther && p1.getBoundingClientRect().height <= rowRect.height + 16) {
                    anchors.push(p1);
                  }
                }
                for (const anc of anchors) {
                  const sib = anc.nextElementSibling;
                  if (!sib || isSectionOrFolderBlock(sib)) continue;
                  const cs = getComputedStyle(sib);
                  if (cs.display === "none" || cs.visibility === "hidden") continue;
                  const sr = sib.getBoundingClientRect();
                  if (sr.height < 18 || sr.width < sRect.width * 0.42) continue;
                  if (!(sib.textContent || "").trim()) continue;
                  if (
                    sib.matches('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, a, button, [role="button"]') ||
                    sib.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, a, button, [role="button"]')
                  ) {
                    return true;
                  }
                }
                return false;
              };

              nextFolders.forEach((info, row) => {
                const rowRect = info.rowRect || row.getBoundingClientRect();
                const explicitState = readRowExpandedState(row, rowRect);
                if (explicitState !== null) {
                  info.isOpen = explicitState;
                } else if (hasVisibleFolderChildren(row, rowRect)) {
                  info.isOpen = true;
                } else {
                  info.isOpen = info.kind === "open";
                }
              });

              // 4. 清理被通用扫描误加的内联背景并差量同步 DOM 属性
              const clearUiTarget = (el) => {
                if (el.getAttribute("data-shittim-ui-target") === "1") {
                  el.style.removeProperty("background-color");
                  el.removeAttribute("data-shittim-ui-target");
                }
              };
              nextHeaders.forEach(clearUiTarget);
              nextProjectActions.forEach(clearUiTarget);
              nextFolders.forEach((_info, el) => clearUiTarget(el));

              const syncBoolSet = (attrName, targetSet) => {
                document.querySelectorAll("[" + attrName + "='1']").forEach((el) => {
                  if (!targetSet.has(el)) {
                    el.removeAttribute(attrName);
                  }
                });
                targetSet.forEach((el) => {
                  if (el.getAttribute(attrName) !== "1") {
                    el.setAttribute(attrName, "1");
                  }
                });
              };

              syncBoolSet("data-shittim-section-header", nextHeaders);
              syncBoolSet("data-shittim-section-label", nextLabels);
              syncBoolSet("data-shittim-section-btn", nextSectionBtns);
              syncBoolSet("data-shittim-project-action", nextProjectActions);
              syncBoolSet("data-shittim-folder-icon", nextFolderIcons);

              document.querySelectorAll("[data-shittim-project-folder='1']").forEach((el) => {
                if (!nextFolders.has(el)) {
                  el.removeAttribute("data-shittim-project-folder");
                  el.removeAttribute("data-shittim-folder-open");
                }
              });
              nextFolders.forEach((info, el) => {
                if (el.getAttribute("data-shittim-project-folder") !== "1") {
                  el.setAttribute("data-shittim-project-folder", "1");
                }
                const openVal = info.isOpen ? "1" : "0";
                if (el.getAttribute("data-shittim-folder-open") !== openVal) {
                  el.setAttribute("data-shittim-folder-open", openVal);
                }
              });

              const nextPosRel = new Set();
              nextFolders.forEach((_info, el) => {
                if (
                  !el.matches('[class*="sticky"], [class*="absolute"], [class*="fixed"]') &&
                  !(el.style && (el.style.position === "absolute" || el.style.position === "sticky" || el.style.position === "fixed")) &&
                  (el.getAttribute("data-shittim-pos-rel") === "1" || getComputedStyle(el).position === "static")
                ) {
                  nextPosRel.add(el);
                }
              });
              syncBoolSet("data-shittim-pos-rel", nextPosRel);

              const nextStickyWatch = new Set();
              const findStickyHost = (el) => {
                let cur = el;
                for (let d = 0; cur && d <= 2 && cur !== sidebar && cur !== document.body; d += 1, cur = cur.parentElement) {
                  if (d > 0) {
                    if (cur.querySelector('[data-testid="conversation-row-sidebar"], .agy-sidebar-row')) break;
                    let multiFolders = 0;
                    for (const f of nextFolders.keys()) {
                      if (cur.contains(f)) multiFolders += 1;
                      if (multiFolders > 1) break;
                    }
                    if (multiFolders > 1) break;
                  }
                  if (getComputedStyle(cur).position === "sticky") {
                    return cur;
                  }
                }
                return null;
              };
              nextHeaders.forEach((h) => {
                const sh = findStickyHost(h);
                if (sh) nextStickyWatch.add(sh);
              });
              nextFolders.forEach((_info, el) => {
                const sh = findStickyHost(el);
                if (sh) nextStickyWatch.add(sh);
              });
              syncBoolSet("data-shittim-sticky-watch", nextStickyWatch);
              document.querySelectorAll("[data-shittim-sticky-pinned='1']").forEach((el) => {
                if (!nextStickyWatch.has(el)) {
                  el.removeAttribute("data-shittim-sticky-pinned");
                }
              });
              updateSidebarStickyPins(sidebar);

              document.querySelectorAll("[data-shittim-project-children='1']").forEach((el) => {
                el.removeAttribute("data-shittim-project-children");
                el.style.removeProperty("--shittim-tree-rail-x");
              });
              document.querySelectorAll("[data-shittim-project-child-item='1']").forEach((el) => {
                el.removeAttribute("data-shittim-project-child-item");
                el.removeAttribute("data-shittim-project-child-last");
                el.style.removeProperty("--shittim-tree-rail-x");
              });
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
                  "  min-height: 58px;",
                  "}",
                  'div[data-testid="conversation-view"]:not(.shittim-compact-mode) .shittim-discord-turn {',
                  "  overflow: visible !important;",
                  "}",
                  ".shittim-gemini-header {",
                  "  position: relative;",
                  "  display: block;",
                  "  width: var(--shittim-header-width, 100%);",
                  "  margin: 0 0 6px var(--shittim-header-inset, 0px);",
                  "  box-sizing: border-box;",
                  "  align-self: stretch;",
                  "  flex-shrink: 0;",
                  "  overflow: visible !important;",
                  "  text-align: left;",
                  "  user-select: none;",
                  "}",
                  ".shittim-gemini-avatar-col {",
                  "  position: absolute;",
                  "  left: -62px;",
                  "  top: 4px;",
                  "  width: 52px;",
                  "  height: 52px;",
                  "  pointer-events: none;",
                  "  z-index: 2;",
                  "  user-select: none;",
                  "}",
                  ".shittim-gemini-avatar-col::before {",
                  '  content: "";',
                  "  position: absolute;",
                  "  left: 8px;",
                  "  top: -9px;",
                  "  width: 34px;",
                  "  height: 8px;",
                  "  border-radius: 50%;",
                  "  border: 1.5px solid var(--shittim-persona-ring, #4AAEFF);",
                  "  box-shadow: 0 0 6px var(--shittim-persona-glow, rgba(74, 174, 255, 0.30));",
                  "  opacity: 0.88;",
                  "  pointer-events: none;",
                  "}",
                  ".shittim-gemini-avatar-img {",
                  "  width: 50px;",
                  "  height: 50px;",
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
                  "  font-size: 18px;",
                  "  font-weight: 700;",
                  "  line-height: 24px;",
                  "  margin: 2px 0 3px 0;",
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
                  "  align-items: flex-start;",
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
                  "  justify-content: flex-start;",
                  "  padding-top: 2px;",
                  "}",
                  ".shittim-compact-mode .shittim-gemini-name-row {",
                  "  line-height: 24px;",
                  "  margin: 0 0 3px 0;",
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
              for (let depth = 0; curr && depth < 6; depth += 1) {
                if (isHorizontalLayoutNode(curr)) {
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

                // 穿透全宽外包层 / autoscroll-viewport，下钻到真正居中的正文列
                const currRect = curr.getBoundingClientRect();
                const visibleChildren = Array.from(curr.children).filter((child) => {
                  if (!child || child.nodeType !== 1) return false;
                  if (child.classList.contains("shittim-gemini-header") || child.classList.contains("shittim-gemini-avatar-col")) {
                    return false;
                  }
                  const cCs = getComputedStyle(child);
                  if (cCs.display === "none" || cCs.visibility === "hidden") return false;
                  const cr = child.getBoundingClientRect();
                  return cr.width >= 10 && cr.height >= 10;
                });
                if (visibleChildren.length === 1) {
                  const only = visibleChildren[0];
                  const onlyRect = only.getBoundingClientRect();
                  if (
                    !isUserMessageNode(only) &&
                    !only.querySelector('[data-testid="agent-input-box"]') &&
                    onlyRect.width >= 180 &&
                    onlyRect.height >= 20 &&
                    (curr.matches('[data-testid="autoscroll-viewport"]') || onlyRect.left - currRect.left >= 16 || currRect.width - onlyRect.width >= 36)
                  ) {
                    curr = only;
                    continue;
                  }
                }
                break;
              }
              if (!curr || isHorizontalLayoutNode(curr) || curr.matches('[data-testid="autoscroll-viewport"]')) {
                return null;
              }
              return curr;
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
                  parent.matches('[data-testid="autoscroll-viewport"], [role="log"], [role="feed"]') ||
                  parent.querySelector('[data-testid="agent-input-box"], textarea, [contenteditable="true"]') ||
                  isUserMessageNode(parent) ||
                  parent.querySelectorAll('[role="article"]').length > 1 ||
                  (excludeSelector && parent.querySelectorAll(excludeSelector).length > 1)
                ) {
                  break;
                }
                const pCs = getComputedStyle(parent);
                if (pCs.overflowY === "auto" || pCs.overflowY === "scroll" || pCs.overflowY === "overlay") {
                  break;
                }
                // 居中列屏障：curr 明显收窄居中而 parent 是全宽外层壳时，停在居中列内
                const currRect = curr.getBoundingClientRect();
                const parentRect = parent.getBoundingClientRect();
                if (currRect.width >= 180 && parentRect.width - currRect.width >= 36 && currRect.left - parentRect.left >= 16) {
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
              const runQuickSync = () => {
                const cur = window.__shittimBgConfig;
                applyShittimHomeHero(cur);
                applyGeminiAvatars(cur);
                if (cur && cur.showComposerDoodles !== false && !document.querySelector(".shittim-composer-doodles")) {
                  const active = cur.mode !== "off" || (typeof cur.uiOpacity === "number" ? cur.uiOpacity : 0.88) < 0.999;
                  syncComposerDoodles(active, cur.composerDecorUrl || "");
                }
              };
              const now = Date.now();
              if (!window.__shittimAvatarLastAt || now - window.__shittimAvatarLastAt >= 200) {
                window.__shittimAvatarLastAt = now;
                requestAnimationFrame(runQuickSync);
                return;
              }
              window.__shittimAvatarTimer = setTimeout(() => {
                window.__shittimAvatarTimer = null;
                window.__shittimAvatarLastAt = Date.now();
                requestAnimationFrame(runQuickSync);
              }, 200);
            };

            /**
             * 为主页面夏莱徽标（schale-mark.png）生成昼/夜双版本着色图：
             * 原图为纯白透明底，白天 Arona 浅色背景下需着半透明夏莱蓝以保证对比度，
             * 夜晚 Plana 深色背景下着柔白淡紫并附带柔和微光；异步结果缓存于 window.__shittimSchaleMarkCache。
             */
            const getProcessedSchaleMarkAssets = (schaleUrl) => {
              if (!schaleUrl) return null;
              const sig = "mark-v1:" + schaleUrl.length;
              const cache = window.__shittimSchaleMarkCache;
              if (cache && cache.sig === sig) {
                return cache.status === "ready" ? cache.data : null;
              }
              const entry = { sig, status: "pending", data: null };
              window.__shittimSchaleMarkCache = entry;

              const img = new Image();
              img.onload = () => {
                if (window.__shittimSchaleMarkCache !== entry) return;
                const renderTinted = (fillStyle, shadowColor, shadowBlur) => {
                  try {
                    const natW = Math.max(1, img.naturalWidth || 200);
                    const natH = Math.max(1, img.naturalHeight || 236);
                    const dw = 220;
                    const dh = Math.max(1, Math.round((dw * natH) / natW));
                    const pad = 18;
                    const tmp = document.createElement("canvas");
                    tmp.width = dw + pad * 2;
                    tmp.height = dh + pad * 2;
                    const tCtx = tmp.getContext("2d");
                    if (!tCtx) return "";
                    tCtx.drawImage(img, pad, pad, dw, dh);
                    tCtx.globalCompositeOperation = "source-in";
                    tCtx.fillStyle = fillStyle;
                    tCtx.fillRect(0, 0, tmp.width, tmp.height);

                    const out = document.createElement("canvas");
                    out.width = tmp.width;
                    out.height = tmp.height;
                    const oCtx = out.getContext("2d");
                    if (!oCtx) return "";
                    oCtx.shadowColor = shadowColor;
                    oCtx.shadowBlur = shadowBlur;
                    oCtx.drawImage(tmp, 0, 0);
                    return out.toDataURL("image/png");
                  } catch (_) {
                    return "";
                  }
                };
                entry.data = {
                  dayUrl: renderTinted("rgba(18, 138, 250, 0.78)", "rgba(18, 138, 250, 0.30)", 12),
                  nightUrl: renderTinted("rgba(224, 210, 255, 0.84)", "rgba(194, 168, 255, 0.42)", 14)
                };
                entry.status = "ready";
                if (typeof window.__shittimScheduleApply === "function") {
                  window.__shittimScheduleApply(false);
                }
              };
              img.onerror = () => {
                entry.status = "error";
              };
              img.src = schaleUrl;
              return null;
            };

            /**
             * 注入/更新主页面夏莱徽标与问候语样式：
             * 全程采用 CSS 隐藏原文本 + ::before/::after 伪元素替换展示，
             * 绝不直接修改 React 管理的 textContent 或移除原节点，避免切换会话时触发 React removeChild 异常。
             * showThemeDecorations 仅控制徽标是否开启轻微呼吸微光动效。
             */
            const ensureHomeHeroStyle = (markUrl, isNight, breatheEnabled, greetingText) => {
              let styleEl = document.getElementById("shittim-home-hero-style");
              if (!styleEl && document.head) {
                styleEl = document.createElement("style");
                styleEl.id = "shittim-home-hero-style";
                document.head.appendChild(styleEl);
              }
              if (!styleEl) return;

              const escapedGreeting = String(greetingText || "")
                .replace(/\\\\/g, "\\\\\\\\")
                .replace(/"/g, '\\\\"');
              const textColorFallback = isNight ? "rgba(240, 244, 255, 0.92)" : "rgba(22, 34, 56, 0.88)";
              const glowShadow = isNight
                ? "drop-shadow(0 0 10px rgba(194, 168, 255, 0.38))"
                : "drop-shadow(0 0 8px rgba(18, 138, 250, 0.24))";
              const glowShadowPeak = isNight
                ? "drop-shadow(0 0 18px rgba(194, 168, 255, 0.64))"
                : "drop-shadow(0 0 15px rgba(18, 138, 250, 0.44))";
              const markBgCss = markUrl ? 'url("' + markUrl + '")' : "none";

              const nextCss = [
                "@keyframes shittim-home-mark-breathe {",
                "  0%, 100% { opacity: 0.86; filter: " + glowShadow + "; }",
                "  50% { opacity: 1; filter: " + glowShadowPeak + "; }",
                "}",
                '[data-shittim-home-logo="1"] {',
                "  opacity: 0 !important;",
                "  pointer-events: none !important;",
                "}",
                '[data-shittim-home-logo-wrap="1"] {',
                "  position: relative !important;",
                "}",
                '[data-shittim-home-logo-wrap="1"]::before {',
                '  content: "" !important;',
                "  position: absolute !important;",
                "  left: var(--shittim-logo-cx, 50%) !important;",
                "  top: var(--shittim-logo-cy, 50%) !important;",
                "  transform: translate(-50%, -50%) !important;",
                "  width: 68px !important;",
                "  height: 80px !important;",
                "  pointer-events: none !important;",
                "  background-image: " + markBgCss + " !important;",
                "  background-size: contain !important;",
                "  background-repeat: no-repeat !important;",
                "  background-position: center !important;",
                breatheEnabled
                  ? "  animation: shittim-home-mark-breathe 3.8s ease-in-out infinite !important;"
                  : "  opacity: 0.92 !important; filter: " + glowShadow + " !important;",
                "}",
                '[data-shittim-home-greeting="1"] {',
                "  color: transparent !important;",
                "  font-size: 0 !important;",
                "  line-height: 0 !important;",
                "  letter-spacing: 0 !important;",
                "}",
                '[data-shittim-home-greeting="1"] > *:not([data-shittim-home-logo="1"]):not(:has([data-shittim-home-logo="1"])) {',
                "  display: none !important;",
                "}",
                '[data-shittim-home-greeting="1"] * {',
                "  color: transparent !important;",
                "  font-size: 0 !important;",
                "  line-height: 0 !important;",
                "  letter-spacing: 0 !important;",
                "}",
                '[data-shittim-home-greeting="1"]::after {',
                '  content: "' + escapedGreeting + '" !important;',
                "  display: block !important;",
                "  margin: 0 auto !important;",
                "  font-size: clamp(16px, 2vw, 22px) !important;",
                "  line-height: 1.45 !important;",
                "  font-weight: 500 !important;",
                "  letter-spacing: 0.35px !important;",
                "  color: var(--shittim-text-primary, " + textColorFallback + ") !important;",
                "  text-align: center !important;",
                "  white-space: pre-wrap !important;",
                "}"
              ].join("\\n");

              if (styleEl.textContent !== nextCss) {
                styleEl.textContent = nextCss;
              }
            };

            /**
             * 扫描并替换主页面（空白新会话 / 欢迎页）的反重力徽标与问候语：
             * - 称呼统一为「老师 / Sensei」
             * - 语言跟随系统/界面语言（中文环境显示中文，其他统一英文）
             * - 文案随 Arona（白天）/ Plana（夜晚）双人格自动切换
             */
            const applyShittimHomeHero = (latestCfg) => {
              const theme = resolveShittimTheme(latestCfg);
              const rawLang = String((typeof navigator !== "undefined" && navigator.language) || document.documentElement.lang || "en").toLowerCase();
              const isZh = rawLang.startsWith("zh");
              const greetingText = theme.persona === "plana"
                ? (isZh ? "连接稳定，老师。什亭之箱待命中，请下达指令。" : "Connection stable, Sensei. Shittim Chest is standing by.")
                : (isZh ? "老师，什亭之箱已就绪，今天要构筑什么？" : "Sensei, Shittim Chest is ready. What should we build today?");

              const rawSchaleUrl = latestCfg && latestCfg.schaleUrl ? latestCfg.schaleUrl : "";
              const markAssets = getProcessedSchaleMarkAssets(rawSchaleUrl);
              const markUrl = markAssets
                ? (theme.isNight ? (markAssets.nightUrl || rawSchaleUrl) : (markAssets.dayUrl || rawSchaleUrl))
                : rawSchaleUrl;
              const breatheEnabled = !latestCfg || latestCfg.showThemeDecorations !== false;

              ensureHomeHeroStyle(markUrl, theme.isNight, breatheEnabled, greetingText);

              const clearHomeLogoMarks = (keepLogo, keepWrap) => {
                document.querySelectorAll('[data-shittim-home-logo="1"]').forEach((el) => {
                  if (el !== keepLogo) {
                    el.removeAttribute("data-shittim-home-logo");
                  }
                });
                document.querySelectorAll('[data-shittim-home-logo-wrap="1"]').forEach((el) => {
                  if (el !== keepWrap) {
                    el.removeAttribute("data-shittim-home-logo-wrap");
                    el.style.removeProperty("--shittim-logo-cx");
                    el.style.removeProperty("--shittim-logo-cy");
                  }
                });
              };

              const pickVisibleScopeRoot = () => {
                const selectors = [".agy-home", '[data-main-content-body]', 'div[data-testid="conversation-view"]'];
                for (let s = 0; s < selectors.length; s += 1) {
                  const list = document.querySelectorAll(selectors[s]);
                  for (let i = 0; i < list.length; i += 1) {
                    const r = list[i].getBoundingClientRect();
                    const cs = getComputedStyle(list[i]);
                    if (cs.display !== "none" && cs.visibility !== "hidden" && r.width > 100 && r.height > 100) {
                      return list[i];
                    }
                  }
                }
                return document.body;
              };

              const scopeRoot = pickVisibleScopeRoot();
              if (!scopeRoot) return;

              const isGreetingText = (txt) => {
                if (!txt || txt.length > 160) return false;
                return (
                  /^(?:Hey|Hi|Hello|Good\\s+(?:morning|afternoon|evening))[\\s,，]+.+?[,.!。！？\\s]+(?:what should we build today|what's next|where should we pick up|what are we working on|how can i help|ready to build)/i.test(txt) ||
                  /^(?:Good to see you|Welcome back|Nice to see you|Great to see you)[\\s,，]+.+/i.test(txt) ||
                  /^(?:What should we build today|What's next|Where should we pick up|What are we working on|Ready when you are)\\??$/i.test(txt) ||
                  /^(?:嗨|你好|早上好|下午好|晚上好|欢迎回来|很高兴见到你)[，,\\s]+.*(?:今天|接下来|继续|开始|构建|做|写|开发).*$/i.test(txt)
                );
              };

              const hasConvMessages = Boolean(
                scopeRoot.querySelector('[role="article"], [data-testid="user-input-step"], [data-testid="worked-for-collapsible"], [data-markdown-root], [data-testid="interaction-takeover-card"]')
              );
              const isValidGreetCandidate = (el) => {
                if (!el || el.closest('[role="navigation"], [data-testid="conversation-list-sidebar"], [role="dialog"], [role="menu"], [data-testid="agent-input-box"], [data-testid="user-message-bubble"], [role="article"], button, [role="button"], a')) {
                  return false;
                }
                if (el.querySelector('button, [role="button"], a, input, textarea, [data-testid="agent-input-box"], svg, img')) {
                  return false;
                }
                const txt = (el.textContent || "").trim();
                if (!txt || txt.length > 160) return false;
                const r = el.getBoundingClientRect();
                return r.width >= 60 && r.height >= 14 && r.height <= 140;
              };

              let greetEl = document.querySelector('[data-shittim-home-greeting="1"]');
              if (
                greetEl &&
                (
                  !greetEl.isConnected ||
                  !scopeRoot.contains(greetEl) ||
                  hasConvMessages ||
                  !(greetEl.textContent || "").trim()
                )
              ) {
                greetEl.removeAttribute("data-shittim-home-greeting");
                greetEl = null;
              }

              if (!greetEl && !hasConvMessages) {
                const candidates = scopeRoot.querySelectorAll("h1, h2, h3, p, div, span");
                for (let i = 0; i < candidates.length; i += 1) {
                  const el = candidates[i];
                  if (el.children.length > 6) continue;
                  if (!isValidGreetCandidate(el)) continue;
                  const txt = (el.textContent || "").trim();
                  if (!isGreetingText(txt)) continue;
                  greetEl = el;
                  break;
                }
              }

              // 结构化兜底：若未来 Antigravity 新增未知欢迎语，在空白主页（存在输入框且无消息）下按“居中徽标 + 紧邻下方居中文案”配对识别
              if (!greetEl && !hasConvMessages) {
                const inputBox = scopeRoot.querySelector('[data-testid="agent-input-box"]');
                if (inputBox) {
                  const inputRect = inputBox.getBoundingClientRect();
                  const inputCenterX = inputRect.left + inputRect.width / 2;
                  const marks = scopeRoot.querySelectorAll("svg, img");
                  for (let i = 0; i < marks.length; i += 1) {
                    const m = marks[i];
                    if (m.closest('button, [role="button"], a, [data-testid="agent-input-box"], [role="navigation"], [data-testid="conversation-list-sidebar"]')) continue;
                    const mr = m.getBoundingClientRect();
                    if (mr.width < 24 || mr.width > 180 || mr.height < 24 || mr.height > 180) continue;
                    if (mr.bottom > inputRect.top - 10) continue;
                    const mCenterX = mr.left + mr.width / 2;
                    if (Math.abs(mCenterX - inputCenterX) > 100) continue;

                    const textCandidates = scopeRoot.querySelectorAll("h1, h2, h3, p, div, span");
                    let bestEl = null;
                    let bestDy = 1e9;
                    for (let j = 0; j < textCandidates.length; j += 1) {
                      const el = textCandidates[j];
                      if (el.children.length > 6) continue;
                      if (!isValidGreetCandidate(el)) continue;
                      const r = el.getBoundingClientRect();
                      const dy = r.top - mr.bottom;
                      if (dy < -16 || dy > 80 || r.bottom > inputRect.top + 8) continue;
                      const elCenterX = r.left + r.width / 2;
                      if (Math.abs(elCenterX - mCenterX) > 100) continue;
                      if (dy < bestDy) {
                        bestDy = dy;
                        bestEl = el;
                      }
                    }
                    if (bestEl) {
                      greetEl = bestEl;
                      break;
                    }
                  }
                }
              }

              if (!greetEl) {
                clearHomeLogoMarks(null, null);
                return;
              }
              if (greetEl.getAttribute("data-shittim-home-greeting") !== "1") {
                greetEl.setAttribute("data-shittim-home-greeting", "1");
              }

              const greetRect = greetEl.getBoundingClientRect();
              const greetCenterX = greetRect.left + greetRect.width / 2;
              const isLogoNearGreeting = (m) => {
                if (!m || !m.isConnected || !scopeRoot.contains(m)) return false;
                if (m.closest("button, [role='button'], [data-testid='agent-input-box']")) return false;
                const mr = m.getBoundingClientRect();
                if (mr.width < 24 || mr.width > 180 || mr.height < 24 || mr.height > 180) return false;
                if (mr.bottom > greetRect.top + 24 || greetRect.top - mr.bottom > 140) return false;
                const mCenterX = mr.left + mr.width / 2;
                return Math.abs(mCenterX - greetCenterX) <= 110;
              };

              // 校验已绑定徽标是否仍有效且与当前欢迎语配对，否则回溯 1~4 层容器重新定位原版徽标
              let foundLogo = document.querySelector('[data-shittim-home-logo="1"]');
              if (!isLogoNearGreeting(foundLogo)) {
                foundLogo = null;
                let container = greetEl.parentElement;
                for (let depth = 0; container && depth < 4 && container !== document.body; depth += 1, container = container.parentElement) {
                  const marks = container.querySelectorAll("svg, img");
                  for (let j = 0; j < marks.length; j += 1) {
                    if (isLogoNearGreeting(marks[j])) {
                      foundLogo = marks[j];
                      break;
                    }
                  }
                  if (foundLogo) break;
                }
              }

              if (foundLogo) {
                const lp = foundLogo.parentElement;
                if (lp && lp !== document.body) {
                  clearHomeLogoMarks(foundLogo, lp);
                  if (foundLogo.getAttribute("data-shittim-home-logo") !== "1") {
                    foundLogo.setAttribute("data-shittim-home-logo", "1");
                  }
                  if (lp.getAttribute("data-shittim-home-logo-wrap") !== "1") {
                    lp.setAttribute("data-shittim-home-logo-wrap", "1");
                  }
                  if (lp !== greetEl && !lp.contains(greetEl) && lp.children.length === 1) {
                    lp.style.removeProperty("--shittim-logo-cx");
                    lp.style.removeProperty("--shittim-logo-cy");
                  } else {
                    const mr = foundLogo.getBoundingClientRect();
                    const lr = lp.getBoundingClientRect();
                    const cx = Math.round(mr.left + mr.width / 2 - lr.left) + "px";
                    const cy = Math.round(mr.top + mr.height / 2 - lr.top) + "px";
                    if (lp.style.getPropertyValue("--shittim-logo-cx") !== cx) {
                      lp.style.setProperty("--shittim-logo-cx", cx);
                    }
                    if (lp.style.getPropertyValue("--shittim-logo-cy") !== cy) {
                      lp.style.setProperty("--shittim-logo-cy", cy);
                    }
                  }
                }
              } else {
                clearHomeLogoMarks(null, null);
              }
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

              if (window.__shittimLastConvKey !== convKey) {
                window.__shittimLastConvKey = convKey;
                setTimeout(scheduleAvatarOnly, 160);
                setTimeout(scheduleAvatarOnly, 360);
              }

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

              const resolveTurnContentMetrics = (turnEl) => {
                const turnRect = turnEl.getBoundingClientRect();
                const contentEl = turnEl.querySelector(
                  '[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-markdown-root], .leading-relaxed, [role="article"]'
                );
                if (contentEl) {
                  const cRect = contentEl.getBoundingClientRect();
                  if (cRect.width >= 160 && cRect.left - turnRect.left > 20) {
                    return {
                      effectiveLeft: cRect.left,
                      insetPx: Math.round(cRect.left - turnRect.left),
                      widthPx: Math.round(cRect.width)
                    };
                  }
                }
                return { effectiveLeft: turnRect.left, insetPx: 0, widthPx: 0 };
              };

              const rawTurns = collectAssistantTurnNodes(conv);
              const candidateTurns = rawTurns.filter((node) => {
                if (node.matches('[data-testid="autoscroll-viewport"]')) return false;
                for (const other of rawTurns) {
                  if (other !== node && other.contains(node)) return false;
                }
                const cs = getComputedStyle(node);
                if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed" || cs.position === "sticky") return false;
                const r = node.getBoundingClientRect();
                return r.width >= 160 && r.height >= 24;
              });

              const WORK_BLOCK_SELECTOR =
                '[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"]';
              const isWorkBlockNode = (el) =>
                Boolean(el && (el.matches(WORK_BLOCK_SELECTOR) || el.querySelector(WORK_BLOCK_SELECTOR)));
              const userNodes = Array.from(
                conv.querySelectorAll('[role="article"][aria-label="User message"], [data-testid="user-input-step"]')
              );
              const timeline = [];
              userNodes.forEach((el) => timeline.push({ type: "user", el }));
              candidateTurns.forEach((el) => timeline.push({ type: "assistant", el }));
              timeline.sort((a, b) => {
                if (a.el === b.el) return a.type === "user" ? -1 : 1;
                const pos = a.el.compareDocumentPosition(b.el);
                if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
                if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
                return 0;
              });
              const turns = [];
              let hasHeaderSinceLastUser = false;
              for (const item of timeline) {
                if (item.type === "user") {
                  hasHeaderSinceLastUser = false;
                  continue;
                }
                if (isWorkBlockNode(item.el)) {
                  turns.push(item.el);
                  hasHeaderSinceLastUser = true;
                } else if (!hasHeaderSinceLastUser) {
                  turns.push(item.el);
                  hasHeaderSinceLastUser = true;
                }
              }

              if (turns.length > 0) {
                const vhNow = window.innerHeight || 1;
                const sampleTurn =
                  turns.find((t) => {
                    const tr = t.getBoundingClientRect();
                    return tr.bottom > 0 && tr.top < vhNow;
                  }) || turns[0];
                const sampleMetrics = resolveTurnContentMetrics(sampleTurn);
                const viewportEl = conv.querySelector('[data-testid="autoscroll-viewport"]') || conv;
                let clipLeft = Math.max(conv.getBoundingClientRect().left, viewportEl.getBoundingClientRect().left);
                let anc = sampleTurn.parentElement;
                for (let d = 0; anc && d < 8 && anc !== conv; d += 1, anc = anc.parentElement) {
                  const ox = getComputedStyle(anc).overflowX;
                  if (ox === "hidden" || ox === "clip") {
                    clipLeft = Math.max(clipLeft, anc.getBoundingClientRect().left);
                  }
                }
                const leftSpace = sampleMetrics.effectiveLeft - clipLeft;
                conv.classList.toggle("shittim-compact-mode", leftSpace < 66);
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

                const turnMetrics = resolveTurnContentMetrics(turnEl);
                if (turnMetrics.insetPx > 20) {
                  const nextInset = turnMetrics.insetPx + "px";
                  const nextWidth = turnMetrics.widthPx + "px";
                  if (headerEl.style.getPropertyValue("--shittim-header-inset") !== nextInset) {
                    headerEl.style.setProperty("--shittim-header-inset", nextInset);
                  }
                  if (headerEl.style.getPropertyValue("--shittim-header-width") !== nextWidth) {
                    headerEl.style.setProperty("--shittim-header-width", nextWidth);
                  }
                } else {
                  headerEl.style.removeProperty("--shittim-header-inset");
                  headerEl.style.removeProperty("--shittim-header-width");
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
                const now = Date.now();
                const waitMs = Math.max(420, 1500 - (now - lastRescanAt));
                rescanTimer = setTimeout(() => {
                  rescanTimer = null;
                  lastRescanAt = Date.now();
                  scheduleApply(true);
                }, waitMs);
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

              // 侧边栏悬停操作胶囊（归档 / 固定 / 更多）与浮层安全兜底状态
              let hoverRaf = 0;
              let hoverFollowTimer = null;
              let lastSidebarY = null;
              let lastPointerInSidebar = false;
              let lastSidebarActionSeedBtn = null;
              let popupSanitizeRaf = 0;
              let stalePopupTimer = null;

              const cancelSidebarActionTimers = () => {
                if (hoverRaf) {
                  cancelAnimationFrame(hoverRaf);
                  hoverRaf = 0;
                }
                if (hoverFollowTimer) {
                  clearTimeout(hoverFollowTimer);
                  hoverFollowTimer = null;
                }
              };

              const clearSidebarActionTags = (keepCapsule, keepClearSet, keepBtnSet, keepNextSet) => {
                document.querySelectorAll("[data-shittim-sidebar-actions='1']").forEach((el) => {
                  if (el !== keepCapsule) {
                    el.removeAttribute("data-shittim-sidebar-actions");
                    el.removeAttribute("data-shittim-sidebar-actions-fit");
                    el.removeAttribute("data-shittim-sidebar-actions-rel");
                    el.style.removeProperty("--shittim-cap-left");
                    el.style.removeProperty("--shittim-cap-top");
                    el.style.removeProperty("--shittim-cap-w");
                    el.style.removeProperty("--shittim-cap-h");
                  }
                });
                document.querySelectorAll("[data-shittim-sidebar-action-btn='1']").forEach((el) => {
                  if (!keepBtnSet || !keepBtnSet.has(el)) {
                    el.removeAttribute("data-shittim-sidebar-action-btn");
                  }
                });
                document.querySelectorAll("[data-shittim-sidebar-action-next='1']").forEach((el) => {
                  if (!keepNextSet || !keepNextSet.has(el)) {
                    el.removeAttribute("data-shittim-sidebar-action-next");
                  }
                });
                document.querySelectorAll("[data-shittim-sidebar-bg-clear='1']").forEach((el) => {
                  if (!keepClearSet || !keepClearSet.has(el)) {
                    el.removeAttribute("data-shittim-sidebar-bg-clear");
                  }
                });
              };

              const clearStalePopupMarks = () => {
                document.querySelectorAll("[data-shittim-popup-stale='1']").forEach((el) => {
                  el.removeAttribute("data-shittim-popup-stale");
                });
              };

              const isElementVisiblyShown = (el) => {
                if (!el || el.nodeType !== 1 || !el.isConnected) return false;
                const cs = getComputedStyle(el);
                return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.02;
              };

              const sanitizeFloatingPopups = () => {
                const nodes = document.querySelectorAll('[data-radix-popper-content-wrapper] > *, [role="menu"], [role="listbox"], [data-side]');
                for (let i = 0; i < nodes.length; i += 1) {
                  const node = nodes[i];
                  if (node.tagName === "SPAN" && node.getAttribute("role") === "tooltip") continue;
                  const ds = node.getAttribute("data-state");
                  if (ds === "closed" || node.hasAttribute("data-closed") || node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") {
                    if (node.hasAttribute("data-shittim-popup-empty")) {
                      node.removeAttribute("data-shittim-popup-empty");
                    }
                    clearCrayonHostDecor(node);
                    continue;
                  }
                  const srNodes = node.querySelectorAll('span[role="tooltip"]');
                  let srText = "";
                  for (let j = 0; j < srNodes.length; j += 1) {
                    srText += srNodes[j].textContent || "";
                  }
                  const totalTxt = (node.innerText || node.textContent || "").replace(/\\s+/g, " ").trim();
                  const srClean = srText.replace(/\\s+/g, " ").trim();
                  let hasMeaningfulText = totalTxt.length > 0 && totalTxt !== srClean;
                  if (hasMeaningfulText && srClean && totalTxt.includes(srClean)) {
                    hasMeaningfulText = totalTxt.replace(srClean, "").trim().length > 0;
                  }
                  const hasVisibleControls = Boolean(
                    node.querySelector('button, [role="menuitem"], [role="option"], input, textarea, a, img, svg')
                  );
                  const rect = node.getBoundingClientRect();
                  const isEmptyShell = (!hasMeaningfulText && !hasVisibleControls) || (rect.height < 8 && !hasMeaningfulText);
                  if (isEmptyShell) {
                    if (node.getAttribute("data-shittim-popup-empty") !== "1") {
                      node.setAttribute("data-shittim-popup-empty", "1");
                    }
                    clearCrayonHostDecor(node);
                  } else if (node.hasAttribute("data-shittim-popup-empty")) {
                    node.removeAttribute("data-shittim-popup-empty");
                  }
                }
              };

              const scheduleSanitizeFloatingPopups = () => {
                if (popupSanitizeRaf) return;
                popupSanitizeRaf = requestAnimationFrame(() => {
                  popupSanitizeRaf = 0;
                  sanitizeFloatingPopups();
                  if (typeof window.__shittimSyncSidebarActions === "function") {
                    window.__shittimSyncSidebarActions();
                  }
                  if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                    window.__shittimSyncMenuCrayonDoodles();
                  }
                });
              };

              if (document.body && typeof MutationObserver === "function") {
                const portalObs = new MutationObserver(() => {
                  scheduleSanitizeFloatingPopups();
                  if (typeof window.__shittimSyncSettingsCapsules === "function") {
                    requestAnimationFrame(() => window.__shittimSyncSettingsCapsules());
                  }
                });
                portalObs.observe(document.body, { childList: true });
              }

              const dispatchNativeLeave = (el) => {
                if (!el || !el.isConnected) return;
                try {
                  el.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
                  el.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
                } catch (_) {
                  // Ignore environments without PointerEvent constructor
                }
                el.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
                el.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
              };

              const scheduleStalePopupCleanup = (reason, clickedEl) => {
                if (stalePopupTimer) {
                  clearTimeout(stalePopupTimer);
                }
                stalePopupTimer = setTimeout(() => {
                  stalePopupTimer = null;
                  sanitizeFloatingPopups();

                  const wrappers = document.querySelectorAll("[data-radix-popper-content-wrapper]");
                  if (wrappers.length === 0) return;

                  const shouldHidePreview = !lastPointerInSidebar || reason === "sidebar-scroll" || reason === "window-blur";
                  if (shouldHidePreview) {
                    const previewWrappers = [];
                    wrappers.forEach((wrapper) => {
                      if (!isElementVisiblyShown(wrapper)) return;
                      if (wrapper.matches(":hover") || wrapper.querySelector(":hover")) return;
                      if (wrapper.querySelector('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], button, input, textarea, [role="menuitem"]')) {
                        return;
                      }
                      previewWrappers.push(wrapper);
                    });
                    if (previewWrappers.length > 0) {
                      const sb = document.querySelector('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"][aria-label="Sidebar"]');
                      if (sb) {
                        sb.querySelectorAll('[data-state="delayed-open"], [data-state="instant-open"]').forEach(dispatchNativeLeave);
                      }
                      setTimeout(() => {
                        previewWrappers.forEach((wrapper) => {
                          if (!wrapper.isConnected || !isElementVisiblyShown(wrapper)) return;
                          if (wrapper.matches(":hover") || wrapper.querySelector(":hover")) return;
                          if (reason !== "sidebar-scroll" && reason !== "window-blur" && lastPointerInSidebar) return;
                          if (wrapper.getAttribute("data-shittim-popup-stale") !== "1") {
                            wrapper.setAttribute("data-shittim-popup-stale", "1");
                          }
                        });
                      }, 80);
                    }
                  }

                  if (reason === "conv-click" || reason === "window-blur") {
                    document.querySelectorAll('[data-radix-popper-content-wrapper] [role="menu"]:not([data-state="closed"])').forEach((menu) => {
                      if (!isElementVisiblyShown(menu)) return;
                      if (menu.matches(":hover") || menu.contains(document.activeElement)) return;
                      if (clickedEl && (menu === clickedEl || menu.contains(clickedEl))) return;
                      menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
                    });
                  }
                }, 140);
              };

              // 仅在点击切换面板/会话或窗口缩放时低频补扫，待机与打字流式输出期间 0 消耗
              window.addEventListener("scroll", (ev) => {
                scheduleAvatarOnly();
                const t = ev.target && ev.target.nodeType === 1 ? ev.target : null;
                if (t && t.closest('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"][aria-label="Sidebar"]')) {
                  cancelSidebarActionTimers();
                  clearSidebarActionTags();
                  scheduleStalePopupCleanup("sidebar-scroll", null);
                }
              }, { capture: true, passive: true });
              window.addEventListener("click", (ev) => {
                const t = ev.target && ev.target.nodeType === 1 ? ev.target : null;
                if (t && t.closest('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"][aria-label="Sidebar"]')) {
                  const clickedBtn = t.closest("button, [role='button']");
                  if (clickedBtn && !clickedBtn.closest('[data-shittim-section-header="1"], [data-shittim-project-folder="1"]')) {
                    const br = clickedBtn.getBoundingClientRect();
                    if (br.width >= 14 && br.width <= 44 && br.height >= 14 && br.height <= 44) {
                      lastSidebarActionSeedBtn = clickedBtn;
                      lastSidebarY = (br.top + br.bottom) / 2;
                    }
                  }
                  requestAnimationFrame(() => {
                    syncSidebarFolders(resolveFolderThemeActive());
                    syncVisibleSidebarActionCapsule(lastSidebarY);
                  });
                  setTimeout(() => {
                    syncSidebarFolders(resolveFolderThemeActive());
                    syncVisibleSidebarActionCapsule(lastSidebarY);
                  }, 90);
                  setTimeout(scheduleAvatarOnly, 120);
                  setTimeout(scheduleAvatarOnly, 340);
                } else if (t && t.closest('[role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')) {
                  setTimeout(() => syncVisibleSidebarActionCapsule(lastSidebarY), 90);
                } else if (t) {
                  cancelSidebarActionTimers();
                  clearSidebarActionTags();
                  setTimeout(() => syncVisibleSidebarActionCapsule(lastSidebarY), 90);
                  scheduleStalePopupCleanup("conv-click", t);
                }
                requestAnimationFrame(() => {
                  if (typeof window.__shittimSyncTopbarControls === "function") {
                    window.__shittimSyncTopbarControls();
                  }
                  if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                    window.__shittimSyncMenuCrayonDoodles();
                  }
                  if (typeof window.__shittimSyncSettingsCapsules === "function") {
                    window.__shittimSyncSettingsCapsules();
                  }
                });
                setTimeout(() => {
                  if (typeof window.__shittimSyncTopbarControls === "function") {
                    window.__shittimSyncTopbarControls();
                  }
                  if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                    window.__shittimSyncMenuCrayonDoodles();
                  }
                  if (typeof window.__shittimSyncSettingsCapsules === "function") {
                    window.__shittimSyncSettingsCapsules();
                  }
                }, 80);
                scheduleDebouncedRescan();
              }, true);
              window.addEventListener("keydown", (ev) => {
                if (!ev) return;
                if (ev.key === "Escape" || ev.key === "Enter" || ev.ctrlKey || ev.metaKey || ev.altKey) {
                  setTimeout(() => {
                    if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                      window.__shittimSyncMenuCrayonDoodles();
                    }
                  }, 60);
                }
              }, true);
              window.addEventListener("blur", () => {
                lastPointerInSidebar = false;
                lastSidebarActionSeedBtn = null;
                cancelSidebarActionTimers();
                clearSidebarActionTags();
                scheduleStalePopupCleanup("window-blur", null);
              });
              window.addEventListener("resize", scheduleDebouncedRescan, { passive: true });
              setTimeout(() => syncSidebarFolders(resolveFolderThemeActive()), 650);

              // 启动期轻量挂载监听：React 冷启动异步挂载顶栏、侧栏文件夹与主页徽标/欢迎语期间自动补扫，就绪后即刻断开（待机零开销）
              (() => {
                const startAt = Date.now();
                const MAX_HYDRATE_MS = 20000;
                let hydrateTimer = null;
                let maxExpireTimer = null;
                let mountObs = null;
                window.__shittimStartupHydrating = true;

                const isChromeAndFoldersReady = () => {
                  if (!resolveFolderThemeActive()) return true;
                  const hasTopbar = Boolean(document.querySelector('[data-shittim-topbar="1"]'));
                  const sidebarEl = document.querySelector('[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"][aria-label="Sidebar"]');
                  const hasSidebar = Boolean(document.querySelector('[data-shittim-sidebar="1"]'));
                  const hasFolders = Boolean(
                    sidebarEl &&
                    sidebarEl.dataset.shittimFolderObserved === "1" &&
                    sidebarEl.querySelector('[data-shittim-project-folder="1"], [data-shittim-section-header="1"]')
                  );
                  const hasTopbarControls = Boolean(
                    !document.querySelector('[aria-label*="Side Panel" i], [title*="Side Panel" i], [aria-label*="侧边面板"]') ||
                    document.querySelector('[data-shittim-topbar-controls="1"]')
                  );
                  const activeConv = pickActiveConversationView();
                  const hasConvMessages = Boolean(
                    activeConv &&
                    activeConv.querySelector('[role="article"], [data-testid="user-input-step"], [data-testid="worked-for-collapsible"], [data-markdown-root]')
                  );
                  const hasHomeHeroReady = Boolean(
                    (document.querySelector('[data-shittim-home-greeting="1"]') && document.querySelector('[data-shittim-home-logo="1"]')) ||
                    hasConvMessages
                  );
                  return hasTopbar && hasTopbarControls && hasSidebar && hasFolders && hasHomeHeroReady;
                };

                const stopHydrationWatch = () => {
                  window.__shittimStartupHydrating = false;
                  if (hydrateTimer) {
                    clearTimeout(hydrateTimer);
                    hydrateTimer = null;
                  }
                  if (maxExpireTimer) {
                    clearTimeout(maxExpireTimer);
                    maxExpireTimer = null;
                  }
                  if (mountObs) {
                    mountObs.disconnect();
                    mountObs = null;
                  }
                };

                window.__shittimCheckStartupHydration = () => {
                  if (!window.__shittimStartupHydrating) return;
                  if (isChromeAndFoldersReady() || Date.now() - startAt >= MAX_HYDRATE_MS) {
                    stopHydrationWatch();
                  }
                };

                const runHydrationCheck = () => {
                  hydrateTimer = null;
                  if (!window.__shittimStartupHydrating) return;
                  applyShittimHomeHero(window.__shittimBgConfig);
                  if (isChromeAndFoldersReady() || Date.now() - startAt >= MAX_HYDRATE_MS) {
                    stopHydrationWatch();
                    return;
                  }
                  const hasTopbar = Boolean(document.querySelector('[data-shittim-topbar="1"]'));
                  const hasTopbarControls = Boolean(
                    !document.querySelector('[aria-label*="Side Panel" i], [title*="Side Panel" i], [aria-label*="侧边面板"]') ||
                    document.querySelector('[data-shittim-topbar-controls="1"]')
                  );
                  const hasSidebar = Boolean(document.querySelector('[data-shittim-sidebar="1"]'));
                  if (!hasTopbar || !hasTopbarControls || !hasSidebar) {
                    scheduleApply(true);
                  } else {
                    syncSidebarFolders(resolveFolderThemeActive());
                    window.__shittimCheckStartupHydration();
                  }
                };

                const scheduleHydrationCheck = (mutations) => {
                  if (!window.__shittimStartupHydrating) return;
                  if (Array.isArray(mutations)) {
                    let hasAppDom = false;
                    for (let i = 0; i < mutations.length; i += 1) {
                      if (mutations[i].type === "characterData") {
                        hasAppDom = true;
                        break;
                      }
                      const added = mutations[i].addedNodes;
                      for (let j = 0; j < added.length; j += 1) {
                        const n = added[j];
                        if (!n) continue;
                        if (n.nodeType === 3) {
                          if ((n.nodeValue || "").trim()) {
                            hasAppDom = true;
                            break;
                          }
                          continue;
                        }
                        if (n.nodeType !== 1) continue;
                        if (
                          n.id === "shittim-arona-bg-layer" ||
                          (n.classList && (n.classList.contains("shittim-gemini-header") || n.classList.contains("shittim-composer-doodles") || n.classList.contains("shittim-menu-crayon-layer") || n.classList.contains("shittim-panel-crayon-peek")))
                        ) {
                          continue;
                        }
                        hasAppDom = true;
                        break;
                      }
                      if (hasAppDom) break;
                    }
                    if (!hasAppDom) return;
                  }
                  if (hydrateTimer) return;
                  hydrateTimer = setTimeout(runHydrationCheck, 100);
                };

                if (!isChromeAndFoldersReady()) {
                  const targetRoot = document.getElementById("root") || document.body || document.documentElement;
                  if (targetRoot && typeof MutationObserver === "function") {
                    mountObs = new MutationObserver(scheduleHydrationCheck);
                    mountObs.observe(targetRoot, { childList: true, subtree: true, characterData: true });
                  }
                  maxExpireTimer = setTimeout(stopHydrationWatch, MAX_HYDRATE_MS);
                  setTimeout(runHydrationCheck, 150);
                } else {
                  stopHydrationWatch();
                }
              })();

              // 主页内容区轻量监听：启动异步重绘或切回主页（含空白 conversation-view 及文本更新）时立即重绑夏莱徽标与欢迎语；
              // 已有真实消息的对话流、侧栏与浮层直接 O(1) 跳过，确保流式输出与面板动画零卡顿。
              (() => {
                const heroRoot = document.getElementById("root") || document.body;
                if (!heroRoot || typeof MutationObserver !== "function") return;
                let heroRaf = 0;
                const ignoredZoneSel = '[data-shittim-sidebar="1"], [data-testid="conversation-list-sidebar"], div[role="navigation"][aria-label="Sidebar"], [data-side-panel-body], .animate-overview-panel, [role="menu"], [role="listbox"], [role="dialog"], [role="tooltip"], [data-radix-popper-content-wrapper], [id^="shittim-"], .shittim-composer-doodles, .shittim-menu-crayon-layer, .shittim-panel-crayon-peek, .shittim-gemini-header';
                const chromeMountSel = '[data-main-content-header], [data-testid="pane-titlebar-toolbar"], .animate-overview-panel, [data-side-panel-body], [aria-label*="Side Panel" i], [title*="Side Panel" i], [aria-label*="侧边面板"], [aria-label*="Maximize" i], [title*="Maximize" i]';
                let chromeRaf = 0;
                const scheduleChromeSync = () => {
                  if (chromeRaf) return;
                  chromeRaf = requestAnimationFrame(() => {
                    chromeRaf = 0;
                    if (typeof window.__shittimSyncTopbarControls === "function") {
                      window.__shittimSyncTopbarControls();
                    }
                    if (typeof window.__shittimSyncMenuCrayonDoodles === "function") {
                      window.__shittimSyncMenuCrayonDoodles();
                    }
                  });
                };
                const homeObs = new MutationObserver((mutations) => {
                  let needSync = false;
                  let needChromeSync = false;
                  for (let i = 0; i < mutations.length; i += 1) {
                    const m = mutations[i];
                    const tEl = m.target && m.target.nodeType === 1 ? m.target : (m.target && m.target.parentElement ? m.target.parentElement : null);
                    if (!needChromeSync && m.addedNodes && m.addedNodes.length > 0 && (!tEl || !tEl.closest('[data-markdown-root], .leading-relaxed, pre, code, [role="article"], [id^="shittim-"]'))) {
                      for (let k = 0; k < m.addedNodes.length; k += 1) {
                        const an = m.addedNodes[k];
                        if (!an || an.nodeType !== 1) continue;
                        if (an.id && an.id.startsWith("shittim-")) continue;
                        if ((an.matches && an.matches(chromeMountSel)) || (an.querySelector && an.querySelector(chromeMountSel))) {
                          needChromeSync = true;
                          break;
                        }
                      }
                    }
                    if (tEl && tEl.closest(ignoredZoneSel)) continue;
                    const convAncestor = tEl ? tEl.closest('[data-testid="conversation-view"]') : null;
                    if (convAncestor && convAncestor.querySelector('[role="article"], [data-testid="user-input-step"], [data-markdown-root]')) {
                      continue;
                    }
                    if (m.type === "characterData") {
                      if ((m.target.nodeValue || "").trim()) {
                        needSync = true;
                        break;
                      }
                      continue;
                    }
                    const added = m.addedNodes;
                    for (let j = 0; j < added.length; j += 1) {
                      const n = added[j];
                      if (!n) continue;
                      if (n.nodeType === 3) {
                        if ((n.nodeValue || "").trim()) {
                          needSync = true;
                          break;
                        }
                        continue;
                      }
                      if (n.nodeType !== 1) continue;
                      if (n.id && n.id.startsWith("shittim-")) continue;
                      if (n.classList && (n.classList.contains("shittim-composer-doodles") || n.classList.contains("shittim-menu-crayon-layer") || n.classList.contains("shittim-panel-crayon-peek") || n.classList.contains("shittim-gemini-header"))) continue;
                      needSync = true;
                      break;
                    }
                    if (!needSync && m.removedNodes && m.removedNodes.length > 0 && (!document.querySelector('[data-shittim-home-greeting="1"]') || !document.querySelector('[data-shittim-home-logo="1"]'))) {
                      needSync = true;
                    }
                    if (needSync) break;
                  }
                  if (needChromeSync) {
                    scheduleChromeSync();
                  }
                  if (!needSync || heroRaf) return;
                  heroRaf = requestAnimationFrame(() => {
                    heroRaf = 0;
                    applyShittimHomeHero(window.__shittimBgConfig);
                  });
                });
                homeObs.observe(heroRoot, { childList: true, subtree: true, characterData: true });
              })();

              const getVisibleSidebarOpenMenu = () => {
                const openMenu = document.querySelector('[role="menu"]:not([data-state="closed"]):not([hidden])');
                return openMenu && isElementVisiblyShown(openMenu) ? openMenu : null;
              };

              const syncVisibleSidebarActionCapsule = (pointerY) => {
                const openMenu = getVisibleSidebarOpenMenu();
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
                  if (btn.closest('[role="menu"], [role="listbox"], [role="dialog"], [data-shittim-section-header="1"], [data-shittim-project-folder="1"]')) return;
                  const isOpenTrigger = btn.matches('[data-state="open"], [aria-expanded="true"]');
                  const cs = getComputedStyle(btn);
                  if (cs.display === "none" || cs.visibility === "hidden") return;
                  if (!isOpenTrigger && parseFloat(cs.opacity) <= 0.15) return;
                  const r = btn.getBoundingClientRect();
                  if (r.width < 14 || r.width > 44 || r.height < 14 || r.height > 44) return;
                  if (r.top < sRect.top + 48 || r.bottom > sRect.bottom + 4) return;
                  if (!btn.querySelector("svg") && !btn.getAttribute("aria-label") && !btn.getAttribute("title")) return;
                  visibleBtns.push({ btn, r, isOpenTrigger });
                });

                const openTriggerItem = openMenu
                  ? (visibleBtns.find((item) => item.isOpenTrigger) ||
                     (lastSidebarActionSeedBtn && lastSidebarActionSeedBtn.isConnected
                       ? visibleBtns.find((item) => item.btn === lastSidebarActionSeedBtn)
                       : null))
                  : null;

                if (!lastPointerInSidebar && !openTriggerItem) {
                  if (openMenu && document.querySelector('[data-shittim-sidebar-actions="1"], [data-shittim-sidebar-action-btn="1"]')) {
                    return;
                  }
                  clearSidebarActionTags();
                  return;
                }

                if (visibleBtns.length === 0) {
                  clearSidebarActionTags();
                  return;
                }

                let seed = openTriggerItem || null;
                if (!seed && typeof pointerY === "number") {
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

                const minBtns = openTriggerItem ? 1 : 2;
                if (group.length < minBtns || group.length > 5) {
                  clearSidebarActionTags();
                  return;
                }

                const groupLeft = group[0].r.left;
                const groupRight = group[group.length - 1].r.right;
                const groupTop = Math.min.apply(null, group.map((g) => g.r.top));
                const groupBottom = Math.max.apply(null, group.map((g) => g.r.bottom));
                const groupWidth = groupRight - groupLeft;
                if (groupWidth > 155) {
                  clearSidebarActionTags();
                  return;
                }

                let capsule = null;
                if (group.length === 1) {
                  const p1 = group[0].btn.parentElement;
                  if (p1 && p1 !== sidebar && p1 !== document.body && !p1.matches('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, [role="button"], li, a')) {
                    capsule = p1;
                  }
                } else {
                  const ancs = [];
                  for (let p = group[0].btn.parentElement; p && p !== sidebar && p !== document.body; p = p.parentElement) {
                    ancs.push(p);
                  }
                  for (const anc of ancs) {
                    if (group.every((g) => anc.contains(g.btn))) {
                      capsule = anc;
                      break;
                    }
                  }
                }

                const isRowRootNode = (el) =>
                  !el || el.matches('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, [role="button"], li, a');

                const capRect = capsule ? capsule.getBoundingClientRect() : null;
                const isValidCapsule = Boolean(
                  capsule &&
                  capRect &&
                  !isRowRootNode(capsule) &&
                  capRect.height <= 56 &&
                  capRect.width <= 260
                );
                const isTightCapsule = Boolean(
                  isValidCapsule &&
                  group.length >= 2 &&
                  capRect.width <= groupWidth + 14 &&
                  capRect.height <= 38 &&
                  capRect.left >= groupLeft - 8 &&
                  capRect.right <= groupRight + 8
                );
                const isFitCapsule = Boolean(isValidCapsule && !isTightCapsule);

                const toClearSet = new Set();
                const refLeft = isTightCapsule ? capRect.left : groupLeft;
                const refRight = isTightCapsule ? capRect.right : groupRight;
                const refTop = isTightCapsule ? capRect.top : groupTop;
                const refBottom = isTightCapsule ? capRect.bottom : groupBottom;
                const overlapsActions = (r) =>
                  !(r.right < refLeft - 12 || r.left > refRight + 8 || r.bottom < refTop - 6 || r.top > refBottom + 6);

                if (capsule && !isRowRootNode(capsule)) {
                  if (!isValidCapsule) {
                    toClearSet.add(capsule);
                  }
                  capsule.querySelectorAll("div, span").forEach((ch) => {
                    if (ch.closest("button, [role='button']") || ch.querySelector("button, [role='button']")) return;
                    const cs = getComputedStyle(ch);
                    if (parseRgba(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage !== "none")) {
                      toClearSet.add(ch);
                    }
                  });
                }

                let wp = (capsule && !isRowRootNode(capsule)) ? capsule.parentElement : group[0].btn.parentElement;
                for (let d = 0; wp && d < 5 && wp !== sidebar && wp !== document.body; d += 1, wp = wp.parentElement) {
                  const wpRect = wp.getBoundingClientRect();
                  const isRowRoot =
                    wp.matches('[data-testid="conversation-row-sidebar"], .agy-sidebar-row, [data-selected="true"], [aria-selected="true"]') ||
                    wpRect.width > sRect.width * 0.85;

                  Array.from(wp.children).forEach((sib) => {
                    if (capsule && (sib === capsule || sib.contains(capsule) || capsule.contains(sib))) return;
                    if (group.some((g) => sib === g.btn || sib.contains(g.btn))) return;
                    if (sib.matches('[data-selected="true"], [aria-selected="true"], [data-testid="conversation-row-sidebar"], .agy-sidebar-row, .agy-row-shortcut-badge, [data-testid="sidebar-row-shortcut-badge"]')) return;
                    const sibRect = sib.getBoundingClientRect();
                    if (sibRect.height <= 48 && overlapsActions(sibRect)) {
                      const sibCs = getComputedStyle(sib);
                      const isOverlay =
                        sibCs.pointerEvents === "none" ||
                        sibRect.width <= sRect.width * 0.9 ||
                        (sibCs.backgroundImage && sibCs.backgroundImage.includes("gradient"));
                      if (isOverlay && (parseRgba(sibCs.backgroundColor) || (sibCs.backgroundImage && sibCs.backgroundImage !== "none"))) {
                        toClearSet.add(sib);
                      }
                    }
                  });

                  if (isRowRoot) break;
                  if (wpRect.width <= sRect.width * 0.85 && wpRect.height <= 48) {
                    const wpCs = getComputedStyle(wp);
                    if (parseRgba(wpCs.backgroundColor) || (wpCs.backgroundImage && wpCs.backgroundImage !== "none")) {
                      toClearSet.add(wp);
                    }
                  }
                }

                const keepCapsule = (isTightCapsule || isFitCapsule) ? capsule : null;
                const keepBtnSet = keepCapsule ? null : new Set(group.map((g) => g.btn));
                const keepNextSet = keepCapsule && group.length >= 2 ? new Set(group.slice(1).map((g) => g.btn)) : null;
                clearSidebarActionTags(keepCapsule, toClearSet, keepBtnSet, keepNextSet);

                if (keepCapsule) {
                  if (keepCapsule.getAttribute("data-shittim-sidebar-actions") !== "1") {
                    keepCapsule.setAttribute("data-shittim-sidebar-actions", "1");
                  }
                  if (isFitCapsule) {
                    if (keepCapsule.getAttribute("data-shittim-sidebar-actions-fit") !== "1") {
                      keepCapsule.setAttribute("data-shittim-sidebar-actions-fit", "1");
                    }
                    if (getComputedStyle(keepCapsule).position === "static") {
                      if (keepCapsule.getAttribute("data-shittim-sidebar-actions-rel") !== "1") {
                        keepCapsule.setAttribute("data-shittim-sidebar-actions-rel", "1");
                      }
                    } else if (keepCapsule.hasAttribute("data-shittim-sidebar-actions-rel")) {
                      keepCapsule.removeAttribute("data-shittim-sidebar-actions-rel");
                    }
                    const cLeft = Math.round(groupLeft - capRect.left - 2) + "px";
                    const cTop = Math.round(groupTop - capRect.top - 1) + "px";
                    const cW = Math.round(groupWidth + 4) + "px";
                    const cH = Math.round((groupBottom - groupTop) + 2) + "px";
                    if (keepCapsule.style.getPropertyValue("--shittim-cap-left") !== cLeft) {
                      keepCapsule.style.setProperty("--shittim-cap-left", cLeft);
                    }
                    if (keepCapsule.style.getPropertyValue("--shittim-cap-top") !== cTop) {
                      keepCapsule.style.setProperty("--shittim-cap-top", cTop);
                    }
                    if (keepCapsule.style.getPropertyValue("--shittim-cap-w") !== cW) {
                      keepCapsule.style.setProperty("--shittim-cap-w", cW);
                    }
                    if (keepCapsule.style.getPropertyValue("--shittim-cap-h") !== cH) {
                      keepCapsule.style.setProperty("--shittim-cap-h", cH);
                    }
                  } else {
                    keepCapsule.removeAttribute("data-shittim-sidebar-actions-fit");
                    keepCapsule.removeAttribute("data-shittim-sidebar-actions-rel");
                    keepCapsule.style.removeProperty("--shittim-cap-left");
                    keepCapsule.style.removeProperty("--shittim-cap-top");
                    keepCapsule.style.removeProperty("--shittim-cap-w");
                    keepCapsule.style.removeProperty("--shittim-cap-h");
                  }
                }
                if (keepBtnSet) {
                  keepBtnSet.forEach((btn) => {
                    if (btn.getAttribute("data-shittim-sidebar-action-btn") !== "1") {
                      btn.setAttribute("data-shittim-sidebar-action-btn", "1");
                    }
                  });
                }
                if (keepNextSet) {
                  keepNextSet.forEach((btn) => {
                    if (btn.getAttribute("data-shittim-sidebar-action-next") !== "1") {
                      btn.setAttribute("data-shittim-sidebar-action-next", "1");
                    }
                  });
                }
                toClearSet.forEach((node) => {
                  if (node.getAttribute("data-shittim-sidebar-bg-clear") !== "1") {
                    node.setAttribute("data-shittim-sidebar-bg-clear", "1");
                  }
                });
              };
              window.__shittimSyncSidebarActions = () => syncVisibleSidebarActionCapsule(lastSidebarY);
              window.__shittimClearSidebarActions = () => clearSidebarActionTags();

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
                  lastPointerInSidebar = true;
                  clearStalePopupMarks();
                  scheduleSidebarActionSync(ev.clientY);
                } else {
                  const wasInSidebar = lastPointerInSidebar;
                  lastPointerInSidebar = false;
                  cancelSidebarActionTimers();
                  if (!getVisibleSidebarOpenMenu()) {
                    clearSidebarActionTags();
                  } else {
                    syncVisibleSidebarActionCapsule(lastSidebarY);
                  }
                  if (wasInSidebar) {
                    scheduleStalePopupCleanup("outside-move", targetEl);
                  }
                }
              }, { capture: true, passive: true });

              document.addEventListener("mouseleave", () => {
                lastPointerInSidebar = false;
                cancelSidebarActionTimers();
                if (!getVisibleSidebarOpenMenu()) {
                  clearSidebarActionTags();
                }
              });
            }

            applyLayer(true);
          })();
        `;

        void cursorFxRuntimePromise.then(() => {
            if (win.isDestroyed() || !targetWc || targetWc.isDestroyed()) {
                return;
            }
            return targetWc.executeJavaScript(script).catch(() => {
                if (needAssets) {
                    rendererAssetsSynced = false;
                }
            });
        });
    };

    const onConsoleMessage = (_ev, _level, message) => {
        if (typeof message !== "string" || !message.startsWith("__SHITTIM_AVATAR_QUERY__:")) {
            return;
        }
        try {
            const q = JSON.parse(message.slice("__SHITTIM_AVATAR_QUERY__:".length));
            const res = resolveConversationModel(q);
            if (!win.isDestroyed() && targetWc && !targetWc.isDestroyed()) {
                const call = `window.__shittimSetConvModel && window.__shittimSetConvModel(${JSON.stringify(q.key || "")}, ${JSON.stringify(res.modelName || "")}, ${Boolean(res.foundDb)});`;
                void targetWc.executeJavaScript(call).catch(() => {});
            }
        } catch (_) {
            // Ignore malformed query
        }
    };
    if (targetWc && !targetWc.isDestroyed()) {
        targetWc.on("console-message", onConsoleMessage);
    }

    const onDidFinishLoad = () => {
        rendererAssetsSynced = false;
        rendererCursorFxInjected = false;
        syncBackgroundToRenderer(loadConfig());
    };
    if (targetWc && !targetWc.isDestroyed()) {
        targetWc.on("did-finish-load", onDidFinishLoad);
        if (!targetWc.isLoading() && isRealAppUrl(targetWc.getURL())) {
            syncBackgroundToRenderer(loadConfig());
        }
    }

    return {
        applyConfig(nextCfg) {
            syncBackgroundToRenderer(nextCfg);
        },
        dispose() {
            try {
                if (!win.isDestroyed() && targetWc && !targetWc.isDestroyed()) {
                    targetWc.off("did-finish-load", onDidFinishLoad);
                    targetWc.off("console-message", onConsoleMessage);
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
 * 大体积静态装饰资源通过 did-finish-load 后的 executeJavaScript 注入，避免触碰 data URL 长度限制
 * @param {object} cfg
 * @param {boolean} initialIsNight
 * @param {boolean} [hostIsDark] 来自宿主主窗口的真实明/暗主题
 */
function buildSettingsPanelHtml(cfg, initialIsNight, hostIsDark, updateState, customAvatarStatus, quotaWidgetStatus) {
    const safeCfg = JSON.stringify(cfg);
    const safeCustomAvatar = JSON.stringify(
        customAvatarStatus && typeof customAvatarStatus === "object"
            ? customAvatarStatus
            : readCustomAvatarStatus()
    );
    const safeQuotaWidget = JSON.stringify(
        quotaWidgetStatus && typeof quotaWidgetStatus === "object"
            ? quotaWidgetStatus
            : readQuotaWidgetStatus()
    );
    const safeUpdateState = JSON.stringify(
        updateState && typeof updateState === "object"
            ? updateState
            : {
                version: runtimeContext.version || "1.8.1",
                loaderVersion: runtimeContext.loaderVersion || 1,
                autoUpdate: true,
                checkIntervalHours: 12,
                mirrorPrefix: "",
                lastCheckAt: 0,
                pendingUpdateVersion: null,
                pendingUpdateNotes: null,
                pendingLoaderUpgrade: false,
                isDevMode: Boolean(runtimeContext.isDevMode),
                canRelaunch: true,
            }
    );
    const safeHostIsDark = typeof hostIsDark === "boolean"
        ? hostIsDark
        : Boolean(
            electron_1.nativeTheme && typeof electron_1.nativeTheme.shouldUseDarkColors === "boolean"
                ? electron_1.nativeTheme.shouldUseDarkColors
                : initialIsNight
        );
    return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="${initialIsNight ? "night" : "day"}">
<head>
  <meta charset="UTF-8" />
  <title>SHITTIM_SETTINGS</title>
  <style>
    :root {
      --backdrop: rgba(192, 232, 255, 0.30);
      --panel-bg: rgba(250, 253, 255, 0.95);
      --panel-border: rgba(18, 138, 250, 0.42);
      --panel-shadow: 0 4px 0 rgba(18, 96, 176, 0.16), 0 22px 52px rgba(18, 72, 138, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.95);
      --row-bg: rgba(238, 247, 255, 0.82);
      --row-border: rgba(18, 138, 250, 0.22);
      --accent: #128AFA;
      --accent-strong: #0B6ED6;
      --accent-light: #4DC2FF;
      --accent-sub: #FF88BC;
      --accent-soft: rgba(18, 138, 250, 0.12);
      --text-primary: #132844;
      --text-secondary: #436185;
      --text-muted: #728CA8;
      --text-on-accent: #FFFFFF;
      --top-bar: linear-gradient(90deg, #128AFA 0%, #4DC2FF 72%, #FF88BC 100%);
      --header-scrim: linear-gradient(90deg, rgba(236, 248, 255, 0.80) 0%, rgba(255, 248, 252, 0.38) 56%, rgba(236, 248, 255, 0.76) 100%);
      --btn-shadow: 0 2px 0 #0B63C4;
    }
    :root[data-theme="night"] {
      color-scheme: dark;
      --backdrop: rgba(10, 6, 28, 0.54);
      --panel-bg: rgba(24, 18, 54, 0.95);
      --panel-border: rgba(194, 168, 255, 0.42);
      --panel-shadow: 0 4px 0 rgba(10, 6, 28, 0.70), 0 22px 54px rgba(4, 2, 16, 0.70), inset 0 1px 0 rgba(226, 210, 255, 0.18);
      --row-bg: rgba(34, 25, 74, 0.74);
      --row-border: rgba(194, 168, 255, 0.24);
      --accent: #C2A8FF;
      --accent-strong: #E1D4FF;
      --accent-light: #A98BFF;
      --accent-sub: #6EE7FF;
      --accent-soft: rgba(194, 168, 255, 0.16);
      --text-primary: #F3EEFF;
      --text-secondary: #C4B8E4;
      --text-muted: #8E82B4;
      --text-on-accent: #140D2E;
      --top-bar: linear-gradient(90deg, #C2A8FF 0%, #A98BFF 62%, #6EE7FF 100%);
      --header-scrim: linear-gradient(90deg, rgba(22, 15, 52, 0.76) 0%, rgba(30, 20, 68, 0.38) 60%, rgba(22, 15, 52, 0.72) 100%);
      --btn-shadow: 0 2px 0 rgba(10, 6, 28, 0.72);
    }
    /* 黑夜模式专属精修（仅作用域为 data-theme="night"，白天样式 100% 保持不变） */
    :root[data-theme="night"] .panel {
      background-color: var(--panel-bg);
      background-image:
        radial-gradient(85% 42% at 14% 0%, rgba(194, 168, 255, 0.14), transparent 65%),
        radial-gradient(60% 35% at 88% 100%, rgba(110, 231, 255, 0.08), transparent 70%);
    }
    :root[data-theme="night"] .panel-body::-webkit-scrollbar {
      width: 6px;
    }
    :root[data-theme="night"] .panel-body::-webkit-scrollbar-track {
      background: rgba(16, 12, 38, 0.55);
      border-radius: 999px;
    }
    :root[data-theme="night"] .panel-body::-webkit-scrollbar-thumb {
      background: rgba(194, 168, 255, 0.34);
      border-radius: 999px;
      border: 1px solid rgba(226, 210, 255, 0.16);
    }
    :root[data-theme="night"] .panel-body::-webkit-scrollbar-thumb:hover {
      background: rgba(194, 168, 255, 0.56);
    }
    :root[data-theme="night"] .close-btn {
      background: rgba(34, 25, 74, 0.85);
      color: #D8CCF4;
    }
    :root[data-theme="night"] .section-label::before {
      box-shadow: 0 0 10px rgba(194, 168, 255, 0.22);
    }
    :root[data-theme="night"] .row,
    :root[data-theme="night"] .slider-wrap {
      box-shadow: inset 0 1px 0 rgba(226, 210, 255, 0.08);
      transition: border-color 0.15s ease, background-color 0.15s ease;
    }
    :root[data-theme="night"] .row:hover,
    :root[data-theme="night"] .slider-wrap:hover {
      border-color: rgba(194, 168, 255, 0.42);
      background: rgba(40, 29, 86, 0.82);
    }
    :root[data-theme="night"] .btn {
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), var(--btn-shadow);
    }
    :root[data-theme="night"] .btn.is-off {
      background: rgba(20, 14, 46, 0.55);
      box-shadow: none;
    }
    :root[data-theme="night"] .seg-btn.active::before {
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 0 12px rgba(194, 168, 255, 0.28), var(--btn-shadow);
    }
    :root[data-theme="night"] input[type="range"] {
      -webkit-appearance: none;
      appearance: none;
      height: 6px;
      border-radius: 999px;
      background: rgba(194, 168, 255, 0.18);
      border: 1px solid rgba(194, 168, 255, 0.24);
      outline: none;
      margin: 4px 0;
    }
    :root[data-theme="night"] input[type="range"]::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: linear-gradient(135deg, #E1D4FF 0%, #C2A8FF 65%, #6EE7FF 100%);
      border: 1.5px solid #140D2E;
      box-shadow: 0 0 8px rgba(194, 168, 255, 0.58);
      cursor: pointer;
      transition: transform 0.12s ease, box-shadow 0.12s ease;
    }
    :root[data-theme="night"] input[type="range"]::-webkit-slider-thumb:hover {
      transform: scale(1.12);
      box-shadow: 0 0 12px rgba(194, 168, 255, 0.85);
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
      width: 472px;
      max-width: calc(100vw - 32px);
      max-height: calc(100vh - 28px);
      display: flex;
      flex-direction: column;
      background-color: var(--panel-bg);
      background-repeat: no-repeat;
      background-position: right bottom;
      background-size: 168px auto;
      border: 1px solid var(--panel-border);
      border-radius: 8px;
      box-shadow: var(--panel-shadow);
      overflow: hidden;
      animation: popIn 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    @keyframes popIn {
      from { opacity: 0; transform: translateY(-8px) scale(0.97); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
    .header-banner {
      position: relative;
      flex-shrink: 0;
      overflow: hidden;
      background: var(--row-bg);
    }
    .header-banner-img {
      position: absolute;
      inset: 0;
      background-size: cover;
      background-position: center center;
      background-repeat: no-repeat;
      opacity: 0;
      transition: opacity 0.22s ease;
      pointer-events: none;
    }
    .header-banner-scrim {
      position: absolute;
      inset: 0;
      background: var(--header-scrim);
      pointer-events: none;
    }
    .header-banner-bar {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2.5px;
      background: var(--top-bar);
      pointer-events: none;
    }
    .header-inner {
      position: relative;
      z-index: 1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 15px 20px 14px;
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
    .subtitle { font-size: 11px; color: var(--text-secondary); }
    .close-btn {
      background: var(--panel-bg);
      border: 1px solid var(--panel-border);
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
    .close-btn:hover { background: var(--accent-soft); color: var(--accent-strong); border-color: var(--accent); }
    .panel-body {
      padding: 14px 20px 13px;
      overflow-y: auto;
    }
    .section { margin-bottom: 13px; }
    .section:last-of-type { margin-bottom: 6px; }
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
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 7px;
    }
    .row-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .row-title { font-size: 13px; font-weight: 600; color: var(--text-primary); }
    .row-desc { font-size: 11px; color: var(--text-secondary); line-height: 1.35; }
    .btn {
      border: 1px solid var(--accent);
      background: var(--accent);
      color: var(--text-on-accent);
      padding: 6px 12px;
      border-radius: 5px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      box-shadow: var(--btn-shadow);
      transition: all 0.14s ease;
    }
    .btn:hover { filter: brightness(1.06); }
    .btn:active { transform: translateY(1px); }
    .btn.is-off {
      border-color: var(--row-border);
      background: transparent;
      color: var(--text-secondary);
      box-shadow: none;
      font-weight: 600;
    }
    .btn.is-off:hover { background: var(--accent-soft); color: var(--text-primary); border-color: var(--panel-border); }
    .seg-group {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 9px;
    }
    .seg-btn {
      position: relative;
      isolation: isolate;
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 8px 6px;
      font-size: 12px;
      font-weight: 600;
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
      box-shadow: var(--btn-shadow);
    }
    .seg-inline {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }
    .seg-inline .seg-btn {
      padding: 6px 12px;
      white-space: nowrap;
    }
    .slider-wrap {
      background: var(--row-bg);
      border: 1px solid var(--row-border);
      border-radius: 6px;
      padding: 8px 12px 6px;
      margin-bottom: 7px;
    }
    .slider-head {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 5px;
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
    .update-banner {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: var(--accent-soft);
      border: 1px solid var(--accent);
      border-radius: 6px;
      padding: 9px 12px;
      margin-bottom: 8px;
    }
    .update-banner.visible { display: flex; }
    .update-banner-title {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--accent-strong);
    }
    .update-banner-notes {
      font-size: 11px;
      color: var(--text-secondary);
      margin-top: 2px;
      line-height: 1.35;
      max-height: 44px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mirror-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 6px;
      width: 100%;
    }
    .text-input {
      flex: 1;
      min-width: 0;
      height: 29px;
      padding: 0 9px;
      border-radius: 5px;
      border: 1px solid var(--row-border);
      background: var(--panel-bg);
      color: var(--text-primary);
      font-size: 11.5px;
      font-family: ui-monospace, Consolas, monospace;
      outline: none;
      user-select: text;
      -webkit-user-select: text;
    }
    .text-input:focus {
      border-color: var(--accent);
    }
    .dev-badge {
      display: inline-block;
      margin-left: 6px;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 700;
      background: var(--accent-soft);
      color: var(--accent-strong);
      border: 1px solid var(--row-border);
      vertical-align: middle;
    }
    .footer {
      text-align: right;
      font-size: 11px;
      color: var(--text-muted);
      padding-top: 4px;
    }
    .fx-sub-wrap {
      display: flex;
      flex-direction: column;
      gap: 10px;
      transition: opacity 0.18s ease;
    }
    .fx-sub-wrap.is-disabled {
      opacity: 0.45;
      pointer-events: none;
    }
    .fx-color-row {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 10px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--panel-bg-alt, rgba(128, 128, 128, 0.06));
    }
    .fx-color-row.visible {
      display: flex;
    }
    .fx-color-picker {
      width: 34px;
      height: 24px;
      padding: 0;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: transparent;
      cursor: pointer;
    }
    .fx-color-hex {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 12px;
      opacity: 0.85;
    }
  </style>
</head>
<body>
  <div class="panel" id="panelCard">
    <div class="header-banner">
      <div class="header-banner-img" id="headerBannerImg"></div>
      <div class="header-banner-scrim"></div>
      <div class="header-banner-bar"></div>
      <div class="header-inner">
        <div class="title-wrap">
          <div class="title-row">
            <div class="schale-icon" id="schaleIcon"></div>
            <div class="title">SHITTIM CHEST OS // 控制面板</div>
          </div>
          <div class="subtitle">快捷键：<span id="shortcutLabel"></span> · <span id="headerVersionLabel">v1.8.1</span><span id="devModeBadge" class="dev-badge" style="display:none;">DEV 热加载</span></div>
        </div>
        <button class="close-btn" id="closeBtn" title="关闭 (Esc)">✕</button>
      </div>
    </div>

    <div class="panel-body">
      <div class="section">
        <div class="section-label">启动动画</div>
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
            <span id="opacityValue">60%</span>
          </div>
          <input type="range" id="opacityRange" min="5" max="100" step="1" />
          <div class="ticks"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>
        </div>
        <div class="slider-wrap">
          <div class="slider-head">
            <span>UI 组件背景透明度（侧边栏 / Overview / 输入框 / 气泡）</span>
            <span id="uiOpacityValue">88%</span>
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
        <div class="section-label">对话外观与装饰</div>
        <div class="row">
          <div class="row-info">
            <div class="row-title">显示 Gemini 头像</div>
            <div class="row-desc">在 AI 回复上方显示光环头像与斜切模型标签</div>
          </div>
          <button class="btn" id="toggleAvatarBtn"></button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title">自定义头像</div>
            <div class="row-desc" id="customAvatarDesc">开启本功能会禁用主题自带的头像</div>
          </div>
          <button class="btn is-off" id="toggleCustomAvatarBtn">未安装 · 前往下载</button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title">界面与输入框手绘涂鸦</div>
            <div class="row-desc">在底部输入框四周及二级菜单、设置与弹窗界面点缀手绘蜡笔涂鸦</div>
          </div>
          <button class="btn" id="toggleDoodlesBtn"></button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title">双翼徽章与几何装饰</div>
            <div class="row-desc">显示顶栏日夜横幅、夏莱/联邦学生会双翼水印与几何角纹</div>
          </div>
          <button class="btn" id="toggleDecorBtn"></button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title">侧边栏动画</div>
            <div class="row-desc">精简仅指针悬停播放；完整动画在指针离开后也持续播放</div>
          </div>
          <div class="seg-inline" id="sidebarAnimGroup">
            <button class="seg-btn" data-sidebar-anim="lite">精简</button>
            <button class="seg-btn" data-sidebar-anim="full">完整动画</button>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-label">鼠标特效与光标拖尾</div>
        <div class="row">
          <div class="row-info">
            <div class="row-title">启用蔚蓝档案鼠标特效</div>
            <div class="row-desc">点击溶解圆环、碎片爆发与光标拖尾（WebGL2 优先，静止零占用）</div>
          </div>
          <button class="btn" id="toggleCursorFxBtn"></button>
        </div>
        <div class="fx-sub-wrap" id="cursorFxSubWrap">
          <div class="row">
            <div class="row-info">
              <div class="row-title">点击特效</div>
              <div class="row-desc">点击界面时触发圆环扩散、中心光盘与几何碎片</div>
            </div>
            <button class="btn" id="toggleCursorClickBtn"></button>
          </div>
          <div class="row">
            <div class="row-info">
              <div class="row-title">光标拖尾</div>
              <div class="row-desc">沿鼠标滑动轨迹绘制渐隐光带</div>
            </div>
            <button class="btn" id="toggleCursorTrailBtn"></button>
          </div>
          <div class="row">
            <div class="row-info">
              <div class="row-title">常驻拖尾</div>
              <div class="row-desc">关闭时按住拖动触发（还原游戏）；开启后移动鼠标即显示</div>
            </div>
            <button class="btn" id="toggleCursorTrailAlwaysBtn"></button>
          </div>
          <div class="seg-group" id="cursorColorModeGroup">
            <button class="seg-btn" data-fx-color="auto">跟随日夜</button>
            <button class="seg-btn" data-fx-color="arona">经典蓝</button>
            <button class="seg-btn" data-fx-color="plana">普拉娜紫</button>
            <button class="seg-btn" data-fx-color="custom">自定义</button>
          </div>
          <div class="fx-color-row" id="cursorCustomColorRow">
            <span class="row-title" style="font-size:12px;">自定义特效色</span>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="fx-color-hex" id="cursorCustomColorHex">#4ca7ff</span>
              <input type="color" class="fx-color-picker" id="cursorCustomColorInput" value="#4ca7ff" />
            </div>
          </div>
          <div class="slider-wrap">
            <div class="slider-head">
              <span>特效缩放</span>
              <span id="cursorScaleValue">100%</span>
            </div>
            <input type="range" id="cursorScaleRange" min="50" max="180" step="5" />
          </div>
          <div class="slider-wrap">
            <div class="slider-head">
              <span>特效透明度</span>
              <span id="cursorOpacityValue">90%</span>
            </div>
            <input type="range" id="cursorOpacityRange" min="20" max="100" step="1" />
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-label">扩展挂件联动 · 什亭额度挂件</div>
        <div class="row">
          <div class="row-info">
            <div class="row-title">阿罗娜 / 普拉娜 Spine 额度挂件</div>
            <div class="row-desc" id="quotaWidgetDesc">独立可选扩展插件（不装不影响本主题）：实时查看模型额度、本机用量与双语互动</div>
          </div>
          <button class="btn is-off" id="toggleQuotaWidgetBtn">未安装 · 前往下载</button>
        </div>
        <div class="fx-sub-wrap" id="quotaWidgetSubWrap" style="display:none;">
          <div class="seg-group" id="quotaCharModeGroup" style="grid-template-columns:repeat(3,1fr);">
            <button class="seg-btn" data-qw-char="auto">跟随日夜</button>
            <button class="seg-btn" data-qw-char="arona">始终阿罗娜</button>
            <button class="seg-btn" data-qw-char="plana">始终普拉娜</button>
          </div>
          <div class="seg-group" id="quotaDisplayModeGroup" style="grid-template-columns:repeat(2,1fr);margin-bottom:4px;">
            <button class="seg-btn" data-qw-display="host">仅在窗口内显示</button>
            <button class="seg-btn" data-qw-display="desktop">桌面常驻置顶</button>
          </div>
          <div class="row-desc" style="padding:2px 4px 0;">详细设置（尺寸、双语语音、本机自动刷新与手动额度）可在右侧 Overview → Plugins → 什亭额度挂件 或右键挂件菜单调整。</div>
        </div>
      </div>

      <div class="section">
        <div class="section-label">版本与自动更新</div>
        <div class="update-banner" id="updatePendingBanner">
          <div class="row-info">
            <div class="update-banner-title" id="updatePendingTitle">新版本已就绪</div>
            <div class="update-banner-notes" id="updatePendingNotes"></div>
          </div>
          <button class="btn" id="relaunchNowBtn">立即重启生效</button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title">当前版本：<span id="currentVersionText">v1.8.1</span></div>
            <div class="row-desc" id="updateStatusDesc">上次检查：尚未检查</div>
          </div>
          <button class="btn" id="checkUpdateBtn">检查更新</button>
        </div>
        <div class="row">
          <div class="row-info">
            <div class="row-title">每 12 小时自动检查更新</div>
            <div class="row-desc">后台静默拉取轻量主题包并弹窗提醒重启生效</div>
          </div>
          <button class="btn" id="toggleAutoUpdateBtn"></button>
        </div>
        <div class="row" style="flex-direction:column;align-items:stretch;gap:4px;">
          <div class="row-info">
            <div class="row-title">GitHub 镜像前缀</div>
            <div class="row-desc">留空使用系统代理直连；国内可填入加速前缀（如 https://gh-proxy.com/）</div>
          </div>
          <div class="mirror-row">
            <input type="text" class="text-input" id="mirrorPrefixInput" placeholder="留空直连，如 https://gh-proxy.com/" />
            <button class="btn" id="saveMirrorBtn">保存</button>
          </div>
        </div>
      </div>

      <div class="footer">按 Esc 或点击空白区域关闭</div>
    </div>
  </div>

  <script>
    const state = ${safeCfg};
    let customAvatar = ${safeCustomAvatar};
    let quotaWidget = ${safeQuotaWidget};
    let updateState = ${safeUpdateState};
    let updateStatusHint = "";
    let isCheckingUpdate = false;
    let hostIsDark = ${safeHostIsDark};
    window.__shittimSyncHostTheme = (nextHostIsDark) => {
      if (typeof nextHostIsDark === "boolean" && nextHostIsDark !== hostIsDark) {
        hostIsDark = nextHostIsDark;
        renderState();
      }
    };
    window.__shittimSyncConfig = (nextCfg) => {
      if (nextCfg && typeof nextCfg === "object") {
        Object.assign(state, nextCfg);
        renderState();
      }
    };
    window.__shittimSyncUpdateState = (nextUpdateState, nextHint) => {
      if (nextUpdateState && typeof nextUpdateState === "object") {
        updateState = nextUpdateState;
      }
      if (typeof nextHint === "string") {
        updateStatusHint = nextHint;
      }
      isCheckingUpdate = false;
      renderUpdateSection();
    };
    const panelAssetBank = {
      bannerDay: "",
      bannerNight: "",
      clueBrDay: "",
      clueBrNight: ""
    };

    const sendCmd = (cmd, payload = {}) => {
      console.log("__SHITTIM_CMD__:" + JSON.stringify({ cmd, ...payload }));
    };

    const resolveIsNight = () => (
      state.backgroundMode === "night" ? true : state.backgroundMode === "day" ? false : hostIsDark
    );

    const syncPanelVisualAssets = () => {
      const isNight = resolveIsNight();
      const showDecor = state.showThemeDecorations !== false;
      const bannerEl = document.getElementById("headerBannerImg");
      const panelEl = document.getElementById("panelCard");

      if (bannerEl) {
        const bannerUrl = showDecor ? (isNight ? panelAssetBank.bannerNight : panelAssetBank.bannerDay) : "";
        bannerEl.style.backgroundImage = bannerUrl ? 'url("' + bannerUrl + '")' : "none";
        bannerEl.style.opacity = bannerUrl ? "0.92" : "0";
      }
      if (panelEl) {
        const clueUrl = showDecor ? (isNight ? panelAssetBank.clueBrNight : panelAssetBank.clueBrDay) : "";
        panelEl.style.backgroundImage = clueUrl ? 'url("' + clueUrl + '")' : "none";
      }
    };

    window.__shittimSetPanelAssets = (assets) => {
      if (!assets) return;
      if (assets.schaleUrl) {
        const iconEl = document.getElementById("schaleIcon");
        iconEl.style.display = "block";
        iconEl.style.webkitMaskImage = 'url("' + assets.schaleUrl + '")';
        iconEl.style.maskImage = 'url("' + assets.schaleUrl + '")';
      }

      const loadImg = (url, cb, onErr) => {
        if (!url) {
          if (onErr) onErr();
          return;
        }
        const img = new Image();
        img.onload = () => cb(img);
        img.onerror = () => { if (onErr) onErr(); };
        img.src = url;
      };

      const loadFallbackDayBanner = () => {
        loadImg(assets.fieldCampaignUrl, (img) => {
          if (panelAssetBank.bannerDay) return;
          try {
            const cvs = document.createElement("canvas");
            cvs.width = 760;
            cvs.height = 242;
            const ctx = cvs.getContext("2d");
            if (!ctx) return;
            const iw = img.naturalWidth || img.width;
            const ih = img.naturalHeight || img.height;
            const exact = iw >= 2048 && ih >= 600;
            ctx.drawImage(img, exact ? 420 : 0, exact ? 80 : 0, exact ? 1628 : iw, exact ? 520 : ih, 0, 0, 760, 242);
            panelAssetBank.bannerDay = cvs.toDataURL("image/jpeg", 0.88);
            syncPanelVisualAssets();
          } catch (_) {}
        });
      };

      /* 白天控制面板头部优先使用 BattlePass_2（与夜间 BattlePass_1 严格对称），缺失时回退 Field_Campaign */
      loadImg(assets.battlePass2Url, (img) => {
        try {
          const cvs = document.createElement("canvas");
          cvs.width = 524;
          cvs.height = 70;
          const ctx = cvs.getContext("2d");
          if (!ctx) return;
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          const exact = iw >= 550 && ih >= 90;
          ctx.drawImage(img, exact ? 16 : 0, exact ? 18 : 0, exact ? 524 : iw, exact ? 70 : ih, 0, 0, 524, 70);
          panelAssetBank.bannerDay = cvs.toDataURL("image/png");
          syncPanelVisualAssets();
        } catch (_) {
          loadFallbackDayBanner();
        }
      }, loadFallbackDayBanner);

      loadImg(assets.battlePassUrl, (img) => {
        try {
          const cvs = document.createElement("canvas");
          cvs.width = 524;
          cvs.height = 78;
          const ctx = cvs.getContext("2d");
          if (!ctx) return;
          const iw = img.naturalWidth || img.width;
          const ih = img.naturalHeight || img.height;
          const exact = iw >= 550 && ih >= 90;
          ctx.drawImage(img, exact ? 16 : 0, exact ? 10 : 0, exact ? 524 : iw, exact ? 78 : ih, 0, 0, 524, 78);
          panelAssetBank.bannerNight = cvs.toDataURL("image/png");
          syncPanelVisualAssets();
        } catch (_) {}
      });

      loadImg(assets.clueDecoUrl, (img) => {
        const makeClue = (fillStyle) => {
          try {
            const cvs = document.createElement("canvas");
            cvs.width = 320;
            cvs.height = 258;
            const ctx = cvs.getContext("2d");
            if (!ctx) return "";
            ctx.translate(320, 258);
            ctx.rotate(Math.PI);
            ctx.drawImage(img, 0, 0, 320, 258);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalCompositeOperation = "source-in";
            ctx.fillStyle = fillStyle;
            ctx.fillRect(0, 0, 320, 258);
            return cvs.toDataURL("image/png");
          } catch (_) {
            return "";
          }
        };
        panelAssetBank.clueBrDay = makeClue("rgba(18, 138, 250, 0.42)");
        panelAssetBank.clueBrNight = makeClue("rgba(194, 168, 255, 0.40)");
        syncPanelVisualAssets();
      });
    };

    const syncThemeAttr = () => {
      document.documentElement.setAttribute("data-theme", resolveIsNight() ? "night" : "day");
    };

    const syncPanelCursorFx = () => {
      if (!window.__shittimCursorFx) return;
      window.__shittimCursorFx.apply({
        enabled: state.cursorFxEnabled !== false,
        clickEnabled: state.cursorFxClickEnabled !== false,
        trailEnabled: state.cursorFxTrailEnabled !== false,
        trailAlways: Boolean(state.cursorFxTrailAlways),
        colorMode: state.cursorFxColorMode || "auto",
        customColor: state.cursorFxCustomColor || "#4ca7ff",
        scale: Number.isFinite(Number(state.cursorFxScale)) ? Number(state.cursorFxScale) : 1.0,
        opacity: Number.isFinite(Number(state.cursorFxOpacity)) ? Number(state.cursorFxOpacity) : 0.90,
        isNight: resolveIsNight(),
        lazy: true,
      });
    };
    window.__shittimSyncCursorFx = syncPanelCursorFx;

    const renderState = () => {
      syncThemeAttr();
      syncPanelVisualAssets();
      syncPanelCursorFx();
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

      const customAvatarBtn = document.getElementById("toggleCustomAvatarBtn");
      const customAvatarDesc = document.getElementById("customAvatarDesc");
      if (customAvatarBtn && customAvatarDesc) {
        if (!customAvatar.installed) {
          customAvatarBtn.textContent = "未安装 · 前往下载";
          customAvatarBtn.classList.add("is-off");
          customAvatarBtn.disabled = false;
          customAvatarDesc.textContent = "开启本功能会禁用主题自带的头像";
        } else if (!customAvatar.pluginEnabled) {
          customAvatarBtn.textContent = "插件已禁用";
          customAvatarBtn.classList.add("is-off");
          customAvatarBtn.disabled = true;
          customAvatarDesc.textContent = "开启本功能会禁用主题自带的头像（请先在插件页启用对话头像插件）";
        } else {
          const cOn = Boolean(customAvatar.enabled);
          customAvatarBtn.textContent = cOn ? "已启用" : "已禁用";
          customAvatarBtn.classList.toggle("is-off", !cOn);
          customAvatarBtn.disabled = false;
          customAvatarDesc.textContent = "开启本功能会禁用主题自带的头像";
        }
      }

      const toggleDoodlesBtn = document.getElementById("toggleDoodlesBtn");
      const doodlesOn = state.showComposerDoodles !== false;
      toggleDoodlesBtn.textContent = doodlesOn ? "已启用" : "已禁用";
      toggleDoodlesBtn.classList.toggle("is-off", !doodlesOn);

      const toggleDecorBtn = document.getElementById("toggleDecorBtn");
      const decorOn = state.showThemeDecorations !== false;
      toggleDecorBtn.textContent = decorOn ? "已启用" : "已禁用";
      toggleDecorBtn.classList.toggle("is-off", !decorOn);

      const sidebarAnimMode = state.sidebarAnimation === "full" ? "full" : "lite";
      document.querySelectorAll("#sidebarAnimGroup .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.sidebarAnim === sidebarAnimMode);
      });

      document.querySelectorAll("#modeGroup .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.mode === state.backgroundMode);
      });

      const pct = Math.round((state.backgroundOpacity ?? 0.60) * 100);
      document.getElementById("opacityRange").value = String(pct);
      document.getElementById("opacityValue").textContent = pct + "%";

      const uiPct = Math.round((state.uiPanelOpacity ?? 0.88) * 100);
      document.getElementById("uiOpacityRange").value = String(uiPct);
      document.getElementById("uiOpacityValue").textContent = uiPct + "%";

      const fxEnabled = state.cursorFxEnabled !== false;
      const fxBtn = document.getElementById("toggleCursorFxBtn");
      fxBtn.textContent = fxEnabled ? "已启用" : "已禁用";
      fxBtn.classList.toggle("is-off", !fxEnabled);
      document.getElementById("cursorFxSubWrap").classList.toggle("is-disabled", !fxEnabled);

      const fxClickOn = state.cursorFxClickEnabled !== false;
      const fxClickBtn = document.getElementById("toggleCursorClickBtn");
      fxClickBtn.textContent = fxClickOn ? "已启用" : "已禁用";
      fxClickBtn.classList.toggle("is-off", !fxClickOn);

      const fxTrailOn = state.cursorFxTrailEnabled !== false;
      const fxTrailBtn = document.getElementById("toggleCursorTrailBtn");
      fxTrailBtn.textContent = fxTrailOn ? "已启用" : "已禁用";
      fxTrailBtn.classList.toggle("is-off", !fxTrailOn);

      const fxTrailAlways = Boolean(state.cursorFxTrailAlways);
      const fxTrailAlwaysBtn = document.getElementById("toggleCursorTrailAlwaysBtn");
      fxTrailAlwaysBtn.textContent = fxTrailAlways ? "移动常驻" : "按住拖动";
      fxTrailAlwaysBtn.classList.toggle("is-off", !fxTrailAlways);

      const fxColorMode = state.cursorFxColorMode || "auto";
      document.querySelectorAll("#cursorColorModeGroup .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.fxColor === fxColorMode);
      });
      const fxCustomHex = typeof state.cursorFxCustomColor === "string" && /^#[0-9a-fA-F]{6}$/.test(state.cursorFxCustomColor)
        ? state.cursorFxCustomColor.toLowerCase()
        : "#4ca7ff";
      document.getElementById("cursorCustomColorRow").classList.toggle("visible", fxColorMode === "custom");
      document.getElementById("cursorCustomColorInput").value = fxCustomHex;
      document.getElementById("cursorCustomColorHex").textContent = fxCustomHex;

      const fxScalePct = Math.round((state.cursorFxScale ?? 1.0) * 100);
      document.getElementById("cursorScaleRange").value = String(fxScalePct);
      document.getElementById("cursorScaleValue").textContent = fxScalePct + "%";

      const fxOpacityPct = Math.round((state.cursorFxOpacity ?? 0.90) * 100);
      document.getElementById("cursorOpacityRange").value = String(fxOpacityPct);
      document.getElementById("cursorOpacityValue").textContent = fxOpacityPct + "%";

      const qwBtn = document.getElementById("toggleQuotaWidgetBtn");
      const qwDesc = document.getElementById("quotaWidgetDesc");
      const qwSub = document.getElementById("quotaWidgetSubWrap");
      if (qwBtn && qwDesc && qwSub) {
        if (!quotaWidget.installed) {
          qwBtn.textContent = "未安装 · 前往下载";
          qwBtn.classList.add("is-off");
          qwBtn.disabled = false;
          qwDesc.textContent = "独立可选扩展插件（不装不影响本主题）：实时查看模型额度、本机用量与双语互动";
          qwSub.style.display = "none";
        } else if (!quotaWidget.pluginEnabled) {
          qwBtn.textContent = "插件已禁用";
          qwBtn.classList.add("is-off");
          qwBtn.disabled = true;
          qwDesc.textContent = "请先在 Antigravity 插件页启用「什亭额度挂件」插件";
          qwSub.style.display = "none";
        } else {
          const qOn = Boolean(quotaWidget.enabled);
          qwBtn.textContent = qOn ? "已启用" : "已禁用";
          qwBtn.classList.toggle("is-off", !qOn);
          qwBtn.disabled = false;
          qwDesc.textContent = "已与独立插件实时双向同步 · 快捷键 Ctrl+Alt+S 随时唤回";
          qwSub.style.display = "block";
          qwSub.classList.toggle("is-disabled", !qOn);
          document.querySelectorAll("#quotaCharModeGroup .seg-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.qwChar === (quotaWidget.characterMode || "auto"));
          });
          document.querySelectorAll("#quotaDisplayModeGroup .seg-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.qwDisplay === (quotaWidget.displayMode || "host"));
          });
        }
      }
    };

    document.getElementById("closeBtn").addEventListener("click", () => sendCmd("close"));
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
      if (state.showGeminiAvatar && customAvatar.installed && customAvatar.pluginEnabled) {
        customAvatar.enabled = false;
      }
      renderState();
      sendCmd("updateConfig", { showGeminiAvatar: state.showGeminiAvatar });
    });
    document.getElementById("toggleCustomAvatarBtn").addEventListener("click", () => {
      if (!customAvatar.installed) {
        sendCmd("openCustomAvatarDownload");
        return;
      }
      if (!customAvatar.pluginEnabled) return;
      const nextEnabled = !customAvatar.enabled;
      customAvatar.enabled = nextEnabled;
      state.showGeminiAvatar = !nextEnabled;
      renderState();
      sendCmd("toggleCustomAvatar", { enabled: nextEnabled });
    });
    document.getElementById("toggleQuotaWidgetBtn").addEventListener("click", () => {
      if (!quotaWidget.installed) {
        sendCmd("openQuotaWidgetDownload");
        return;
      }
      if (!quotaWidget.pluginEnabled) return;
      const nextEnabled = !quotaWidget.enabled;
      quotaWidget.enabled = nextEnabled;
      renderState();
      sendCmd("updateQuotaWidget", { enabled: nextEnabled });
    });
    document.querySelectorAll("#quotaCharModeGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!quotaWidget.installed || !quotaWidget.pluginEnabled) return;
        quotaWidget.characterMode = btn.dataset.qwChar || "auto";
        renderState();
        sendCmd("updateQuotaWidget", { characterMode: quotaWidget.characterMode });
      });
    });
    document.querySelectorAll("#quotaDisplayModeGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!quotaWidget.installed || !quotaWidget.pluginEnabled) return;
        quotaWidget.displayMode = btn.dataset.qwDisplay || "host";
        renderState();
        sendCmd("updateQuotaWidget", { displayMode: quotaWidget.displayMode });
      });
    });
    document.getElementById("toggleDoodlesBtn").addEventListener("click", () => {
      state.showComposerDoodles = state.showComposerDoodles === false;
      renderState();
      sendCmd("updateConfig", { showComposerDoodles: state.showComposerDoodles });
    });
    document.getElementById("toggleDecorBtn").addEventListener("click", () => {
      state.showThemeDecorations = state.showThemeDecorations === false;
      renderState();
      sendCmd("updateConfig", { showThemeDecorations: state.showThemeDecorations });
    });
    document.querySelectorAll("#sidebarAnimGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sidebarAnimation = btn.dataset.sidebarAnim === "full" ? "full" : "lite";
        renderState();
        sendCmd("updateConfig", { sidebarAnimation: state.sidebarAnimation });
      });
    });

    document.getElementById("toggleCursorFxBtn").addEventListener("click", () => {
      state.cursorFxEnabled = state.cursorFxEnabled === false;
      renderState();
      sendCmd("updateConfig", { cursorFxEnabled: state.cursorFxEnabled });
    });
    document.getElementById("toggleCursorClickBtn").addEventListener("click", () => {
      state.cursorFxClickEnabled = state.cursorFxClickEnabled === false;
      renderState();
      sendCmd("updateConfig", { cursorFxClickEnabled: state.cursorFxClickEnabled });
    });
    document.getElementById("toggleCursorTrailBtn").addEventListener("click", () => {
      state.cursorFxTrailEnabled = state.cursorFxTrailEnabled === false;
      renderState();
      sendCmd("updateConfig", { cursorFxTrailEnabled: state.cursorFxTrailEnabled });
    });
    document.getElementById("toggleCursorTrailAlwaysBtn").addEventListener("click", () => {
      state.cursorFxTrailAlways = !state.cursorFxTrailAlways;
      renderState();
      sendCmd("updateConfig", { cursorFxTrailAlways: state.cursorFxTrailAlways });
    });
    document.querySelectorAll("#cursorColorModeGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cursorFxColorMode = btn.dataset.fxColor || "auto";
        renderState();
        sendCmd("updateConfig", { cursorFxColorMode: state.cursorFxColorMode });
      });
    });
    const cursorCustomColorInput = document.getElementById("cursorCustomColorInput");
    cursorCustomColorInput.addEventListener("input", () => {
      const hex = String(cursorCustomColorInput.value || "#4ca7ff").toLowerCase();
      state.cursorFxCustomColor = hex;
      document.getElementById("cursorCustomColorHex").textContent = hex;
      syncPanelCursorFx();
      sendCmd("updateConfig", { cursorFxCustomColor: hex });
    });
    const cursorScaleRange = document.getElementById("cursorScaleRange");
    cursorScaleRange.addEventListener("input", () => {
      const pct = Number(cursorScaleRange.value);
      state.cursorFxScale = Math.round(pct) / 100;
      document.getElementById("cursorScaleValue").textContent = pct + "%";
      syncPanelCursorFx();
      sendCmd("updateConfig", { cursorFxScale: state.cursorFxScale });
    });
    const cursorOpacityRange = document.getElementById("cursorOpacityRange");
    cursorOpacityRange.addEventListener("input", () => {
      const pct = Number(cursorOpacityRange.value);
      state.cursorFxOpacity = Math.round(pct) / 100;
      document.getElementById("cursorOpacityValue").textContent = pct + "%";
      syncPanelCursorFx();
      sendCmd("updateConfig", { cursorFxOpacity: state.cursorFxOpacity });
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

    const formatCheckTime = (ts) => {
      const n = Number(ts || 0);
      if (!n) return "尚未检查";
      const diffMin = Math.max(0, Math.floor((Date.now() - n) / 60000));
      if (diffMin < 1) return "刚刚";
      if (diffMin < 60) return diffMin + " 分钟前";
      const diffHour = Math.floor(diffMin / 60);
      if (diffHour < 24) return diffHour + " 小时前";
      return Math.floor(diffHour / 24) + " 天前";
    };

    const renderUpdateSection = () => {
      const ver = updateState && updateState.version ? String(updateState.version) : "1.8.1";
      const headerVerEl = document.getElementById("headerVersionLabel");
      const currentVerEl = document.getElementById("currentVersionText");
      const devBadgeEl = document.getElementById("devModeBadge");
      if (headerVerEl) headerVerEl.textContent = "v" + ver;
      if (currentVerEl) currentVerEl.textContent = "v" + ver;
      if (devBadgeEl) devBadgeEl.style.display = updateState && updateState.isDevMode ? "inline-block" : "none";

      const bannerEl = document.getElementById("updatePendingBanner");
      const pendingVer = updateState && updateState.pendingUpdateVersion;
      if (bannerEl) {
        bannerEl.classList.toggle("visible", Boolean(pendingVer));
        if (pendingVer) {
          document.getElementById("updatePendingTitle").textContent = "新版本 v" + pendingVer + " 已准备就绪";
          document.getElementById("updatePendingNotes").textContent = updateState.pendingUpdateNotes || "主题资源已完成校验，重启 Antigravity 后立即生效。";
        }
      }

      const statusDescEl = document.getElementById("updateStatusDesc");
      if (statusDescEl) {
        statusDescEl.textContent = updateStatusHint || ("上次检查：" + formatCheckTime(updateState && updateState.lastCheckAt));
      }

      const checkBtn = document.getElementById("checkUpdateBtn");
      if (checkBtn) {
        checkBtn.disabled = isCheckingUpdate;
        checkBtn.textContent = isCheckingUpdate ? "检查中..." : "检查更新";
      }

      const autoBtn = document.getElementById("toggleAutoUpdateBtn");
      if (autoBtn) {
        const autoOn = !updateState || updateState.autoUpdate !== false;
        autoBtn.textContent = autoOn ? "已启用" : "已禁用";
        autoBtn.classList.toggle("is-off", !autoOn);
      }

      const mirrorInput = document.getElementById("mirrorPrefixInput");
      if (mirrorInput && document.activeElement !== mirrorInput) {
        mirrorInput.value = (updateState && typeof updateState.mirrorPrefix === "string") ? updateState.mirrorPrefix : "";
      }
    };

    const uiOpacityRange = document.getElementById("uiOpacityRange");
    uiOpacityRange.addEventListener("input", () => {
      const pct = Number(uiOpacityRange.value);
      state.uiPanelOpacity = Math.round(pct) / 100;
      document.getElementById("uiOpacityValue").textContent = pct + "%";
      sendCmd("updateConfig", { uiPanelOpacity: state.uiPanelOpacity });
    });

    document.getElementById("checkUpdateBtn").addEventListener("click", () => {
      if (isCheckingUpdate) return;
      isCheckingUpdate = true;
      updateStatusHint = "正在连接 GitHub Release 检查更新...";
      renderUpdateSection();
      sendCmd("checkUpdate");
    });

    document.getElementById("toggleAutoUpdateBtn").addEventListener("click", () => {
      const nextAuto = !(!updateState || updateState.autoUpdate !== false);
      updateState = Object.assign({}, updateState, { autoUpdate: nextAuto });
      updateStatusHint = nextAuto ? "已开启每 12 小时自动检查更新" : "已关闭自动检查更新";
      renderUpdateSection();
      sendCmd("saveUpdateConfig", { autoUpdate: nextAuto });
    });

    document.getElementById("saveMirrorBtn").addEventListener("click", () => {
      const mirrorInput = document.getElementById("mirrorPrefixInput");
      const val = mirrorInput ? mirrorInput.value.trim() : "";
      updateState = Object.assign({}, updateState, { mirrorPrefix: val });
      updateStatusHint = val ? "已保存 GitHub 镜像前缀" : "已恢复直连（无镜像前缀）";
      renderUpdateSection();
      sendCmd("saveUpdateConfig", { mirrorPrefix: val });
    });

    document.getElementById("relaunchNowBtn").addEventListener("click", () => {
      sendCmd("relaunch");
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
    renderUpdateSection();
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
 */
function setupSettingsPanelController(win) {
    let panelView = null;
    let resizeHandler = null;
    let themeSyncTimer = null;
    let unsubscribeUpdate = null;
    let panelSyncEntry = null;
    let panelOpening = false;

    const closePanel = () => {
        panelOpening = false;
        if (themeSyncTimer) {
            clearInterval(themeSyncTimer);
            themeSyncTimer = null;
        }
        if (panelSyncEntry) {
            activePanelSyncers.delete(panelSyncEntry);
            panelSyncEntry = null;
        }
        if (typeof unsubscribeUpdate === "function") {
            try {
                unsubscribeUpdate();
            }
            catch (_) {
                // Ignore
            }
            unsubscribeUpdate = null;
        }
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

    const syncPanelUpdateState = (nextState, hintText = "") => {
        if (!panelView || panelView.webContents.isDestroyed()) {
            return;
        }
        void panelView.webContents
            .executeJavaScript(`window.__shittimSyncUpdateState && window.__shittimSyncUpdateState(${JSON.stringify(nextState || null)}, ${JSON.stringify(hintText)});`)
            .catch(() => {});
    };

    const openPanel = async () => {
        if (win.isDestroyed() || panelView || panelOpening) {
            return;
        }
        panelOpening = true;
        let hostIsDark = true;
        try {
            hostIsDark = await detectWindowHostIsDark(win);
        }
        catch (_) {
            // Fallback handled inside detectWindowHostIsDark
        }
        finally {
            panelOpening = false;
        }
        if (win.isDestroyed() || panelView) {
            return;
        }
        const cfg = loadConfig();
        const bridge = runtimeContext.hostBridge;
        const initialUpdateState = bridge && typeof bridge.getState === "function"
            ? bridge.getState()
            : null;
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

        view.webContents.on("console-message", async (eventOrLevel, _level, messageArg) => {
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
                else if (payload.cmd === "updateConfig") {
                    const { cmd: _cmd, ...rest } = payload;
                    updateAndBroadcastConfig(rest);
                }
                else if (payload.cmd === "toggleCustomAvatar") {
                    const status = readCustomAvatarStatus();
                    if (status.installed && status.pluginEnabled) {
                        const nextEnabled = Boolean(payload.enabled);
                        writeCustomAvatarEnabled(nextEnabled);
                        updateAndBroadcastConfig({ showGeminiAvatar: !nextEnabled });
                    }
                }
                else if (payload.cmd === "openCustomAvatarDownload") {
                    const url = "https://github.com/LLYSH-HANNARI/antigravity-geminichat-avatar/releases/latest";
                    if (electron_1.shell && typeof electron_1.shell.openExternal === "function") {
                        void electron_1.shell.openExternal(url).catch(() => {});
                    }
                }
                else if (payload.cmd === "updateQuotaWidget") {
                    const status = readQuotaWidgetStatus();
                    if (status.installed && status.pluginEnabled) {
                        writeQuotaWidgetPartial({
                            enabled: typeof payload.enabled === "boolean" ? payload.enabled : undefined,
                            characterMode: payload.characterMode,
                            displayMode: payload.displayMode,
                        });
                        broadcastConfigToAll(loadConfig());
                    }
                }
                else if (payload.cmd === "openQuotaWidgetDownload") {
                    const url = "https://github.com/LLYSH-HANNARI/antigravity-shittim-quota-widget/releases/latest";
                    if (electron_1.shell && typeof electron_1.shell.openExternal === "function") {
                        void electron_1.shell.openExternal(url).catch(() => {});
                    }
                }
                else if (payload.cmd === "checkUpdate") {
                    if (!bridge || typeof bridge.checkForUpdate !== "function") {
                        syncPanelUpdateState(null, "当前为独立运行模式，未连接更新引擎");
                        return;
                    }
                    const res = await bridge.checkForUpdate(true);
                    const nextState = res && res.state ? res.state : (bridge.getState ? bridge.getState() : null);
                    let hint = "";
                    if (!res || res.ok === false) {
                        hint = `检查失败：${(res && res.error) || "请检查网络或代理/镜像设置"}`;
                    }
                    else if (res.status === "updated" || res.status === "updated_staged") {
                        hint = `新版本 v${res.version} 已下载并校验完成，请点击「立即重启生效」`;
                    }
                    else {
                        hint = `当前已是最新版本 (v${(nextState && nextState.version) || runtimeContext.version})`;
                    }
                    syncPanelUpdateState(nextState, hint);
                }
                else if (payload.cmd === "saveUpdateConfig") {
                    if (!bridge || typeof bridge.saveUpdateConfig !== "function") {
                        syncPanelUpdateState(null, "当前未连接更新引擎，无法保存配置");
                        return;
                    }
                    const nextState = await bridge.saveUpdateConfig({
                        autoUpdate: payload.autoUpdate,
                        mirrorPrefix: payload.mirrorPrefix,
                    });
                    syncPanelUpdateState(nextState, "更新配置已保存");
                }
                else if (payload.cmd === "relaunch") {
                    if (bridge && typeof bridge.triggerRelaunch === "function") {
                        bridge.triggerRelaunch();
                    }
                }
            }
            catch (_) {
                // Ignore malformed payload
            }
        });

        if (bridge && typeof bridge.onUpdateEvent === "function") {
            unsubscribeUpdate = bridge.onUpdateEvent((res) => {
                const nextState = (res && res.state) || (bridge.getState ? bridge.getState() : null);
                const hint = res && res.version ? `新版本 v${res.version} 已下载就绪，可重启生效` : "";
                syncPanelUpdateState(nextState, hint);
            });
        }

        const html = buildSettingsPanelHtml(
            cfg,
            resolveEffectiveIsNight(cfg, hostIsDark),
            hostIsDark,
            initialUpdateState,
            readCustomAvatarStatus(),
            readQuotaWidgetStatus()
        );
        view.webContents.once("did-finish-load", () => {
            if (win.isDestroyed() || view.webContents.isDestroyed()) {
                return;
            }
            const panelDecor = getDecorDataUrls();
            const panelAssets = JSON.stringify({
                schaleUrl: panelDecor.schale || "",
                fieldCampaignUrl: panelDecor.fieldCampaign || "",
                battlePassUrl: panelDecor.battlePass || "",
                battlePass2Url: panelDecor.battlePass2 || "",
                clueDecoUrl: panelDecor.clueDeco || "",
            });
            void view.webContents
                .executeJavaScript(`window.__shittimSetPanelAssets && window.__shittimSetPanelAssets(${panelAssets});`)
                .catch(() => {});
            const fxRuntimeCode = getCursorFxRuntimeScript();
            if (fxRuntimeCode) {
                void view.webContents
                    .executeJavaScript(fxRuntimeCode)
                    .then(() => {
                        if (!win.isDestroyed() && !view.webContents.isDestroyed()) {
                            return view.webContents.executeJavaScript(`window.__shittimSyncCursorFx && window.__shittimSyncCursorFx();`);
                        }
                    })
                    .catch(() => {});
            }
        });
        void view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
        win.contentView.addChildView(view);
        view.webContents.focus();

        panelSyncEntry = (nextCfg) => {
            if (panelView !== view || view.webContents.isDestroyed()) return;
            const nextCustom = readCustomAvatarStatus();
            const nextQuotaWidget = readQuotaWidgetStatus();
            void view.webContents
                .executeJavaScript(`if (typeof customAvatar !== "undefined") { customAvatar = ${JSON.stringify(nextCustom)}; } if (typeof quotaWidget !== "undefined") { quotaWidget = ${JSON.stringify(nextQuotaWidget)}; } window.__shittimSyncConfig && window.__shittimSyncConfig(${JSON.stringify(nextCfg)});`)
                .catch(() => {});
        };
        activePanelSyncers.add(panelSyncEntry);

        // 面板打开期间轻量轮询宿主主题，确保 Toggle Between Light/Dark Themes 后控制面板立即热同步
        let lastSyncedHostDark = hostIsDark;
        themeSyncTimer = setInterval(async () => {
            if (win.isDestroyed() || panelView !== view || view.webContents.isDestroyed()) {
                if (themeSyncTimer) {
                    clearInterval(themeSyncTimer);
                    themeSyncTimer = null;
                }
                return;
            }
            const nextHostDark = await detectWindowHostIsDark(win);
            if (panelView !== view || view.webContents.isDestroyed()) {
                return;
            }
            if (nextHostDark !== lastSyncedHostDark) {
                lastSyncedHostDark = nextHostDark;
                void view.webContents
                    .executeJavaScript(`window.__shittimSyncHostTheme && window.__shittimSyncHostTheme(${JSON.stringify(nextHostDark)});`)
                    .catch(() => {});
            }
        }, 600);
    };

    const togglePanel = () => {
        if (panelView) {
            closePanel();
        }
        else {
            void openPanel();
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
    lastBroadcastConfigJson = JSON.stringify(cfg);
    ensureExternalConfigWatcher();
    ensureTitleBarHost(win, foregroundColor, backgroundColor);
    applyRandomTaskbarIcon(win);

    const bgController = setupBackgroundController(win);
    const panelController = setupSettingsPanelController(win);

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

// 注意：早期 AppUserModelID 绑定已统一收口到 initShittimRuntime()，确保仅在插件处于启用态时执行
