use crate::asar::AsarFileReader;
use crate::patcher::{
    apply_staged_asar_file, inspect_asar_with_options, is_overlay_patched, patch_asar_in_place,
};
use crate::paths::{
    detect_asar_path, gemini_config_dir, plugin_root, spawn_detached_executable, wait_for_pid_exit,
    PLUGIN_ID,
};
use crate::plugin::{read_state, write_state};
use anyhow::Result;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::Path;
use std::process::Command;
use std::thread;
use std::time::{Duration, Instant, SystemTime};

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

    let Ok(info) = inspect_asar_with_options(&asar_path, false) else {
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WatchProbeOutcome {
    Continue,
    AlreadyPatched,
    ReadyToPatch,
}

/// 单轮独立块作用域探测：同句柄校验头/全节点边界/流式哈希与字节数，确认后在退出前释放读句柄防 Windows 自锁
fn watch_update_probe_step(
    asar_path: &Path,
    old_hash: &str,
    prev_valid_hash: &mut Option<String>,
    last_unchanged_meta: &mut Option<(u64, SystemTime)>,
) -> WatchProbeOutcome {
    let Ok(meta) = fs::metadata(asar_path) else {
        *prev_valid_hash = None;
        *last_unchanged_meta = None;
        return WatchProbeOutcome::Continue;
    };
    if prev_valid_hash.is_none() {
        // 仅当 modified() 成功时允许元数据短路，避免缺失时间戳导致误跳过
        if let Ok(mtime) = meta.modified() {
            if *last_unchanged_meta == Some((meta.len(), mtime)) {
                return WatchProbeOutcome::Continue;
            }
        }
    }

    let Ok(file) = File::open(asar_path) else {
        *prev_valid_hash = None;
        return WatchProbeOutcome::Continue;
    };
    let Ok(handle_meta) = file.metadata() else {
        *prev_valid_hash = None;
        return WatchProbeOutcome::Continue;
    };
    let file_len = handle_meta.len();
    let handle_mtime = handle_meta.modified().ok();

    let Ok(mut reader) = AsarFileReader::from_file(file) else {
        *prev_valid_hash = None;
        return WatchProbeOutcome::Continue;
    };
    if reader.validate_all_bounds().is_err() {
        *prev_valid_hash = None;
        return WatchProbeOutcome::Continue;
    }

    let Ok((cur_hash, hashed_bytes)) = reader.sha256_all() else {
        *prev_valid_hash = None;
        return WatchProbeOutcome::Continue;
    };
    // 强校验流式读入字节数等于初始文件长度，防范并发更新写入 TOCTOU
    if hashed_bytes != file_len {
        *prev_valid_hash = None;
        return WatchProbeOutcome::Continue;
    }

    if cur_hash.eq_ignore_ascii_case(old_hash) {
        *prev_valid_hash = None;
        *last_unchanged_meta = handle_mtime.map(|m| (file_len, m));
        return WatchProbeOutcome::Continue;
    }
    *last_unchanged_meta = None;

    if prev_valid_hash.as_deref() != Some(cur_hash.as_str()) {
        *prev_valid_hash = Some(cur_hash);
        return WatchProbeOutcome::Continue;
    }

    // 双轮同哈希确认后，直接用当前句柄读取 overlay 判重，避免二次开包
    if let Ok(Some(overlay)) = reader.read_file("dist/loadingOverlay.js") {
        if is_overlay_patched(&overlay) {
            return WatchProbeOutcome::AlreadyPatched;
        }
    }

    // 显式释放读句柄，杜绝 Windows 同进程调用 patch_asar_in_place 时触发 ERROR_SHARING_VIOLATION (32)
    drop(reader);
    WatchProbeOutcome::ReadyToPatch
}

/// 官方 quitAndInstall 接力监听：等待官方安装程序写入新版 app.asar 后第一时间自动就地重注入
pub fn handle_watch_update(
    asar_path: &Path,
    old_hash: &str,
    _pid: Option<u32>,
    timeout_secs: u64,
) -> Result<()> {
    let deadline = Instant::now() + Duration::from_secs(timeout_secs.max(30));
    let mut prev_valid_hash: Option<String> = None;
    let mut last_unchanged_meta: Option<(u64, SystemTime)> = None;

    while Instant::now() < deadline {
        thread::sleep(Duration::from_millis(500));

        match watch_update_probe_step(
            asar_path,
            old_hash,
            &mut prev_valid_hash,
            &mut last_unchanged_meta,
        ) {
            WatchProbeOutcome::Continue => continue,
            WatchProbeOutcome::AlreadyPatched => return Ok(()),
            WatchProbeOutcome::ReadyToPatch => {}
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
        let _ = wait_for_pid_exit(p, Duration::from_secs(15));
    } else {
        thread::sleep(Duration::from_millis(1000));
    }

    // 1. 流式替换 staged app.asar（跨卷免疫 ERROR_NOT_SAME_DEVICE，成功前绝不删除 staged）
    if let Some(staged) = staged_asar {
        if staged.exists() {
            if let Ok(sha256) =
                apply_staged_asar_file(target_asar, staged, 10, Duration::from_millis(350))
            {
                if let Ok(root) = plugin_root() {
                    let mut state = read_state(&root);
                    state.last_repaired_fingerprint = Some(sha256);
                    let _ = write_state(&root, &state);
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

    #[test]
    fn watch_update_probe_handles_truncated_old_hash_double_pass_and_release() {
        let base = std::env::temp_dir().join(format!(
            "shittim_watch_probe_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        let old_raw = crate::asar::tests::build_test_asar(&[
            ("package.json", br#"{"version":"2.38.0"}"# as &[u8]),
            (
                "dist/loadingOverlay.js",
                b"exports.attachLoadingOverlay = function() { return 'old'; };",
            ),
        ]);
        let new_raw = crate::asar::tests::build_test_asar(&[
            ("package.json", br#"{"version":"2.39.0"}"# as &[u8]),
            (
                "dist/loadingOverlay.js",
                b"exports.attachLoadingOverlay = function() { return 'new'; };",
            ),
        ]);
        let old_hash_upper = crate::patcher::sha256_bytes(&old_raw).to_ascii_uppercase();
        let asar_path = base.join("app.asar");
        fs::write(&asar_path, &old_raw).unwrap();

        let mut prev_valid_hash: Option<String> = None;
        let mut last_unchanged_meta: Option<(u64, SystemTime)> = None;

        // 1. 大小写不敏感命中 old_hash，写入 last_unchanged_meta 且 prev_valid_hash 为 None
        assert_eq!(
            watch_update_probe_step(
                &asar_path,
                &old_hash_upper,
                &mut prev_valid_hash,
                &mut last_unchanged_meta
            ),
            WatchProbeOutcome::Continue
        );
        assert!(prev_valid_hash.is_none());
        assert!(last_unchanged_meta.is_some());

        // 2. 写入半截截断 ASAR，必须重置 prev_valid_hash 且不误放行
        fs::write(&asar_path, &new_raw[..new_raw.len() - 10]).unwrap();
        assert_eq!(
            watch_update_probe_step(
                &asar_path,
                &old_hash_upper,
                &mut prev_valid_hash,
                &mut last_unchanged_meta
            ),
            WatchProbeOutcome::Continue
        );
        assert!(prev_valid_hash.is_none());

        // 3. 写入完整新版 ASAR：首轮记录哈希 Continue，次轮同哈希确认 ReadyToPatch
        fs::write(&asar_path, &new_raw).unwrap();
        assert_eq!(
            watch_update_probe_step(
                &asar_path,
                &old_hash_upper,
                &mut prev_valid_hash,
                &mut last_unchanged_meta
            ),
            WatchProbeOutcome::Continue
        );
        assert!(prev_valid_hash.is_some());
        assert_eq!(
            watch_update_probe_step(
                &asar_path,
                &old_hash_upper,
                &mut prev_valid_hash,
                &mut last_unchanged_meta
            ),
            WatchProbeOutcome::ReadyToPatch
        );

        // 4. 读句柄已释放，Windows 下立即就地 patch 不触发 ERROR_SHARING_VIOLATION
        let report = patch_asar_in_place(&asar_path).unwrap();
        assert!(!report.patched_files.is_empty());

        // 5. 已注入后两轮探测返回 AlreadyPatched
        prev_valid_hash = None;
        assert_eq!(
            watch_update_probe_step(
                &asar_path,
                &old_hash_upper,
                &mut prev_valid_hash,
                &mut last_unchanged_meta
            ),
            WatchProbeOutcome::Continue
        );
        assert_eq!(
            watch_update_probe_step(
                &asar_path,
                &old_hash_upper,
                &mut prev_valid_hash,
                &mut last_unchanged_meta
            ),
            WatchProbeOutcome::AlreadyPatched
        );

        let _ = fs::remove_dir_all(&base);
    }
}
