use crate::patcher::{
    inspect_asar_with_options, repair_asar_with_fallback, staged_asar_path_in_plugin,
    AsarInspection,
};
use crate::paths::{
    custom_avatar_config_path, custom_avatar_plugin_root, detect_antigravity_host_ui_lang,
    detect_asar_path, gemini_config_dir, is_process_pid_alive_fast, plugin_root,
    quota_widget_config_path, quota_widget_plugin_root, quota_widget_standalone_root,
    relaunch_antigravity, shittim_config_path, CUSTOM_AVATAR_PLUGIN_ID, QUOTA_WIDGET_PLUGIN_ID,
};
use crate::plugin::{read_state, write_state};
use crate::updater::{check_and_apply_update, now_millis};
use anyhow::{Context, Result};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::thread;
use std::time::{Duration, UNIX_EPOCH};

const MAX_BODY_BYTES: usize = 256 * 1024;
const MAX_CONCURRENT_CONNS: usize = 32;
const CUSTOM_AVATAR_RELEASE_URL: &str =
    "https://github.com/LLYSH-HANNARI/antigravity-geminichat-avatar/releases/latest";
const QUOTA_WIDGET_RELEASE_URL: &str =
    "https://github.com/LLYSH-HANNARI/antigravity-shittim-quota-widget/releases/latest";

#[derive(Clone)]
struct CachedAsset {
    len: u64,
    mtime_nanos: u128,
    etag: String,
    bytes: Arc<Vec<u8>>,
    content_type: &'static str,
}

#[derive(Clone)]
struct CachedAsarInspection {
    path: PathBuf,
    len: u64,
    mtime_nanos: u128,
    inspection: AsarInspection,
}

static ASSET_CACHE: OnceLock<RwLock<HashMap<PathBuf, CachedAsset>>> = OnceLock::new();
static ASAR_INSPECTION_CACHE: OnceLock<RwLock<Option<CachedAsarInspection>>> = OnceLock::new();
static CONFIG_WRITE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn asset_cache() -> &'static RwLock<HashMap<PathBuf, CachedAsset>> {
    ASSET_CACHE.get_or_init(|| RwLock::new(HashMap::new()))
}

fn asar_inspection_cache() -> &'static RwLock<Option<CachedAsarInspection>> {
    ASAR_INSPECTION_CACHE.get_or_init(|| RwLock::new(None))
}

fn invalidate_asar_inspection_cache() {
    if let Ok(mut guard) = asar_inspection_cache().write() {
        *guard = None;
    }
}

fn read_asar_cache_key(asar_path: &Path) -> Option<(u64, u128)> {
    let meta = fs::metadata(asar_path).ok()?;
    let mtime_nanos = meta
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_nanos();
    Some((meta.len(), mtime_nanos))
}

/// 仅缓存已存在且解析成功的 AsarInspection（不缓存 pendingStagedRepair、错误态与不存在态；modified() 失败跳过缓存）
fn inspect_asar_cached_fast(asar_path: &Path) -> Result<AsarInspection> {
    let key_before = read_asar_cache_key(asar_path);
    if let Some((len, mtime_nanos)) = key_before {
        if let Ok(guard) = asar_inspection_cache().read() {
            if let Some(entry) = guard.as_ref() {
                if entry.path == asar_path
                    && entry.len == len
                    && entry.mtime_nanos == mtime_nanos
                {
                    return Ok(entry.inspection.clone());
                }
            }
        }
    }

    let info = inspect_asar_with_options(asar_path, false)?;
    if info.exists {
        if let Some((len, mtime_nanos)) = key_before {
            if read_asar_cache_key(asar_path) == Some((len, mtime_nanos)) {
                if let Ok(mut guard) = asar_inspection_cache().write() {
                    *guard = Some(CachedAsarInspection {
                        path: asar_path.to_path_buf(),
                        len,
                        mtime_nanos,
                        inspection: info.clone(),
                    });
                }
            }
        }
    }
    Ok(info)
}

fn config_write_lock() -> &'static Mutex<()> {
    CONFIG_WRITE_LOCK.get_or_init(|| Mutex::new(()))
}

struct ConnGuard(Arc<AtomicUsize>);

impl Drop for ConnGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

fn read_quota_widget_status() -> Value {
    let cfg_path_opt = quota_widget_config_path().ok();
    let cfg_exists = cfg_path_opt.as_ref().map(|p| p.exists()).unwrap_or(false);
    let lock_running = cfg_path_opt
        .as_ref()
        .and_then(|p| p.parent().map(|d| d.join(".app.lock")))
        .and_then(|lock_path| fs::read_to_string(lock_path).ok())
        .and_then(|raw| {
            serde_json::from_str::<Value>(&raw)
                .ok()
                .and_then(|v| v.get("pid").and_then(|p| p.as_u64()))
                .or_else(|| raw.trim().parse::<u64>().ok())
        })
        .map(|pid| pid <= u32::MAX as u64 && is_process_pid_alive_fast(pid as u32))
        .unwrap_or(false);

    let standalone_state = quota_widget_standalone_root()
        .ok()
        .map(|d| d.join("state.json"))
        .filter(|p| p.exists())
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let app_version = standalone_state
        .as_ref()
        .and_then(|v| v.get("version").and_then(|s| s.as_str()))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let standalone_detected = cfg_exists || standalone_state.is_some() || lock_running;
    let legacy_plugin_installed = quota_widget_plugin_root()
        .map(|p| p.join("plugin.json").exists())
        .unwrap_or(false);

    let installed = standalone_detected || legacy_plugin_installed;
    let mut plugin_enabled = installed;
    if !standalone_detected && legacy_plugin_installed {
        if let Ok(cfg_dir) = gemini_config_dir() {
            if let Ok(raw) = fs::read_to_string(cfg_dir.join("config.json")) {
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    if val
                        .get("plugins")
                        .and_then(|p| p.get(QUOTA_WIDGET_PLUGIN_ID))
                        .and_then(|e| e.get("enabled"))
                        .and_then(|b| b.as_bool())
                        == Some(false)
                    {
                        plugin_enabled = false;
                    }
                }
            }
        }
    }
    let cfg_val = if installed && plugin_enabled {
        cfg_path_opt
            .as_ref()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
    } else {
        None
    };
    let enabled = if installed && plugin_enabled {
        cfg_val
            .as_ref()
            .and_then(|v| v.get("enabled").and_then(|b| b.as_bool()))
            .unwrap_or(true)
    } else {
        false
    };
    let character_mode = cfg_val
        .as_ref()
        .and_then(|v| v.get("characterMode").and_then(|s| s.as_str()))
        .filter(|s| matches!(*s, "auto" | "arona" | "plana"))
        .unwrap_or("auto");
    let display_mode = cfg_val
        .as_ref()
        .and_then(|v| v.get("displayMode").and_then(|s| s.as_str()))
        .filter(|s| matches!(*s, "host" | "desktop"))
        .unwrap_or("host");
    json!({
        "installed": installed,
        "standalone": standalone_detected,
        "running": lock_running,
        "appVersion": app_version,
        "pluginEnabled": plugin_enabled,
        "enabled": enabled,
        "characterMode": character_mode,
        "displayMode": display_mode,
        "downloadUrl": QUOTA_WIDGET_RELEASE_URL,
    })
}

fn write_quota_widget_partial(partial: &Map<String, Value>) -> Result<()> {
    let cfg_path = quota_widget_config_path()?;
    let mut val = fs::read_to_string(&cfg_path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_else(|| {
            json!({
                "enabled": true,
                "characterMode": "auto",
                "displayMode": "host"
            })
        });
    if let Some(obj) = val.as_object_mut() {
        if let Some(v) = partial.get("enabled").and_then(|b| b.as_bool()) {
            obj.insert("enabled".to_string(), json!(v));
        }
        if let Some(c) = partial.get("characterMode").and_then(|s| s.as_str()) {
            if matches!(c, "auto" | "arona" | "plana") {
                obj.insert("characterMode".to_string(), json!(c));
            }
        }
        if let Some(d) = partial.get("displayMode").and_then(|s| s.as_str()) {
            if matches!(d, "host" | "desktop") {
                obj.insert("displayMode".to_string(), json!(d));
            }
        }
    }
    if let Some(parent) = cfg_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let serialized = serde_json::to_string_pretty(&val)?;
    let tmp = cfg_path.with_extension("json.tmp");
    fs::write(&tmp, &serialized)?;
    fs::rename(&tmp, &cfg_path).or_else(|_| fs::write(&cfg_path, &serialized))?;
    Ok(())
}

fn read_custom_avatar_status() -> Value {
    let installed = custom_avatar_plugin_root()
        .map(|p| p.join("plugin.json").exists())
        .unwrap_or(false);
    let mut plugin_enabled = installed;
    if installed {
        if let Ok(cfg_dir) = gemini_config_dir() {
            if let Ok(raw) = fs::read_to_string(cfg_dir.join("config.json")) {
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    if val
                        .get("plugins")
                        .and_then(|p| p.get(CUSTOM_AVATAR_PLUGIN_ID))
                        .and_then(|e| e.get("enabled"))
                        .and_then(|b| b.as_bool())
                        == Some(false)
                    {
                        plugin_enabled = false;
                    }
                }
            }
        }
    }
    let enabled = if installed && plugin_enabled {
        custom_avatar_config_path()
            .ok()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .and_then(|v| v.get("enabled").and_then(|b| b.as_bool()))
            .unwrap_or(true)
    } else {
        false
    };
    json!({
        "installed": installed,
        "pluginEnabled": plugin_enabled,
        "enabled": enabled,
        "downloadUrl": CUSTOM_AVATAR_RELEASE_URL,
    })
}

fn write_custom_avatar_enabled(enabled: bool) -> Result<()> {
    let cfg_path = custom_avatar_config_path()?;
    let mut val = fs::read_to_string(&cfg_path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_else(|| {
            json!({
                "enabled": enabled,
                "avatarSize": 42,
                "speakerName": "Gemini",
                "showModelName": true,
                "perModelEnabled": false,
                "defaultAvatarFile": "",
                "modelSettings": {}
            })
        });
    if let Some(obj) = val.as_object_mut() {
        obj.insert("enabled".to_string(), json!(enabled));
    }
    if let Some(parent) = cfg_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let serialized = serde_json::to_string_pretty(&val)?;
    let tmp = cfg_path.with_extension("json.tmp");
    fs::write(&tmp, &serialized)?;
    fs::rename(&tmp, &cfg_path).or_else(|_| fs::write(&cfg_path, &serialized))?;
    Ok(())
}

fn open_external_url(url: &str) -> Result<()> {
    let lang = detect_antigravity_host_ui_lang();
    if !url.starts_with("https://github.com/LLYSH-HANNARI/")
        || url.chars().any(|c| {
            c.is_control()
                || c.is_whitespace()
                || matches!(c, '&' | '|' | ';' | '<' | '>' | '"' | '\'' | '`' | '$' | '^' | '%')
        })
    {
        anyhow::bail!(
            "{}",
            lang.pick(
                "不支持的外部链接",
                "サポートされていない外部リンクです",
                "Unsupported external link",
            )
        );
    }
    #[cfg(target_os = "windows")]
    {
        use crate::paths::CREATE_NO_WINDOW;
        use std::os::windows::process::CommandExt;
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(url).spawn()?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open").arg(url).spawn()?;
    }
    Ok(())
}

struct SidecarConfig {
    token: Option<String>,
}

fn default_shittim_config() -> Value {
    json!({
        "bootEnabled": true,
        "shortcut": "Ctrl+Shift+A",
        "shortcutVersion": 2,
        "backgroundMode": "auto",
        "backgroundOpacity": 0.60,
        "uiPanelOpacity": 0.88,
        "glassLevel": "standard",
        "showGeminiAvatar": true,
        "showComposerDoodles": true,
        "showThemeDecorations": true,
        "sidebarAnimation": "smart",
        "cursorFxEnabled": true,
        "cursorFxClickEnabled": true,
        "cursorFxTrailEnabled": true,
        "cursorFxTrailAlways": false,
        "cursorFxColorMode": "auto",
        "cursorFxCustomColor": "#4ca7ff",
        "cursorFxScale": 1.0,
        "cursorFxOpacity": 0.90
    })
}

fn normalize_shittim_config(raw: &Value) -> Value {
    let mut cfg = default_shittim_config();
    let Some(dst) = cfg.as_object_mut() else {
        return cfg;
    };
    if let Some(src) = raw.as_object() {
        for (k, v) in src {
            dst.insert(k.clone(), v.clone());
        }
    }
    if !dst.get("bootEnabled").and_then(|v| v.as_bool()).is_some() {
        dst.insert("bootEnabled".to_string(), json!(true));
    }
    let bg_mode = dst
        .get("backgroundMode")
        .and_then(|v| v.as_str())
        .unwrap_or("auto");
    if !matches!(bg_mode, "auto" | "day" | "night" | "off") {
        dst.insert("backgroundMode".to_string(), json!("auto"));
    }
    let bg_op = dst
        .get("backgroundOpacity")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.60);
    let bg_op_clamped = ((bg_op.clamp(0.05, 1.0)) * 100.0).round() / 100.0;
    dst.insert("backgroundOpacity".to_string(), json!(bg_op_clamped));

    let ui_op = dst
        .get("uiPanelOpacity")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.88);
    let ui_op_clamped = ((ui_op.clamp(0.0, 1.0)) * 100.0).round() / 100.0;
    dst.insert("uiPanelOpacity".to_string(), json!(ui_op_clamped));

    let glass = dst
        .get("glassLevel")
        .and_then(|v| v.as_str())
        .unwrap_or("standard");
    if !matches!(glass, "standard" | "lite") {
        dst.insert("glassLevel".to_string(), json!("standard"));
    }
    let sidebar_anim = dst
        .get("sidebarAnimation")
        .and_then(|v| v.as_str())
        .unwrap_or("smart");
    if !matches!(sidebar_anim, "off" | "lite" | "smart" | "full" | "unleashed") {
        dst.insert("sidebarAnimation".to_string(), json!("smart"));
    }

    if dst.get("cursorFxEnabled").and_then(|v| v.as_bool()).is_none() {
        dst.insert("cursorFxEnabled".to_string(), json!(true));
    }
    if dst.get("cursorFxClickEnabled").and_then(|v| v.as_bool()).is_none() {
        dst.insert("cursorFxClickEnabled".to_string(), json!(true));
    }
    if dst.get("cursorFxTrailEnabled").and_then(|v| v.as_bool()).is_none() {
        dst.insert("cursorFxTrailEnabled".to_string(), json!(true));
    }
    if dst.get("cursorFxTrailAlways").and_then(|v| v.as_bool()).is_none() {
        dst.insert("cursorFxTrailAlways".to_string(), json!(false));
    }
    let fx_color_mode = dst
        .get("cursorFxColorMode")
        .and_then(|v| v.as_str())
        .unwrap_or("auto");
    if !matches!(fx_color_mode, "auto" | "arona" | "plana" | "custom") {
        dst.insert("cursorFxColorMode".to_string(), json!("auto"));
    }
    let fx_custom_color = dst
        .get("cursorFxCustomColor")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .unwrap_or("#4ca7ff");
    let valid_hex = fx_custom_color.len() == 7
        && fx_custom_color.starts_with('#')
        && fx_custom_color[1..].bytes().all(|b| b.is_ascii_hexdigit());
    dst.insert(
        "cursorFxCustomColor".to_string(),
        json!(if valid_hex {
            fx_custom_color.to_ascii_lowercase()
        } else {
            "#4ca7ff".to_string()
        }),
    );
    let fx_scale = dst
        .get("cursorFxScale")
        .and_then(|v| v.as_f64())
        .unwrap_or(1.0);
    let fx_scale_clamped = ((fx_scale.clamp(0.5, 1.8)) * 100.0).round() / 100.0;
    dst.insert("cursorFxScale".to_string(), json!(fx_scale_clamped));
    let fx_opacity = dst
        .get("cursorFxOpacity")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.90);
    let fx_opacity_clamped = ((fx_opacity.clamp(0.2, 1.0)) * 100.0).round() / 100.0;
    dst.insert("cursorFxOpacity".to_string(), json!(fx_opacity_clamped));
    cfg
}

fn read_shittim_config() -> Value {
    let Ok(cfg_path) = shittim_config_path() else {
        return default_shittim_config();
    };
    if let Ok(raw) = fs::read_to_string(&cfg_path) {
        if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
            return normalize_shittim_config(&parsed);
        }
    }
    default_shittim_config()
}

fn write_merged_shittim_config(partial: &Map<String, Value>) -> Result<Value> {
    let _lock = config_write_lock().lock().unwrap_or_else(|e| e.into_inner());
    let mut cur = read_shittim_config();
    if let Some(obj) = cur.as_object_mut() {
        for (k, v) in partial {
            obj.insert(k.clone(), v.clone());
        }
    }
    let normalized = normalize_shittim_config(&cur);
    let cfg_path = shittim_config_path()?;
    if let Some(parent) = cfg_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let serialized = serde_json::to_string_pretty(&normalized)?;
    let tmp_path = cfg_path.with_extension("json.tmp");
    fs::write(&tmp_path, &serialized)?;
    fs::rename(&tmp_path, &cfg_path).or_else(|_| fs::write(&cfg_path, &serialized))?;
    Ok(normalized)
}

fn detect_host_is_dark() -> bool {
    if let Ok(cfg_dir) = gemini_config_dir() {
        let path = cfg_dir.join("config.json");
        if let Ok(raw) = fs::read_to_string(path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                let mode = val
                    .get("userSettings")
                    .and_then(|u| u.get("themeMode"))
                    .and_then(|t| t.as_str())
                    .unwrap_or("");
                if mode.contains("LIGHT") {
                    return false;
                }
                if mode.contains("DARK") {
                    return true;
                }
            }
        }
    }
    true
}

fn resolve_sidecar_html(root: &Path) -> Result<Vec<u8>> {
    let state = read_state(root);
    let mut candidates = Vec::new();
    if let Some(dev_repo) = state.dev_repo_root.as_deref() {
        if !dev_repo.trim().is_empty() {
            candidates.push(
                PathBuf::from(dev_repo)
                    .join("adapters")
                    .join("antigravity")
                    .join("sidecar-panel.html"),
            );
        }
    }
    candidates.push(root.join("runtime").join("sidecar-panel.html"));
    candidates.push(root.join("backup").join("sidecar-panel.html"));

    for p in candidates {
        if p.exists() {
            let lang = detect_antigravity_host_ui_lang();
            return fs::read(&p).with_context(|| {
                format!(
                    "{} {}",
                    lang.pick("读取失败:", "読み込みに失敗しました:", "Failed to read:"),
                    p.display()
                )
            });
        }
    }
    let lang = detect_antigravity_host_ui_lang();
    let html = lang.pick(
        "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"></head><body style=\"font-family:sans-serif;padding:16px;\">未找到什亭之匣控制面板页面（sidecar-panel.html），请重新安装或修复插件。</body></html>",
        "<!DOCTYPE html><html lang=\"ja\"><head><meta charset=\"utf-8\"></head><body style=\"font-family:sans-serif;padding:16px;\">シッテムの箱コントロールパネル（sidecar-panel.html）が見つかりませんでした。プラグインを再インストールまたは修復してください。</body></html>",
        "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"></head><body style=\"font-family:sans-serif;padding:16px;\">Shittim Chest sidecar panel (sidecar-panel.html) was not found. Please reinstall or repair the plugin.</body></html>",
    );
    Ok(html.as_bytes().to_vec())
}

fn read_cached_asset(path: &Path, content_type: &'static str) -> Result<CachedAsset> {
    let meta = fs::metadata(path)?;
    let len = meta.len();
    let mtime_nanos = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    if let Ok(cache) = asset_cache().read() {
        if let Some(entry) = cache.get(path) {
            if entry.len == len && entry.mtime_nanos == mtime_nanos && entry.content_type == content_type {
                return Ok(entry.clone());
            }
        }
    }
    let data = Arc::new(fs::read(path)?);
    let etag = format!("\"{len:x}-{mtime_nanos:x}\"");
    let entry = CachedAsset {
        len,
        mtime_nanos,
        etag,
        bytes: data,
        content_type,
    };
    if let Ok(mut cache) = asset_cache().write() {
        if cache.len() >= 128 {
            cache.clear();
        }
        cache.insert(path.to_path_buf(), entry.clone());
    }
    Ok(entry)
}

fn resolve_cursor_fx_runtime_js(root: &Path) -> Option<CachedAsset> {
    let state = read_state(root);
    let mut candidates = Vec::new();
    if let Some(dev_repo) = state.dev_repo_root.as_deref() {
        if !dev_repo.trim().is_empty() {
            candidates.push(
                PathBuf::from(dev_repo)
                    .join("core")
                    .join("fx")
                    .join("cursor-fx.runtime.js"),
            );
        }
    }
    candidates.push(root.join("runtime").join("cursor-fx.runtime.js"));
    candidates.push(root.join("backup").join("cursor-fx.runtime.js"));

    for p in candidates {
        if p.exists() && p.is_file() {
            if let Ok(asset) = read_cached_asset(&p, "application/javascript; charset=utf-8") {
                return Some(asset);
            }
        }
    }
    None
}

fn resolve_preload_js() -> Vec<u8> {
    if let Ok(cfg_dir) = gemini_config_dir() {
        let sdk_preload = cfg_dir.join("node_modules").join("sidecar_sdk").join("preload.js");
        if let Ok(bytes) = fs::read(sdk_preload) {
            return bytes;
        }
    }
    // 内置最小兼容桥接（无 sidecar_sdk 时的兜底）
    br#"(function(){var t=new URLSearchParams(window.location.search).get('token');window.sidecar={fetch:function(u,o){o=o||{};var h=new Headers(o.headers||{});h.set('Content-Type','application/json');if(t)h.set('X-Sidecar-Token',t);return fetch(u,Object.assign({},o,{headers:h}));}};})();"#.to_vec()
}

fn percent_decode(input: &str) -> Result<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                anyhow::bail!("非法 URL 编码");
            }
            let hex_str = std::str::from_utf8(&bytes[i + 1..i + 3])?;
            let val = u8::from_str_radix(hex_str, 16)?;
            out.push(val);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).context("文件名不是合法 UTF-8")
}

fn is_safe_asset_name(name: &str) -> bool {
    if name.is_empty()
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
        || name.contains('\0')
        || name.contains(':')
        || name.starts_with('.')
        || name.ends_with('.')
        || name.trim() != name
    {
        return false;
    }
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    !matches!(
        stem.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn resolve_asset_bytes(root: &Path, encoded_name: &str) -> Result<Option<CachedAsset>> {
    let name = percent_decode(encoded_name)?;
    if !is_safe_asset_name(&name) {
        anyhow::bail!("非法素材路径");
    }

    let state = read_state(root);
    let mut dirs = Vec::new();
    if let Some(dev_repo) = state.dev_repo_root.as_deref() {
        if !dev_repo.trim().is_empty() {
            dirs.push(PathBuf::from(dev_repo).join("core").join("assets"));
        }
    }
    dirs.push(root.join("runtime").join("assets"));
    dirs.push(root.join("backup").join("assets"));

    let lower = name.to_ascii_lowercase();
    let mime = if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else {
        "image/png"
    };

    for dir in dirs {
        let p = dir.join(&name);
        if p.exists() && p.is_file() {
            return Ok(Some(read_cached_asset(&p, mime)?));
        }
    }
    Ok(None)
}

fn send_cacheable_response(
    stream: &mut TcpStream,
    req_headers: &HashMap<String, String>,
    asset: &CachedAsset,
) {
    if let Some(inm) = req_headers.get("if-none-match") {
        if inm.trim() == asset.etag {
            let header = format!(
                "HTTP/1.1 304 Not Modified\r\nETag: {}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
                asset.etag
            );
            let _ = stream.write_all(header.as_bytes());
            let _ = stream.flush();
            return;
        }
    }
    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: {}\r\nETag: {}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
        asset.content_type,
        asset.bytes.len(),
        asset.etag
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(&asset.bytes);
    let _ = stream.flush();
}

fn send_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn send_json(stream: &mut TcpStream, status: &str, val: &Value) {
    let body = serde_json::to_vec(val).unwrap_or_else(|_| b"{}".to_vec());
    send_response(stream, status, "application/json; charset=utf-8", &body);
}

fn parse_query_params(query: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let mut kv = pair.splitn(2, '=');
        let k = kv.next().unwrap_or("");
        let v = kv.next().unwrap_or("");
        if let (Ok(dk), Ok(dv)) = (percent_decode(k), percent_decode(v)) {
            map.insert(dk.to_ascii_lowercase(), dv);
        }
    }
    map
}

fn handle_client(mut stream: TcpStream, cfg: Arc<SidecarConfig>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));

    let mut raw = Vec::new();
    let mut buf = [0u8; 4096];
    let mut header_end = None;

    loop {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                raw.extend_from_slice(&buf[..n]);
                if raw.len() > MAX_BODY_BYTES + 16 * 1024 {
                    let lang = detect_antigravity_host_ui_lang();
                    send_json(
                        &mut stream,
                        "413 Payload Too Large",
                        &json!({
                            "error": lang.pick(
                                "请求体过大",
                                "リクエストサイズが大きすぎます",
                                "Request payload too large",
                            )
                        }),
                    );
                    return;
                }
                if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                    header_end = Some(pos + 4);
                    break;
                }
            }
            Err(_) => return,
        }
    }

    let Some(hdr_end) = header_end else {
        return;
    };
    let hdr_text = String::from_utf8_lossy(&raw[..hdr_end]).into_owned();
    let mut lines = hdr_text.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut req_parts = request_line.split_whitespace();
    let method = req_parts.next().unwrap_or("GET").to_ascii_uppercase();
    let target = req_parts.next().unwrap_or("/").to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    let content_len = headers
        .get("content-length")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(0)
        .min(MAX_BODY_BYTES);

    while raw.len() < hdr_end + content_len {
        match stream.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => raw.extend_from_slice(&buf[..n]),
        }
    }
    let body_slice = &raw[hdr_end..raw.len().min(hdr_end + content_len)];

    let (path_only, query_str) = target.split_once('?').unwrap_or((&target, ""));
    let query_params = parse_query_params(query_str);

    let lang = detect_antigravity_host_ui_lang();

    // 校验 X-Sidecar-Token（所有非 GET 请求和 /api/* 请求均强制鉴权）
    if let Some(expected) = cfg.token.as_deref() {
        if !expected.is_empty() && (method != "GET" || path_only.starts_with("/api/")) {
            let provided = headers
                .get("x-sidecar-token")
                .map(|s| s.as_str())
                .or_else(|| query_params.get("token").map(|s| s.as_str()))
                .unwrap_or("");
            if provided != expected {
                send_json(
                    &mut stream,
                    "401 Unauthorized",
                    &json!({
                        "error": lang.pick("未授权的请求", "認証されていないリクエストです", "Unauthorized")
                    }),
                );
                return;
            }
        }
    }

    let Ok(root) = plugin_root() else {
        send_json(
            &mut stream,
            "500 Internal Server Error",
            &json!({
                "error": lang.pick(
                    "无法定位插件根目录",
                    "プラグインのルートディレクトリを取得できませんでした",
                    "Plugin root unavailable",
                )
            }),
        );
        return;
    };

    match (method.as_str(), path_only) {
        ("GET", "/") | ("GET", "/index.html") => match resolve_sidecar_html(&root) {
            Ok(html) => send_response(&mut stream, "200 OK", "text/html; charset=utf-8", &html),
            Err(e) => send_json(&mut stream, "500 Internal Server Error", &json!({"error": e.to_string()})),
        },
        ("GET", "/preload.js") => {
            let js = resolve_preload_js();
            send_response(&mut stream, "200 OK", "application/javascript; charset=utf-8", &js);
        }
        ("GET", "/cursor-fx.runtime.js") => match resolve_cursor_fx_runtime_js(&root) {
            Some(asset) => send_cacheable_response(&mut stream, &headers, &asset),
            None => send_response(&mut stream, "404 Not Found", "text/plain", b"Not found"),
        },
        ("GET", p) if p.starts_with("/assets/") => {
            let name = &p["/assets/".len()..];
            match resolve_asset_bytes(&root, name) {
                Ok(Some(asset)) => send_cacheable_response(&mut stream, &headers, &asset),
                Ok(None) => send_response(&mut stream, "404 Not Found", "text/plain", b"Not found"),
                Err(_) => send_response(&mut stream, "400 Bad Request", "text/plain", b"Bad request"),
            }
        }
        ("GET", "/api/state") => {
            let mut st = read_state(&root);
            let is_dev_mode = st
                .dev_repo_root
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false);
            let mut update_val = serde_json::to_value(&st).unwrap_or_else(|_| json!({}));
            if let Some(obj) = update_val.as_object_mut() {
                obj.insert("isDevMode".to_string(), json!(is_dev_mode));
            }
            let _ = &mut st;
            let custom_avatar = read_custom_avatar_status();
            let quota_widget = read_quota_widget_status();
            let asar_status = build_asar_status_json(&root);
            send_json(
                &mut stream,
                "200 OK",
                &json!({
                    "ok": true,
                    "config": read_shittim_config(),
                    "customAvatar": custom_avatar,
                    "quotaWidget": quota_widget,
                    "updateState": update_val,
                    "asarStatus": asar_status,
                    "hostIsDark": detect_host_is_dark(),
                    "hostLocale": lang.code(),
                }),
            );
        }
        ("POST", "/api/config") => {
            let parsed: Value = serde_json::from_slice(body_slice).unwrap_or_else(|_| json!({}));
            let partial = parsed.as_object().cloned().unwrap_or_default();
            let turning_on_shittim_avatar = partial.get("showGeminiAvatar").and_then(|b| b.as_bool()) == Some(true);
            match write_merged_shittim_config(&partial) {
                Ok(next_cfg) => {
                    if turning_on_shittim_avatar {
                        let status = read_custom_avatar_status();
                        if status.get("installed").and_then(|v| v.as_bool()) == Some(true)
                            && status.get("pluginEnabled").and_then(|v| v.as_bool()) == Some(true)
                        {
                            let _ = write_custom_avatar_enabled(false);
                        }
                    }
                    send_json(
                        &mut stream,
                        "200 OK",
                        &json!({
                            "ok": true,
                            "config": next_cfg,
                            "customAvatar": read_custom_avatar_status()
                        }),
                    );
                }
                Err(e) => send_json(
                    &mut stream,
                    "500 Internal Server Error",
                    &json!({
                        "ok": false,
                        "error": format!(
                            "{} {e}",
                            lang.pick(
                                "保存什亭之匣配置失败:",
                                "シッテムの箱の設定保存に失敗しました:",
                                "Failed to save Shittim Chest settings:",
                            )
                        )
                    }),
                ),
            }
        }
        ("POST", "/api/custom-avatar") => {
            let parsed: Value = serde_json::from_slice(body_slice).unwrap_or_else(|_| json!({}));
            let target_enabled = parsed
                .get("enabled")
                .and_then(|b| b.as_bool())
                .unwrap_or(false);
            let status = read_custom_avatar_status();
            let installed = status.get("installed").and_then(|v| v.as_bool()) == Some(true);
            let plugin_enabled = status.get("pluginEnabled").and_then(|v| v.as_bool()) == Some(true);
            if !installed || !plugin_enabled {
                let err_msg = if !installed {
                    lang.pick(
                        "未检测到 antigravity-geminichat-avatar 插件",
                        "antigravity-geminichat-avatar プラグインが検出されませんでした",
                        "Plugin antigravity-geminichat-avatar was not detected",
                    )
                } else {
                    lang.pick(
                        "antigravity-geminichat-avatar 插件已在插件页被禁用",
                        "antigravity-geminichat-avatar プラグインはプラグインページで無効化されています",
                        "Plugin antigravity-geminichat-avatar is disabled on the Plugins page",
                    )
                };
                send_json(
                    &mut stream,
                    "400 Bad Request",
                    &json!({
                        "ok": false,
                        "error": err_msg,
                        "customAvatar": status
                    }),
                );
                return;
            }
            if let Err(e) = write_custom_avatar_enabled(target_enabled) {
                send_json(
                    &mut stream,
                    "500 Internal Server Error",
                    &json!({
                        "ok": false,
                        "error": format!(
                            "{} {e}",
                            lang.pick(
                                "更新自定义头像配置失败:",
                                "カスタムアバター設定の更新に失敗しました:",
                                "Failed to update custom avatar settings:",
                            )
                        )
                    }),
                );
                return;
            }
            let mut partial = Map::new();
            partial.insert("showGeminiAvatar".to_string(), json!(!target_enabled));
            match write_merged_shittim_config(&partial) {
                Ok(next_cfg) => send_json(
                    &mut stream,
                    "200 OK",
                    &json!({
                        "ok": true,
                        "config": next_cfg,
                        "customAvatar": read_custom_avatar_status()
                    }),
                ),
                Err(e) => send_json(
                    &mut stream,
                    "500 Internal Server Error",
                    &json!({
                        "ok": false,
                        "error": format!(
                            "{} {e}",
                            lang.pick(
                                "同步什亭之匣头像配置失败:",
                                "シッテムの箱のアバター設定同期に失敗しました:",
                                "Failed to sync Shittim Chest avatar settings:",
                            )
                        )
                    }),
                ),
            }
        }
        ("POST", "/api/quota-widget") => {
            let parsed: Value = serde_json::from_slice(body_slice).unwrap_or_else(|_| json!({}));
            let partial = parsed.as_object().cloned().unwrap_or_default();
            let status = read_quota_widget_status();
            let installed = status.get("installed").and_then(|v| v.as_bool()) == Some(true);
            let plugin_enabled = status.get("pluginEnabled").and_then(|v| v.as_bool()) == Some(true);
            if !installed || !plugin_enabled {
                let err_msg = if !installed {
                    lang.pick(
                        "未检测到 antigravity-shittim-quota-widget 插件",
                        "antigravity-shittim-quota-widget プラグインが検出されませんでした",
                        "Plugin antigravity-shittim-quota-widget was not detected",
                    )
                } else {
                    lang.pick(
                        "antigravity-shittim-quota-widget 插件已在插件页被禁用",
                        "antigravity-shittim-quota-widget プラグインはプラグインページで無効化されています",
                        "Plugin antigravity-shittim-quota-widget is disabled on the Plugins page",
                    )
                };
                send_json(
                    &mut stream,
                    "400 Bad Request",
                    &json!({
                        "ok": false,
                        "error": err_msg,
                        "quotaWidget": status
                    }),
                );
                return;
            }
            if let Err(e) = write_quota_widget_partial(&partial) {
                send_json(
                    &mut stream,
                    "500 Internal Server Error",
                    &json!({
                        "ok": false,
                        "error": format!(
                            "{} {e}",
                            lang.pick(
                                "保存额度挂件配置失败:",
                                "クォータウィジェット設定の保存に失敗しました:",
                                "Failed to save quota widget settings:",
                            )
                        )
                    }),
                );
                return;
            }
            send_json(
                &mut stream,
                "200 OK",
                &json!({
                    "ok": true,
                    "quotaWidget": read_quota_widget_status()
                }),
            );
        }
        ("POST", "/api/open-url") => {
            let parsed: Value = serde_json::from_slice(body_slice).unwrap_or_else(|_| json!({}));
            let url = parsed.get("url").and_then(|s| s.as_str()).unwrap_or("");
            match open_external_url(url) {
                Ok(()) => send_json(&mut stream, "200 OK", &json!({ "ok": true })),
                Err(e) => send_json(&mut stream, "400 Bad Request", &json!({ "ok": false, "error": e.to_string() })),
            }
        }
        ("POST", "/api/update/config") => {
            let parsed: Value = serde_json::from_slice(body_slice).unwrap_or_else(|_| json!({}));
            let mut st = read_state(&root);
            if let Some(v) = parsed.get("autoUpdate").and_then(|b| b.as_bool()) {
                st.auto_update = v;
            }
            if let Some(m) = parsed.get("mirrorPrefix").and_then(|s| s.as_str()) {
                st.mirror_prefix = m.trim().to_string();
            }
            if let Err(e) = write_state(&root, &st) {
                send_json(
                    &mut stream,
                    "500 Internal Server Error",
                    &json!({
                        "ok": false,
                        "error": format!(
                            "{} {e}",
                            lang.pick(
                                "保存自动更新配置失败:",
                                "自動更新設定の保存に失敗しました:",
                                "Failed to save auto-update settings:",
                            )
                        )
                    }),
                );
                return;
            }
            send_json(&mut stream, "200 OK", &json!({ "ok": true, "updateState": st }));
        }
        ("POST", "/api/update/check") => match check_and_apply_update(false, true, None) {
            Ok(res) => {
                let st = read_state(&root);
                send_json(&mut stream, "200 OK", &json!({ "ok": true, "result": res, "updateState": st }));
            }
            Err(e) => {
                let st = read_state(&root);
                send_json(
                    &mut stream,
                    "200 OK",
                    &json!({
                        "ok": false,
                        "error": format!(
                            "{} {e:#}",
                            lang.pick(
                                "检查更新失败:",
                                "アップデートの確認に失敗しました:",
                                "Update check failed:",
                            )
                        ),
                        "updateState": st
                    }),
                );
            }
        },
        ("POST", "/api/repair-asar") => match detect_asar_path(None) {
            Ok(asar_path) => {
                let repair_res = repair_asar_with_fallback(&asar_path, &root);
                // 修复操作后无条件清空 ASAR 巡检缓存，避免同粒度 mtime 下读取旧态
                invalidate_asar_inspection_cache();
                match repair_res {
                    Ok(report) => {
                        if report.write_mode != "staged" {
                            let mut st = read_state(&root);
                            st.last_repaired_fingerprint = Some(report.sha256.clone());
                            let _ = write_state(&root, &st);
                        }
                        let mode = if report.write_mode == "staged" {
                            "staged"
                        } else {
                            "in-place"
                        };
                        let msg = if mode == "staged" {
                            lang.pick(
                                "已生成暂存 ASAR 补丁，重启 Antigravity 后自动生效",
                                "ステージング済みの ASAR パッチを作成しました。Antigravity を再起動すると自動で反映されます",
                                "Staged ASAR patch prepared. Restart Antigravity to apply it automatically",
                            )
                        } else {
                            lang.pick(
                                "ASAR 引导层修复成功，重启 Antigravity 后生效",
                                "ASAR ブート層の修復が完了しました。Antigravity を再起動すると反映されます",
                                "ASAR loader repaired successfully. Restart Antigravity to apply",
                            )
                        };
                        send_json(
                            &mut stream,
                            "200 OK",
                            &json!({
                                "ok": true,
                                "mode": mode,
                                "message": msg,
                                "report": report,
                                "asarStatus": build_asar_status_json(&root),
                            }),
                        );
                    }
                    Err(e) => {
                        send_json(
                            &mut stream,
                            "200 OK",
                            &json!({
                                "ok": false,
                                "error": format!(
                                    "{} {e:#}",
                                    lang.pick(
                                        "修复 app.asar 失败:",
                                        "app.asar の修復に失敗しました:",
                                        "Failed to repair app.asar:",
                                    )
                                ),
                                "asarStatus": build_asar_status_json(&root),
                            }),
                        );
                    }
                }
            }
            Err(e) => {
                invalidate_asar_inspection_cache();
                send_json(
                    &mut stream,
                    "200 OK",
                    &json!({
                        "ok": false,
                        "error": format!(
                            "{} {e:#}",
                            lang.pick(
                                "未能定位 app.asar:",
                                "app.asar のパスを特定できませんでした:",
                                "Could not locate app.asar:",
                            )
                        ),
                        "asarStatus": build_asar_status_json(&root),
                    }),
                );
            }
        },
        ("POST", "/api/relaunch") => {
            let req_path = root.join(".relaunch-request");
            let _ = fs::write(&req_path, now_millis().to_string());
            send_json(
                &mut stream,
                "200 OK",
                &json!({
                    "ok": true,
                    "message": lang.pick(
                        "正在重启 Antigravity...",
                        "Antigravity を再起動しています...",
                        "Restarting Antigravity...",
                    )
                }),
            );
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(1600));
                if req_path.exists() {
                    let _ = fs::remove_file(&req_path);
                    if let Ok(asar_path) = detect_asar_path(None) {
                        let _ = relaunch_antigravity(&asar_path, |_| {});
                    }
                }
            });
        }
        _ => send_response(&mut stream, "404 Not Found", "text/plain", b"Not found"),
    }
}

fn build_asar_status_json(root: &Path) -> Value {
    let pending_plugin_staged = staged_asar_path_in_plugin(root).exists();
    match detect_asar_path(None) {
        Ok(asar_path) => {
            let pending_legacy_staged =
                Path::new(&format!("{}.shittim-staged", asar_path.display())).exists();
            let pending_staged_repair = pending_plugin_staged || pending_legacy_staged;
            match inspect_asar_cached_fast(&asar_path) {
                Ok(info) => json!({
                    "exists": info.exists,
                    "patched": info.patched,
                    "loaderVersion": info.loader_version,
                    "appVersion": info.app_version,
                    "pendingStagedRepair": pending_staged_repair,
                }),
                Err(err) => json!({
                    "exists": asar_path.exists(),
                    "patched": false,
                    "loaderVersion": Value::Null,
                    "appVersion": Value::Null,
                    "pendingStagedRepair": pending_staged_repair,
                    "error": err.to_string(),
                }),
            }
        }
        Err(err) => json!({
            "exists": false,
            "patched": false,
            "loaderVersion": Value::Null,
            "appVersion": Value::Null,
            "pendingStagedRepair": pending_plugin_staged,
            "error": err.to_string(),
        }),
    }
}

/// 启动 Sidecar 本地 HTTP 服务器（由 Antigravity 宿主通过 sidecar.json 托管）
pub fn run_sidecar_server(port_override: Option<u16>, token_override: Option<String>) -> Result<()> {
    let port = port_override
        .or_else(|| {
            env::var("ANTIGRAVITY_SIDECAR_WEB_PORT")
                .ok()
                .and_then(|s| s.trim().parse::<u16>().ok())
        })
        .unwrap_or(0);
    let token = token_override
        .or_else(|| env::var("ANTIGRAVITY_SIDECAR_UI_TOKEN").ok())
        .filter(|s| !s.trim().is_empty());

    let listener = TcpListener::bind(("127.0.0.1", port))
        .with_context(|| format!("Sidecar 监听 127.0.0.1:{port} 失败"))?;
    let local_addr = listener.local_addr()?;
    println!("[sidecar] listening on 127.0.0.1:{}", local_addr.port());
    let _ = std::io::stdout().flush();

    let cfg = Arc::new(SidecarConfig { token });
    let active_conns = Arc::new(AtomicUsize::new(0));
    for mut stream in listener.incoming().flatten() {
        let cur = active_conns.fetch_add(1, Ordering::AcqRel);
        if cur >= MAX_CONCURRENT_CONNS {
            active_conns.fetch_sub(1, Ordering::AcqRel);
            send_response(
                &mut stream,
                "503 Service Unavailable",
                "text/plain",
                b"Too many concurrent connections",
            );
            continue;
        }
        let cfg_clone = Arc::clone(&cfg);
        let guard = ConnGuard(Arc::clone(&active_conns));
        thread::spawn(move || {
            let _guard = guard;
            handle_client(stream, cfg_clone);
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    static ENV_TEST_LOCK: Mutex<()> = Mutex::new(());

    fn send_raw_http(port: u16, req: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(req.as_bytes()).unwrap();
        stream.flush().unwrap();
        let mut resp = String::new();
        let _ = stream.read_to_string(&mut resp);
        resp
    }

    #[test]
    fn sidecar_http_auth_assets_traversal_and_config_sync() {
        let _guard = ENV_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let base = env::temp_dir().join(format!("shittim_sidecar_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let root = base.join("plugin");
        let user_data = base.join("userdata");
        fs::create_dir_all(root.join("runtime").join("assets")).unwrap();
        fs::create_dir_all(&user_data).unwrap();

        fs::write(root.join("runtime").join("sidecar-panel.html"), b"<html>ok</html>").unwrap();
        fs::write(root.join("runtime").join("assets").join("schale-mark.png"), b"PNGDATA").unwrap();
        fs::write(user_data.join("app_storage.json"), br#"{"agy.locale":"ja-JP"}"#).unwrap();

        env::set_var("AG_SHITTIM_PLUGIN_ROOT", &root);
        env::set_var("AG_SHITTIM_USER_DATA_DIR", &user_data);

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let cfg = Arc::new(SidecarConfig {
            token: Some("secret-tok".to_string()),
        });
        thread::spawn(move || {
            for s in listener.incoming().flatten().take(6) {
                let c = Arc::clone(&cfg);
                thread::spawn(move || handle_client(s, c));
            }
        });

        // 1. 无 token 访问 /api/state -> 401
        let r1 = send_raw_http(port, "GET /api/state HTTP/1.1\r\nHost: localhost\r\n\r\n");
        assert!(r1.starts_with("HTTP/1.1 401"));

        // 2. 带 token 访问 /assets/schale-mark.png -> 200 + ETag
        let r2 = send_raw_http(port, "GET /assets/schale-mark.png HTTP/1.1\r\nHost: localhost\r\n\r\n");
        assert!(r2.starts_with("HTTP/1.1 200"));
        assert!(r2.ends_with("PNGDATA"));
        let etag_line = r2
            .lines()
            .find(|l| l.to_ascii_lowercase().starts_with("etag:"))
            .unwrap();
        let etag_val = etag_line.split_once(':').unwrap().1.trim();
        let r2_304 = send_raw_http(
            port,
            &format!("GET /assets/schale-mark.png HTTP/1.1\r\nHost: localhost\r\nIf-None-Match: {etag_val}\r\n\r\n"),
        );
        assert!(r2_304.starts_with("HTTP/1.1 304"));

        // 3. 路径穿越拦截 -> 400
        let r3 = send_raw_http(port, "GET /assets/..%2Fsecret HTTP/1.1\r\nHost: localhost\r\n\r\n");
        assert!(r3.starts_with("HTTP/1.1 400"));

        // 4. 带 token POST /api/config -> 200 并持久化
        let body = r#"{"backgroundOpacity":0.42}"#;
        let r4 = send_raw_http(
            port,
            &format!(
                "POST /api/config HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: secret-tok\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            ),
        );
        assert!(r4.starts_with("HTTP/1.1 200"));
        assert!(r4.contains("0.42"));

        // 5. 再次 GET /api/state 读回新值与系统语言 hostLocale（忽略 app_storage.json 中的 agy.locale）
        let r5 = send_raw_http(
            port,
            "GET /api/state HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: secret-tok\r\n\r\n",
        );
        assert!(r5.starts_with("HTTP/1.1 200"));
        assert!(r5.contains("0.42"));
        let expected_locale = format!(
            r#""hostLocale":"{}""#,
            crate::paths::detect_system_ui_lang().code()
        );
        assert!(r5.contains(&expected_locale));

        env::remove_var("AG_SHITTIM_PLUGIN_ROOT");
        env::remove_var("AG_SHITTIM_USER_DATA_DIR");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn custom_avatar_mutual_exclusion_and_open_url_guard() {
        let _guard = ENV_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let base = env::temp_dir().join(format!("shittim_linkage_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let root = base.join("plugin");
        let user_data = base.join("userdata");
        let gem_cfg = base.join("gemcfg");
        let custom_plugin = gem_cfg.join("plugins").join(CUSTOM_AVATAR_PLUGIN_ID);
        let custom_user_data = user_data.join("geminichat-avatar");

        fs::create_dir_all(root.join("runtime")).unwrap();
        fs::create_dir_all(&user_data).unwrap();
        fs::create_dir_all(&custom_plugin).unwrap();
        fs::create_dir_all(&custom_user_data).unwrap();
        fs::write(custom_plugin.join("plugin.json"), b"{}").unwrap();
        fs::write(custom_user_data.join("config.json"), r#"{"enabled":false}"#).unwrap();

        env::set_var("AG_SHITTIM_PLUGIN_ROOT", &root);
        env::set_var("AG_SHITTIM_USER_DATA_DIR", &user_data);
        env::set_var("AG_SHITTIM_CONFIG_DIR", &gem_cfg);
        env::set_var("AG_GEMINICHAT_PLUGIN_ROOT", &custom_plugin);
        env::set_var("AG_GEMINICHAT_USER_DATA_DIR", &custom_user_data);

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let cfg = Arc::new(SidecarConfig {
            token: Some("tok".to_string()),
        });
        thread::spawn(move || {
            for s in listener.incoming().take(4).flatten() {
                let c = Arc::clone(&cfg);
                thread::spawn(move || handle_client(s, c));
            }
        });

        // 1. 开启自定义头像 -> 自动关闭主题自带 showGeminiAvatar
        let b1 = r#"{"enabled":true}"#;
        let r1 = send_raw_http(
            port,
            &format!(
                "POST /api/custom-avatar HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok\r\nContent-Length: {}\r\n\r\n{}",
                b1.len(),
                b1
            ),
        );
        assert!(r1.starts_with("HTTP/1.1 200"));
        assert!(r1.contains(r#""showGeminiAvatar":false"#));
        assert!(r1.contains(r#""enabled":true"#));

        // 2. 关闭自定义头像 -> 自动恢复主题自带 showGeminiAvatar:true
        let b2 = r#"{"enabled":false}"#;
        let r2 = send_raw_http(
            port,
            &format!(
                "POST /api/custom-avatar HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok\r\nContent-Length: {}\r\n\r\n{}",
                b2.len(),
                b2
            ),
        );
        assert!(r2.starts_with("HTTP/1.1 200"));
        assert!(r2.contains(r#""showGeminiAvatar":true"#));

        // 3. 重新开启自定义头像后，直接通过 /api/config 开启 showGeminiAvatar -> 自动关闭自定义头像
        let _ = send_raw_http(
            port,
            &format!(
                "POST /api/custom-avatar HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok\r\nContent-Length: {}\r\n\r\n{}",
                b1.len(),
                b1
            ),
        );
        let b3 = r#"{"showGeminiAvatar":true}"#;
        let r3 = send_raw_http(
            port,
            &format!(
                "POST /api/config HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok\r\nContent-Length: {}\r\n\r\n{}",
                b3.len(),
                b3
            ),
        );
        assert!(r3.starts_with("HTTP/1.1 200"));
        assert!(r3.contains(r#""showGeminiAvatar":true"#));
        assert!(r3.contains(r#""enabled":false"#));

        // 4. 非白名单 URL 与含壳层元字符 URL 必须拒绝
        assert!(open_external_url("https://evil.example.com").is_err());
        assert!(open_external_url("https://github.com/LLYSH-HANNARI/foo&calc").is_err());
        assert!(is_safe_asset_name("schale-mark.png"));
        assert!(!is_safe_asset_name("CON.png"));
        assert!(!is_safe_asset_name("NUL"));
        assert!(!is_safe_asset_name("C:foo.png"));
        assert!(!is_safe_asset_name("../secret"));

        env::remove_var("AG_GEMINICHAT_USER_DATA_DIR");
        env::remove_var("AG_GEMINICHAT_PLUGIN_ROOT");
        env::remove_var("AG_SHITTIM_CONFIG_DIR");
        env::remove_var("AG_SHITTIM_USER_DATA_DIR");
        env::remove_var("AG_SHITTIM_PLUGIN_ROOT");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn quota_widget_linkage_sync_and_uninstalled_guard() {
        let _guard = ENV_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let base = env::temp_dir().join(format!("shittim_qw_linkage_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let root = base.join("plugin");
        let user_data = base.join("userdata");
        let gem_cfg = base.join("gemcfg");
        let qw_plugin = base.join("qw_plugin");
        let qw_user_data = base.join("qw_userdata");
        let qw_standalone = base.join("qw_standalone");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&user_data).unwrap();
        fs::create_dir_all(&gem_cfg).unwrap();

        env::set_var("AG_SHITTIM_PLUGIN_ROOT", &root);
        env::set_var("AG_SHITTIM_USER_DATA_DIR", &user_data);
        env::set_var("AG_SHITTIM_CONFIG_DIR", &gem_cfg);
        env::set_var("AG_SHITTIM_WIDGET_PLUGIN_ROOT", &qw_plugin);
        env::set_var("AG_SHITTIM_WIDGET_USER_DATA_DIR", &qw_user_data);
        env::set_var("AG_SHITTIM_STANDALONE_ROOT", &qw_standalone);

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let cfg = Arc::new(SidecarConfig {
            token: Some("tok".to_string()),
        });
        thread::spawn(move || {
            for s in listener.incoming().flatten().take(4) {
                let c = Arc::clone(&cfg);
                thread::spawn(move || handle_client(s, c));
            }
        });

        // 1. 未安装时 POST /api/quota-widget 返回 400
        let b1 = r#"{"enabled":true}"#;
        let r1 = send_raw_http(
            port,
            &format!(
                "POST /api/quota-widget HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok\r\nContent-Length: {}\r\n\r\n{}",
                b1.len(),
                b1
            ),
        );
        assert!(r1.starts_with("HTTP/1.1 400"));

        // 2. 独立桌面应用模式（仅存在 state.json + 存活 .app.lock，无旧版 plugin.json）即可识别并写入
        fs::create_dir_all(&qw_standalone).unwrap();
        fs::write(qw_standalone.join("state.json"), r#"{"version":"2.2.0"}"#).unwrap();
        fs::create_dir_all(&qw_user_data).unwrap();
        fs::write(
            qw_user_data.join(".app.lock"),
            format!(r#"{{"pid":{},"runtime":"tauri-rust"}}"#, std::process::id()),
        )
        .unwrap();
        let b2 = r#"{"enabled":false,"characterMode":"plana","displayMode":"desktop"}"#;
        let r2 = send_raw_http(
            port,
            &format!(
                "POST /api/quota-widget HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok\r\nContent-Length: {}\r\n\r\n{}",
                b2.len(),
                b2
            ),
        );
        assert!(r2.starts_with("HTTP/1.1 200"));
        assert!(r2.contains(r#""standalone":true"#));
        assert!(r2.contains(r#""running":true"#));
        assert!(r2.contains(r#""appVersion":"2.2.0""#));
        assert!(r2.contains(r#""enabled":false"#));
        assert!(r2.contains(r#""characterMode":"plana""#));
        assert!(r2.contains(r#""displayMode":"desktop""#));

        // 3. GET /api/state 返回最新 quotaWidget 独立应用状态
        let r3 = send_raw_http(
            port,
            "GET /api/state HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok\r\n\r\n",
        );
        assert!(r3.starts_with("HTTP/1.1 200"));
        assert!(r3.contains(r#""characterMode":"plana""#));
        assert!(r3.contains(r#""standalone":true"#));

        // 4. 清理 .app.lock 后应保持 standalone=true 且 running=false
        let _ = fs::remove_file(qw_user_data.join(".app.lock"));
        let r4 = send_raw_http(
            port,
            "GET /api/state HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok\r\n\r\n",
        );
        assert!(r4.starts_with("HTTP/1.1 200"));
        assert!(r4.contains(r#""standalone":true"#));
        assert!(r4.contains(r#""running":false"#));

        env::remove_var("AG_SHITTIM_STANDALONE_ROOT");
        env::remove_var("AG_SHITTIM_WIDGET_USER_DATA_DIR");
        env::remove_var("AG_SHITTIM_WIDGET_PLUGIN_ROOT");
        env::remove_var("AG_SHITTIM_CONFIG_DIR");
        env::remove_var("AG_SHITTIM_USER_DATA_DIR");
        env::remove_var("AG_SHITTIM_PLUGIN_ROOT");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn normalize_shittim_config_supports_five_tier_animation_modes() {
        assert_eq!(
            normalize_shittim_config(&json!({}))["sidebarAnimation"],
            json!("smart")
        );
        for mode in ["off", "lite", "smart", "full", "unleashed"] {
            assert_eq!(
                normalize_shittim_config(&json!({ "sidebarAnimation": mode }))["sidebarAnimation"],
                json!(mode)
            );
        }
        assert_eq!(
            normalize_shittim_config(&json!({ "sidebarAnimation": "invalid" }))["sidebarAnimation"],
            json!("smart")
        );
    }

    #[test]
    fn asar_status_cache_invalidates_on_repair_and_tracks_pending_staged_realtime() {
        let _guard = ENV_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        invalidate_asar_inspection_cache();

        let base = env::temp_dir().join(format!(
            "shittim_sidecar_asar_cache_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        let root = base.join("plugin");
        let user_data = base.join("userdata");
        let app_dir = base.join("resources");
        fs::create_dir_all(root.join("runtime")).unwrap();
        fs::create_dir_all(&user_data).unwrap();
        fs::create_dir_all(&app_dir).unwrap();

        let raw = crate::asar::tests::build_test_asar(&[
            ("package.json", br#"{"version":"2.39.0"}"# as &[u8]),
            (
                "dist/loadingOverlay.js",
                b"exports.attachLoadingOverlay = function() { return 'orig'; };",
            ),
        ]);
        let asar_path = app_dir.join("app.asar");
        fs::write(&asar_path, &raw).unwrap();

        env::set_var("AG_SHITTIM_PLUGIN_ROOT", &root);
        env::set_var("AG_SHITTIM_USER_DATA_DIR", &user_data);
        env::set_var("AG_SHITTIM_ASAR_PATH", &asar_path);

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let cfg = Arc::new(SidecarConfig {
            token: Some("tok-cache".to_string()),
        });
        thread::spawn(move || {
            for s in listener.incoming().flatten().take(5) {
                let c = Arc::clone(&cfg);
                thread::spawn(move || handle_client(s, c));
            }
        });

        // 1. 首次查询未修补且无 staged，写入 AsarInspection 缓存
        let r1 = send_raw_http(
            port,
            "GET /api/state HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok-cache\r\n\r\n",
        );
        assert!(r1.starts_with("HTTP/1.1 200"));
        assert!(r1.contains(r#""patched":false"#));
        assert!(r1.contains(r#""pendingStagedRepair":false"#));

        // 2. 不修改 app.asar，仅创建 staged 文件 -> 缓存命中但 pendingStagedRepair 必须实时为 true
        let staged_path = staged_asar_path_in_plugin(&root);
        fs::create_dir_all(staged_path.parent().unwrap()).unwrap();
        fs::write(&staged_path, b"staged-marker").unwrap();
        let r2 = send_raw_http(
            port,
            "GET /api/state HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok-cache\r\n\r\n",
        );
        assert!(r2.starts_with("HTTP/1.1 200"));
        assert!(r2.contains(r#""patched":false"#));
        assert!(r2.contains(r#""pendingStagedRepair":true"#));

        // 3. 删除 staged 后再次查询 -> pendingStagedRepair 实时恢复 false
        let _ = fs::remove_file(&staged_path);
        let r3 = send_raw_http(
            port,
            "GET /api/state HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok-cache\r\n\r\n",
        );
        assert!(r3.contains(r#""pendingStagedRepair":false"#));

        // 4. POST /api/repair-asar 修复并主动清缓存 -> 响应及紧随 GET /api/state 均实时显示 patched=true
        let r4 = send_raw_http(
            port,
            "POST /api/repair-asar HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok-cache\r\nContent-Length: 0\r\n\r\n",
        );
        assert!(r4.starts_with("HTTP/1.1 200"));
        assert!(r4.contains(r#""ok":true"#));
        assert!(r4.contains(r#""patched":true"#));

        let r5 = send_raw_http(
            port,
            "GET /api/state HTTP/1.1\r\nHost: localhost\r\nX-Sidecar-Token: tok-cache\r\n\r\n",
        );
        assert!(r5.starts_with("HTTP/1.1 200"));
        assert!(r5.contains(r#""patched":true"#));

        invalidate_asar_inspection_cache();
        env::remove_var("AG_SHITTIM_ASAR_PATH");
        env::remove_var("AG_SHITTIM_USER_DATA_DIR");
        env::remove_var("AG_SHITTIM_PLUGIN_ROOT");
        let _ = fs::remove_dir_all(&base);
    }
}
