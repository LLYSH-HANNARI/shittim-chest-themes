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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UiLang {
    Zh,
    Ja,
    En,
}

impl UiLang {
    pub fn code(self) -> &'static str {
        match self {
            Self::Zh => "zh",
            Self::Ja => "ja",
            Self::En => "en",
        }
    }

    pub fn pick<'a>(self, zh: &'a str, ja: &'a str, en: &'a str) -> &'a str {
        match self {
            Self::Zh => zh,
            Self::Ja => ja,
            Self::En => en,
        }
    }
}

#[cfg_attr(windows, allow(dead_code))]
pub fn parse_ui_lang(raw: &str) -> UiLang {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.starts_with("zh") {
        UiLang::Zh
    } else if lower.starts_with("ja") {
        UiLang::Ja
    } else {
        UiLang::En
    }
}

pub fn detect_system_ui_lang() -> UiLang {
    #[cfg(target_os = "windows")]
    {
        extern "system" {
            fn GetUserDefaultUILanguage() -> u16;
        }
        let lang_id = unsafe { GetUserDefaultUILanguage() };
        match lang_id & 0x03FF {
            0x04 => UiLang::Zh,
            0x11 => UiLang::Ja,
            _ => UiLang::En,
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
            if let Ok(val) = env::var(key) {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    return parse_ui_lang(trimmed);
                }
            }
        }
        UiLang::En
    }
}

/// 读取界面语言：严格跟随操作系统显示语言（不读取 Antigravity 内部 agy.locale）
pub fn detect_antigravity_host_ui_lang() -> UiLang {
    detect_system_ui_lang()
}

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
    let lang = detect_system_ui_lang();
    bail!(
        "{}",
        lang.pick(
            "未能探测到 Antigravity 的 app.asar 路径，请使用 --asar 显式指定",
            "Antigravity の app.asar パスを検出できませんでした。--asar で明示的に指定してください",
            "Could not detect Antigravity's app.asar path. Please specify it explicitly with --asar",
        )
    )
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
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const INVALID_HANDLE_VALUE: *mut c_void = (-1isize) as *mut c_void;
    const WAIT_OBJECT_0: u32 = 0x0000_0000;
    const WAIT_TIMEOUT: u32 = 0x0000_0102;
    const STILL_ACTIVE: u32 = 259;
    const ERROR_ACCESS_DENIED: i32 = 5;
    const ERROR_INVALID_PARAMETER: i32 = 87;

    #[repr(C)]
    pub(super) struct ProcessEntry32W {
        pub(super) dw_size: u32,
        pub(super) cnt_usage: u32,
        pub(super) th32_process_id: u32,
        pub(super) th32_default_heap_id: usize,
        pub(super) th32_module_id: u32,
        pub(super) cnt_threads: u32,
        pub(super) th32_parent_process_id: u32,
        pub(super) pc_pri_class_base: i32,
        pub(super) dw_flags: u32,
        pub(super) sz_exe_file: [u16; 260],
    }

    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut c_void;
        fn WaitForSingleObject(handle: *mut c_void, millis: u32) -> u32;
        fn GetExitCodeProcess(handle: *mut c_void, code: *mut u32) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
        fn Process32FirstW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
    }

    pub(super) fn exe_name_matches_image(sz_exe_file: &[u16], image_name: &str) -> bool {
        let nul_pos = sz_exe_file
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(sz_exe_file.len());
        let exe_name = String::from_utf16_lossy(&sz_exe_file[..nul_pos]);
        exe_name.eq_ignore_ascii_case(image_name)
    }

    /// 通过 Toolhelp32 系统进程快照精确收集匹配镜像名的 PID（严格区分快照成功为空与快照失败回退）
    pub(super) fn collect_image_pids(image_name: &str) -> Option<Vec<u32>> {
        let raw = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if raw.is_null() || raw == INVALID_HANDLE_VALUE {
            return None;
        }
        let snapshot = WinHandle(raw);
        let mut entry = ProcessEntry32W {
            dw_size: std::mem::size_of::<ProcessEntry32W>() as u32,
            cnt_usage: 0,
            th32_process_id: 0,
            th32_default_heap_id: 0,
            th32_module_id: 0,
            cnt_threads: 0,
            th32_parent_process_id: 0,
            pc_pri_class_base: 0,
            dw_flags: 0,
            sz_exe_file: [0; 260],
        };
        if unsafe { Process32FirstW(snapshot.0, &mut entry) } == 0 {
            return None;
        }
        let mut pids = Vec::new();
        loop {
            if entry.th32_process_id != 0 && exe_name_matches_image(&entry.sz_exe_file, image_name) {
                pids.push(entry.th32_process_id);
            }
            if unsafe { Process32NextW(snapshot.0, &mut entry) } == 0 {
                break;
            }
        }
        Some(pids)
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

/// 高速跨平台进程存活检测（Windows 走内核句柄与权限错误区分，Linux 走 /proc 排除僵尸进程，macOS 走 kill -0）
pub fn is_process_pid_alive_fast(pid: u32) -> bool {
    #[cfg(windows)]
    {
        win_proc::is_process_pid_alive_fast(pid)
    }
    #[cfg(target_os = "linux")]
    {
        if pid == 0 {
            return false;
        }
        let stat_path = format!("/proc/{pid}/stat");
        match std::fs::read_to_string(&stat_path) {
            Ok(content) => {
                // /proc/<pid>/stat 格式为 "<pid> (<comm>) <state> ..."，进程名可能含括号与空格，取最后一个 ')'
                let state = content
                    .rfind(')')
                    .and_then(|idx| content[idx + 1..].trim_start().chars().next());
                !matches!(state, Some('Z' | 'X' | 'x'))
            }
            Err(_) => false,
        }
    }
    #[cfg(all(not(windows), not(target_os = "linux")))]
    {
        if pid == 0 {
            return false;
        }
        Command::new("kill")
            .args(["-0", &pid.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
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
    let lang = detect_system_ui_lang();
    let mut candidates = vec![Path::new(&format!("{}.shittim-staged", asar_path.display())).to_path_buf()];
    if let Ok(root) = plugin_root() {
        candidates.insert(0, crate::patcher::staged_asar_path_in_plugin(&root));
    }
    for staged in candidates {
        if !staged.exists() {
            continue;
        }
        log(&format!(
            "{} {}",
            lang.pick(
                "[重启] 正在应用暂存的 ASAR 引导补丁:",
                "[再起動] ステージング済みの ASAR ブートパッチを適用しています:",
                "[Relaunch] Applying staged ASAR loader patch:",
            ),
            staged.display()
        ));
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
            log(lang.pick(
                "[重启] 暂存 ASAR 引导补丁已生效。",
                "[再起動] ステージング済みの ASAR ブートパッチを適用しました。",
                "[Relaunch] Staged ASAR loader patch applied.",
            ));
            return;
        }
    }
}

#[cfg(target_os = "windows")]
fn is_windows_image_running_tasklist(image_name: &str) -> bool {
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
fn is_windows_image_running(image_name: &str) -> bool {
    match win_proc::collect_image_pids(image_name) {
        Some(pids) => !pids.is_empty(),
        None => is_windows_image_running_tasklist(image_name),
    }
}

#[cfg(target_os = "windows")]
fn wait_windows_image_exit(image_name: &str, timeout: Duration) -> bool {
    let deadline = std::time::Instant::now() + timeout;
    let mut last_pid: Option<u32> = None;
    loop {
        match win_proc::collect_image_pids(image_name) {
            Some(pids) => {
                if pids.is_empty() {
                    return true;
                }
                let now = std::time::Instant::now();
                if now >= deadline {
                    return false;
                }
                let remaining = deadline.saturating_duration_since(now);
                let target_pid = pids[0];
                // 同一 PID 在 wait_for_pid_exit 返回后仍存在于快照时短睡防忙等
                if last_pid == Some(target_pid) {
                    std::thread::sleep(remaining.min(Duration::from_millis(50)));
                    continue;
                }
                last_pid = Some(target_pid);
                let _ = win_proc::wait_for_pid_exit(target_pid, remaining);
            }
            None => {
                if !is_windows_image_running_tasklist(image_name) {
                    return true;
                }
                let now = std::time::Instant::now();
                if now >= deadline {
                    return false;
                }
                let step = deadline
                    .saturating_duration_since(now)
                    .min(Duration::from_millis(180));
                std::thread::sleep(step);
            }
        }
    }
}

/// 重启 Antigravity 客户端（仅在用户明确允许重启时调用，绝不在 --no-relaunch 模式下调用）
pub fn relaunch_antigravity<F: Fn(&str)>(asar_path: &Path, log: F) -> Result<bool> {
    let lang = detect_system_ui_lang();
    let Some(exe) = detect_antigravity_executable(asar_path) else {
        log(lang.pick(
            "[提示] 未找到 Antigravity 主程序，请手动重启 Antigravity 生效。",
            "[情報] Antigravity 実行ファイルが見つかりませんでした。変更を反映するため手動で Antigravity を再起動してください。",
            "[Info] Antigravity executable not found. Please restart Antigravity manually to apply changes.",
        ));
        return Ok(false);
    };

    #[cfg(target_os = "windows")]
    {
        const IMAGE: &str = "Antigravity.exe";
        if is_windows_image_running(IMAGE) {
            log(lang.pick(
                "[重启] 正在关闭运行中的 Antigravity 窗口...",
                "[再起動] 実行中の Antigravity ウィンドウを終了しています...",
                "[Relaunch] Closing running Antigravity windows...",
            ));
            // 1. 优先优雅发送 WM_CLOSE，避免先杀 GPU/渲染子进程在桌面留下黑块死窗
            let _ = Command::new("taskkill")
                .args(["/IM", IMAGE])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW)
                .status();

            // 2. 若因常驻托盘未能自行退出，再强制清理进程树并等待进程彻底归零
            let mut exited = wait_windows_image_exit(IMAGE, Duration::from_millis(1800));
            if !exited {
                let _ = Command::new("taskkill")
                    .args(["/IM", IMAGE, "/T", "/F"])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .creation_flags(CREATE_NO_WINDOW)
                    .status();
                exited = wait_windows_image_exit(IMAGE, Duration::from_millis(4500));
            }

            if !exited {
                log(lang.pick(
                    "[提示] 仍有旧 Antigravity 进程未退出（可能以更高权限运行），已跳过自动启动以防黑屏冲突；请从系统托盘完全退出后手动打开。",
                    "[情報] 以前の Antigravity プロセスが終了していません（管理者権限で実行されている可能性があります）。画面競合を防ぐため自動起動をスキップしました。システムトレイから完全に終了してから手動で起動してください。",
                    "[Info] An older Antigravity process is still running (possibly elevated). Skipped auto-launch to prevent black-screen conflicts; please exit it completely from the system tray and launch manually.",
                ));
                return Ok(false);
            }
            // 额外留出 250ms 供 DWM 与文件句柄彻底回收
            std::thread::sleep(Duration::from_millis(250));
        }

        apply_pending_staged_asar_before_relaunch(asar_path, &log);
        log(&format!(
            "{} {}",
            lang.pick(
                "[重启] 正在后台独立启动",
                "[再起動] バックグラウンドで独立起動しています:",
                "[Relaunch] Launching detached in background:",
            ),
            exe.display()
        ));
        spawn_detached_executable(&exe)?;
        Ok(true)
    }

    #[cfg(target_os = "macos")]
    {
        log(lang.pick(
            "[重启] 正在重启 Antigravity.app...",
            "[再起動] Antigravity.app を再起動しています...",
            "[Relaunch] Restarting Antigravity.app...",
        ));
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
        log(lang.pick(
            "[重启] 正在重启 Antigravity...",
            "[再起動] Antigravity を再起動しています...",
            "[Relaunch] Restarting Antigravity...",
        ));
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
        let test_home = if cfg!(windows) {
            PathBuf::from(r"C:\Users\test")
        } else {
            PathBuf::from("/home/test")
        };
        let plugins_dir = test_home.join(".gemini").join("config").join("plugins");
        let traversal_dir = plugins_dir.join("..").join(PLUGIN_ID);
        let valid_plugin_dir = plugins_dir.join(PLUGIN_ID);

        assert!(!is_safe_plugin_dir_to_delete(Path::new("")));
        assert!(!is_safe_plugin_dir_to_delete(Path::new("/")));
        assert!(!is_safe_plugin_dir_to_delete(Path::new("C:\\")));
        assert!(!is_safe_plugin_dir_to_delete(&plugins_dir));
        assert!(!is_safe_plugin_dir_to_delete(&traversal_dir));
        if let Some(home) = dirs::home_dir() {
            assert!(!is_safe_plugin_dir_to_delete(&home));
        }
        assert!(is_safe_plugin_dir_to_delete(&valid_plugin_dir));
    }

    #[test]
    fn delete_guard_blocks_parent_and_other_plugins() {
        let plugins_dir = if cfg!(windows) {
            PathBuf::from(r"C:\Users\Test\.gemini\config\plugins")
        } else {
            PathBuf::from("/home/test/.gemini/config/plugins")
        };

        assert!(is_safe_plugin_dir_to_delete(&plugins_dir.join(PLUGIN_ID)));
        assert!(!is_safe_plugin_dir_to_delete(&plugins_dir));
        assert!(!is_safe_plugin_dir_to_delete(
            &plugins_dir.join("antigravity-effort-slider")
        ));
        assert!(!is_safe_plugin_dir_to_delete(
            &plugins_dir.join("codex-effort-slider")
        ));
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

        // 派生瞬时退出的子进程，验证等待函数及时返回 true（Unix 下由后台线程回收防僵尸态阻塞 kill -0）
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
        let mut child = Command::new("sh")
            .args(["-c", "sleep 0.05"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();

        let child_pid = child.id();
        #[cfg(not(windows))]
        let reaper = std::thread::spawn(move || {
            let _ = child.wait();
        });

        let start = std::time::Instant::now();
        let exited = wait_for_pid_exit(child_pid, Duration::from_secs(5));
        let elapsed = start.elapsed();

        #[cfg(windows)]
        let _ = child.wait();
        #[cfg(not(windows))]
        let _ = reaper.join();

        assert!(exited, "已退出子进程应立即触发退出信号");
        assert!(
            elapsed < Duration::from_secs(3),
            "内核事件等待不应拖到超时: {elapsed:?}"
        );
        assert!(!is_process_pid_alive_fast(child_pid));
        assert!(wait_for_pid_exit(child_pid, Duration::from_millis(200)));
    }

    #[cfg(windows)]
    #[test]
    fn win_toolhelp_entry_layout_and_exact_image_match() {
        #[cfg(target_pointer_width = "64")]
        assert_eq!(std::mem::size_of::<win_proc::ProcessEntry32W>(), 568);

        let to_wide_buf = |s: &str, trailing: &str| -> [u16; 260] {
            let mut buf = [0u16; 260];
            let mut idx = 0usize;
            for u in s.encode_utf16() {
                buf[idx] = u;
                idx += 1;
            }
            buf[idx] = 0;
            idx += 1;
            for u in trailing.encode_utf16() {
                if idx >= buf.len() {
                    break;
                }
                buf[idx] = u;
                idx += 1;
            }
            buf
        };

        // 精确全名大小写不敏感匹配 + 首个 NUL 截断（忽略尾随残留脏数据）
        assert!(win_proc::exe_name_matches_image(
            &to_wide_buf("Antigravity.exe", " IDE.exe"),
            "antigravity.exe"
        ));
        assert!(win_proc::exe_name_matches_image(
            &to_wide_buf("antigravity.exe", ""),
            "Antigravity.exe"
        ));
        // 严禁误匹配 Antigravity IDE.exe 或前缀/子串变体
        assert!(!win_proc::exe_name_matches_image(
            &to_wide_buf("Antigravity IDE.exe", ""),
            "Antigravity.exe"
        ));
        assert!(!win_proc::exe_name_matches_image(
            &to_wide_buf("MyAntigravity.exe", ""),
            "Antigravity.exe"
        ));

        // 真实进程快照冒烟：可定位当前测试进程自身，且不匹配不存在镜像名
        let self_name = std::env::current_exe()
            .ok()
            .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .expect("current_exe should have a filename");
        let self_pids = win_proc::collect_image_pids(&self_name)
            .expect("CreateToolhelp32Snapshot should succeed on Windows");
        assert!(self_pids.contains(&std::process::id()));
        assert!(!is_windows_image_running("__nonexistent_shittim_probe_99999__.exe"));
    }

    #[test]
    fn parse_ui_lang_maps_zh_ja_and_falls_back_to_en() {
        assert_eq!(UiLang::Zh.code(), "zh");
        assert_eq!(UiLang::Ja.code(), "ja");
        assert_eq!(UiLang::En.code(), "en");

        assert_eq!(parse_ui_lang("zh"), UiLang::Zh);
        assert_eq!(parse_ui_lang("zh-CN"), UiLang::Zh);
        assert_eq!(parse_ui_lang("zh_TW"), UiLang::Zh);
        assert_eq!(parse_ui_lang("zh-Hans"), UiLang::Zh);
        assert_eq!(parse_ui_lang("ZH-HK"), UiLang::Zh);
        assert_eq!(parse_ui_lang("  zh-SG  "), UiLang::Zh);

        assert_eq!(parse_ui_lang("ja"), UiLang::Ja);
        assert_eq!(parse_ui_lang("ja-JP"), UiLang::Ja);
        assert_eq!(parse_ui_lang("JA_JP.UTF-8"), UiLang::Ja);

        assert_eq!(parse_ui_lang("en"), UiLang::En);
        assert_eq!(parse_ui_lang("en-US"), UiLang::En);
        assert_eq!(parse_ui_lang("fr-FR"), UiLang::En);
        assert_eq!(parse_ui_lang("ko-KR"), UiLang::En);
        assert_eq!(parse_ui_lang(""), UiLang::En);
        assert_eq!(parse_ui_lang("   "), UiLang::En);
    }

    #[test]
    fn host_ui_lang_follows_system_language_only() {
        assert_eq!(detect_antigravity_host_ui_lang(), detect_system_ui_lang());
    }
}
