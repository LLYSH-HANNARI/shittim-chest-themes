use crate::asar::AsarArchive;
use crate::patcher::{inspect_asar, patch_asar_in_place, sha256_bytes, write_asar_safely};
use crate::paths::{detect_asar_path, gemini_config_dir, plugin_root, spawn_detached_executable, PLUGIN_ID};
use crate::plugin::{read_state, write_state};
use anyhow::{Context, Result};
use std::fs;
use std::io::{self, Read};
use std::path::Path;
use std::process::Command;
use std::thread;
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
use crate::paths::CREATE_NO_WINDOW;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

/// 校验插件是否真实有效安装且未被用户禁用（防止卸载残留空壳目录导致幽灵重装）
pub fn is_plugin_legitimately_installed_in(root: &Path, config_dir: &Path) -> bool {
    if !root.join("plugin.json").exists()
        || !root.join("hooks.json").exists()
        || !root.join("runtime").join("loadingOverlay.js").exists()
    {
        return false;
    }

    let cfg_path = config_dir.join("config.json");
    if let Ok(raw) = fs::read_to_string(&cfg_path) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if val
                .get("plugins")
                .and_then(|p| p.get(PLUGIN_ID))
                .and_then(|entry| entry.get("enabled"))
                .and_then(|b| b.as_bool())
                == Some(false)
            {
                return false;
            }
        }
    }
    true
}

pub fn is_plugin_legitimately_installed(root: &Path) -> bool {
    let Ok(cfg_dir) = gemini_config_dir() else {
        return false;
    };
    is_plugin_legitimately_installed_in(root, &cfg_dir)
}

/// SessionStart Hook 兜底自愈：若检测到官方更新覆盖了 app.asar，立即就地重注入并保留外置 runtime/
pub fn handle_hook_session_start(explicit_asar: Option<&Path>) -> Result<()> {
    // 消费 stdin（Antigravity hooks 会传入上下文 JSON）
    let mut _stdin_buf = String::new();
    let _ = io::stdin().read_to_string(&mut _stdin_buf);

    let Ok(root) = plugin_root() else {
        println!("{{}}");
        return Ok(());
    };
    if !is_plugin_legitimately_installed(&root) {
        println!("{{}}");
        return Ok(());
    }

    let Ok(asar_path) = detect_asar_path(explicit_asar) else {
        println!("{{}}");
        return Ok(());
    };
    if !asar_path.exists() {
        println!("{{}}");
        return Ok(());
    }

    let Ok(info) = inspect_asar(&asar_path) else {
        println!("{{}}");
        return Ok(());
    };
    if info.patched {
        println!("{{}}");
        return Ok(());
    }

    // 检测到 app.asar 被官方更新覆盖，立即执行就地重注入（绝不覆盖已有 runtime/）
    match patch_asar_in_place(&asar_path) {
        Ok(report) => {
            let mut state = read_state(&root);
            state.last_repaired_fingerprint = Some(report.sha256);
            let _ = write_state(&root, &state);

            let notice = serde_json::json!({
                "injectSteps": [
                    {
                        "systemMessage": {
                            "systemMessage": "",
                            "metadata": {
                                "user_markdown": format!(
                                    "> **什亭之匣 (v{}) 已完成自动修复**\n> 检测到 Antigravity 客户端刚刚完成了版本更新，什亭之匣已自动重新注入引导层（保留现有主题与配置），**重启 Antigravity 后即可恢复启动动画与主题外观**。",
                                    state.version
                                )
                            }
                        }
                    }
                ]
            });
            println!("{notice}");
        }
        Err(_) => {
            println!("{{}}");
        }
    }
    Ok(())
}

/// 官方 quitAndInstall 接力监听：等待官方安装程序写入新版 app.asar 后第一时间自动就地重注入
pub fn handle_watch_update(
    asar_path: &Path,
    old_hash: &str,
    _pid: Option<u32>,
    timeout_secs: u64,
) -> Result<()> {
    let deadline = Instant::now() + Duration::from_secs(timeout_secs.max(30));
    let mut consecutive_valid = 0u8;
    let mut last_unchanged_meta: Option<(u64, Option<std::time::SystemTime>)> = None;

    while Instant::now() < deadline {
        thread::sleep(Duration::from_millis(500));

        let Ok(meta) = fs::metadata(asar_path) else {
            consecutive_valid = 0;
            last_unchanged_meta = None;
            continue;
        };
        let meta_sig = (meta.len(), meta.modified().ok());
        if consecutive_valid == 0 && last_unchanged_meta.as_ref() == Some(&meta_sig) {
            continue;
        }

        let Ok(raw) = fs::read(asar_path) else {
            consecutive_valid = 0;
            continue;
        };
        let cur_hash = sha256_bytes(&raw);
        if cur_hash == old_hash {
            consecutive_valid = 0;
            last_unchanged_meta = Some(meta_sig);
            continue;
        }
        last_unchanged_meta = None;
        let Ok(archive) = AsarArchive::parse(&raw) else {
            consecutive_valid = 0;
            continue;
        };
        if archive.validate_all_bounds().is_err() {
            consecutive_valid = 0;
            continue;
        }

        consecutive_valid += 1;
        if consecutive_valid < 2 {
            continue;
        }

        if let Ok(info) = inspect_asar(asar_path) {
            if info.patched {
                return Ok(());
            }
        }

        if let Ok(root) = plugin_root() {
            if !is_plugin_legitimately_installed(&root) {
                return Ok(());
            }
        } else {
            return Ok(());
        }

        if let Ok(report) = patch_asar_in_place(asar_path) {
            if let Ok(root) = plugin_root() {
                let mut state = read_state(&root);
                state.last_repaired_fingerprint = Some(report.sha256);
                let _ = write_state(&root, &state);
            }
            return Ok(());
        }
    }

    Ok(())
}

fn is_pid_alive(pid: u32) -> bool {
    #[cfg(windows)]
    {
        if let Ok(out) = Command::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            return text.contains(&pid.to_string());
        }
        false
    }
    #[cfg(unix)]
    {
        Command::new("kill")
            .args(["-0", &pid.to_string()])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
}

/// 重启延迟原子替换：等待旧 Antigravity 退出释放文件锁 -> 替换 staged app.asar 与新二进制 -> 重新拉起 Antigravity
pub fn handle_deferred_swap(
    target_asar: &Path,
    staged_asar: Option<&Path>,
    new_bin: Option<&Path>,
    bin_target: Option<&Path>,
    repair_after_bin_swap: bool,
    relaunch_exe: &Path,
    pid: Option<u32>,
) -> Result<()> {
    if let Some(p) = pid {
        let wait_deadline = Instant::now() + Duration::from_secs(15);
        while Instant::now() < wait_deadline && is_pid_alive(p) {
            thread::sleep(Duration::from_millis(250));
        }
    } else {
        thread::sleep(Duration::from_millis(1000));
    }

    // 1. 替换 staged app.asar
    if let Some(staged) = staged_asar {
        if staged.exists() {
            let bytes = fs::read(staged)
                .with_context(|| format!("读取 staged ASAR {} 失败", staged.display()))?;
            for attempt in 0..10 {
                if write_asar_safely(target_asar, &bytes).is_ok() {
                    let _ = fs::remove_file(staged);
                    if let Ok(root) = plugin_root() {
                        let mut state = read_state(&root);
                        state.last_repaired_fingerprint = Some(sha256_bytes(&bytes));
                        let _ = write_state(&root, &state);
                    }
                    break;
                }
                if attempt < 9 {
                    thread::sleep(Duration::from_millis(350));
                }
            }
        }
    }

    // 2. 替换新版二进制（Windows 允许重命名运行中 exe）
    let mut swapped_bin_path = None;
    if let (Some(nb), Some(bt)) = (new_bin, bin_target) {
        if nb.exists() {
            let old_bin = Path::new(&format!("{}.old", bt.display())).to_path_buf();
            let _ = fs::remove_file(&old_bin);
            if bt.exists() {
                let _ = fs::rename(bt, &old_bin);
            }
            if fs::rename(nb, bt).is_ok() {
                swapped_bin_path = Some(bt.to_path_buf());
            }
        }
    }

    // 3. 若仅升级了二进制而无 staged ASAR，使用新二进制执行一次 repair
    if repair_after_bin_swap {
        if let Some(bin) = swapped_bin_path {
            let mut cmd = Command::new(bin);
            cmd.args([
                "repair",
                "--asar",
                &target_asar.to_string_lossy(),
                "--json",
            ]);
            #[cfg(windows)]
            {
                cmd.creation_flags(CREATE_NO_WINDOW);
            }
            let _ = cmd.status();
        }
    }

    // 4. 清除待生效更新标记并拉起 Antigravity
    if let Ok(root) = plugin_root() {
        let mut state = read_state(&root);
        state.pending_update_version = None;
        state.pending_update_notes = None;
        state.pending_loader_upgrade = false;
        let _ = write_state(&root, &state);
    }

    if relaunch_exe.exists() {
        let _ = spawn_detached_executable(relaunch_exe);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plugin_legitimacy_checks_reject_residual_and_disabled() {
        let base = std::env::temp_dir().join(format!("shittim_legit_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let cfg_dir = base.join("cfg");
        let root = cfg_dir.join("plugins").join(PLUGIN_ID);
        fs::create_dir_all(root.join("bin")).unwrap();
        fs::write(root.join("bin").join("ag-shittim-chest.exe"), b"exe").unwrap();

        // 1. 仅存在残留空目录和 bin -> 必须返回 false
        assert!(!is_plugin_legitimately_installed_in(&root, &cfg_dir));

        // 2. 完整清单与 runtime 存在 -> 返回 true
        fs::create_dir_all(root.join("runtime")).unwrap();
        fs::write(root.join("plugin.json"), b"{}").unwrap();
        fs::write(root.join("hooks.json"), b"{}").unwrap();
        fs::write(root.join("runtime").join("loadingOverlay.js"), b"").unwrap();
        assert!(is_plugin_legitimately_installed_in(&root, &cfg_dir));

        // 3. 在 config.json 中禁用 -> 返回 false
        fs::write(
            cfg_dir.join("config.json"),
            format!(r#"{{"plugins":{{"{PLUGIN_ID}":{{"enabled":false}}}}}}"#),
        )
        .unwrap();
        assert!(!is_plugin_legitimately_installed_in(&root, &cfg_dir));

        let _ = fs::remove_dir_all(&base);
    }
}
