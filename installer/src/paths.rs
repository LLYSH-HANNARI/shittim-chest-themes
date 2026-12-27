use anyhow::{bail, Context, Result};
use std::env;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const DETACHED_PROCESS: u32 = 0x0000_0008;
#[cfg(target_os = "windows")]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
#[cfg(target_os = "windows")]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub const PLUGIN_ID: &str = "antigravity-shittim-chest";

pub fn binary_file_name() -> &'static str {
    if cfg!(windows) {
        "ag-shittim-chest.exe"
    } else {
        "ag-shittim-chest"
    }
}

pub fn current_platform_key() -> &'static str {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    return "win32-x64";
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    return "darwin-arm64";
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    return "darwin-x64";
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    return "linux-x64";
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64"),
    )))]
    return "unknown";
}

pub fn gemini_config_dir() -> Result<PathBuf> {
    if let Ok(v) = env::var("AG_SHITTIM_CONFIG_DIR") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    let home = dirs::home_dir().context("无法解析用户主目录")?;
    Ok(home.join(".gemini").join("config"))
}

pub fn plugin_root() -> Result<PathBuf> {
    if let Ok(v) = env::var("AG_SHITTIM_PLUGIN_ROOT") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    Ok(gemini_config_dir()?.join("plugins").join(PLUGIN_ID))
}

pub fn plugin_binary_path(root: &Path) -> PathBuf {
    root.join("bin").join(binary_file_name())
}

/// 获取 Antigravity 主进程持久化主题配置路径（%APPDATA%/Antigravity/shittim-config.json）
pub fn shittim_config_path() -> Result<PathBuf> {
    if let Ok(v) = env::var("AG_SHITTIM_USER_DATA_DIR") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed).join("shittim-config.json"));
        }
    }
    if let Some(cfg_dir) = dirs::config_dir() {
        return Ok(cfg_dir.join("Antigravity").join("shittim-config.json"));
    }
    let home = dirs::home_dir().context("无法解析用户主目录")?;
    Ok(home.join(".shittim-config.json"))
}

pub const CUSTOM_AVATAR_PLUGIN_ID: &str = "antigravity-geminichat-avatar";
pub const QUOTA_WIDGET_PLUGIN_ID: &str = "antigravity-shittim-quota-widget";

/// 获取联动插件 antigravity-shittim-quota-widget 的安装根目录
pub fn quota_widget_plugin_root() -> Result<PathBuf> {
    if let Ok(v) = env::var("AG_SHITTIM_WIDGET_PLUGIN_ROOT") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    Ok(gemini_config_dir()?
        .join("plugins")
        .join(QUOTA_WIDGET_PLUGIN_ID))
}

/// 获取联动额度挂件插件的配置文件路径（%APPDATA%/Antigravity/shittim-quota-widget/config.json）
pub fn quota_widget_config_path() -> Result<PathBuf> {
    if let Ok(v) = env::var("AG_SHITTIM_WIDGET_USER_DATA_DIR") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed).join("config.json"));
        }
    }
    let shittim_cfg = shittim_config_path()?;
    if let Some(parent) = shittim_cfg.parent() {
        return Ok(parent.join("shittim-quota-widget").join("config.json"));
    }
    if let Some(cfg_dir) = dirs::config_dir() {
        return Ok(cfg_dir
            .join("Antigravity")
            .join("shittim-quota-widget")
            .join("config.json"));
    }
    let home = dirs::home_dir().context("无法解析用户主目录")?;
    Ok(home.join(".shittim-quota-widget").join("config.json"))
}

/// 获取独立桌面版什亭额度挂件的本地应用状态根目录（%LOCALAPPDATA%/ShittimQuotaWidget）
pub fn quota_widget_standalone_root() -> Result<PathBuf> {
    if let Ok(v) = env::var("AG_SHITTIM_STANDALONE_ROOT") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    let local_dir = dirs::data_local_dir().context("无法解析本地应用数据目录")?;
    Ok(local_dir.join("ShittimQuotaWidget"))
}

/// 获取联动插件 antigravity-geminichat-avatar 的安装根目录
pub fn custom_avatar_plugin_root() -> Result<PathBuf> {
    if let Ok(v) = env::var("AG_GEMINICHAT_PLUGIN_ROOT") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    Ok(gemini_config_dir()?
        .join("plugins")
        .join(CUSTOM_AVATAR_PLUGIN_ID))
}

/// 获取联动插件的配置文件路径（%APPDATA%/Antigravity/geminichat-avatar/config.json）
pub fn custom_avatar_config_path() -> Result<PathBuf> {
    if let Ok(v) = env::var("AG_GEMINICHAT_USER_DATA_DIR") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed).join("config.json"));
        }
    }
    let shittim_cfg = shittim_config_path()?;
    if let Some(parent) = shittim_cfg.parent() {
        return Ok(parent.join("geminichat-avatar").join("config.json"));
    }
    if let Some(cfg_dir) = dirs::config_dir() {
        return Ok(cfg_dir
            .join("Antigravity")
            .join("geminichat-avatar")
            .join("config.json"));
    }
    let home = dirs::home_dir().context("无法解析用户主目录")?;
    Ok(home.join(".geminichat-avatar").join("config.json"))
}

/// 卸载路径硬校验：仅允许删除插件专属目录，绝不误删父级 plugins/ 或其他插件目录
pub fn is_safe_plugin_dir_to_delete(dir: &Path) -> bool {
    use std::path::Component;
    if dir.as_os_str().is_empty() || dir.parent().is_none() {
        return false;
    }
    let mut normal_count = 0usize;
    for comp in dir.components() {
        match comp {
            Component::ParentDir => return false,
            Component::Normal(_) => normal_count += 1,
            _ => {}
        }
    }
    if normal_count < 2 {
        return false;
    }
    if dirs::home_dir().as_deref() == Some(dir) {
        return false;
    }
    let Some(name) = dir.file_name().and_then(|s| s.to_str()) else {
        return false;
    };
    if matches!(
        name.to_ascii_lowercase().as_str(),
        "plugins" | "config" | "users" | "windows" | "system32" | "program files" | "programdata"
    ) {
        return false;
    }
    if name == PLUGIN_ID {
        return true;
    }
    if let Ok(env_root) = env::var("AG_SHITTIM_PLUGIN_ROOT") {
        let trimmed = env_root.trim();
        if !trimmed.is_empty() && Path::new(trimmed) == dir {
            return true;
        }
    }
    false
}

/// 跨平台探测 Antigravity app.asar 路径（支持 --asar 与环境变量覆盖）
pub fn detect_asar_path(explicit: Option<&Path>) -> Result<PathBuf> {
    if let Some(p) = explicit {
        return Ok(p.to_path_buf());
    }
    if let Ok(v) = env::var("AG_SHITTIM_ASAR_PATH") {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }

    let mut candidates = Vec::new();

    #[cfg(target_os = "windows")]
    {
        if let Some(local_app) = dirs::data_local_dir() {
            candidates.push(
                local_app
                    .join("Programs")
                    .join("antigravity")
                    .join("resources")
                    .join("app.asar"),
            );
            candidates.push(
                local_app
                    .join("Programs")
                    .join("Antigravity")
                    .join("resources")
                    .join("app.asar"),
            );
        }
        if let Ok(pf) = env::var("ProgramFiles") {
            candidates.push(
                PathBuf::from(pf)
                    .join("Antigravity")
                    .join("resources")
                    .join("app.asar"),
            );
        }
    }

    #[cfg(target_os = "macos")]
    {
        candidates.push(PathBuf::from(
            "/Applications/Antigravity.app/Contents/Resources/app.asar",
        ));
        if let Some(home) = dirs::home_dir() {
            candidates.push(home.join("Applications/Antigravity.app/Contents/Resources/app.asar"));
        }
    }

    #[cfg(target_os = "linux")]
    {
        candidates.push(PathBuf::from("/opt/Antigravity/resources/app.asar"));
        candidates.push(PathBuf::from("/usr/lib/antigravity/resources/app.asar"));
        candidates.push(PathBuf::from("/usr/share/antigravity/resources/app.asar"));
        if let Some(home) = dirs::home_dir() {
            candidates.push(home.join(".local/share/antigravity/resources/app.asar"));
        }
    }

    for cand in &candidates {
        if cand.exists() {
            return Ok(cand.clone());
        }
    }

    if let Some(first) = candidates.into_iter().next() {
        return Ok(first);
    }
    bail!("未能探测到 Antigravity 的 app.asar 路径，请使用 --asar 显式指定")
}

/// 根据 app.asar 路径反推 Antigravity 主程序可执行文件
pub fn detect_antigravity_executable(asar_path: &Path) -> Option<PathBuf> {
    let resources_dir = asar_path.parent()?;
    let app_root = resources_dir.parent()?;

    #[cfg(target_os = "windows")]
    {
        let exe = app_root.join("Antigravity.exe");
        if exe.exists() {
            return Some(exe);
        }
    }

    #[cfg(target_os = "macos")]
    {
        let exe = app_root.join("MacOS").join("Antigravity");
        if exe.exists() {
            return Some(exe);
        }
    }

    #[cfg(target_os = "linux")]
    {
        let exe = app_root.join("antigravity");
        if exe.exists() {
            return Some(exe);
        }
    }

    None
}

/// 以完全脱离当前控制台的方式启动外部可执行文件，防止子进程（如 Electron）将日志刷屏到安装器窗口。
/// Windows 下优先交由桌面 Shell (`explorer.exe`) 代拉，避免当安装器自身处于异常/低完整性令牌时
/// 将令牌传染给 Antigravity 主程序与 language_server.exe（导致 127.0.0.1 绑定 EACCES）。
pub fn spawn_detached_executable(exe: &Path) -> Result<()> {
    #[cfg(target_os = "windows")]
    {
        if Command::new("explorer.exe")
            .arg(exe)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .is_ok()
        {
            return Ok(());
        }
        Command::new(exe)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP)
            .spawn()
            .with_context(|| format!("启动 {} 失败", exe.display()))?;
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(app_bundle) = exe
            .parent()
            .and_then(|p| p.parent())
            .and_then(|p| p.parent())
        {
            if app_bundle.extension().and_then(|s| s.to_str()) == Some("app") {
                Command::new("open")
                    .arg(app_bundle)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()
                    .with_context(|| format!("启动 {} 失败", app_bundle.display()))?;
                return Ok(());
            }
        }
        Command::new(exe)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .with_context(|| format!("启动 {} 失败", exe.display()))?;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        Command::new(exe)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .with_context(|| format!("启动 {} 失败", exe.display()))?;
        return Ok(());
    }
}

#[cfg(windows)]
mod win_proc {
    use std::ffi::c_void;
    use std::io;
    use std::thread;
    use std::time::{Duration, Instant};

    const SYNCHRONIZE: u32 = 0x0010_0000;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const WAIT_OBJECT_0: u32 = 0x0000_0000;
    const WAIT_TIMEOUT: u32 = 0x0000_0102;
    const STILL_ACTIVE: u32 = 259;
    const ERROR_ACCESS_DENIED: i32 = 5;
    const ERROR_INVALID_PARAMETER: i32 = 87;

    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut c_void;
        fn WaitForSingleObject(handle: *mut c_void, millis: u32) -> u32;
        fn GetExitCodeProcess(handle: *mut c_void, code: *mut u32) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }

    /// RAII Win32 句柄守卫，确保所有非空 HANDLE 退出路径均调用 CloseHandle 零泄漏
    struct WinHandle(*mut c_void);

    impl WinHandle {
        fn open(access: u32, pid: u32) -> Result<Self, Option<i32>> {
            let raw = unsafe { OpenProcess(access, 0, pid) };
            if raw.is_null() {
                Err(io::Error::last_os_error().raw_os_error())
            } else {
                Ok(Self(raw))
            }
        }
    }

    impl Drop for WinHandle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
    }

    /// 将等待毫秒数钳制在 u32::MAX - 1 以内，严禁传入 INFINITE (0xFFFF_FFFF)
    pub fn clamp_wait_timeout_ms(timeout: Duration) -> u32 {
        timeout.as_millis().min((u32::MAX - 1) as u128) as u32
    }

    pub fn is_process_pid_alive_fast(pid: u32) -> bool {
        if pid == 0 {
            return false;
        }
        match WinHandle::open(SYNCHRONIZE, pid) {
            Ok(handle) => {
                let wait = unsafe { WaitForSingleObject(handle.0, 0) };
                wait == WAIT_TIMEOUT
            }
            Err(Some(ERROR_INVALID_PARAMETER)) => false,
            Err(Some(ERROR_ACCESS_DENIED)) => {
                match WinHandle::open(PROCESS_QUERY_LIMITED_INFORMATION, pid) {
                    Ok(handle) => {
                        let mut code: u32 = 0;
                        let ok = unsafe { GetExitCodeProcess(handle.0, &mut code) } != 0;
                        ok && code == STILL_ACTIVE
                    }
                    // 高权限存活进程拒绝访问时必须判定存活，避免误判已退出
                    Err(Some(ERROR_ACCESS_DENIED)) => true,
                    Err(Some(ERROR_INVALID_PARAMETER)) => false,
                    Err(_) => false,
                }
            }
            Err(_) => false,
        }
    }

    pub fn wait_for_pid_exit(pid: u32, timeout: Duration) -> bool {
        if pid == 0 {
            return true;
        }
        let timeout_ms = clamp_wait_timeout_ms(timeout);
        match WinHandle::open(SYNCHRONIZE, pid) {
            Ok(handle) => {
                let res = unsafe { WaitForSingleObject(handle.0, timeout_ms) };
                res == WAIT_OBJECT_0
            }
            Err(Some(ERROR_INVALID_PARAMETER)) => true,
            Err(Some(ERROR_ACCESS_DENIED)) => {
                let deadline = Instant::now() + Duration::from_millis(timeout_ms as u64);
                while is_process_pid_alive_fast(pid) {
                    let now = Instant::now();
                    if now >= deadline {
                        return false;
                    }
                    let remaining = deadline.saturating_duration_since(now);
                    thread::sleep(remaining.min(Duration::from_millis(250)));
                }
                true
            }
            Err(_) => !is_process_pid_alive_fast(pid),
        }
    }
}

/// 高速跨平台进程存活检测（Windows 走内核句柄与权限错误区分，非 Windows 保留 kill -0）
pub fn is_process_pid_alive_fast(pid: u32) -> bool {
    #[cfg(windows)]
    {
        win_proc::is_process_pid_alive_fast(pid)
    }
    #[cfg(not(windows))]
    {
        if pid == 0 {
            return false;
        }
        Command::new("kill")
            .args(["-0", &pid.to_string()])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
}

/// 等待目标 PID 退出（Windows 优先 WaitForSingleObject 内核事件 0ms 唤醒，拒绝访问时降级 250ms 轮询）
pub fn wait_for_pid_exit(pid: u32, timeout: Duration) -> bool {
    #[cfg(windows)]
    {
        win_proc::wait_for_pid_exit(pid, timeout)
    }
    #[cfg(not(windows))]
    {
        if pid == 0 {
            return true;
        }
        let deadline = std::time::Instant::now() + timeout;
        while is_process_pid_alive_fast(pid) {
            let now = std::time::Instant::now();
            if now >= deadline {
                return false;
            }
            let remaining = deadline.saturating_duration_since(now);
            std::thread::sleep(remaining.min(Duration::from_millis(250)));
        }
        true
    }
}

/// 关闭 Antigravity 释放锁后，若存在待应用的 staged ASAR，尝试在重启前完成流式原子替换
fn apply_pending_staged_asar_before_relaunch<F: Fn(&str)>(asar_path: &Path, log: &F) {
    let mut candidates = vec![Path::new(&format!("{}.shittim-staged", asar_path.display())).to_path_buf()];
    if let Ok(root) = plugin_root() {
        candidates.insert(0, crate::patcher::staged_asar_path_in_plugin(&root));
    }
    for staged in candidates {
        if !staged.exists() {
            continue;
        }
        log(&format!("[重启] 正在应用暂存的 ASAR 引导补丁: {}", staged.display()));
        if let Ok(sha256) = crate::patcher::apply_staged_asar_file(
            asar_path,
            &staged,
            8,
            Duration::from_millis(250),
        ) {
            if let Ok(root) = plugin_root() {
                let mut state = crate::plugin::read_state(&root);
                state.last_repaired_fingerprint = Some(sha256);
                let _ = crate::plugin::write_state(&root, &state);
            }
            log("[重启] 暂存 ASAR 引导补丁已生效。");
            return;
        }
    }
}

#[cfg(target_os = "windows")]
fn is_windows_image_running(image_name: &str) -> bool {
    let filter = format!("IMAGENAME eq {image_name}");
    let Ok(output) = Command::new("tasklist")
        .args(["/FI", &filter, "/FO", "CSV", "/NH"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return false;
    };
    let stdout = String::from_utf8_lossy(&output.stdout).to_ascii_lowercase();
    let needle = format!("\"{}\"", image_name.to_ascii_lowercase());
    stdout.contains(&needle)
}

#[cfg(target_os = "windows")]
fn wait_windows_image_exit(image_name: &str, timeout: Duration) -> bool {
    let deadline = std::time::Instant::now() + timeout;
    loop {
        if !is_windows_image_running(image_name) {
            return true;
        }
        let now = std::time::Instant::now();
        if now >= deadline {
            return false;
        }
        let step = deadline.saturating_duration_since(now).min(Duration::from_millis(180));
        std::thread::sleep(step);
    }
}

/// 重启 Antigravity 客户端（仅在用户明确允许重启时调用，绝不在 --no-relaunch 模式下调用）
pub fn relaunch_antigravity<F: Fn(&str)>(asar_path: &Path, log: F) -> Result<bool> {
    let Some(exe) = detect_antigravity_executable(asar_path) else {
        log("[提示] 未找到 Antigravity 主程序，请手动重启 Antigravity 生效。");
        return Ok(false);
    };

    #[cfg(target_os = "windows")]
    {
        const IMAGE: &str = "Antigravity.exe";
        if is_windows_image_running(IMAGE) {
            log("[重启] 正在关闭运行中的 Antigravity 窗口...");
            // 1. 优先优雅发送 WM_CLOSE，避免先杀 GPU/渲染子进程在桌面留下黑块死窗
            let _ = Command::new("taskkill")
                .args(["/IM", IMAGE])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .status();

            // 2. 若因常驻托盘未能自行退出，再强制清理进程树并等待进程彻底归零
            if !wait_windows_image_exit(IMAGE, Duration::from_millis(1800)) {
                let _ = Command::new("taskkill")
                    .args(["/IM", IMAGE, "/T", "/F"])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .creation_flags(CREATE_NO_WINDOW)
                    .status();
            }

            if !wait_windows_image_exit(IMAGE, Duration::from_millis(4500)) {
                log("[提示] 仍有旧 Antigravity 进程未退出（可能以更高权限运行），已跳过自动启动以防黑屏冲突；请从系统托盘完全退出后手动打开。");
                return Ok(false);
            }
            // 额外留出 250ms 供 DWM 与文件句柄彻底回收
            std::thread::sleep(Duration::from_millis(250));
        }

        apply_pending_staged_asar_before_relaunch(asar_path, &log);
        log(&format!("[重启] 正在后台独立启动 {}", exe.display()));
        spawn_detached_executable(&exe)?;
        Ok(true)
    }

    #[cfg(target_os = "macos")]
    {
        log("[重启] 正在重启 Antigravity.app...");
        let _ = Command::new("pkill")
            .args(["-x", "Antigravity"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        std::thread::sleep(std::time::Duration::from_millis(800));
        apply_pending_staged_asar_before_relaunch(asar_path, &log);
        spawn_detached_executable(&exe)?;
        return Ok(true);
    }

    #[cfg(target_os = "linux")]
    {
        log("[重启] 正在重启 Antigravity...");
        let _ = Command::new("pkill")
            .args(["-x", "antigravity"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        std::thread::sleep(std::time::Duration::from_millis(800));
        apply_pending_staged_asar_before_relaunch(asar_path, &log);
        spawn_detached_executable(&exe)?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_plugin_dir_guard_rejects_roots_and_traversal() {
        assert!(!is_safe_plugin_dir_to_delete(Path::new("")));
        assert!(!is_safe_plugin_dir_to_delete(Path::new("/")));
        assert!(!is_safe_plugin_dir_to_delete(Path::new("C:\\")));
        assert!(!is_safe_plugin_dir_to_delete(Path::new(
            "C:\\Users\\test\\.gemini\\config\\plugins"
        )));
        assert!(!is_safe_plugin_dir_to_delete(Path::new(
            "C:\\Users\\test\\.gemini\\config\\plugins\\..\\antigravity-shittim-chest"
        )));
        if let Some(home) = dirs::home_dir() {
            assert!(!is_safe_plugin_dir_to_delete(&home));
        }
        assert!(is_safe_plugin_dir_to_delete(Path::new(
            "C:\\Users\\test\\.gemini\\config\\plugins\\antigravity-shittim-chest"
        )));
    }

    #[test]
    fn delete_guard_blocks_parent_and_other_plugins() {
        assert!(is_safe_plugin_dir_to_delete(Path::new(
            r"C:\Users\Test\.gemini\config\plugins\antigravity-shittim-chest"
        )));
        assert!(!is_safe_plugin_dir_to_delete(Path::new(
            r"C:\Users\Test\.gemini\config\plugins"
        )));
        assert!(!is_safe_plugin_dir_to_delete(Path::new(
            r"C:\Users\Test\.gemini\config\plugins\antigravity-effort-slider"
        )));
        assert!(!is_safe_plugin_dir_to_delete(Path::new(
            r"C:\Users\Test\.gemini\config\plugins\codex-effort-slider"
        )));
    }

    #[test]
    fn process_pid_liveness_and_wait_for_exit_checks() {
        assert!(!is_process_pid_alive_fast(0));
        assert!(wait_for_pid_exit(0, Duration::from_millis(50)));
        assert!(is_process_pid_alive_fast(std::process::id()));

        #[cfg(windows)]
        {
            assert_eq!(win_proc::clamp_wait_timeout_ms(Duration::MAX), u32::MAX - 1);
            assert_eq!(win_proc::clamp_wait_timeout_ms(Duration::from_millis(1500)), 1500);
        }

        // 派生瞬时退出的子进程，验证内核等待瞬时返回 true（不等待整个 5s 超时）
        #[cfg(windows)]
        let mut child = Command::new("cmd")
            .args(["/C", "exit", "0"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .unwrap();
        #[cfg(not(windows))]
        let mut child = Command::new("true")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();

        let child_pid = child.id();
        let start = std::time::Instant::now();
        let exited = wait_for_pid_exit(child_pid, Duration::from_secs(5));
        let elapsed = start.elapsed();
        let _ = child.wait();

        assert!(exited, "已退出子进程应立即触发退出信号");
        assert!(
            elapsed < Duration::from_secs(3),
            "内核事件等待不应拖到超时: {elapsed:?}"
        );
        assert!(!is_process_pid_alive_fast(child_pid));
        assert!(wait_for_pid_exit(child_pid, Duration::from_millis(200)));
    }
}
