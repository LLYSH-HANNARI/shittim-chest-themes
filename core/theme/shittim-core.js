"use strict";

/**
 * 什亭之匣（Shittim Chest）主进程与单测共享纯逻辑内核
 * 所有函数均为无副作用或有界纯函数，保证全函数性、幂等性与边界安全。
 */

const DEFAULT_CONFIG = Object.freeze({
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
    sidebarAnimation: "smart", // "off" | "lite" | "smart" | "full" | "unleashed"
    cursorFxEnabled: true,
    cursorFxClickEnabled: true,
    cursorFxTrailEnabled: true,
    cursorFxTrailAlways: false,
    cursorFxColorMode: "auto", // "auto" | "arona" | "plana" | "custom"
    cursorFxCustomColor: "#4ca7ff",
    cursorFxScale: 1.0,
    cursorFxOpacity: 0.90,
});

/**
 * 规范化并校验配置对象（全函数性、幂等、有界）
 * @param {unknown} raw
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
    cfg.sidebarAnimation = ["off", "lite", "smart", "full", "unleashed"].includes(cfg.sidebarAnimation)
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
 * 组装下发给浏览器端 __shittimCursorFx.apply(...) 的标准配置载荷
 * @param {object} cfg
 * @param {boolean} isNight
 */
function buildCursorFxPayload(cfg, isNight) {
    const src = cfg && typeof cfg === "object" ? cfg : DEFAULT_CONFIG;
    return {
        enabled: src.cursorFxEnabled !== false,
        clickEnabled: src.cursorFxClickEnabled !== false,
        trailEnabled: src.cursorFxTrailEnabled !== false,
        trailAlways: Boolean(src.cursorFxTrailAlways),
        colorMode: src.cursorFxColorMode || "auto",
        customColor: src.cursorFxCustomColor || "#4ca7ff",
        scale: Number.isFinite(Number(src.cursorFxScale)) ? Number(src.cursorFxScale) : 1.0,
        opacity: Number.isFinite(Number(src.cursorFxOpacity)) ? Number(src.cursorFxOpacity) : 0.90,
        isNight: Boolean(isNight),
        lazy: true,
    };
}

/**
 * 安全内联 JSON 序列化：防止 </script>、HTML 特殊字符与行分隔符破坏内联脚本标签
 * @param {unknown} value
 * @returns {string}
 */
function safeInlineJson(value) {
    const raw = JSON.stringify(value === undefined ? null : value);
    return String(raw)
        .replace(/</g, "\\u003c")
        .replace(/>/g, "\\u003e")
        .replace(/&/g, "\\u0026")
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029");
}

/**
 * 合并 titleBarOverlay 配置，局部更新时优先保留已保存的高度
 * @param {object} saved
 * @param {object} incoming
 */
function mergeTitleBarOverlayOptions(saved, incoming) {
    const base = saved && typeof saved === "object" ? saved : {};
    const next = incoming && typeof incoming === "object" ? incoming : {};
    return {
        color: next.color || base.color,
        symbolColor: next.symbolColor || base.symbolColor,
        height: (typeof next.height === "number" && next.height > 0 ? next.height : 0)
            || (typeof base.height === "number" && base.height > 0 ? base.height : 0)
            || 30,
    };
}

/**
 * 统一提取 Electron console-message 事件文本（兼容 Electron 35+/44 单参 ConsoleMessageEvent 与旧版 3 参格式）
 * @param {unknown} eventOrLevel
 * @param {unknown} _level
 * @param {unknown} messageArg
 * @returns {string}
 */
function extractConsoleMessageText(eventOrLevel, _level, messageArg) {
    if (typeof eventOrLevel === "object" && eventOrLevel !== null && typeof eventOrLevel.message === "string") {
        return eventOrLevel.message;
    }
    return typeof messageArg === "string" ? messageArg : "";
}

/**
 * 校验重启请求时间戳是否合法且在 15 秒有效期窗口内
 * @param {unknown} rawStr
 * @param {number} [nowMs]
 * @returns {boolean}
 */
function isValidRelaunchTimestamp(rawStr, nowMs = Date.now()) {
    const trimmed = typeof rawStr === "string" ? rawStr.trim() : String(rawStr ?? "").trim();
    if (!trimmed) return false;
    const ts = Number(trimmed);
    return Number.isFinite(ts) && ts > 0 && Math.abs(nowMs - ts) < 15000;
}

/**
 * 纯函数暗色主题判定：按信号优先级依次判定，永不抛出异常
 * @param {object} signals
 * @returns {boolean}
 */
function detectDarkFromSignals(signals) {
    const s = signals && typeof signals === "object" ? signals : {};
    const attrTheme = typeof s.attrTheme === "string" ? s.attrTheme.toLowerCase() : "";
    if (attrTheme.includes("light")) return false;
    if (attrTheme.includes("dark")) return true;

    const bgVarLum = s.bgVarLum;
    if (typeof bgVarLum === "number" && Number.isFinite(bgVarLum)) {
        return bgVarLum < 0.5;
    }

    const scheme = typeof s.colorScheme === "string" ? s.colorScheme.toLowerCase() : "";
    if (scheme === "light") return false;
    if (scheme === "dark") return true;

    if (Array.isArray(s.candidateBgLums)) {
        for (let i = 0; i < s.candidateBgLums.length; i += 1) {
            const lum = s.candidateBgLums[i];
            if (typeof lum === "number" && Number.isFinite(lum)) {
                return lum < 0.5;
            }
        }
    }

    if (typeof s.hostIsDarkHint === "boolean") {
        return s.hostIsDarkHint;
    }

    if (typeof s.fgLum === "number" && Number.isFinite(s.fgLum)) {
        if (s.fgLum > 0.55) return true;
        if (s.fgLum < 0.45) return false;
    }

    return Boolean(s.prefersColorSchemeDark);
}

/**
 * 文件夹行 O(F log F) 反链去重：
 * 按节点在树中的深度升序扫描，若某节点不存在严格祖先位于已选集合中则保留，确保输出互不为祖先且覆盖所有被支配节点。
 * @template T
 * @param {Iterable<T>} candidates
 * @param {(node: T) => T | null | undefined} getParent
 * @returns {T[]}
 */
function dedupFolderRows(candidates, getParent) {
    const list = Array.from(candidates || []);
    if (list.length <= 1) return list;

    const depthMemo = new Map();
    const getDepth = (node) => {
        if (depthMemo.has(node)) return depthMemo.get(node);
        const chain = [];
        const visiting = new Set();
        let curr = node;
        let baseDepth = 0;
        while (curr != null) {
            if (depthMemo.has(curr)) {
                baseDepth = depthMemo.get(curr);
                break;
            }
            if (visiting.has(curr)) break;
            visiting.add(curr);
            chain.push(curr);
            curr = getParent(curr);
        }
        for (let i = chain.length - 1; i >= 0; i -= 1) {
            baseDepth += 1;
            depthMemo.set(chain[i], baseDepth);
        }
        return depthMemo.get(node) || 0;
    };

    const indexed = list.map((node, index) => ({
        node,
        depth: getDepth(node),
        index,
    }));
    indexed.sort((a, b) => (a.depth - b.depth) || (a.index - b.index));

    const selected = new Set();
    const out = [];
    for (let i = 0; i < indexed.length; i += 1) {
        const node = indexed[i].node;
        let hasSelectedAncestor = false;
        const visited = new Set();
        let anc = getParent(node);
        while (anc != null && !visited.has(anc)) {
            if (selected.has(anc)) {
                hasSelectedAncestor = true;
                break;
            }
            visited.add(anc);
            anc = getParent(anc);
        }
        if (!hasSelectedAncestor) {
            selected.add(node);
            out.push(node);
        }
    }
    return out;
}

/**
 * 将对话数据库内部模型 ID 格式化为人类可读名称
 * @param {string} rawId
 * @returns {string}
 */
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

const DB_MODEL_START_MARKER = Buffer.from([0xe2, 0x01]);
const DB_MODEL_ID_RE = /^(gemini|claude|gpt|o\d)[a-z0-9._-]+$/i;

/**
 * 从对话 .db 二进制缓冲中提取最后一个模型名称（原生倒序 lastIndexOf 扫描，与正向末匹配严格等价）
 * @param {Buffer | Uint8Array} buf
 * @returns {string}
 */
function extractModelFromDbBuffer(buf) {
    if (!buf || typeof buf.length !== "number" || buf.length < 11) return "";
    const view = Buffer.isBuffer(buf)
        ? buf
        : (ArrayBuffer.isView(buf)
            ? Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)
            : Buffer.from(buf));
    let pos = view.length - 11;
    while (pos >= 0) {
        const idx = view.lastIndexOf(DB_MODEL_START_MARKER, pos);
        if (idx < 0) break;
        const len = view[idx + 2];
        if (len >= 6 && len <= 64 && idx + 4 + len < view.length
            && view[idx + 3 + len] === 0xf2 && view[idx + 4 + len] === 0x01) {
            const candidate = view.toString("ascii", idx + 3, idx + 3 + len);
            if (DB_MODEL_ID_RE.test(candidate)) {
                return formatModelDisplayName(candidate);
            }
        }
        if (idx <= 0) break;
        pos = idx - 1;
    }
    return "";
}

module.exports = {
    DEFAULT_CONFIG,
    normalizeConfig,
    buildCursorFxPayload,
    safeInlineJson,
    mergeTitleBarOverlayOptions,
    extractConsoleMessageText,
    isValidRelaunchTimestamp,
    detectDarkFromSignals,
    dedupFolderRows,
    formatModelDisplayName,
    extractModelFromDbBuffer,
};
