use crate::config::{default_config_path, state_root_dir};
use crate::engine::ADAPTER_VERSION;
use anyhow::{anyhow, Context, Result};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::env;
use std::ffi::c_void;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

pub const STORE_PACKAGE_NAME: &str = "OpenAI.Codex";
pub const STORE_PACKAGE_FAMILY: &str = "OpenAI.Codex_2p2nqsd0c76g0";
pub const MUTEX_NAME: &str = r"Local\ShittimChestCodexV1";
pub const BRING_TO_FRONT_EVENT_NAME: &str = r"Local\ShittimChestCodexBringToFrontV1";
pub const SHORTCUT_FILENAME_ZH: &str = "什亭之匣 · ChatGPT.lnk";
pub const SHORTCUT_FILENAME_JA: &str = "シッテムの箱 · ChatGPT.lnk";
pub const SHORTCUT_FILENAME_EN: &str = "Shittim Chest · ChatGPT.lnk";
pub const ALL_SHORTCUT_FILENAMES: [&str; 3] = [
    SHORTCUT_FILENAME_ZH,
    SHORTCUT_FILENAME_JA,
    SHORTCUT_FILENAME_EN,
];
pub const INSTALLED_EXE_NAME: &str = "codex-shittim-chest.exe";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UiLang {
    Zh,
    Ja,
    En,
}

/// Maps a Win32 LANGID (from `GetUserDefaultUILanguage`) to `UiLang` via primary language ID (`lang_id & 0x03FF`).
/// `0x04` (LANG_CHINESE) -> `Zh`, `0x11` (LANG_JAPANESE) -> `Ja`, all others -> `En`.
pub fn lang_from_win32_lang_id(lang_id: u16) -> UiLang {
    match lang_id & 0x03FF {
        0x04 => UiLang::Zh,
        0x11 => UiLang::Ja,
        _ => UiLang::En,
    }
}

/// Parses a BCP-47 / POSIX locale tag (e.g. `zh-CN`, `ja_JP.UTF-8`, `en-US`) into `UiLang`.
#[cfg_attr(windows, allow(dead_code))]
pub fn parse_lang_tag(tag: &str) -> UiLang {
    let trimmed = tag.trim();
    if trimmed.is_empty() {
        return UiLang::En;
    }
    let primary = trimmed
        .split(|c| matches!(c, '-' | '_' | '.' | '@'))
        .next()
        .unwrap_or("");
    if primary.eq_ignore_ascii_case("zh") {
        UiLang::Zh
    } else if primary.eq_ignore_ascii_case("ja") {
        UiLang::Ja
    } else {
        UiLang::En
    }
}

#[cfg(target_os = "windows")]
pub fn detect_ui_lang() -> UiLang {
    let lang_id = unsafe { GetUserDefaultUILanguage() };
    lang_from_win32_lang_id(lang_id)
}

#[cfg(not(target_os = "windows"))]
pub fn detect_ui_lang() -> UiLang {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(val) = env::var(key) {
            if !val.trim().is_empty() {
                return parse_lang_tag(&val);
            }
        }
    }
    UiLang::En
}

pub fn shortcut_filename(lang: UiLang) -> &'static str {
    match lang {
        UiLang::Zh => SHORTCUT_FILENAME_ZH,
        UiLang::Ja => SHORTCUT_FILENAME_JA,
        UiLang::En => SHORTCUT_FILENAME_EN,
    }
}

pub fn shortcut_display_name(lang: UiLang) -> &'static str {
    match lang {
        UiLang::Zh => "什亭之匣 · ChatGPT",
        UiLang::Ja => "シッテムの箱 · ChatGPT",
        UiLang::En => "Shittim Chest · ChatGPT",
    }
}

pub fn shortcut_description(lang: UiLang) -> &'static str {
    match lang {
        UiLang::Zh => "什亭之匣 · ChatGPT / Codex 桌面端零改包主题启动器",
        UiLang::Ja => "シッテムの箱 · ChatGPT / Codex デスクトップ ゼロパッチテーマランチャー",
        UiLang::En => "Shittim Chest Theme Launcher for ChatGPT / Codex Desktop (Zero-Patch)",
    }
}

pub fn dialog_title(lang: UiLang) -> &'static str {
    match lang {
        UiLang::Zh => "什亭之匣 · ChatGPT (Codex)",
        UiLang::Ja => "シッテムの箱 · ChatGPT (Codex)",
        UiLang::En => "Shittim Chest · ChatGPT (Codex)",
    }
}

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DETACHED_PROCESS: u32 = 0x0000_0008;
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
const EVENT_MODIFY_STATE: u32 = 0x0002;
const WAIT_OBJECT_0: u32 = 0x0000_0000;
const INFINITE: u32 = 0xFFFF_FFFF;
const ASFW_ANY: u32 = 0xFFFF_FFFF;
const INVALID_FILE_ATTRIBUTES: u32 = 0xFFFF_FFFF;
const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x0000_0010;
const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
const INVALID_HANDLE_VALUE: *mut c_void = (-1isize) as *mut c_void;
const HKEY_CURRENT_USER: *mut c_void = 0x8000_0001usize as *mut c_void;
const HKEY_LOCAL_MACHINE: *mut c_void = 0x8000_0002usize as *mut c_void;
const KEY_READ: u32 = 0x0002_0019;
const ERROR_SUCCESS: u32 = 0;
const ERROR_NO_MORE_ITEMS: u32 = 259;
const REG_SZ: u32 = 1;
const REG_EXPAND_SZ: u32 = 2;

pub const MB_OK: u32 = 0x0000_0000;
pub const MB_YESNO: u32 = 0x0000_0004;
pub const MB_RETRYCANCEL: u32 = 0x0000_0005;
pub const MB_ICONWARNING: u32 = 0x0000_0030;
pub const MB_ICONINFORMATION: u32 = 0x0000_0040;
pub const MB_SETFOREGROUND: u32 = 0x0001_0000;
pub const IDRETRY: i32 = 4;
pub const IDYES: i32 = 6;

#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(hwnd: *mut c_void, text: *const u16, caption: *const u16, u_type: u32) -> i32;
    fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
}

#[repr(C)]
struct ProcessEntry32W {
    dw_size: u32,
    cnt_usage: u32,
    th32_process_id: u32,
    th32_default_heap_id: usize,
    th32_module_id: u32,
    cnt_threads: u32,
    th32_parent_process_id: u32,
    pc_pri_class_base: i32,
    dw_flags: u32,
    sz_exe_file: [u16; 260],
}

#[link(name = "kernel32")]
extern "system" {
    fn CreateMutexW(attrs: *mut c_void, initial_owner: i32, name: *const u16) -> *mut c_void;
    fn CreateEventW(
        attrs: *mut c_void,
        manual_reset: i32,
        initial_state: i32,
        name: *const u16,
    ) -> *mut c_void;
    fn OpenEventW(desired_access: u32, inherit_handle: i32, name: *const u16) -> *mut c_void;
    fn SetEvent(h_event: *mut c_void) -> i32;
    fn WaitForSingleObject(h_handle: *mut c_void, dw_milliseconds: u32) -> u32;
    fn GetLastError() -> u32;
    fn GetUserDefaultUILanguage() -> u16;
    fn CloseHandle(h: *mut c_void) -> i32;
    fn AttachConsole(dw_process_id: u32) -> i32;
    fn GetFileAttributesW(lp_file_name: *const u16) -> u32;
    fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
    fn Process32FirstW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
    fn Process32NextW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
    fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> *mut c_void;
    fn QueryFullProcessImageNameW(
        h_process: *mut c_void,
        dw_flags: u32,
        lp_exe_name: *mut u16,
        lpdw_size: *mut u32,
    ) -> i32;
}

#[link(name = "advapi32")]
extern "system" {
    fn RegOpenKeyExW(
        h_key: *mut c_void,
        lp_sub_key: *const u16,
        ul_options: u32,
        sam_desired: u32,
        phk_result: *mut *mut c_void,
    ) -> u32;
    fn RegEnumKeyExW(
        h_key: *mut c_void,
        dw_index: u32,
        lp_name: *mut u16,
        lpcch_name: *mut u32,
        lp_reserved: *mut u32,
        lp_class: *mut u16,
        lpcch_class: *mut u32,
        lpft_last_write_time: *mut c_void,
    ) -> u32;
    fn RegQueryValueExW(
        h_key: *mut c_void,
        lp_value_name: *const u16,
        lp_reserved: *mut u32,
        lp_type: *mut u32,
        lp_data: *mut u8,
        lpcb_data: *mut u32,
    ) -> u32;
    fn RegCloseKey(h_key: *mut c_void) -> u32;
}

fn to_wide_nul(s: &str) -> Vec<u16> {
    std::ffi::OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

pub fn attach_parent_console_if_available() {
    const ATTACH_PARENT_PROCESS: u32 = 0xFFFF_FFFF;
    unsafe {
        let _ = AttachConsole(ATTACH_PARENT_PROCESS);
    }
}

pub fn show_notice(message: &str, flags: u32) -> i32 {
    let text_w = to_wide_nul(message);
    let title_w = to_wide_nul(dialog_title(detect_ui_lang()));
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text_w.as_ptr(),
            title_w.as_ptr(),
            flags | MB_SETFOREGROUND,
        )
    }
}

pub fn allow_any_foreground_window() {
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
}

/// Signal the already-running Shittim Chest Codex launcher to bring its themed ChatGPT window to front.
/// Never invokes `shell:AppsFolder` so Windows cannot accidentally spawn a second un-themed instance.
pub fn signal_running_instance_to_front() -> bool {
    allow_any_foreground_window();
    let name_w = to_wide_nul(BRING_TO_FRONT_EVENT_NAME);
    unsafe {
        let h = OpenEventW(EVENT_MODIFY_STATE, 0, name_w.as_ptr());
        if h.is_null() {
            return false;
        }
        let ok = SetEvent(h) != 0;
        CloseHandle(h);
        ok
    }
}

/// Named Win32 auto-reset event owned by the active launcher instance to receive bring-to-front signals.
pub struct BringToFrontSignal {
    handle: usize,
}

impl BringToFrontSignal {
    pub fn create(name: &str) -> Result<Self> {
        let name_w = to_wide_nul(name);
        let h = unsafe { CreateEventW(std::ptr::null_mut(), 0, 0, name_w.as_ptr()) };
        if h.is_null() {
            return Err(anyhow!("CreateEventW failed: win32={}", unsafe {
                GetLastError()
            }));
        }
        Ok(Self { handle: h as usize })
    }

    pub fn raw_handle(&self) -> usize {
        self.handle
    }

    /// Wait up to `timeout_ms` for the event to be signaled (auto-resets on return).
    #[cfg(test)]
    pub fn wait_handle(handle_usize: usize, timeout_ms: u32) -> bool {
        if handle_usize == 0 {
            return false;
        }
        unsafe { WaitForSingleObject(handle_usize as *mut c_void, timeout_ms) == WAIT_OBJECT_0 }
    }

    /// Block indefinitely until the event is signaled; returns false if the handle is invalid or wait fails.
    pub fn wait_forever(handle_usize: usize) -> bool {
        if handle_usize == 0 {
            return false;
        }
        unsafe { WaitForSingleObject(handle_usize as *mut c_void, INFINITE) == WAIT_OBJECT_0 }
    }

    /// Signal ourselves to unblock a background waiter thread during shutdown.
    pub fn trigger_shutdown(&self) {
        if self.handle != 0 {
            unsafe {
                let _ = SetEvent(self.handle as *mut c_void);
            }
        }
    }
}

impl Drop for BringToFrontSignal {
    fn drop(&mut self) {
        if self.handle != 0 {
            unsafe {
                CloseHandle(self.handle as *mut c_void);
            }
            self.handle = 0;
        }
    }
}

/// Spawn the installed standalone launcher (`%LOCALAPPDATA%\ShittimChest\codex\codex-shittim-chest.exe --launch`)
/// as a detached process so the installer EXE can exit immediately and release its file lock.
pub fn spawn_installed_launcher(exe_path: &Path) -> Result<()> {
    allow_any_foreground_window();
    let mut cmd = Command::new(exe_path);
    cmd.arg("--launch")
        .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    if let Some(dir) = exe_path.parent() {
        cmd.current_dir(dir);
    }
    cmd.spawn().with_context(|| match detect_ui_lang() {
        UiLang::Zh => format!("启动已安装的启动器失败：{}", exe_path.display()),
        UiLang::Ja => format!(
            "インストール済みランチャーの起動に失敗しました：{}",
            exe_path.display()
        ),
        UiLang::En => format!("Failed to launch installed launcher: {}", exe_path.display()),
    })?;
    Ok(())
}

pub struct SingleInstanceGuard {
    handle: *mut c_void,
    pub already_exists: bool,
}

impl SingleInstanceGuard {
    pub fn acquire() -> Result<Self> {
        let name_w = to_wide_nul(MUTEX_NAME);
        let handle = unsafe { CreateMutexW(std::ptr::null_mut(), 0, name_w.as_ptr()) };
        if handle.is_null() {
            return Err(anyhow!("CreateMutexW failed"));
        }
        let already_exists = unsafe { GetLastError() } == 183;
        Ok(Self {
            handle,
            already_exists,
        })
    }
}

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            unsafe {
                CloseHandle(self.handle);
            }
            self.handle = std::ptr::null_mut();
        }
    }
}

pub fn write_log(message: &str) {
    let root = state_root_dir();
    let _ = fs::create_dir_all(&root);
    let log_path = root.join("codex-launcher.log");
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(log_path) {
        let _ = writeln!(f, "[{secs}] {message}");
    }
}

pub fn install_dir() -> PathBuf {
    state_root_dir().join("codex")
}

pub fn installed_exe_path() -> PathBuf {
    install_dir().join(INSTALLED_EXE_NAME)
}

pub fn install_meta_path() -> PathBuf {
    state_root_dir().join("codex-install.json")
}

pub fn normalize_win_path_key(path: &Path) -> String {
    let resolved = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let s = resolved.to_string_lossy();
    let stripped = s.strip_prefix(r"\\?\").unwrap_or(&s);
    stripped
        .trim_end_matches(['\\', '/'])
        .replace('/', "\\")
        .to_ascii_lowercase()
}

/// Returns true iff `exe_path` resides directly inside `target_install_dir`
/// (independent of the EXE filename so user renames never confuse install vs launch mode).
pub fn is_running_from_install_dir(exe_path: &Path, target_install_dir: &Path) -> bool {
    let Some(parent) = exe_path.parent() else {
        return false;
    };
    normalize_win_path_key(parent) == normalize_win_path_key(target_install_dir)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreChatGptSpec {
    pub exe: String,
    pub install_exe: String,
    pub version: String,
    pub package_full_name: String,
    pub running: i64,
}

fn powershell_exe() -> PathBuf {
    let sys_root = env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
    PathBuf::from(sys_root)
        .join("System32")
        .join("WindowsPowerShell")
        .join("v1.0")
        .join("powershell.exe")
}

fn encode_ps_utf16le(script: &str) -> String {
    let bytes: Vec<u8> = script
        .encode_utf16()
        .flat_map(|u| u.to_le_bytes())
        .collect();
    STANDARD.encode(bytes)
}

fn is_non_dir_reparse_safe(path: &Path) -> bool {
    // Win32 GetFileAttributesW handles 0-byte WindowsApps IO_REPARSE_TAG_APPEXECLINK reparse points
    // cleanly without chasing or failing on execution aliases; fall back to symlink_metadata if needed.
    let wide = to_wide_nul(&path.to_string_lossy());
    let attrs = unsafe { GetFileAttributesW(wide.as_ptr()) };
    if attrs != INVALID_FILE_ATTRIBUTES {
        return (attrs & FILE_ATTRIBUTE_DIRECTORY) == 0;
    }
    fs::symlink_metadata(path)
        .map(|m| !m.is_dir())
        .unwrap_or(false)
}

fn parse_store_package_version(pkg_full_name: &str) -> Option<String> {
    let suffix = STORE_PACKAGE_FAMILY.split('_').next_back().unwrap_or("");
    let lower = pkg_full_name.to_ascii_lowercase();
    let expected_prefix = format!("{}_", STORE_PACKAGE_NAME.to_ascii_lowercase());
    let expected_suffix = format!("__{}", suffix.to_ascii_lowercase());
    let middle = lower
        .strip_prefix(&expected_prefix)?
        .strip_suffix(&expected_suffix)?;
    let mut parts = middle.split('_');
    let version = parts.next()?;
    let arch = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    let valid_ver = !version.is_empty()
        && version.contains('.')
        && version.bytes().all(|b| b.is_ascii_digit() || b == b'.');
    let valid_arch = matches!(arch, "x64" | "arm64" | "x86" | "neutral");
    if valid_ver && valid_arch {
        Some(version.to_string())
    } else {
        None
    }
}

fn is_trusted_store_package_root(
    pkg_root: &Path,
    pkg_full_name: &str,
    program_files: &Path,
) -> bool {
    if parse_store_package_version(pkg_full_name).is_none() {
        return false;
    }
    let windows_apps_prefix = format!("{}\\windowsapps\\", normalize_win_path_key(program_files));
    let root_norm = normalize_win_path_key(pkg_root);
    let Some(leaf) = root_norm.strip_prefix(&windows_apps_prefix) else {
        return false;
    };
    !leaf.contains('\\') && leaf == pkg_full_name.to_ascii_lowercase()
}

fn matches_store_chatgpt_process_path(full_path: &str, program_files: &Path) -> bool {
    let windows_apps_prefix = format!("{}\\windowsapps\\", normalize_win_path_key(program_files));
    let norm = normalize_win_path_key(Path::new(full_path));
    let Some(rest) = norm.strip_prefix(&windows_apps_prefix) else {
        return false;
    };
    let Some(pkg_dir) = rest.strip_suffix(r"\app\chatgpt.exe") else {
        return false;
    };
    !pkg_dir.contains('\\') && parse_store_package_version(pkg_dir).is_some()
}

fn reg_query_string_value(h_key: *mut c_void, value_name: &str) -> Option<String> {
    let val_w = to_wide_nul(value_name);
    let mut val_type: u32 = 0;
    let mut byte_len: u32 = 0;
    let rc = unsafe {
        RegQueryValueExW(
            h_key,
            val_w.as_ptr(),
            std::ptr::null_mut(),
            &mut val_type,
            std::ptr::null_mut(),
            &mut byte_len,
        )
    };
    if rc != ERROR_SUCCESS || (val_type != REG_SZ && val_type != REG_EXPAND_SZ) || byte_len < 2 {
        return None;
    }
    let mut wide_buf = vec![0u16; (byte_len as usize + 1) / 2];
    let mut actual_bytes = (wide_buf.len() * 2) as u32;
    let rc2 = unsafe {
        RegQueryValueExW(
            h_key,
            val_w.as_ptr(),
            std::ptr::null_mut(),
            &mut val_type,
            wide_buf.as_mut_ptr() as *mut u8,
            &mut actual_bytes,
        )
    };
    if rc2 != ERROR_SUCCESS {
        return None;
    }
    let len = wide_buf
        .iter()
        .position(|&c| c == 0)
        .unwrap_or(wide_buf.len());
    let s = String::from_utf16_lossy(&wide_buf[..len]).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

fn find_store_package_in_registry(program_files: &Path) -> Option<(String, String, PathBuf)> {
    let roots: [(*mut c_void, &str); 2] = [
        (
            HKEY_CURRENT_USER,
            r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Appx\AppxAllUserStore\Applications",
        ),
    ];

    for (hive, subkey) in roots {
        let subkey_w = to_wide_nul(subkey);
        let mut h_root: *mut c_void = std::ptr::null_mut();
        let rc = unsafe { RegOpenKeyExW(hive, subkey_w.as_ptr(), 0, KEY_READ, &mut h_root) };
        if rc != ERROR_SUCCESS || h_root.is_null() {
            continue;
        }

        let mut matches: Vec<String> = Vec::new();
        let mut idx: u32 = 0;
        let mut name_buf = [0u16; 512];
        loop {
            let mut name_len = name_buf.len() as u32;
            let er = unsafe {
                RegEnumKeyExW(
                    h_root,
                    idx,
                    name_buf.as_mut_ptr(),
                    &mut name_len,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            if er == ERROR_NO_MORE_ITEMS {
                break;
            }
            idx += 1;
            if er != ERROR_SUCCESS {
                continue;
            }
            let name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
            if parse_store_package_version(&name).is_some() {
                matches.push(name);
            }
        }

        matches.sort_by(|a, b| b.cmp(a));
        for pkg_full_name in matches {
            let child_w = to_wide_nul(&pkg_full_name);
            let mut h_child: *mut c_void = std::ptr::null_mut();
            let rc_child =
                unsafe { RegOpenKeyExW(h_root, child_w.as_ptr(), 0, KEY_READ, &mut h_child) };
            if rc_child != ERROR_SUCCESS || h_child.is_null() {
                continue;
            }
            let root_folder = reg_query_string_value(h_child, "PackageRootFolder");
            unsafe {
                RegCloseKey(h_child);
            }
            if let Some(root_str) = root_folder {
                let root_path = PathBuf::from(&root_str);
                if is_trusted_store_package_root(&root_path, &pkg_full_name, program_files) {
                    let install_exe = root_path.join("app").join("ChatGPT.exe");
                    if install_exe.is_file() {
                        let version = parse_store_package_version(&pkg_full_name)
                            .unwrap_or_else(|| "store".to_string());
                        unsafe {
                            RegCloseKey(h_root);
                        }
                        return Some((pkg_full_name, version, install_exe));
                    }
                }
            }
        }
        unsafe {
            RegCloseKey(h_root);
        }
    }
    None
}

/// Counts running Store ChatGPT.exe processes via Toolhelp32 + QueryFullProcessImageNameW.
/// Returns `None` (triggering full PowerShell fallback) if any ChatGPT.exe process cannot be
/// opened or queried (e.g. elevated/admin instance) so we NEVER undercount running instances.
fn count_running_store_chatgpt_native(program_files: &Path) -> Option<i64> {
    let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snap.is_null() || snap == INVALID_HANDLE_VALUE {
        return None;
    }

    let mut entry: ProcessEntry32W = unsafe { std::mem::zeroed() };
    entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
    if unsafe { Process32FirstW(snap, &mut entry) } == 0 {
        unsafe {
            CloseHandle(snap);
        }
        return None;
    }

    let mut count: i64 = 0;
    let mut path_buf = vec![0u16; 1024];
    loop {
        let name_len = entry
            .sz_exe_file
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(entry.sz_exe_file.len());
        let exe_name = String::from_utf16_lossy(&entry.sz_exe_file[..name_len]);
        if exe_name.eq_ignore_ascii_case("ChatGPT.exe") {
            let h_proc =
                unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, entry.th32_process_id) };
            if h_proc.is_null() {
                unsafe {
                    CloseHandle(snap);
                }
                return None;
            }
            let mut size = path_buf.len() as u32;
            let ok = unsafe {
                QueryFullProcessImageNameW(h_proc, 0, path_buf.as_mut_ptr(), &mut size)
            };
            unsafe {
                CloseHandle(h_proc);
            }
            if ok == 0 {
                unsafe {
                    CloseHandle(snap);
                }
                return None;
            }
            let full_path = String::from_utf16_lossy(&path_buf[..size as usize]);
            if matches_store_chatgpt_process_path(&full_path, program_files) {
                count += 1;
            }
        }
        if unsafe { Process32NextW(snap, &mut entry) } == 0 {
            break;
        }
    }

    unsafe {
        CloseHandle(snap);
    }
    Some(count)
}

fn locate_store_chatgpt_fast() -> Option<StoreChatGptSpec> {
    let local_app_data = env::var("LOCALAPPDATA").ok()?;
    let program_files = PathBuf::from(env::var("ProgramFiles").ok()?);
    let alias = PathBuf::from(local_app_data)
        .join("Microsoft")
        .join("WindowsApps")
        .join(STORE_PACKAGE_FAMILY)
        .join("chatgpt-desktop.exe");
    if !is_non_dir_reparse_safe(&alias) {
        return None;
    }
    let (pkg_full_name, version, install_exe) = find_store_package_in_registry(&program_files)?;
    let running = count_running_store_chatgpt_native(&program_files)?;
    Some(StoreChatGptSpec {
        exe: alias.to_string_lossy().into_owned(),
        install_exe: install_exe.to_string_lossy().into_owned(),
        version,
        package_full_name: pkg_full_name,
        running,
    })
}

/// Fast native Win32 Store package probe for interactive `--launch` / `--check`,
/// transparently falling back to full PowerShell `-EncodedCommand` validation if anything is uncertain.
pub fn locate_store_chatgpt_for_launch() -> Result<StoreChatGptSpec> {
    if let Some(spec) = locate_store_chatgpt_fast() {
        return Ok(spec);
    }
    locate_store_chatgpt()
}

pub fn locate_store_chatgpt() -> Result<StoreChatGptSpec> {
    let suffix = STORE_PACKAGE_FAMILY.split('_').next_back().unwrap_or("");
    let script = format!(
        r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$env:PSModulePath = "$PSHOME\Modules;" + $env:PSModulePath
$alias = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\{STORE_PACKAGE_FAMILY}\chatgpt-desktop.exe'
$pkgFullName = $null
$pkgVersion = $null
$installExe = $null

try {{
    $pkg = Get-AppxPackage -Name '{STORE_PACKAGE_NAME}' | Select-Object -First 1
    if ($pkg) {{
        if ($pkg.SignatureKind -ne 'Store' -or $pkg.PackageFamilyName -ne '{STORE_PACKAGE_FAMILY}') {{
            throw 'unverified_package'
        }}
        $candidateExe = Join-Path $pkg.InstallLocation 'app\ChatGPT.exe'
        if (-not (Test-Path -LiteralPath $candidateExe)) {{ throw 'missing_executable' }}
        $pkgFullName = [string]$pkg.PackageFullName
        $pkgVersion = [string]$pkg.Version
        $installExe = $candidateExe
    }}
}} catch {{
    if ($_.Exception.Message -eq 'unverified_package' -or $_.Exception.Message -eq 'missing_executable') {{
        throw
    }}
    # Fallback when Get-AppxPackage throws UnauthorizedAccessException under restricted tokens:
    # verify the official Store execution alias & AppModel package metadata for exact PackageFamilyName.
    $regRoots = @(
        'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages',
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Appx\AppxAllUserStore\Applications'
    )
    foreach ($root in $regRoots) {{
        if (-not (Test-Path -LiteralPath $root)) {{ continue }}
        $match = Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue |
            Where-Object {{ $_.PSChildName -like '{STORE_PACKAGE_NAME}_*__{suffix}' }} |
            Sort-Object PSChildName -Descending |
            Select-Object -First 1
        if ($match) {{
            $pkgFullName = [string]$match.PSChildName
            if ($pkgFullName -match '^{STORE_PACKAGE_NAME}_([^_]+)_') {{ $pkgVersion = $Matches[1] }}
            $pkgRoot = (Get-ItemProperty -LiteralPath $match.PSPath -ErrorAction SilentlyContinue).PackageRootFolder
            if ($pkgRoot) {{
                $cand = Join-Path $pkgRoot 'app\ChatGPT.exe'
                if (Test-Path -LiteralPath $cand) {{ $installExe = $cand }}
            }}
            break
        }}
    }}
}}

if (-not $installExe -and -not (Test-Path -LiteralPath $alias)) {{
    throw 'not_installed'
}}
$launchExe = if (Test-Path -LiteralPath $alias) {{ $alias }} else {{ $installExe }}
if (-not $pkgFullName) {{ $pkgFullName = '{STORE_PACKAGE_FAMILY}' }}
if (-not $pkgVersion) {{ $pkgVersion = 'store' }}
if (-not $installExe) {{ $installExe = $launchExe }}
$running = @(
    Get-Process -Name ChatGPT -ErrorAction SilentlyContinue |
    Where-Object {{ $_.Path -like '*\WindowsApps\{STORE_PACKAGE_NAME}_*__{suffix}\app\ChatGPT.exe' }}
).Count
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[pscustomobject]@{{
    exe = $launchExe
    installExe = $installExe
    version = [string]$pkgVersion
    packageFullName = [string]$pkgFullName
    running = [int]$running
}} | ConvertTo-Json -Compress
"#
    );

    let encoded = encode_ps_utf16le(&script);
    let output = Command::new(powershell_exe())
        .args([
            "-NonInteractive",
            "-NoProfile",
            "-EncodedCommand",
            &encoded,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .context("invoke PowerShell to locate Microsoft Store ChatGPT")?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        write_log(&format!("locate_store_chatgpt failed: {}", stderr.trim()));
        return Err(anyhow!(match detect_ui_lang() {
            UiLang::Zh => "未检测到有效的微软商店版 ChatGPT / Codex 安装包。",
            UiLang::Ja => "有効な Microsoft Store 版 ChatGPT / Codex パッケージが見つかりませんでした。",
            UiLang::En => "No valid Microsoft Store ChatGPT / Codex package was detected.",
        }));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    serde_json::from_str::<StoreChatGptSpec>(trimmed)
        .with_context(|| format!("parse Store spec JSON: {trimmed}"))
}

pub fn desktop_dir() -> Result<PathBuf> {
    if let Some(dir) = dirs::desktop_dir() {
        if !dir.as_os_str().is_empty() {
            return Ok(dir);
        }
    }
    let encoded = encode_ps_utf16le(
        "[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false);[Environment]::GetFolderPath('Desktop')",
    );
    let output = Command::new(powershell_exe())
        .args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &encoded])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .context("resolve Windows Desktop folder")?;
    if !output.status.success() {
        return Err(anyhow!(match detect_ui_lang() {
            UiLang::Zh => "无法获取 Windows 桌面目录。",
            UiLang::Ja => "Windows デスクトップフォルダを取得できませんでした。",
            UiLang::En => "Failed to resolve Windows Desktop folder.",
        }));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return Err(anyhow!(match detect_ui_lang() {
            UiLang::Zh => "桌面目录为空。",
            UiLang::Ja => "デスクトップフォルダのパスが空です。",
            UiLang::En => "Desktop folder path is empty.",
        }));
    }
    Ok(PathBuf::from(trimmed))
}

pub fn create_desktop_shortcut(shortcut_path: &Path, target_exe: &Path, lang: UiLang) -> Result<()> {
    let ps = r#"
$ErrorActionPreference = 'Stop'
$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut($env:SC_LNK)
$s.TargetPath = $env:SC_EXE
$s.Arguments = '--launch'
$s.WorkingDirectory = $env:SC_CWD
$s.IconLocation = $env:SC_EXE + ',0'
$s.Description = $env:SC_DESC
$s.Save()
"#;
    let encoded = encode_ps_utf16le(ps);
    let cwd = target_exe
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .to_string_lossy()
        .into_owned();
    let status = Command::new(powershell_exe())
        .args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &encoded])
        .env("SC_LNK", shortcut_path)
        .env("SC_EXE", target_exe)
        .env("SC_CWD", cwd)
        .env("SC_DESC", shortcut_description(lang))
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .context("create Desktop shortcut")?;
    if !status.success() {
        return Err(anyhow!(match lang {
            UiLang::Zh => "创建桌面快捷方式失败。",
            UiLang::Ja => "デスクトップショートカットの作成に失敗しました。",
            UiLang::En => "Failed to create Desktop shortcut.",
        }));
    }
    Ok(())
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallMeta {
    pub version: String,
    pub mode: String,
    pub shortcut: String,
    pub exe: String,
    pub verified_package: String,
}

fn collect_uninstall_shortcut_candidates(
    meta_shortcut: Option<&str>,
    desktop: Option<&Path>,
) -> Vec<PathBuf> {
    let mut raw = Vec::new();
    if let Some(sc) = meta_shortcut {
        if !sc.trim().is_empty() {
            raw.push(PathBuf::from(sc));
        }
    }
    if let Some(desk) = desktop {
        for name in ALL_SHORTCUT_FILENAMES {
            raw.push(desk.join(name));
        }
    }
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for path in raw {
        let key = normalize_win_path_key(&path);
        if seen.insert(key) {
            out.push(path);
        }
    }
    out
}

pub fn install_self() -> Result<InstallMeta> {
    let lang = detect_ui_lang();
    let spec = locate_store_chatgpt()?;
    let current = env::current_exe().context("resolve current executable path")?;
    let target_dir = install_dir();
    fs::create_dir_all(&target_dir)
        .with_context(|| format!("create install dir {}", target_dir.display()))?;
    let target_exe = installed_exe_path();

    if normalize_win_path_key(&current) != normalize_win_path_key(&target_exe) {
        if let Err(err) = fs::copy(&current, &target_exe) {
            // If an older copy is running or locked, surface a clear actionable message.
            return Err(anyhow!(match lang {
                UiLang::Zh => format!(
                    "无法更新已安装的启动器文件（{}）：{}\n请先退出正在运行的什亭之匣 / ChatGPT 后重试。",
                    target_exe.display(),
                    err
                ),
                UiLang::Ja => format!(
                    "インストール済みランチャーを更新できません（{}）：{}\n実行中のシッテムの箱 / ChatGPT を終了してから再試行してください。",
                    target_exe.display(),
                    err
                ),
                UiLang::En => format!(
                    "Unable to update installed launcher ({}): {}\nPlease exit running Shittim Chest / ChatGPT and try again.",
                    target_exe.display(),
                    err
                ),
            }));
        }
    }

    let desktop = desktop_dir()?;
    let shortcut_path = desktop.join(shortcut_filename(lang));
    create_desktop_shortcut(&shortcut_path, &target_exe, lang)?;

    // Remove older shortcuts created under other UI languages so the Desktop never gets duplicate icons.
    let new_shortcut_key = normalize_win_path_key(&shortcut_path);
    for other_name in ALL_SHORTCUT_FILENAMES {
        let candidate = desktop.join(other_name);
        if normalize_win_path_key(&candidate) != new_shortcut_key && candidate.is_file() {
            let _ = fs::remove_file(&candidate);
        }
    }

    let meta = InstallMeta {
        version: ADAPTER_VERSION.to_string(),
        mode: "standalone-rust".to_string(),
        shortcut: shortcut_path.to_string_lossy().into_owned(),
        exe: target_exe.to_string_lossy().into_owned(),
        verified_package: spec.package_full_name,
    };
    let meta_path = install_meta_path();
    let mut encoded = serde_json::to_string_pretty(&meta)?;
    encoded.push('\n');
    fs::write(&meta_path, encoded.as_bytes())
        .with_context(|| format!("write install metadata {}", meta_path.display()))?;

    Ok(meta)
}

pub fn uninstall_self(purge_config: bool) -> Result<Vec<String>> {
    let lang = detect_ui_lang();
    let mut notes = Vec::new();
    let meta_path = install_meta_path();
    let meta_shortcut = fs::read_to_string(&meta_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
        .and_then(|val| {
            val.get("shortcut")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
        });
    let desk = desktop_dir().ok();
    let candidates = collect_uninstall_shortcut_candidates(meta_shortcut.as_deref(), desk.as_deref());

    for path in candidates {
        if path.is_file() && fs::remove_file(&path).is_ok() {
            notes.push(match lang {
                UiLang::Zh => format!("已删除快捷方式：{}", path.display()),
                UiLang::Ja => format!("ショートカットを削除しました：{}", path.display()),
                UiLang::En => format!("Removed shortcut: {}", path.display()),
            });
        }
    }

    if meta_path.is_file() {
        let _ = fs::remove_file(&meta_path);
        notes.push(match lang {
            UiLang::Zh => format!("已删除安装元数据：{}", meta_path.display()),
            UiLang::Ja => format!(
                "インストールメタデータを削除しました：{}",
                meta_path.display()
            ),
            UiLang::En => format!("Removed install metadata: {}", meta_path.display()),
        });
    }

    let current = env::current_exe().ok();
    let installed_exe = installed_exe_path();
    let is_self_installed = current
        .as_ref()
        .map(|c| normalize_win_path_key(c) == normalize_win_path_key(&installed_exe))
        .unwrap_or(false);
    if installed_exe.is_file() && !is_self_installed {
        if fs::remove_file(&installed_exe).is_ok() {
            notes.push(match lang {
                UiLang::Zh => format!("已删除安装程序：{}", installed_exe.display()),
                UiLang::Ja => format!(
                    "インストール済み実行ファイルを削除しました：{}",
                    installed_exe.display()
                ),
                UiLang::En => format!("Removed installed executable: {}", installed_exe.display()),
            });
        }
        let _ = fs::remove_dir(install_dir());
    } else if is_self_installed {
        notes.push(match lang {
            UiLang::Zh => format!(
                "当前正从安装目录运行，如需彻底删除可执行文件请关闭后手动删除：{}",
                installed_exe.display()
            ),
            UiLang::Ja => format!(
                "インストール先ディレクトリから実行中のため、実行ファイルを完全に削除するには終了後に手動で削除してください：{}",
                installed_exe.display()
            ),
            UiLang::En => format!(
                "Currently running from the install directory. Close this app and manually delete the executable if needed: {}",
                installed_exe.display()
            ),
        });
    }

    let cfg_path = default_config_path();
    if purge_config {
        if cfg_path.is_file() {
            let _ = fs::remove_file(&cfg_path);
            notes.push(match lang {
                UiLang::Zh => format!("已清除用户配置：{}", cfg_path.display()),
                UiLang::Ja => format!("ユーザー設定を削除しました：{}", cfg_path.display()),
                UiLang::En => format!("Removed user config: {}", cfg_path.display()),
            });
        }
    } else {
        notes.push(match lang {
            UiLang::Zh => format!("已保留用户配置：{}", cfg_path.display()),
            UiLang::Ja => format!("ユーザー設定を保持しました：{}", cfg_path.display()),
            UiLang::En => format!("Preserved user config: {}", cfg_path.display()),
        });
    }

    Ok(notes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_dir_detection_is_filename_agnostic() {
        let target = PathBuf::from(r"C:\Users\Demo\AppData\Local\ShittimChest\codex");
        // Renamed EXE inside download folder -> install mode (false)
        assert!(!is_running_from_install_dir(
            Path::new(r"C:\Users\Demo\Downloads\我的什亭之匣.exe"),
            &target
        ));
        // Renamed EXE inside install directory -> launch mode (true)
        assert!(is_running_from_install_dir(
            Path::new(r"C:\Users\Demo\AppData\Local\ShittimChest\codex\custom-name.exe"),
            &target
        ));
        // Case-insensitive match on Windows
        assert!(is_running_from_install_dir(
            Path::new(r"c:\users\demo\appdata\local\shittimchest\codex\CODEX-SHITTIM-CHEST.EXE"),
            &target
        ));
    }

    #[test]
    fn bring_to_front_named_event_roundtrip() {
        let name = format!(r"Local\ShittimChestCodexTestEvt{}", std::process::id());
        let sig = BringToFrontSignal::create(&name).unwrap();
        assert!(!BringToFrontSignal::wait_handle(sig.raw_handle(), 0));
        sig.trigger_shutdown();
        assert!(BringToFrontSignal::wait_handle(sig.raw_handle(), 100));
        // Auto-reset clears state immediately after wait succeeds
        assert!(!BringToFrontSignal::wait_handle(sig.raw_handle(), 0));
    }

    #[test]
    fn store_package_root_and_process_path_validation() {
        let pf = Path::new(r"C:\Program Files");
        let valid_pkg = "OpenAI.Codex_1.2026.120.0_x64__2p2nqsd0c76g0";
        assert_eq!(
            parse_store_package_version(valid_pkg).as_deref(),
            Some("1.2026.120.0")
        );
        assert!(parse_store_package_version("OpenAI.Codex_1.0_x64__wrongfamily00").is_none());
        assert!(parse_store_package_version("Other.Pkg_1.0_x64__2p2nqsd0c76g0").is_none());
        assert!(parse_store_package_version("OpenAI.Codex_1.0_badarch__2p2nqsd0c76g0").is_none());

        assert!(is_trusted_store_package_root(
            Path::new(r"C:\Program Files\WindowsApps\OpenAI.Codex_1.2026.120.0_x64__2p2nqsd0c76g0"),
            valid_pkg,
            pf
        ));
        // Reject untrusted directory outside %ProgramFiles%\WindowsApps
        assert!(!is_trusted_store_package_root(
            Path::new(r"C:\Temp\WindowsApps\OpenAI.Codex_1.2026.120.0_x64__2p2nqsd0c76g0"),
            valid_pkg,
            pf
        ));
        // Reject nested or mismatched folder leaf
        assert!(!is_trusted_store_package_root(
            Path::new(r"C:\Program Files\WindowsApps\Evil\OpenAI.Codex_1.2026.120.0_x64__2p2nqsd0c76g0"),
            valid_pkg,
            pf
        ));

        assert!(matches_store_chatgpt_process_path(
            r"C:\Program Files\WindowsApps\OpenAI.Codex_1.2026.120.0_x64__2p2nqsd0c76g0\app\ChatGPT.exe",
            pf
        ));
        assert!(!matches_store_chatgpt_process_path(
            r"C:\Users\Demo\Downloads\WindowsApps\OpenAI.Codex_1.2026.120.0_x64__2p2nqsd0c76g0\app\ChatGPT.exe",
            pf
        ));
    }

    #[test]
    fn ui_lang_detection_and_tag_parsing() {
        assert_eq!(lang_from_win32_lang_id(0x0804), UiLang::Zh); // zh-CN
        assert_eq!(lang_from_win32_lang_id(0x0404), UiLang::Zh); // zh-TW
        assert_eq!(lang_from_win32_lang_id(0x0C04), UiLang::Zh); // zh-HK
        assert_eq!(lang_from_win32_lang_id(0x0411), UiLang::Ja); // ja-JP
        assert_eq!(lang_from_win32_lang_id(0x0409), UiLang::En); // en-US
        assert_eq!(lang_from_win32_lang_id(0x0412), UiLang::En); // ko-KR -> En
        assert_eq!(lang_from_win32_lang_id(0x040C), UiLang::En); // fr-FR -> En
        assert_eq!(lang_from_win32_lang_id(0x0000), UiLang::En);

        assert_eq!(parse_lang_tag("zh"), UiLang::Zh);
        assert_eq!(parse_lang_tag("zh-CN"), UiLang::Zh);
        assert_eq!(parse_lang_tag("zh_TW.UTF-8"), UiLang::Zh);
        assert_eq!(parse_lang_tag("ZH-Hans"), UiLang::Zh);
        assert_eq!(parse_lang_tag("ja"), UiLang::Ja);
        assert_eq!(parse_lang_tag("ja-JP"), UiLang::Ja);
        assert_eq!(parse_lang_tag("ja_JP.UTF-8"), UiLang::Ja);
        assert_eq!(parse_lang_tag("en-US"), UiLang::En);
        assert_eq!(parse_lang_tag("ko-KR"), UiLang::En);
        assert_eq!(parse_lang_tag("fr_FR.UTF-8"), UiLang::En);
        assert_eq!(parse_lang_tag("C"), UiLang::En);
        assert_eq!(parse_lang_tag(""), UiLang::En);
    }

    #[test]
    fn uninstall_shortcut_candidates_cover_all_three_languages() {
        let desk = Path::new(r"C:\Users\Demo\Desktop");
        let list = collect_uninstall_shortcut_candidates(
            Some(r"C:\Users\Demo\Desktop\Shittim Chest · ChatGPT.lnk"),
            Some(desk),
        );
        assert_eq!(list.len(), 3);
        let names: Vec<String> = list
            .iter()
            .filter_map(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .collect();
        assert!(names.contains(&SHORTCUT_FILENAME_ZH.to_string()));
        assert!(names.contains(&SHORTCUT_FILENAME_JA.to_string()));
        assert!(names.contains(&SHORTCUT_FILENAME_EN.to_string()));
    }
}
