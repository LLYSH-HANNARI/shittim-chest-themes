use crate::patcher::LOADER_VERSION;
use crate::paths::{plugin_binary_path, PLUGIN_ID};
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::io;
use std::path::Path;
use zip::ZipArchive;

/// 编译期内嵌的离线运行时包（构建时由 package-runtime.mjs 生成）
pub const EMBEDDED_RUNTIME_ZIP: &[u8] = include_bytes!(env!("SHITTIM_RUNTIME_ZIP_PATH"));
pub const DEFAULT_VERSION: &str = "1.8.3";
pub const REPO_URL: &str = "https://github.com/LLYSH-HANNARI/antigravity-Shittim-Chest-animation";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginState {
    pub version: String,
    pub loader_version: u32,
    pub auto_update: bool,
    pub check_interval_hours: u64,
    pub mirror_prefix: String,
    pub last_check_at: u64,
    pub pending_update_version: Option<String>,
    pub pending_update_notes: Option<String>,
    pub pending_loader_upgrade: bool,
    pub dev_repo_root: Option<String>,
    pub last_repaired_fingerprint: Option<String>,
}

impl Default for PluginState {
    fn default() -> Self {
        Self {
            version: DEFAULT_VERSION.to_string(),
            loader_version: LOADER_VERSION,
            auto_update: true,
            check_interval_hours: 12,
            mirror_prefix: String::new(),
            last_check_at: 0,
            pending_update_version: None,
            pending_update_notes: None,
            pending_loader_upgrade: false,
            dev_repo_root: None,
            last_repaired_fingerprint: None,
        }
    }
}

pub fn read_state(plugin_root: &Path) -> PluginState {
    let state_path = plugin_root.join("state.json");
    if let Ok(raw) = fs::read_to_string(&state_path) {
        if let Ok(parsed) = serde_json::from_str::<PluginState>(&raw) {
            return parsed;
        }
    }
    PluginState::default()
}

pub fn write_state(plugin_root: &Path, state: &PluginState) -> Result<()> {
    fs::create_dir_all(plugin_root)?;
    let state_path = plugin_root.join("state.json");
    let json = serde_json::to_string_pretty(state)?;
    fs::write(state_path, json)?;
    Ok(())
}

fn rename_with_retry(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut last_err = None;
    for attempt in 0..10 {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(err) => {
                last_err = Some(err);
                if attempt < 9 {
                    std::thread::sleep(std::time::Duration::from_millis(120));
                }
            }
        }
    }
    Err(last_err.unwrap())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let dst_path = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &dst_path)?;
        } else {
            if let Ok(meta) = fs::metadata(&dst_path) {
                let mut perms = meta.permissions();
                if perms.readonly() {
                    perms.set_readonly(false);
                    let _ = fs::set_permissions(&dst_path, perms);
                }
            }
            let mut last_err = None;
            for attempt in 0..5 {
                match fs::copy(entry.path(), &dst_path) {
                    Ok(_) => {
                        last_err = None;
                        break;
                    }
                    Err(err) => {
                        last_err = Some(err);
                        if attempt < 4 {
                            std::thread::sleep(std::time::Duration::from_millis(80));
                        }
                    }
                }
            }
            if let Some(err) = last_err {
                return Err(err);
            }
        }
    }
    Ok(())
}

/// 原子解压 runtime zip 到进程隔离临时目录 -> 校验核心入口 -> 旧 runtime/ 移入 backup/ -> 切换为 runtime/
/// 若 Windows 上因 Antigravity 监听 ~/.gemini/config/plugins/ 导致目录 rename 报拒绝访问，则自动降级为逐文件覆盖同步。
pub fn extract_runtime_zip_atomic(zip_bytes: &[u8], plugin_root: &Path) -> Result<()> {
    let reader = io::Cursor::new(zip_bytes);
    let mut archive = ZipArchive::new(reader).context("打开 runtime zip 失败")?;

    let staging_dir = plugin_root.join(format!("staging-runtime-{}", std::process::id()));
    let runtime_dir = plugin_root.join("runtime");
    let backup_dir = plugin_root.join("backup");

    if staging_dir.exists() {
        let _ = fs::remove_dir_all(&staging_dir);
    }
    fs::create_dir_all(&staging_dir)?;

    for i in 0..archive.len() {
        let mut file = archive.by_index(i)?;
        let Some(rel_path) = file.enclosed_name().map(|p| p.to_path_buf()) else {
            bail!("检测到非法 ZIP 路径穿越条目");
        };
        let out_path = staging_dir.join(&rel_path);
        if file.is_dir() {
            fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out_file = fs::File::create(&out_path)?;
            io::copy(&mut file, &mut out_file)?;
        }
    }

    // 校验核心运行时文件完整存在
    for required in [
        "loadingOverlay.js",
        "shittim-core.js",
        "renderer-theme.js",
        "cursor-fx.runtime.js",
        "shittim-chest.html",
        "sidecar-panel.html",
    ] {
        if !staging_dir.join(required).exists() {
            let _ = fs::remove_dir_all(&staging_dir);
            bail!("runtime zip 缺少必需文件: {required}");
        }
    }

    if runtime_dir.exists() {
        if backup_dir.exists() {
            let _ = fs::remove_dir_all(&backup_dir);
        }
        if rename_with_retry(&runtime_dir, &backup_dir).is_err() {
            copy_dir_recursive(&runtime_dir, &backup_dir).context("备份旧 runtime 目录失败")?;
        }
    }
    if rename_with_retry(&staging_dir, &runtime_dir).is_err() {
        copy_dir_recursive(&staging_dir, &runtime_dir).context("切换新 runtime 目录失败")?;
        let _ = fs::remove_dir_all(&staging_dir);
    }

    // 同步插件页图标至 assets/logo.png
    let icon_src = runtime_dir.join("assets").join("WorldRaid_Icon_Siddim_01.png");
    if icon_src.exists() {
        let plugin_assets = plugin_root.join("assets");
        fs::create_dir_all(&plugin_assets)?;
        let _ = fs::copy(&icon_src, plugin_assets.join("logo.png"));
    }

    Ok(())
}

/// 写入严格符合 Antigravity 插件规范的 plugin.json 与 hooks.json
pub fn write_plugin_manifests(plugin_root: &Path, version: &str) -> Result<()> {
    fs::create_dir_all(plugin_root)?;

    let plugin_json = serde_json::json!({
        "name": PLUGIN_ID,
        "displayName": "什亭之匣 (Shittim Chest)",
        "description": "Antigravity 2.0 什亭之匣 1:1 启动动画、阿罗娜/普拉娜日夜主题、控制面板与自动更新修复插件",
        "version": version,
        "logo": "assets/logo.png",
        "homepage": REPO_URL,
        "repository": {
            "type": "git",
            "url": format!("{REPO_URL}.git")
        }
    });
    fs::write(
        plugin_root.join("plugin.json"),
        serde_json::to_string_pretty(&plugin_json)?,
    )?;

    let hook_cmd = if cfg!(windows) {
        ".\\bin\\ag-shittim-chest.exe hook session-start"
    } else {
        "./bin/ag-shittim-chest hook session-start"
    };
    let hooks_json = serde_json::json!({
        "shittim-chest-auto-heal": {
            "SessionStart": [
                {
                    "type": "command",
                    "command": hook_cmd,
                    "timeout": 10
                }
            ]
        }
    });
    fs::write(
        plugin_root.join("hooks.json"),
        serde_json::to_string_pretty(&hooks_json)?,
    )?;

    // 注册右侧 Overview -> Plugins 原生 Sidecar 控制面板
    let sidecar_dir = plugin_root.join("sidecars").join("shittim_panel");
    fs::create_dir_all(&sidecar_dir)?;
    let bin_path = plugin_binary_path(plugin_root);
    let sidecar_json = serde_json::json!({
        "command": bin_path.to_string_lossy(),
        "args": ["sidecar"],
        "restart_policy": "always",
        "display_name": "什亭之匣控制面板",
        "description": "什亭之匣启动动画、阿罗娜/普拉娜日夜主题、透明度与自动更新设置",
        "has_web_ui": true,
        "agent_permissions": {
            "allows_user_interactions": false
        },
        "ui_config": {
            "display_name": "什亭之匣控制面板",
            "views": [
                {
                    "path": "/",
                    "entrypoint": "SIDECAR_UI_ENTRYPOINT_AUX_PANE",
                    "title": "什亭之匣"
                }
            ]
        }
    });
    fs::write(
        sidecar_dir.join("sidecar.json"),
        serde_json::to_string_pretty(&sidecar_json)?,
    )?;

    Ok(())
}

/// 将当前自身可执行文件部署到 <pluginRoot>/bin/
pub fn install_self_binary(plugin_root: &Path) -> Result<std::path::PathBuf> {
    let dest = plugin_binary_path(plugin_root);
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let current_exe = env::current_exe().context("获取当前可执行文件路径失败")?;
    if current_exe != dest {
        // 若目标正在被占用（例如 Sidecar 正在运行），先尝试重命名旧文件再拷贝
        if dest.exists() {
            let old = dest.with_extension("old");
            let _ = fs::remove_file(&old);
            if fs::rename(&dest, &old).is_err() {
                let fallback_old = dest.with_extension(format!("old.{}", std::process::id()));
                let _ = fs::rename(&dest, &fallback_old);
            }
        }
        fs::copy(&current_exe, &dest)
            .with_context(|| format!("复制引擎到 {} 失败", dest.display()))?;
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = fs::metadata(&dest)?.permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&dest, perms)?;
    }

    Ok(dest)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    #[test]
    fn reject_zip_slip_path_traversal() {
        let mut buf = Vec::new();
        {
            let mut zw = zip::ZipWriter::new(io::Cursor::new(&mut buf));
            zw.start_file("../evil.txt", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(b"boom").unwrap();
            zw.finish().unwrap();
        }
        let tmp = env::temp_dir().join(format!("shittim_zipslip_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let res = extract_runtime_zip_atomic(&buf, &tmp);
        assert!(res.is_err());
        let _ = fs::remove_dir_all(&tmp);
    }
}
