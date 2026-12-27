use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CodexConfig {
    pub boot_enabled: bool,
    pub background_mode: String,
    pub background_opacity: f64,
    pub ui_panel_opacity: f64,
    pub main_wash_opacity: f64,
    pub glass_level: String,
    pub show_theme_decorations: bool,
    pub show_floating_button: bool,
    pub show_composer_doodles: bool,
    pub show_message_avatars: bool,
    pub show_menu_decorations: bool,
    pub sidebar_animation: String,
    pub cursor_fx_enabled: bool,
    pub cursor_fx_click_enabled: bool,
    pub cursor_fx_trail_enabled: bool,
    pub cursor_fx_trail_always: bool,
    pub cursor_fx_color_mode: String,
    pub cursor_fx_custom_color: String,
    pub cursor_fx_scale: f64,
    pub cursor_fx_opacity: f64,
    pub panel_language: String,
}

impl Default for CodexConfig {
    fn default() -> Self {
        Self {
            boot_enabled: true,
            background_mode: "auto".to_string(),
            background_opacity: 1.0,
            ui_panel_opacity: 0.5,
            main_wash_opacity: 0.5,
            glass_level: "standard".to_string(),
            show_theme_decorations: true,
            show_floating_button: true,
            show_composer_doodles: true,
            show_message_avatars: true,
            show_menu_decorations: true,
            sidebar_animation: "smart".to_string(),
            cursor_fx_enabled: true,
            cursor_fx_click_enabled: true,
            cursor_fx_trail_enabled: true,
            cursor_fx_trail_always: false,
            cursor_fx_color_mode: "auto".to_string(),
            cursor_fx_custom_color: "#4ca7ff".to_string(),
            cursor_fx_scale: 1.0,
            cursor_fx_opacity: 0.9,
            panel_language: "auto".to_string(),
        }
    }
}

fn clamp_float(value: Option<&Value>, low: f64, high: f64, fallback: f64) -> f64 {
    let raw = match value {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok(),
        _ => None,
    };
    match raw {
        Some(num) if num.is_finite() => {
            let clamped = num.clamp(low, high);
            (clamped * 1000.0).round() / 1000.0
        }
        _ => fallback,
    }
}

fn read_bool(map: &Map<String, Value>, key: &str, fallback: bool) -> bool {
    match map.get(key) {
        Some(Value::Bool(b)) => *b,
        _ => fallback,
    }
}

fn read_enum(map: &Map<String, Value>, key: &str, allowed: &[&str], fallback: &str) -> String {
    match map.get(key) {
        Some(Value::String(s)) if allowed.contains(&s.as_str()) => s.clone(),
        _ => fallback.to_string(),
    }
}

fn is_valid_hex_color(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
}

pub fn normalize_config(raw: &Value) -> CodexConfig {
    let defaults = CodexConfig::default();
    let Some(map) = raw.as_object() else {
        return defaults;
    };

    let custom_color = match map.get("cursorFxCustomColor") {
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if is_valid_hex_color(trimmed) {
                trimmed.to_ascii_lowercase()
            } else {
                defaults.cursor_fx_custom_color.clone()
            }
        }
        _ => defaults.cursor_fx_custom_color.clone(),
    };

    CodexConfig {
        boot_enabled: read_bool(map, "bootEnabled", defaults.boot_enabled),
        background_mode: read_enum(
            map,
            "backgroundMode",
            &["auto", "day", "night", "off"],
            &defaults.background_mode,
        ),
        background_opacity: clamp_float(
            map.get("backgroundOpacity"),
            0.05,
            1.0,
            defaults.background_opacity,
        ),
        ui_panel_opacity: clamp_float(
            map.get("uiPanelOpacity"),
            0.0,
            1.0,
            defaults.ui_panel_opacity,
        ),
        main_wash_opacity: clamp_float(
            map.get("mainWashOpacity"),
            0.0,
            1.0,
            defaults.main_wash_opacity,
        ),
        glass_level: read_enum(map, "glassLevel", &["standard", "lite"], &defaults.glass_level),
        show_theme_decorations: read_bool(
            map,
            "showThemeDecorations",
            defaults.show_theme_decorations,
        ),
        show_floating_button: read_bool(map, "showFloatingButton", defaults.show_floating_button),
        show_composer_doodles: read_bool(
            map,
            "showComposerDoodles",
            defaults.show_composer_doodles,
        ),
        show_message_avatars: read_bool(map, "showMessageAvatars", defaults.show_message_avatars),
        show_menu_decorations: read_bool(
            map,
            "showMenuDecorations",
            defaults.show_menu_decorations,
        ),
        sidebar_animation: read_enum(
            map,
            "sidebarAnimation",
            &["off", "lite", "smart", "full", "unleashed"],
            &defaults.sidebar_animation,
        ),
        cursor_fx_enabled: read_bool(map, "cursorFxEnabled", defaults.cursor_fx_enabled),
        cursor_fx_click_enabled: read_bool(
            map,
            "cursorFxClickEnabled",
            defaults.cursor_fx_click_enabled,
        ),
        cursor_fx_trail_enabled: read_bool(
            map,
            "cursorFxTrailEnabled",
            defaults.cursor_fx_trail_enabled,
        ),
        cursor_fx_trail_always: read_bool(
            map,
            "cursorFxTrailAlways",
            defaults.cursor_fx_trail_always,
        ),
        cursor_fx_color_mode: read_enum(
            map,
            "cursorFxColorMode",
            &["auto", "arona", "plana", "custom"],
            &defaults.cursor_fx_color_mode,
        ),
        cursor_fx_custom_color: custom_color,
        cursor_fx_scale: clamp_float(map.get("cursorFxScale"), 0.5, 1.8, defaults.cursor_fx_scale),
        cursor_fx_opacity: clamp_float(
            map.get("cursorFxOpacity"),
            0.2,
            1.0,
            defaults.cursor_fx_opacity,
        ),
        panel_language: read_enum(
            map,
            "panelLanguage",
            &["auto", "zh", "en"],
            &defaults.panel_language,
        ),
    }
}

pub fn state_root_dir() -> PathBuf {
    if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
        if !local_app_data.trim().is_empty() {
            return PathBuf::from(local_app_data).join("ShittimChest");
        }
    }
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".shittim-chest")
}

pub fn default_config_path() -> PathBuf {
    state_root_dir().join("codex-config.json")
}

pub struct ConfigStore {
    pub path: PathBuf,
    pub revision: u64,
    pub values: CodexConfig,
}

impl ConfigStore {
    pub fn open(path: Option<PathBuf>) -> Self {
        let path = path.unwrap_or_else(default_config_path);
        let values = Self::load_from(&path);
        Self {
            path,
            revision: 1,
            values,
        }
    }

    fn load_from(path: &Path) -> CodexConfig {
        let Ok(raw_text) = fs::read_to_string(path) else {
            return CodexConfig::default();
        };
        let Ok(parsed) = serde_json::from_str::<Value>(&raw_text) else {
            return CodexConfig::default();
        };
        normalize_config(&parsed)
    }

    pub fn update(&mut self, patch: &Value) -> Result<CodexConfig> {
        let Some(patch_obj) = patch.as_object() else {
            return Ok(self.values.clone());
        };
        let mut merged = serde_json::to_value(&self.values)?;
        if let Some(target_obj) = merged.as_object_mut() {
            for (k, v) in patch_obj {
                target_obj.insert(k.clone(), v.clone());
            }
        }
        let normalized = normalize_config(&merged);
        self.write_atomic(&normalized)?;
        self.values = normalized.clone();
        self.revision += 1;
        Ok(normalized)
    }

    pub fn reset(&mut self) -> Result<CodexConfig> {
        let normalized = CodexConfig::default();
        self.write_atomic(&normalized)?;
        self.values = normalized.clone();
        self.revision += 1;
        Ok(normalized)
    }

    fn write_atomic(&self, data: &CodexConfig) -> Result<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).with_context(|| format!("create dir {}", parent.display()))?;
        }
        let mut encoded = serde_json::to_string_pretty(data)?;
        encoded.push('\n');
        let tmp_name = format!(
            "codex-config-{}-{}.tmp",
            std::process::id(),
            self.revision
        );
        let tmp_path = self
            .path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join(tmp_name);
        fs::write(&tmp_path, encoded.as_bytes())
            .with_context(|| format!("write temp config {}", tmp_path.display()))?;
        if let Err(err) = fs::rename(&tmp_path, &self.path) {
            // On Windows, fs::rename may fail if destination exists and is locked briefly; replace cleanly.
            let _ = fs::remove_file(&self.path);
            if let Err(err2) = fs::rename(&tmp_path, &self.path) {
                let _ = fs::remove_file(&tmp_path);
                return Err(err2).with_context(|| {
                    format!("replace config {} (first err: {})", self.path.display(), err)
                });
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalize_clamps_and_rejects_invalid_values() {
        let cfg = normalize_config(&json!({
            "backgroundOpacity": 9.5,
            "uiPanelOpacity": -1.0,
            "mainWashOpacity": 0.4234,
            "sidebarAnimation": "invalid-tier",
            "cursorFxCustomColor": "not-a-color",
            "cursorFxScale": 0.1,
            "cursorFxOpacity": 5.0,
            "bootEnabled": "yes"
        }));
        assert_eq!(cfg.background_opacity, 1.0);
        assert_eq!(cfg.ui_panel_opacity, 0.0);
        assert_eq!(cfg.main_wash_opacity, 0.423);
        assert_eq!(cfg.sidebar_animation, "smart");
        assert_eq!(cfg.cursor_fx_custom_color, "#4ca7ff");
        assert_eq!(cfg.cursor_fx_scale, 0.5);
        assert_eq!(cfg.cursor_fx_opacity, 1.0);
        assert!(cfg.boot_enabled);
    }

    #[test]
    fn atomic_persistence_and_reset_roundtrip() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-tmp");
        fs::create_dir_all(&dir).unwrap();
        let tmp = dir.join(format!("shittim-codex-cfg-test-{}.json", std::process::id()));
        let _ = fs::remove_file(&tmp);
        let mut store = ConfigStore::open(Some(tmp.clone()));
        assert_eq!(store.revision, 1);
        store
            .update(&json!({
                "sidebarAnimation": "unleashed",
                "cursorFxCustomColor": "#ABCDEF",
                "uiPanelOpacity": 0.72
            }))
            .unwrap();
        assert_eq!(store.revision, 2);
        let reloaded = ConfigStore::open(Some(tmp.clone()));
        assert_eq!(reloaded.values.sidebar_animation, "unleashed");
        assert_eq!(reloaded.values.cursor_fx_custom_color, "#abcdef");
        assert_eq!(reloaded.values.ui_panel_opacity, 0.72);
        store.reset().unwrap();
        assert_eq!(store.values, CodexConfig::default());
        let _ = fs::remove_file(&tmp);
    }
}
