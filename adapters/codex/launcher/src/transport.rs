use anyhow::{anyhow, Context, Result};
use serde_json::{json, Value};
use std::collections::{HashSet, VecDeque};
use std::env;
use std::ffi::c_void;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

pub const DEFAULT_REPLY_SECONDS: f64 = 12.0;

#[derive(Debug)]
pub enum TransportError {
    Timeout(String),
    Protocol(String),
    Closed(String),
}

impl std::fmt::Display for TransportError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            TransportError::Timeout(m) => write!(f, "{m}"),
            TransportError::Protocol(m) => write!(f, "{m}"),
            TransportError::Closed(m) => write!(f, "{m}"),
        }
    }
}

impl std::error::Error for TransportError {}

pub fn encode_cdp_frame<T: serde::Serialize + ?Sized>(payload: &T) -> Result<Vec<u8>> {
    let mut out = serde_json::to_vec(payload)?;
    out.push(0);
    Ok(out)
}

#[cfg(test)]
pub fn decode_cdp_frames(buffer: &[u8], chunk: &[u8]) -> Result<(Vec<Value>, Vec<u8>)> {
    let mut combined = Vec::with_capacity(buffer.len() + chunk.len());
    combined.extend_from_slice(buffer);
    combined.extend_from_slice(chunk);

    let mut messages = Vec::new();
    let mut start = 0usize;
    for (idx, &b) in combined.iter().enumerate() {
        if b == 0 {
            if idx > start {
                let msg: Value = serde_json::from_slice(&combined[start..idx])?;
                messages.push(msg);
            }
            start = idx + 1;
        }
    }
    let remainder = combined[start..].to_vec();
    Ok((messages, remainder))
}

#[cfg(target_os = "windows")]
mod win32 {
    use std::ffi::c_void;

    pub type Handle = *mut c_void;
    pub type Bool = i32;
    pub type Dword = u32;
    pub type Word = u16;

    pub const HANDLE_FLAG_INHERIT: Dword = 0x0000_0001;
    pub const PROC_THREAD_ATTRIBUTE_HANDLE_LIST: usize = 0x0002_0002;
    pub const EXTENDED_STARTUPINFO_PRESENT: Dword = 0x0008_0000;
    pub const CREATE_UNICODE_ENVIRONMENT: Dword = 0x0000_0400;
    pub const STARTF_USESHOWWINDOW: Dword = 0x0000_0001;
    pub const STARTF_USESTDHANDLES: Dword = 0x0000_0100;
    pub const SW_HIDE: Word = 0;
    pub const SW_SHOWNORMAL: Word = 1;
    pub const GENERIC_READ: Dword = 0x8000_0000;
    pub const GENERIC_WRITE: Dword = 0x4000_0000;
    pub const FILE_SHARE_READ: Dword = 0x0000_0001;
    pub const FILE_SHARE_WRITE: Dword = 0x0000_0002;
    pub const OPEN_EXISTING: Dword = 3;
    pub const FILE_ATTRIBUTE_NORMAL: Dword = 0x0000_0080;
    pub const STILL_ACTIVE: Dword = 259;
    pub const INFINITE: Dword = 0xFFFF_FFFF;
    pub const CREATE_NO_WINDOW: Dword = 0x0800_0000;
    pub const INVALID_HANDLE_VALUE: Handle = (-1isize) as Handle;

    #[repr(C)]
    pub struct SecurityAttributes {
        pub n_length: Dword,
        pub lp_security_descriptor: *mut c_void,
        pub b_inherit_handle: Bool,
    }

    #[repr(C)]
    pub struct StartupInfoW {
        pub cb: Dword,
        pub lp_reserved: *mut u16,
        pub lp_desktop: *mut u16,
        pub lp_title: *mut u16,
        pub dw_x: Dword,
        pub dw_y: Dword,
        pub dw_x_size: Dword,
        pub dw_y_size: Dword,
        pub dw_x_count_chars: Dword,
        pub dw_y_count_chars: Dword,
        pub dw_fill_attribute: Dword,
        pub dw_flags: Dword,
        pub w_show_window: Word,
        pub cb_reserved2: Word,
        pub lp_reserved2: *mut u8,
        pub h_std_input: Handle,
        pub h_std_output: Handle,
        pub h_std_error: Handle,
    }

    #[repr(C)]
    pub struct StartupInfoExW {
        pub startup_info: StartupInfoW,
        pub lp_attribute_list: *mut c_void,
    }

    #[repr(C)]
    pub struct ProcessInformation {
        pub h_process: Handle,
        pub h_thread: Handle,
        pub dw_process_id: Dword,
        pub dw_thread_id: Dword,
    }

    #[link(name = "kernel32")]
    extern "system" {
        pub fn CreateFileW(
            lp_file_name: *const u16,
            dw_desired_access: Dword,
            dw_share_mode: Dword,
            lp_security_attributes: *mut SecurityAttributes,
            dw_creation_disposition: Dword,
            dw_flags_and_attributes: Dword,
            h_template_file: Handle,
        ) -> Handle;
        pub fn CreatePipe(
            h_read_pipe: *mut Handle,
            h_write_pipe: *mut Handle,
            lp_pipe_attributes: *mut SecurityAttributes,
            n_size: Dword,
        ) -> Bool;
        pub fn SetHandleInformation(h_object: Handle, dw_mask: Dword, dw_flags: Dword) -> Bool;
        pub fn InitializeProcThreadAttributeList(
            lp_attribute_list: *mut c_void,
            dw_attribute_count: Dword,
            dw_flags: Dword,
            lp_size: *mut usize,
        ) -> Bool;
        pub fn UpdateProcThreadAttribute(
            lp_attribute_list: *mut c_void,
            dw_flags: Dword,
            attribute: usize,
            lp_value: *mut c_void,
            cb_size: usize,
            lp_previous_value: *mut c_void,
            lp_return_size: *mut usize,
        ) -> Bool;
        pub fn DeleteProcThreadAttributeList(lp_attribute_list: *mut c_void);
        pub fn CreateProcessW(
            lp_application_name: *const u16,
            lp_command_line: *mut u16,
            lp_process_attributes: *mut SecurityAttributes,
            lp_thread_attributes: *mut SecurityAttributes,
            b_inherit_handles: Bool,
            dw_creation_flags: Dword,
            lp_environment: *mut c_void,
            lp_current_directory: *const u16,
            lp_startup_info: *mut StartupInfoW,
            lp_process_information: *mut ProcessInformation,
        ) -> Bool;
        pub fn ReadFile(
            h_file: Handle,
            lp_buffer: *mut c_void,
            n_number_of_bytes_to_read: Dword,
            lp_number_of_bytes_read: *mut Dword,
            lp_overlapped: *mut c_void,
        ) -> Bool;
        pub fn WriteFile(
            h_file: Handle,
            lp_buffer: *const c_void,
            n_number_of_bytes_to_write: Dword,
            lp_number_of_bytes_written: *mut Dword,
            lp_overlapped: *mut c_void,
        ) -> Bool;
        pub fn CancelIoEx(h_file: Handle, lp_overlapped: *mut c_void) -> Bool;
        pub fn CloseHandle(h_object: Handle) -> Bool;
        pub fn WaitForSingleObject(h_handle: Handle, dw_milliseconds: Dword) -> Dword;
        pub fn GetExitCodeProcess(h_process: Handle, lp_exit_code: *mut Dword) -> Bool;
        pub fn GetLastError() -> Dword;
    }
}

fn to_wide_nul(s: &str) -> Vec<u16> {
    std::ffi::OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn quote_win_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.chars().any(|c| c == ' ' || c == '\t' || c == '"') {
        return arg.to_string();
    }
    let mut out = String::from("\"");
    let mut backslashes = 0usize;
    for ch in arg.chars() {
        if ch == '\\' {
            backslashes += 1;
        } else if ch == '"' {
            for _ in 0..(backslashes * 2 + 1) {
                out.push('\\');
            }
            out.push('"');
            backslashes = 0;
        } else {
            for _ in 0..backslashes {
                out.push('\\');
            }
            backslashes = 0;
            out.push(ch);
        }
    }
    for _ in 0..(backslashes * 2) {
        out.push('\\');
    }
    out.push('"');
    out
}

fn build_unicode_env_block(vars: &[(String, String)]) -> Vec<u16> {
    let mut sorted = vars.to_vec();
    sorted.sort_by(|a, b| a.0.to_ascii_uppercase().cmp(&b.0.to_ascii_uppercase()));
    let mut block = Vec::new();
    for (k, v) in sorted {
        let entry = format!("{k}={v}");
        block.extend(std::ffi::OsStr::new(&entry).encode_wide());
        block.push(0);
    }
    if block.is_empty() {
        block.push(0);
    }
    block.push(0);
    block
}

struct EventState {
    events: VecDeque<Value>,
    pipe_eof: bool,
    reader_done: bool,
    closed: bool,
    wake_requested: bool,
}

#[derive(serde::Serialize)]
struct EmptyObject {}

#[derive(serde::Serialize)]
#[serde(untagged)]
enum CdpParams<'a> {
    Borrowed(&'a Value),
    Empty(EmptyObject),
}

#[derive(serde::Serialize)]
struct CdpRequest<'a> {
    id: u64,
    method: &'a str,
    params: CdpParams<'a>,
    #[serde(rename = "sessionId", skip_serializing_if = "Option::is_none")]
    session_id: Option<&'a str>,
}

fn is_tracked_cdp_event(method: &str) -> bool {
    matches!(
        method,
        "Target.targetCreated"
            | "Target.targetInfoChanged"
            | "Target.targetDestroyed"
            | "Target.detachedFromTarget"
    )
}

pub struct CdpPipeClient {
    pub isolated: bool,
    pub reply_timeout: Duration,
    pub reply_deadline: Option<Instant>,
    pub temp_root: Option<PathBuf>,
    pub profile_dir: Option<PathBuf>,
    proc_handle: usize,
    proc_pid: u32,
    write_handle: Mutex<Option<usize>>,
    read_handle: Arc<Mutex<Option<usize>>>,
    closing: Arc<AtomicBool>,
    seq: Mutex<u64>,
    rx: Mutex<Receiver<Option<Value>>>,
    event_state: Arc<(Mutex<EventState>, Condvar)>,
    reader_thread: Option<JoinHandle<()>>,
}

impl CdpPipeClient {
    pub fn spawn(exe_path: &Path, isolated: bool, hidden: bool) -> Result<Self> {
        Self::spawn_inner(exe_path, &[], isolated, hidden)
    }

    fn spawn_inner(
        exe_path: &Path,
        prefix_args: &[String],
        isolated: bool,
        hidden: bool,
    ) -> Result<Self> {
        use win32::*;

        let mut child_read: Handle = std::ptr::null_mut();
        let mut parent_write: Handle = std::ptr::null_mut();
        let mut parent_read: Handle = std::ptr::null_mut();
        let mut child_write: Handle = std::ptr::null_mut();

        let mut sa = SecurityAttributes {
            n_length: std::mem::size_of::<SecurityAttributes>() as Dword,
            lp_security_descriptor: std::ptr::null_mut(),
            b_inherit_handle: 0,
        };

        unsafe {
            if CreatePipe(&mut child_read, &mut parent_write, &mut sa, 0) == 0 {
                return Err(anyhow!("CreatePipe(in) failed: win32={}", GetLastError()));
            }
            if CreatePipe(&mut parent_read, &mut child_write, &mut sa, 0) == 0 {
                let err = GetLastError();
                CloseHandle(child_read);
                CloseHandle(parent_write);
                return Err(anyhow!("CreatePipe(out) failed: win32={err}"));
            }
            if SetHandleInformation(child_read, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) == 0
                || SetHandleInformation(child_write, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) == 0
            {
                let err = GetLastError();
                CloseHandle(child_read);
                CloseHandle(parent_write);
                CloseHandle(parent_read);
                CloseHandle(child_write);
                return Err(anyhow!("SetHandleInformation failed: win32={err}"));
            }
        }

        let mut temp_root: Option<PathBuf> = None;
        let mut profile_dir: Option<PathBuf> = None;
        let mut args = vec![exe_path.to_string_lossy().into_owned()];
        args.extend(prefix_args.iter().cloned());
        args.push("--remote-debugging-pipe".to_string());
        args.push(format!(
            "--remote-debugging-io-pipes={},{}",
            child_read as usize, child_write as usize
        ));

        let mut env_pairs: Vec<(String, String)> = if isolated {
            env::vars()
                .filter(|(k, _)| {
                    let up = k.to_ascii_uppercase();
                    !up.starts_with("CODEX_")
                        && !up.starts_with("OPENAI_")
                        && !up.starts_with("ELECTRON_")
                })
                .collect()
        } else {
            env::vars().collect()
        };

        if isolated {
            let unique = format!(
                "ShittimCodexProbe-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_millis())
                    .unwrap_or(0)
            );
            let root = env::temp_dir().join(unique);
            let prof = root.join("profile");
            let home = root.join("home");
            if let Err(err) = fs::create_dir_all(&prof).and_then(|_| fs::create_dir_all(&home)) {
                unsafe {
                    CloseHandle(child_read);
                    CloseHandle(parent_write);
                    CloseHandle(parent_read);
                    CloseHandle(child_write);
                }
                let _ = fs::remove_dir_all(&root);
                return Err(err).context("create isolated probe dirs");
            }
            env_pairs.push((
                "CODEX_ELECTRON_USER_DATA_PATH".to_string(),
                prof.to_string_lossy().into_owned(),
            ));
            env_pairs.push(("CODEX_HOME".to_string(), home.to_string_lossy().into_owned()));
            args.push(format!("--user-data-dir={}", prof.display()));
            temp_root = Some(root);
            profile_dir = Some(prof);
        }

        let cmd_line_str = args
            .iter()
            .map(|a| quote_win_arg(a))
            .collect::<Vec<_>>()
            .join(" ");
        let mut cmd_line_w = to_wide_nul(&cmd_line_str);
        let mut env_block = if isolated {
            Some(build_unicode_env_block(&env_pairs))
        } else {
            None
        };

        let nul_w = to_wide_nul("NUL");
        let mut sa_inherit = SecurityAttributes {
            n_length: std::mem::size_of::<SecurityAttributes>() as Dword,
            lp_security_descriptor: std::ptr::null_mut(),
            b_inherit_handle: 1,
        };
        let nul_handle = unsafe {
            CreateFileW(
                nul_w.as_ptr(),
                GENERIC_READ | GENERIC_WRITE,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                &mut sa_inherit,
                OPEN_EXISTING,
                FILE_ATTRIBUTE_NORMAL,
                std::ptr::null_mut(),
            )
        };
        let has_nul = !nul_handle.is_null() && nul_handle != INVALID_HANDLE_VALUE;

        let mut attr_size: usize = 0;
        unsafe {
            InitializeProcThreadAttributeList(std::ptr::null_mut(), 1, 0, &mut attr_size);
        }
        let attr_words = (attr_size.max(64) + std::mem::size_of::<usize>() - 1)
            / std::mem::size_of::<usize>();
        let mut attr_buf = vec![0usize; attr_words];
        let attr_ptr = attr_buf.as_mut_ptr() as *mut c_void;
        let mut inherit_handles: Vec<Handle> = vec![child_read, child_write];
        if has_nul {
            inherit_handles.push(nul_handle);
        }

        let proc_info = unsafe {
            if InitializeProcThreadAttributeList(attr_ptr, 1, 0, &mut attr_size) == 0 {
                let err = GetLastError();
                CloseHandle(child_read);
                CloseHandle(parent_write);
                CloseHandle(parent_read);
                CloseHandle(child_write);
                if has_nul {
                    CloseHandle(nul_handle);
                }
                if let Some(ref root) = temp_root {
                    let _ = fs::remove_dir_all(root);
                }
                return Err(anyhow!(
                    "InitializeProcThreadAttributeList failed: win32={err}"
                ));
            }
            if UpdateProcThreadAttribute(
                attr_ptr,
                0,
                PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                inherit_handles.as_mut_ptr() as *mut c_void,
                inherit_handles.len() * std::mem::size_of::<Handle>(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            ) == 0
            {
                let err = GetLastError();
                DeleteProcThreadAttributeList(attr_ptr);
                CloseHandle(child_read);
                CloseHandle(parent_write);
                CloseHandle(parent_read);
                CloseHandle(child_write);
                if has_nul {
                    CloseHandle(nul_handle);
                }
                if let Some(ref root) = temp_root {
                    let _ = fs::remove_dir_all(root);
                }
                return Err(anyhow!("UpdateProcThreadAttribute failed: win32={err}"));
            }

            let mut si_ex: StartupInfoExW = std::mem::zeroed();
            si_ex.startup_info.cb = std::mem::size_of::<StartupInfoExW>() as Dword;
            if has_nul {
                si_ex.startup_info.dw_flags |= STARTF_USESTDHANDLES;
                si_ex.startup_info.h_std_input = nul_handle;
                si_ex.startup_info.h_std_output = nul_handle;
                si_ex.startup_info.h_std_error = nul_handle;
            }
            si_ex.startup_info.dw_flags |= STARTF_USESHOWWINDOW;
            si_ex.startup_info.w_show_window = if hidden { SW_HIDE } else { SW_SHOWNORMAL };
            si_ex.lp_attribute_list = attr_ptr;

            let (creation_flags, env_ptr) = match env_block.as_mut() {
                Some(block) => (
                    EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
                    block.as_mut_ptr() as *mut c_void,
                ),
                None => (EXTENDED_STARTUPINFO_PRESENT, std::ptr::null_mut()),
            };

            let mut pi: ProcessInformation = std::mem::zeroed();
            let ok = CreateProcessW(
                std::ptr::null(),
                cmd_line_w.as_mut_ptr(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                1,
                creation_flags,
                env_ptr,
                std::ptr::null(),
                &mut si_ex.startup_info,
                &mut pi,
            );
            let err = if ok == 0 { GetLastError() } else { 0 };
            DeleteProcThreadAttributeList(attr_ptr);
            // Close child-side ends in parent immediately so EOF fires cleanly on child exit.
            CloseHandle(child_read);
            CloseHandle(child_write);
            if has_nul {
                CloseHandle(nul_handle);
            }

            if ok == 0 {
                CloseHandle(parent_write);
                CloseHandle(parent_read);
                if let Some(ref root) = temp_root {
                    let _ = fs::remove_dir_all(root);
                }
                return Err(anyhow!("CreateProcessW failed: win32={err}"));
            }
            CloseHandle(pi.h_thread);
            pi
        };

        let (tx, rx): (Sender<Option<Value>>, Receiver<Option<Value>>) = mpsc::channel();
        let event_state = Arc::new((
            Mutex::new(EventState {
                events: VecDeque::with_capacity(64),
                pipe_eof: false,
                reader_done: false,
                closed: false,
                wake_requested: false,
            }),
            Condvar::new(),
        ));

        let read_handle = Arc::new(Mutex::new(Some(parent_read as usize)));
        let closing = Arc::new(AtomicBool::new(false));
        let reader_events = Arc::clone(&event_state);
        let reader_handle_ref = Arc::clone(&read_handle);
        let reader_closing = Arc::clone(&closing);
        let reader_thread = thread::spawn(move || {
            Self::reader_loop(reader_handle_ref, reader_closing, tx, reader_events);
        });

        Ok(Self {
            isolated,
            reply_timeout: Duration::from_secs_f64(DEFAULT_REPLY_SECONDS),
            reply_deadline: None,
            temp_root,
            profile_dir,
            proc_handle: proc_info.h_process as usize,
            proc_pid: proc_info.dw_process_id,
            write_handle: Mutex::new(Some(parent_write as usize)),
            read_handle,
            closing,
            seq: Mutex::new(0),
            rx: Mutex::new(rx),
            event_state,
            reader_thread: Some(reader_thread),
        })
    }

    fn reader_loop(
        read_handle: Arc<Mutex<Option<usize>>>,
        closing: Arc<AtomicBool>,
        tx: Sender<Option<Value>>,
        event_state: Arc<(Mutex<EventState>, Condvar)>,
    ) {
        use win32::*;
        let h = match read_handle.lock().ok().and_then(|g| *g) {
            Some(raw) => raw as Handle,
            None => std::ptr::null_mut(),
        };
        let mut buf: Vec<u8> = Vec::with_capacity(65536);
        let mut chunk = vec![0u8; 65536];

        if !h.is_null() {
            loop {
                if closing.load(Ordering::SeqCst) {
                    break;
                }
                let mut bytes_read: Dword = 0;
                let ok = unsafe {
                    ReadFile(
                        h,
                        chunk.as_mut_ptr() as *mut c_void,
                        chunk.len() as Dword,
                        &mut bytes_read,
                        std::ptr::null_mut(),
                    )
                };
                if ok == 0 || bytes_read == 0 {
                    break;
                }
                let search_from = buf.len();
                buf.extend_from_slice(&chunk[..bytes_read as usize]);
                let mut start = 0usize;
                let mut cursor = search_from;
                while let Some(rel) = buf[cursor..].iter().position(|&b| b == 0) {
                    let idx = cursor + rel;
                    if idx > start {
                        if let Ok(msg) = serde_json::from_slice::<Value>(&buf[start..idx]) {
                            if msg.get("id").is_some() {
                                let _ = tx.send(Some(msg));
                            } else if let Some(method) =
                                msg.get("method").and_then(|v| v.as_str())
                            {
                                if is_tracked_cdp_event(method) {
                                    let (lock, cvar) = &*event_state;
                                    if let Ok(mut guard) = lock.lock() {
                                        if guard.events.len() >= 256 {
                                            guard.events.pop_front();
                                        }
                                        guard.events.push_back(msg);
                                        cvar.notify_all();
                                    }
                                }
                            }
                        }
                    }
                    start = idx + 1;
                    cursor = start;
                }
                if start > 0 {
                    buf.drain(..start);
                    if buf.is_empty() && buf.capacity() > 65536 {
                        buf.shrink_to(65536);
                    }
                }
            }
        }

        // Single ownership: only reader_loop closes `read_handle`, synchronized with CancelIoEx in close().
        if let Ok(mut rh) = read_handle.lock() {
            if let Some(raw) = rh.take() {
                unsafe {
                    CloseHandle(raw as Handle);
                }
            }
        }
        let (lock, cvar) = &*event_state;
        if let Ok(mut guard) = lock.lock() {
            guard.pipe_eof = true;
            guard.reader_done = true;
            cvar.notify_all();
        }
        let _ = tx.send(None);
    }

    pub fn is_pipe_alive(&self) -> bool {
        let (lock, _) = &*self.event_state;
        lock.lock()
            .map(|g| !g.closed && !g.pipe_eof)
            .unwrap_or(false)
    }

    pub fn poll_exit_code(&self) -> Option<u32> {
        use win32::*;
        if self.proc_handle == 0 {
            return Some(0);
        }
        let mut code: Dword = 0;
        let ok = unsafe { GetExitCodeProcess(self.proc_handle as Handle, &mut code) };
        if ok == 0 {
            return Some(1);
        }
        if code == STILL_ACTIVE {
            None
        } else {
            Some(code)
        }
    }

    pub fn wait_process(&self) {
        use win32::*;
        if self.proc_handle != 0 {
            unsafe {
                WaitForSingleObject(self.proc_handle as Handle, INFINITE);
            }
        }
    }

    pub fn make_waker(&self) -> Box<dyn Fn() + Send + Sync> {
        let state = Arc::clone(&self.event_state);
        Box::new(move || {
            let (lock, cvar) = &*state;
            if let Ok(mut guard) = lock.lock() {
                guard.wake_requested = true;
                cvar.notify_all();
            }
        })
    }

    pub fn drain_events(&self) -> Vec<Value> {
        let (lock, _) = &*self.event_state;
        if let Ok(mut guard) = lock.lock() {
            guard.events.drain(..).collect()
        } else {
            Vec::new()
        }
    }

    pub fn wait_event(&self, timeout: Duration) -> bool {
        let (lock, cvar) = &*self.event_state;
        let Ok(mut guard) = lock.lock() else {
            return true;
        };
        if !guard.events.is_empty() || guard.pipe_eof || guard.closed || guard.wake_requested {
            guard.wake_requested = false;
            return true;
        }
        let (mut guard, _) = match cvar.wait_timeout(guard, timeout) {
            Ok(pair) => pair,
            Err(poisoned) => poisoned.into_inner(),
        };
        let woke = !guard.events.is_empty() || guard.pipe_eof || guard.closed || guard.wake_requested;
        guard.wake_requested = false;
        woke
    }

    pub fn send(
        &self,
        method: &str,
        params: Option<&Value>,
        session_id: Option<&str>,
    ) -> std::result::Result<u64, TransportError> {
        use win32::*;
        let mut write_guard = self
            .write_handle
            .lock()
            .map_err(|_| TransportError::Closed("write lock poisoned".to_string()))?;
        let Some(handle_usize) = *write_guard else {
            return Err(TransportError::Closed("CDP pipe is closed.".to_string()));
        };

        let msg_id = {
            let mut s = self
                .seq
                .lock()
                .map_err(|_| TransportError::Closed("seq lock poisoned".to_string()))?;
            *s += 1;
            *s
        };

        let request = CdpRequest {
            id: msg_id,
            method,
            params: match params {
                Some(v) => CdpParams::Borrowed(v),
                None => CdpParams::Empty(EmptyObject {}),
            },
            session_id,
        };
        let raw = encode_cdp_frame(&request)
            .map_err(|e| TransportError::Protocol(format!("encode frame failed: {e}")))?;

        let mut written_total = 0usize;
        while written_total < raw.len() {
            let mut written: Dword = 0;
            let ok = unsafe {
                WriteFile(
                    handle_usize as Handle,
                    raw[written_total..].as_ptr() as *const c_void,
                    (raw.len() - written_total) as Dword,
                    &mut written,
                    std::ptr::null_mut(),
                )
            };
            if ok == 0 || written == 0 {
                let err = unsafe { GetLastError() };
                unsafe {
                    CloseHandle(handle_usize as Handle);
                }
                *write_guard = None;
                return Err(TransportError::Closed(format!(
                    "CDP pipe write failed (win32={err})"
                )));
            }
            written_total += written as usize;
        }
        Ok(msg_id)
    }

    pub fn call(
        &self,
        method: &str,
        params: Option<Value>,
        session_id: Option<&str>,
        timeout: Option<Duration>,
        stage: Option<&str>,
    ) -> std::result::Result<Value, TransportError> {
        let effective_timeout = timeout.unwrap_or(self.reply_timeout);
        let label = match stage {
            Some(s) => format!("{s} ({method})"),
            None => method.to_string(),
        };
        let now = Instant::now();
        if let Some(dl) = self.reply_deadline {
            if now >= dl {
                return Err(TransportError::Timeout(format!(
                    "Deadline exceeded before {label}."
                )));
            }
        }

        let mut pending = HashSet::new();
        pending.insert(self.send(method, params.as_ref(), session_id)?);

        let started = now;
        let mut until = started + effective_timeout;
        if let Some(dl) = self.reply_deadline {
            until = until.min(dl);
        }

        let rx_guard = self
            .rx
            .lock()
            .map_err(|_| TransportError::Closed("rx lock poisoned".to_string()))?;

        loop {
            let now_loop = Instant::now();
            let remaining = until.saturating_duration_since(now_loop);
            match rx_guard.recv_timeout(remaining) {
                Ok(Some(msg)) => {
                    let msg_id = msg.get("id").and_then(|v| v.as_u64());
                    if let Some(id) = msg_id {
                        if pending.contains(&id) {
                            if let Some(err) = msg.get("error") {
                                let detail = err
                                    .get("message")
                                    .and_then(|v| v.as_str())
                                    .map(|s| s.to_string())
                                    .unwrap_or_else(|| err.to_string());
                                return Err(TransportError::Protocol(format!(
                                    "{label}: {detail}"
                                )));
                            }
                            return Ok(msg.get("result").cloned().unwrap_or_else(|| json!({})));
                        }
                    }
                }
                Ok(None) | Err(RecvTimeoutError::Disconnected) => {
                    return Err(TransportError::Closed(format!(
                        "CDP pipe closed while waiting for {label}."
                    )));
                }
                Err(RecvTimeoutError::Timeout) => {
                    let now_t = Instant::now();
                    if method == "Target.getTargets"
                        && self.reply_deadline.is_some()
                        && pending.len() == 1
                        && now_t < self.reply_deadline.unwrap()
                    {
                        pending.insert(self.send(method, params.as_ref(), session_id)?);
                        until = (now_t + effective_timeout).min(self.reply_deadline.unwrap());
                        continue;
                    }
                    return Err(TransportError::Timeout(format!(
                        "{label} timed out after {:.1}s.",
                        now_t.saturating_duration_since(started).as_secs_f64()
                    )));
                }
            }
        }
    }

    fn cancel_and_wait_reader(
        read_handle: &Arc<Mutex<Option<usize>>>,
        closing: &Arc<AtomicBool>,
        event_state: &Arc<(Mutex<EventState>, Condvar)>,
        deadline: Duration,
    ) -> bool {
        use win32::*;
        closing.store(true, Ordering::SeqCst);
        let started = Instant::now();
        let (lock, cvar) = &**event_state;
        loop {
            {
                if let Ok(rh) = read_handle.lock() {
                    if let Some(raw) = *rh {
                        unsafe {
                            let _ = CancelIoEx(raw as Handle, std::ptr::null_mut());
                        }
                    }
                }
            }
            let Ok(guard) = lock.lock() else {
                return false;
            };
            if guard.reader_done {
                return true;
            }
            if started.elapsed() >= deadline {
                return false;
            }
            let (guard_after, _) = match cvar.wait_timeout(guard, Duration::from_millis(15)) {
                Ok(pair) => pair,
                Err(poisoned) => poisoned.into_inner(),
            };
            if guard_after.reader_done {
                return true;
            }
        }
    }

    pub fn close(&mut self) {
        use win32::*;
        {
            let (lock, cvar) = &*self.event_state;
            if let Ok(mut guard) = lock.lock() {
                if guard.closed {
                    return;
                }
                guard.closed = true;
                cvar.notify_all();
            }
        }
        self.closing.store(true, Ordering::SeqCst);
        if let Ok(mut wg) = self.write_handle.lock() {
            if let Some(h) = wg.take() {
                unsafe {
                    CloseHandle(h as Handle);
                }
            }
        }
        if let Some(handle) = self.reader_thread.take() {
            let done = Self::cancel_and_wait_reader(
                &self.read_handle,
                &self.closing,
                &self.event_state,
                Duration::from_secs(2),
            );
            if done {
                let _ = handle.join();
            } else {
                crate::platform::write_log(
                    "warn: CDP pipe reader_thread did not exit within 2s CancelIoEx fallback timeout",
                );
            }
        }
        if self.proc_handle != 0 {
            unsafe {
                CloseHandle(self.proc_handle as Handle);
            }
            self.proc_handle = 0;
        }
    }

    pub fn terminate_isolated(&mut self) {
        use win32::*;
        if self.isolated && self.poll_exit_code().is_none() {
            let _ = Command::new("taskkill")
                .args(["/PID", &self.proc_pid.to_string(), "/T", "/F"])
                .creation_flags(CREATE_NO_WINDOW)
                .status();
            if self.proc_handle != 0 {
                unsafe {
                    WaitForSingleObject(self.proc_handle as Handle, 8000);
                }
            }
        }
        self.close();
        self.cleanup_temp();
    }

    fn cleanup_temp(&mut self) {
        let Some(root) = self.temp_root.take() else {
            return;
        };
        for _ in 0..8 {
            if !root.exists() {
                return;
            }
            if fs::remove_dir_all(&root).is_ok() {
                return;
            }
            thread::sleep(Duration::from_millis(250));
        }
        let _ = fs::remove_dir_all(&root);
    }
}

impl Drop for CdpPipeClient {
    fn drop(&mut self) {
        if self.isolated {
            self.terminate_isolated();
        } else {
            self.close();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn win32_inherited_anonymous_pipe_cdp_roundtrip() {
        // Real Win32 PROC_THREAD_ATTRIBUTE_HANDLE_LIST pipe inheritance test via PowerShell echo responder.
        let sys_root = env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
        let ps_exe = PathBuf::from(sys_root)
            .join("System32")
            .join("WindowsPowerShell")
            .join("v1.0")
            .join("powershell.exe");
        if !ps_exe.is_file() {
            return;
        }
        // Create a tiny .cmd shim in target/test-tmp that reads --remote-debugging-io-pipes=<r>,<w>
        // and answers one CDP Browser.getVersion frame via Win32 ReadFile/WriteFile in PowerShell.
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-tmp");
        fs::create_dir_all(&dir).unwrap();
        let shim_ps = dir.join(format!("cdp-echo-{}.ps1", std::process::id()));
        fs::write(
            &shim_ps,
            r#"
$pair = $null
foreach ($a in $args) {
  if ($a -like '--remote-debugging-io-pipes=*') { $pair = $a.Substring(28) }
}
if (-not $pair) { exit 2 }
$parts = $pair.Split(',')
$rh = [IntPtr][Int64]$parts[0]
$wh = [IntPtr][Int64]$parts[1]
$inFs = New-Object System.IO.FileStream((New-Object Microsoft.Win32.SafeHandles.SafeFileHandle($rh, $false)), [System.IO.FileAccess]::Read)
$outFs = New-Object System.IO.FileStream((New-Object Microsoft.Win32.SafeHandles.SafeFileHandle($wh, $false)), [System.IO.FileAccess]::Write)
$buf = New-Object System.Collections.Generic.List[byte]
while ($true) {
  $b = $inFs.ReadByte()
  if ($b -lt 0 -or $b -eq 0) { break }
  $buf.Add([byte]$b)
}
$req = [Text.Encoding]::UTF8.GetString($buf.ToArray()) | ConvertFrom-Json
$resp = @{ id = $req.id; result = @{ product = 'MockCodex/1.0'; protocolVersion = '1.3' } } | ConvertTo-Json -Compress
$bytes = [Text.Encoding]::UTF8.GetBytes($resp)
$outFs.Write($bytes, 0, $bytes.Length)
$outFs.WriteByte(0)
$outFs.Flush()
"#,
        )
        .unwrap();

        let prefix = vec![
            "-NoProfile".to_string(),
            "-NonInteractive".to_string(),
            "-ExecutionPolicy".to_string(),
            "Bypass".to_string(),
            "-File".to_string(),
            shim_ps.to_string_lossy().into_owned(),
        ];
        let mut client = CdpPipeClient::spawn_inner(&ps_exe, &prefix, false, true).unwrap();
        let res = client
            .call(
                "Browser.getVersion",
                None,
                None,
                Some(Duration::from_secs(15)),
                Some("mock handshake"),
            )
            .unwrap();
        assert_eq!(res["product"], "MockCodex/1.0");
        assert_eq!(res["protocolVersion"], "1.3");
        client.close();
        let _ = fs::remove_file(&shim_ps);
    }

    #[test]
    fn encode_decode_roundtrip_and_chunked_frames() {
        let m1 = json!({"id": 1, "method": "Browser.getVersion", "params": {}});
        let m2 = json!({"id": 2, "result": {"product": "ChatGPT"}});
        let mut combined = encode_cdp_frame(&m1).unwrap();
        combined.extend(encode_cdp_frame(&m2).unwrap());

        let split = combined.len() / 2;
        let (first, rem1) = decode_cdp_frames(&[], &combined[..split]).unwrap();
        let (second, rem2) = decode_cdp_frames(&rem1, &combined[split..]).unwrap();

        let mut all = first;
        all.extend(second);
        assert!(rem2.is_empty());
        assert_eq!(all.len(), 2);
        assert_eq!(all[0], m1);
        assert_eq!(all[1], m2);
    }

    #[test]
    fn cancel_io_ex_unblocks_blocked_pipe_reader_quickly() {
        use win32::*;
        let mut read_h: Handle = std::ptr::null_mut();
        let mut write_h: Handle = std::ptr::null_mut();
        let mut sa = SecurityAttributes {
            n_length: std::mem::size_of::<SecurityAttributes>() as Dword,
            lp_security_descriptor: std::ptr::null_mut(),
            b_inherit_handle: 0,
        };
        unsafe {
            assert_ne!(CreatePipe(&mut read_h, &mut write_h, &mut sa, 0), 0);
        }

        let (tx, _rx) = mpsc::channel();
        let event_state = Arc::new((
            Mutex::new(EventState {
                events: VecDeque::new(),
                pipe_eof: false,
                reader_done: false,
                closed: false,
                wake_requested: false,
            }),
            Condvar::new(),
        ));
        let read_handle = Arc::new(Mutex::new(Some(read_h as usize)));
        let closing = Arc::new(AtomicBool::new(false));

        let rh_clone = Arc::clone(&read_handle);
        let closing_clone = Arc::clone(&closing);
        let ev_clone = Arc::clone(&event_state);
        let reader = thread::spawn(move || {
            CdpPipeClient::reader_loop(rh_clone, closing_clone, tx, ev_clone);
        });

        // Give reader_loop a moment to enter blocking ReadFile while write_h stays open.
        thread::sleep(Duration::from_millis(30));

        let started = Instant::now();
        let done = CdpPipeClient::cancel_and_wait_reader(
            &read_handle,
            &closing,
            &event_state,
            Duration::from_secs(2),
        );
        reader.join().unwrap();
        let elapsed = started.elapsed();

        // Keep write_h open until after reader exited to prove CancelIoEx (not EOF) unblocked it.
        unsafe {
            CloseHandle(write_h);
        }
        assert!(done, "reader_loop should exit via CancelIoEx");
        assert!(
            elapsed < Duration::from_millis(200),
            "CancelIoEx unblock took too long: {elapsed:?}"
        );
        assert!(read_handle.lock().unwrap().is_none());
    }
}
