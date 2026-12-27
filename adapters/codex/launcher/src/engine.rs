use crate::assets::{
    EmbeddedAssetsSerialize, BOOT_OVERLAY_JS, CURSOR_FX_RUNTIME_JS, THEME_CSS, THEME_RUNTIME_JS,
};
use crate::config::{CodexConfig, ConfigStore};
use crate::transport::{CdpPipeClient, TransportError};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::io;

pub const ADAPTER_VERSION: &str = "0.1.0";
pub const ISOLATED_WORLD_NAME: &str = "ShittimChest.Codex.v1";
const ESTIMATED_BUNDLE_BYTES: usize = 2_450_000;

pub fn is_accepted_page_url(url: &str) -> bool {
    if !url.starts_with("app://-/") && url != "app://-" {
        return false;
    }
    let rest = url.strip_prefix("app://-").unwrap_or("");
    let path = rest.split(['?', '#']).next().unwrap_or("");
    path != "/application-network" && path != "/browser"
}

/// Streams JSON bytes directly into a `Vec<u8>` while escaping `<` as `\u003c` in a single pass.
struct HtmlSafeJsonWriter<'a>(&'a mut Vec<u8>);

impl io::Write for HtmlSafeJsonWriter<'_> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let mut start = 0usize;
        for (idx, &b) in buf.iter().enumerate() {
            if b == b'<' {
                if idx > start {
                    self.0.extend_from_slice(&buf[start..idx]);
                }
                self.0.extend_from_slice(br"\u003c");
                start = idx + 1;
            }
        }
        if start < buf.len() {
            self.0.extend_from_slice(&buf[start..]);
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BundlePayload<'a> {
    version: &'a str,
    css: &'a str,
    assets: EmbeddedAssetsSerialize,
    config: &'a CodexConfig,
    revision: u64,
    play_boot: bool,
    system_locale: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct TargetSummary {
    target_type: String,
    url: String,
}

pub struct ShittimEngine {
    sessions: HashMap<String, String>,
    bridges: HashMap<String, (String, i64, String)>,
    fx_loaded_contexts: HashSet<(String, i64)>,
    fx_notified_contexts: HashSet<(String, i64)>,
    known_targets: HashMap<String, TargetSummary>,
    target_discovery_enabled: Option<bool>,
    boot_played: bool,
    pub saw_theme_page: bool,
    pub last_had_action: bool,
    pub last_had_topology_change: bool,
}

impl ShittimEngine {
    pub fn new() -> Self {
        Self {
            sessions: HashMap::new(),
            bridges: HashMap::new(),
            fx_loaded_contexts: HashSet::new(),
            fx_notified_contexts: HashSet::new(),
            known_targets: HashMap::new(),
            target_discovery_enabled: None,
            boot_played: false,
            saw_theme_page: false,
            last_had_action: false,
            last_had_topology_change: false,
        }
    }

    fn build_bundle_source(
        &self,
        config_store: &ConfigStore,
        play_boot: bool,
    ) -> Result<String, TransportError> {
        let system_locale = match crate::platform::detect_ui_lang() {
            crate::platform::UiLang::Zh => "zh",
            crate::platform::UiLang::Ja => "ja",
            crate::platform::UiLang::En => "en",
        };
        let payload = BundlePayload {
            version: ADAPTER_VERSION,
            css: THEME_CSS,
            assets: EmbeddedAssetsSerialize,
            config: &config_store.values,
            revision: config_store.revision,
            play_boot,
            system_locale,
        };
        let mut buf = Vec::with_capacity(ESTIMATED_BUNDLE_BYTES);
        buf.extend_from_slice(b"(function(){\nconst __bootFactory = (");
        buf.extend_from_slice(BOOT_OVERLAY_JS.trim().as_bytes());
        buf.extend_from_slice(b");\nconst __runtimeFactory = (");
        buf.extend_from_slice(THEME_RUNTIME_JS.trim().as_bytes());
        buf.extend_from_slice(b");\nconst __payload = ");
        serde_json::to_writer(HtmlSafeJsonWriter(&mut buf), &payload)
            .map_err(|e| TransportError::Protocol(format!("serialize payload failed: {e}")))?;
        buf.extend_from_slice(b";\nreturn __runtimeFactory(__payload, __bootFactory);\n})()");
        String::from_utf8(buf)
            .map_err(|e| TransportError::Protocol(format!("bundle payload utf8 error: {e}")))
    }

    fn call_bridge(
        pipe: &CdpPipeClient,
        bridge: &(String, i64, String),
        fn_declaration: &str,
        args: Vec<Value>,
    ) -> Result<Option<Value>, TransportError> {
        let wrapped_args: Vec<Value> = args.into_iter().map(|v| json!({ "value": v })).collect();
        let res = pipe.call(
            "Runtime.callFunctionOn",
            Some(json!({
                "objectId": bridge.2,
                "functionDeclaration": fn_declaration,
                "arguments": wrapped_args,
                "returnByValue": true,
            })),
            Some(&bridge.0),
            None,
            None,
        )?;
        if res.get("exceptionDetails").is_some() {
            return Ok(None);
        }
        Ok(res.get("result").and_then(|r| r.get("value")).cloned())
    }

    fn ensure_cursor_fx_loaded(
        &mut self,
        pipe: &CdpPipeClient,
        session_id: &str,
        ctx_id: i64,
    ) -> Result<bool, TransportError> {
        let key = (session_id.to_string(), ctx_id);
        if self.fx_loaded_contexts.contains(&key) {
            return Ok(true);
        }
        let suffix = "\n;Boolean(globalThis.__shittimCursorFx);";
        let mut expr = String::with_capacity(CURSOR_FX_RUNTIME_JS.len() + suffix.len());
        expr.push_str(CURSOR_FX_RUNTIME_JS);
        expr.push_str(suffix);
        let res = pipe.call(
            "Runtime.evaluate",
            Some(json!({
                "contextId": ctx_id,
                "expression": expr,
                "returnByValue": true,
            })),
            Some(session_id),
            None,
            Some("load cursor-fx runtime"),
        )?;
        if res.get("exceptionDetails").is_some() {
            return Ok(false);
        }
        let loaded = res
            .get("result")
            .and_then(|r| r.get("value"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if loaded {
            self.fx_loaded_contexts.insert(key);
        }
        Ok(loaded)
    }

    fn ensure_cursor_fx_ready(
        &mut self,
        pipe: &CdpPipeClient,
        bridge: &(String, i64, String),
    ) -> Result<(), TransportError> {
        let key = (bridge.0.clone(), bridge.1);
        if self.fx_loaded_contexts.contains(&key) && self.fx_notified_contexts.contains(&key) {
            return Ok(());
        }
        if self.ensure_cursor_fx_loaded(pipe, &bridge.0, bridge.1)?
            && !self.fx_notified_contexts.contains(&key)
        {
            let _ = Self::call_bridge(
                pipe,
                bridge,
                "function(){ return this.onCursorFxReady && this.onCursorFxReady(); }",
                vec![],
            )?;
            self.fx_notified_contexts.insert(key);
        }
        Ok(())
    }

    fn drop_target(&mut self, target_id: &str) {
        let session_id = self.sessions.remove(target_id);
        if let Some(bridge) = self.bridges.remove(target_id) {
            let key = (bridge.0, bridge.1);
            self.fx_loaded_contexts.remove(&key);
            self.fx_notified_contexts.remove(&key);
        }
        if let Some(sid) = session_id {
            self.fx_loaded_contexts.retain(|(s, _)| s != &sid);
            self.fx_notified_contexts.retain(|(s, _)| s != &sid);
        }
    }

    fn invalidate_bridge(&mut self, target_id: &str) {
        if let Some(bridge) = self.bridges.remove(target_id) {
            let key = (bridge.0, bridge.1);
            self.fx_loaded_contexts.remove(&key);
            self.fx_notified_contexts.remove(&key);
        }
    }

    fn upsert_target_info(&mut self, info: &Value) -> bool {
        let Some(tid) = info.get("targetId").and_then(|v| v.as_str()) else {
            return false;
        };
        let target_type = info.get("type").and_then(|v| v.as_str()).unwrap_or("");
        let url = info.get("url").and_then(|v| v.as_str()).unwrap_or("");
        if let Some(existing) = self.known_targets.get_mut(tid) {
            if existing.target_type == target_type && existing.url == url {
                return false;
            }
            existing.target_type.clear();
            existing.target_type.push_str(target_type);
            existing.url.clear();
            existing.url.push_str(url);
            return true;
        }
        self.known_targets.insert(
            tid.to_string(),
            TargetSummary {
                target_type: target_type.to_string(),
                url: url.to_string(),
            },
        );
        true
    }

    fn apply_event_list(&mut self, events: Vec<Value>) -> bool {
        let mut changed = false;
        for ev in events {
            let method = ev.get("method").and_then(|v| v.as_str()).unwrap_or("");
            let params = ev.get("params");
            match method {
                "Target.targetCreated" | "Target.targetInfoChanged" => {
                    if let Some(info) = params.and_then(|p| p.get("targetInfo")) {
                        if self.upsert_target_info(info) {
                            changed = true;
                        }
                    }
                }
                "Target.targetDestroyed" => {
                    if let Some(tid) = params
                        .and_then(|p| p.get("targetId"))
                        .and_then(|v| v.as_str())
                    {
                        self.known_targets.remove(tid);
                        self.drop_target(tid);
                        changed = true;
                    }
                }
                "Target.detachedFromTarget" => {
                    if let Some(sid) = params
                        .and_then(|p| p.get("sessionId"))
                        .and_then(|v| v.as_str())
                    {
                        let tids: Vec<String> = self
                            .sessions
                            .iter()
                            .filter(|(_, mapped)| mapped.as_str() == sid)
                            .map(|(tid, _)| tid.clone())
                            .collect();
                        for tid in tids {
                            self.drop_target(&tid);
                        }
                        changed = true;
                    }
                }
                _ => {}
            }
        }
        changed
    }

    fn apply_target_events(&mut self, pipe: &CdpPipeClient) -> bool {
        self.apply_event_list(pipe.drain_events())
    }

    fn resolve_targets(
        &mut self,
        pipe: &CdpPipeClient,
        prefetched: Option<Vec<Value>>,
    ) -> Result<bool, TransportError> {
        if self.target_discovery_enabled.is_none() {
            match pipe.call(
                "Target.setDiscoverTargets",
                Some(json!({ "discover": true })),
                None,
                None,
                Some("enable target discovery"),
            ) {
                Ok(_) => self.target_discovery_enabled = Some(true),
                Err(err) => {
                    if !pipe.is_pipe_alive() {
                        return Err(err);
                    }
                    self.target_discovery_enabled = Some(false);
                }
            }
        }

        let mut changed = false;
        if let Some(list) = prefetched {
            self.known_targets.clear();
            for info in &list {
                if self.upsert_target_info(info) {
                    changed = true;
                }
            }
            if self.apply_target_events(pipe) {
                changed = true;
            }
        } else if self.target_discovery_enabled == Some(true) {
            if self.apply_target_events(pipe) {
                changed = true;
            }
            if self.known_targets.is_empty() {
                let res = pipe.call("Target.getTargets", None, None, None, Some("list targets"))?;
                if let Some(arr) = res.get("targetInfos").and_then(|v| v.as_array()) {
                    for info in arr {
                        if self.upsert_target_info(info) {
                            changed = true;
                        }
                    }
                }
                if self.apply_target_events(pipe) {
                    changed = true;
                }
            }
        } else {
            let res = pipe.call("Target.getTargets", None, None, None, Some("list targets"))?;
            self.known_targets.clear();
            if let Some(arr) = res.get("targetInfos").and_then(|v| v.as_array()) {
                for info in arr {
                    if self.upsert_target_info(info) {
                        changed = true;
                    }
                }
            }
            if self.apply_target_events(pipe) {
                changed = true;
            }
        }

        Ok(changed)
    }

    pub fn tick(
        &mut self,
        pipe: &CdpPipeClient,
        config_store: &mut ConfigStore,
        prefetched: Option<Vec<Value>>,
    ) -> Result<Vec<Value>, TransportError> {
        self.last_had_action = false;
        self.last_had_topology_change = self.resolve_targets(pipe, prefetched)?;
        let pages: Vec<(String, String)> = self
            .known_targets
            .iter()
            .filter_map(|(tid, summary)| {
                if summary.target_type == "page" && is_accepted_page_url(&summary.url) {
                    Some((tid.clone(), summary.url.clone()))
                } else {
                    None
                }
            })
            .collect();

        if !pages.is_empty() {
            self.saw_theme_page = true;
        }

        let stale_ids: Vec<String> = self
            .sessions
            .keys()
            .filter(|id| !pages.iter().any(|(active_id, _)| active_id == *id))
            .cloned()
            .collect();
        for sid in stale_ids {
            self.drop_target(&sid);
        }

        let mut statuses = Vec::with_capacity(pages.len());
        for (target_id, target_url) in &pages {
            match self.sync_page(pipe, config_store, target_id, target_url) {
                Ok(mut status) => {
                    if let Some(obj) = status.as_object_mut() {
                        obj.insert("targetId".to_string(), Value::String(target_id.clone()));
                        statuses.push(status);
                    }
                }
                Err(err) => {
                    if !pipe.is_pipe_alive() {
                        return Err(err);
                    }
                    self.drop_target(target_id);
                    if self.target_discovery_enabled == Some(true) {
                        self.known_targets.clear();
                    }
                }
            }
        }

        Ok(statuses)
    }

    fn finish_bridge_sync(
        &mut self,
        pipe: &CdpPipeClient,
        config_store: &mut ConfigStore,
        bridge: &(String, i64, String),
        state: Value,
    ) -> Result<Value, TransportError> {
        if let Some(pending_action) = state.get("pendingAction").and_then(|v| v.as_object()) {
            self.last_had_action = true;
            let kind = pending_action
                .get("type")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if kind == "save" {
                if let Some(patch) = pending_action.get("patch") {
                    let _ = config_store.update(patch);
                }
            } else if kind == "reset" {
                let _ = config_store.reset();
            }
            let _ = Self::call_bridge(
                pipe,
                bridge,
                "function(){ return this.ackPendingAction(); }",
                vec![],
            )?;
        }

        if config_store.values.cursor_fx_enabled
            && !self
                .fx_loaded_contexts
                .contains(&(bridge.0.clone(), bridge.1))
        {
            self.ensure_cursor_fx_ready(pipe, bridge)?;
        }

        let state_rev = state.get("revision").and_then(|v| v.as_u64());
        if state_rev != Some(config_store.revision) {
            let cfg_val = serde_json::to_value(&config_store.values)
                .map_err(|e| TransportError::Protocol(format!("serialize config: {e}")))?;
            let _ = Self::call_bridge(
                pipe,
                bridge,
                "function(cfg, rev){ return this.applyConfig(cfg, rev); }",
                vec![cfg_val, json!(config_store.revision)],
            )?;
            if config_store.values.cursor_fx_enabled
                && !self
                    .fx_loaded_contexts
                    .contains(&(bridge.0.clone(), bridge.1))
            {
                self.ensure_cursor_fx_ready(pipe, bridge)?;
            }
        }

        Ok(state)
    }

    fn sync_page(
        &mut self,
        pipe: &CdpPipeClient,
        config_store: &mut ConfigStore,
        target_id: &str,
        target_url: &str,
    ) -> Result<Value, TransportError> {
        if let Some(existing) = self.bridges.get(target_id).cloned() {
            if target_url.is_empty() || is_accepted_page_url(target_url) {
                match Self::call_bridge(
                    pipe,
                    &existing,
                    "function(){ return this.pollState(); }",
                    vec![],
                ) {
                    Ok(Some(fast_state)) if fast_state.is_object() => {
                        return self.finish_bridge_sync(pipe, config_store, &existing, fast_state);
                    }
                    Ok(_) => {}
                    Err(err) => {
                        if !pipe.is_pipe_alive() {
                            return Err(err);
                        }
                    }
                }
            }
            self.invalidate_bridge(target_id);
        }

        let session_id = if let Some(sid) = self.sessions.get(target_id) {
            sid.clone()
        } else {
            let attached = pipe.call(
                "Target.attachToTarget",
                Some(json!({ "targetId": target_id, "flatten": true })),
                None,
                None,
                Some("attach page"),
            )?;
            let sid = attached
                .get("sessionId")
                .and_then(|v| v.as_str())
                .ok_or_else(|| TransportError::Protocol("attachToTarget missing sessionId".into()))?
                .to_string();
            self.sessions.insert(target_id.to_string(), sid.clone());
            sid
        };

        let frame_tree = pipe.call(
            "Page.getFrameTree",
            Some(json!({})),
            Some(&session_id),
            None,
            Some("get frame tree"),
        )?;
        let frame = frame_tree.get("frameTree").and_then(|ft| ft.get("frame"));
        let frame_url = frame
            .and_then(|f| f.get("url"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let frame_id = frame
            .and_then(|f| f.get("id"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if frame_id.is_empty() || !is_accepted_page_url(frame_url) {
            self.invalidate_bridge(target_id);
            return Ok(json!({ "ready": false, "reason": "unaccepted-frame" }));
        }

        let world = pipe.call(
            "Page.createIsolatedWorld",
            Some(json!({ "frameId": frame_id, "worldName": ISOLATED_WORLD_NAME })),
            Some(&session_id),
            None,
            Some("create isolated world"),
        )?;
        let ctx_id = world
            .get("executionContextId")
            .and_then(|v| v.as_i64())
            .ok_or_else(|| {
                TransportError::Protocol("createIsolatedWorld missing executionContextId".into())
            })?;

        if let Some(existing) = self.bridges.get(target_id) {
            if existing.0 != session_id || existing.1 != ctx_id {
                self.invalidate_bridge(target_id);
            }
        }

        let probe_res = pipe.call(
            "Runtime.evaluate",
            Some(json!({
                "contextId": ctx_id,
                "expression": "location.protocol==='app:' && location.host==='-' && Boolean(document.head) && Boolean(document.body) ? (globalThis.__shittimCodex ? 'mounted' : 'mount') : 'pending'",
                "returnByValue": true,
            })),
            Some(&session_id),
            None,
            Some("probe page state"),
        )?;
        let probe_val = probe_res
            .get("result")
            .and_then(|r| r.get("value"))
            .and_then(|v| v.as_str())
            .unwrap_or("pending");
        if probe_val == "pending" {
            return Ok(json!({ "ready": false, "reason": "pending" }));
        }

        let bridge = if probe_val == "mount" || !self.bridges.contains_key(target_id) {
            let should_boot = !self.boot_played && config_store.values.boot_enabled;
            if should_boot {
                self.boot_played = true;
            }
            let bundle_source = self.build_bundle_source(config_store, should_boot)?;
            let mount_res = pipe.call(
                "Runtime.evaluate",
                Some(json!({
                    "contextId": ctx_id,
                    "expression": bundle_source,
                    "awaitPromise": true,
                    "returnByValue": false,
                })),
                Some(&session_id),
                None,
                Some("mount shittim runtime"),
            )?;
            if let Some(exc) = mount_res.get("exceptionDetails") {
                let desc = exc
                    .get("exception")
                    .and_then(|e| e.get("description"))
                    .and_then(|v| v.as_str())
                    .or_else(|| exc.get("text").and_then(|v| v.as_str()))
                    .unwrap_or("runtime mount error");
                return Err(TransportError::Protocol(format!(
                    "Isolated world mount failed: {desc}"
                )));
            }
            let Some(obj_id) = mount_res
                .get("result")
                .and_then(|r| r.get("objectId"))
                .and_then(|v| v.as_str())
            else {
                return Ok(json!({ "ready": false, "reason": "no-bridge-handle" }));
            };
            let b = (session_id.clone(), ctx_id, obj_id.to_string());
            self.bridges.insert(target_id.to_string(), b.clone());
            b
        } else {
            self.bridges.get(target_id).unwrap().clone()
        };

        if config_store.values.cursor_fx_enabled {
            self.ensure_cursor_fx_ready(pipe, &bridge)?;
        }

        let Some(state) = Self::call_bridge(
            pipe,
            &bridge,
            "function(){ return this.pollState(); }",
            vec![],
        )?
        else {
            self.invalidate_bridge(target_id);
            return Ok(json!({ "ready": false, "reason": "bridge-lost" }));
        };
        if !state.is_object() {
            self.invalidate_bridge(target_id);
            return Ok(json!({ "ready": false, "reason": "bridge-lost" }));
        }

        self.finish_bridge_sync(pipe, config_store, &bridge, state)
    }

    /// Bring mounted ChatGPT/Codex window(s) to the foreground via CDP (restoring if minimized).
    pub fn bring_to_front(&self, pipe: &CdpPipeClient) -> bool {
        let mut brought = false;
        let targets: Vec<(String, String)> = self
            .sessions
            .iter()
            .map(|(tid, sid)| (tid.clone(), sid.clone()))
            .collect();
        for (target_id, session_id) in targets {
            // If window is minimized, restore to normal state first so bringToFront actually shows it.
            if let Ok(win_res) = pipe.call(
                "Browser.getWindowForTarget",
                Some(json!({ "targetId": target_id })),
                None,
                Some(std::time::Duration::from_secs(3)),
                Some("get window for target"),
            ) {
                if let Some(win_id) = win_res.get("windowId").and_then(|v| v.as_i64()) {
                    let state = win_res
                        .get("bounds")
                        .and_then(|b| b.get("windowState"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if state == "minimized" {
                        let _ = pipe.call(
                            "Browser.setWindowBounds",
                            Some(json!({
                                "windowId": win_id,
                                "bounds": { "windowState": "normal" }
                            })),
                            None,
                            Some(std::time::Duration::from_secs(3)),
                            Some("restore minimized window"),
                        );
                    }
                }
            }
            if pipe
                .call(
                    "Page.bringToFront",
                    Some(json!({})),
                    Some(&session_id),
                    Some(std::time::Duration::from_secs(3)),
                    Some("bring page to front"),
                )
                .is_ok()
            {
                brought = true;
            }
        }
        brought
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepted_url_allowlist_matches_python_contract() {
        assert!(is_accepted_page_url("app://-/"));
        assert!(is_accepted_page_url("app://-/c/abc123"));
        assert!(is_accepted_page_url("app://-/settings?tab=general"));
        assert!(!is_accepted_page_url("app://-/application-network"));
        assert!(!is_accepted_page_url("app://-/browser"));
        assert!(!is_accepted_page_url("https://chatgpt.com/"));
        assert!(!is_accepted_page_url("about:blank"));
        assert!(!is_accepted_page_url(""));
    }

    #[test]
    fn target_info_changed_ignores_title_only_and_detects_url_transition() {
        let mut engine = ShittimEngine::new();
        assert!(engine.apply_event_list(vec![json!({
            "method": "Target.targetCreated",
            "params": {
                "targetInfo": { "targetId": "t1", "type": "page", "url": "about:blank", "title": "Init" }
            }
        })]));
        // Pure title change must NOT trigger topology change.
        assert!(!engine.apply_event_list(vec![json!({
            "method": "Target.targetInfoChanged",
            "params": {
                "targetInfo": { "targetId": "t1", "type": "page", "url": "about:blank", "title": "Chat #1" }
            }
        })]));
        // URL transition about:blank -> app://-/ MUST trigger topology change.
        assert!(engine.apply_event_list(vec![json!({
            "method": "Target.targetInfoChanged",
            "params": {
                "targetInfo": { "targetId": "t1", "type": "page", "url": "app://-/", "title": "Chat #1" }
            }
        })]));
        // Subsequent title change on app://-/ must NOT trigger topology change.
        assert!(!engine.apply_event_list(vec![json!({
            "method": "Target.targetInfoChanged",
            "params": {
                "targetInfo": { "targetId": "t1", "type": "page", "url": "app://-/", "title": "Chat #2" }
            }
        })]));
    }

    #[test]
    fn streaming_bundle_builder_escapes_html_and_preserves_payload_contract() {
        let mut out = Vec::new();
        serde_json::to_writer(
            HtmlSafeJsonWriter(&mut out),
            &json!({"tag": "</script><img src=x>"}),
        )
        .unwrap();
        let text = String::from_utf8(out).unwrap();
        assert!(!text.contains('<'));
        assert!(text.contains(r"\u003c/script>\u003cimg"));

        let engine = ShittimEngine::new();
        let store = ConfigStore::open(Some(std::path::PathBuf::from(
            "nonexistent-shittim-test-config.json",
        )));
        let bundle = engine.build_bundle_source(&store, true).unwrap();
        assert!(bundle.starts_with("(function(){\nconst __bootFactory = ("));
        assert!(bundle.contains("\"playBoot\":true"));
        assert!(bundle.contains("\"bgDay\":\"data:image/jpeg;base64,"));
        assert!(bundle.ends_with("return __runtimeFactory(__payload, __bootFactory);\n})()"));
    }
}
