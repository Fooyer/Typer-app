//! Claude Code (the user's own local `claude` CLI) as an alternative agent runtime to opencode.
//!
//! Authentication is deliberately NOT handled here: the CLI keeps its own login (`claude` → `/login`,
//! the user's Claude plan) in its own credential store, and this app only spawns the official binary.
//! No token is read, copied or forwarded. The one thing we do is strip `ANTHROPIC_API_KEY` /
//! `ANTHROPIC_AUTH_TOKEN` from the child's environment, because when either is set the CLI bills the
//! API instead of using the plan login.
//!
//! The rest of the agent stack (frontend transcript parser, one-run lock, MCP bridge to IRIS) speaks
//! opencode's `--format json` event shape, so [`Translator`] converts Claude Code's `stream-json`
//! lines into that shape instead of teaching the frontend a second format.

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Value of the "provider" setting that selects this runtime.
pub const PROVIDER_ID: &str = "claude-code";

/// Model aliases the CLI accepts for `--model` (full model ids are accepted too, typed by hand).
pub const MODEL_ALIASES: &[&str] = &["sonnet", "opus", "haiku"];

/// Env vars that, if present, make the CLI use API billing instead of the plan login.
pub const BILLING_ENV_VARS: &[&str] = &["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"];

/// Built-in tools turned off: like the opencode setup, this project is config-only and all code and
/// specs go through the MCP tools, never the local filesystem or shell.
const DISALLOWED_BUILTIN_TOOLS: &str =
    "Bash,Edit,Write,Read,Glob,Grep,Task,Agent,WebFetch,WebSearch,NotebookEdit";

pub fn resolve_binary() -> PathBuf {
    let names: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return candidate;
                }
            }
        }
    }
    // A GUI app often doesn't inherit the shell's PATH, so also try the installers' default spots.
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    let mut fallbacks: Vec<PathBuf> = Vec::new();
    if let Some(home) = &home {
        for name in names {
            fallbacks.push(home.join(".local").join("bin").join(name));
            fallbacks.push(home.join(".claude").join("local").join(name));
        }
    }
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA").map(PathBuf::from) {
            fallbacks.push(appdata.join("npm").join("claude.cmd"));
        }
    }
    fallbacks
        .into_iter()
        .find(|p| p.is_file())
        .or_else(find_desktop_app_binary)
        .unwrap_or_else(|| PathBuf::from(names[0]))
}

/// The Claude desktop app ships its own CLI, not on PATH:
/// `%LOCALAPPDATA%\Claude-Data\<pkg>\claude-code\<version>\<hash>\claude.exe`. It shares the user's
/// login, so people with only the desktop app installed still work. Picks the highest version.
fn find_desktop_app_binary() -> Option<PathBuf> {
    let base = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Claude-Data");
    let version_key = |name: &str| -> Vec<u64> { name.split('.').map(|p| p.parse().unwrap_or(0)).collect() };
    let mut best: Option<(Vec<u64>, PathBuf)> = None;
    for package in fs::read_dir(base).ok()?.flatten() {
        let Ok(versions) = fs::read_dir(package.path().join("claude-code")) else { continue };
        for version in versions.flatten() {
            let key = version_key(&version.file_name().to_string_lossy());
            let Ok(hashes) = fs::read_dir(version.path()) else { continue };
            for hash in hashes.flatten() {
                let exe = hash.path().join("claude.exe");
                if exe.is_file() && best.as_ref().is_none_or(|(k, _)| key > *k) {
                    best = Some((key.clone(), exe));
                }
            }
        }
    }
    best.map(|(_, path)| path)
}

pub fn base_command(bin: &Path) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(bin);
    #[cfg(windows)]
    {
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    for var in BILLING_ENV_VARS {
        cmd.env_remove(var);
    }
    cmd
}

/// Writes the files the CLI reads from the run's working dir: the MCP server config (passed via
/// `--mcp-config`) and `CLAUDE.md` (the project instructions, auto-loaded from the cwd). Returns the
/// path of the MCP config.
pub fn write_project_files(
    dir: &Path,
    mcp_bin: &str,
    bridge_port: u16,
    bridge_token: &str,
    instructions: &str,
) -> Result<PathBuf, String> {
    let env = json!({ "IRIS_BRIDGE_PORT": bridge_port.to_string(), "IRIS_BRIDGE_TOKEN": bridge_token });
    let config = json!({
        "mcpServers": {
            "iris": { "command": mcp_bin, "args": ["iris"], "env": env },
            "specs": { "command": mcp_bin, "args": ["specs"], "env": env },
        }
    });
    let config_path = dir.join("claude-mcp.json");
    fs::write(&config_path, serde_json::to_string_pretty(&config).unwrap()).map_err(|e| e.to_string())?;

    let claude_notes = "\n## Nomes das ferramentas no Claude Code\n\n\
        Aqui as ferramentas MCP aparecem com o prefixo do servidor: `iris_list_documents` = \
        `mcp__iris__list_documents`, `iris_read_document` = `mcp__iris__read_document`, \
        `iris_search` = `mcp__iris__search`, `iris_propose_write` = `mcp__iris__propose_write`, \
        `specs_list`/`specs_read`/`specs_write` = `mcp__specs__list`/`read`/`write`. \
        As ferramentas nativas (Bash, Read, Write, Edit, Task…) estão desativadas.\n";
    fs::write(dir.join("CLAUDE.md"), format!("{instructions}{claude_notes}")).map_err(|e| e.to_string())?;
    Ok(config_path)
}

/// Arguments for one headless turn. The prompt is NOT in here — it is written to stdin, which avoids
/// command-line length limits and `cmd.exe` quoting problems when the CLI is an npm `.cmd` shim.
pub fn build_args(mcp_config: &Path, model: Option<&str>, session_id: Option<&str>) -> Vec<String> {
    let mut args: Vec<String> = vec![
        "-p".into(),
        "--output-format".into(),
        "stream-json".into(),
        "--verbose".into(),
        "--mcp-config".into(),
        mcp_config.to_string_lossy().into_owned(),
        "--strict-mcp-config".into(),
        "--allowedTools".into(),
        "mcp__iris,mcp__specs".into(),
        "--disallowedTools".into(),
        DISALLOWED_BUILTIN_TOOLS.into(),
    ];
    if let Some(model) = model.filter(|m| !m.is_empty()) {
        args.push("--model".into());
        args.push(model.to_string());
    }
    if let Some(session_id) = session_id.filter(|s| !s.is_empty()) {
        args.push("--resume".into());
        args.push(session_id.to_string());
    }
    args
}

// ---------------------------------------------------------------------------------------------
// stream-json → opencode-shaped events
// ---------------------------------------------------------------------------------------------

const NOT_LOGGED_IN_HINT: &str = "O Claude Code não está autenticado. Abra um terminal, rode `claude` e use \
     /login com a sua conta do plano (depois confira em Configurações → Inteligência Artificial).";

/// `mcp__iris__list_documents` → `iris_list_documents` (the name the rest of the UI/prompt uses).
fn display_tool_name(raw: &str) -> String {
    match raw.strip_prefix("mcp__").and_then(|rest| rest.split_once("__")) {
        Some((server, tool)) => format!("{server}_{tool}"),
        None => raw.to_string(),
    }
}

fn tool_title(input: &Value) -> Option<String> {
    ["name", "query", "filter", "pattern"]
        .iter()
        .find_map(|key| input.get(key).and_then(|v| v.as_str()).filter(|s| !s.is_empty()))
        .map(str::to_string)
}

/// A tool_result's `content` is either a string or a list of `{type:"text", text}` blocks.
fn flatten_result_content(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(items) => items
            .iter()
            .filter_map(|item| item.get("text").and_then(|t| t.as_str()))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

#[derive(Default)]
pub struct Translator {
    /// tool_use_id → (tool name, input). A tool call is only emitted once its result arrives, which
    /// is how opencode reports them (one event per finished call), so the UI doesn't list each twice.
    pending_tools: HashMap<String, (String, Value)>,
    session_id: Option<String>,
}

impl Translator {
    pub fn translate(&mut self, line: &str) -> Vec<String> {
        let Ok(event) = serde_json::from_str::<Value>(line) else {
            return vec![line.to_string()];
        };
        if let Some(sid) = event.get("session_id").and_then(|v| v.as_str()) {
            self.session_id = Some(sid.to_string());
        }
        match event.get("type").and_then(|v| v.as_str()) {
            Some("assistant") => self.translate_assistant(&event),
            Some("user") => self.translate_user(&event),
            Some("result") => self.translate_result(&event),
            _ => Vec::new(), // system/init, rate-limit and other bookkeeping events
        }
    }

    fn envelope(&self, kind: &str, part: Value) -> String {
        json!({ "type": kind, "sessionID": self.session_id, "part": part }).to_string()
    }

    fn translate_assistant(&mut self, event: &Value) -> Vec<String> {
        let message = &event["message"];
        let message_id = message.get("id").and_then(|v| v.as_str()).unwrap_or("msg");
        let mut out = Vec::new();
        let Some(blocks) = message.get("content").and_then(|v| v.as_array()) else { return out };
        for (index, block) in blocks.iter().enumerate() {
            let part_id = format!("{message_id}:{index}");
            match block.get("type").and_then(|v| v.as_str()) {
                Some("text") => {
                    let text = block.get("text").and_then(|v| v.as_str()).unwrap_or("");
                    if !text.trim().is_empty() {
                        out.push(self.envelope("text", json!({ "id": part_id, "type": "text", "text": text })));
                    }
                }
                Some("thinking") => {
                    let text = block.get("thinking").and_then(|v| v.as_str()).unwrap_or("");
                    if !text.trim().is_empty() {
                        out.push(self.envelope(
                            "reasoning",
                            json!({ "id": part_id, "type": "reasoning", "text": text }),
                        ));
                    }
                }
                Some("tool_use") => {
                    if let Some(id) = block.get("id").and_then(|v| v.as_str()) {
                        let name = block.get("name").and_then(|v| v.as_str()).unwrap_or("tool");
                        let input = block.get("input").cloned().unwrap_or(Value::Null);
                        self.pending_tools.insert(id.to_string(), (display_tool_name(name), input));
                    }
                }
                _ => {}
            }
        }
        out
    }

    fn translate_user(&mut self, event: &Value) -> Vec<String> {
        let mut out = Vec::new();
        let Some(blocks) = event["message"].get("content").and_then(|v| v.as_array()) else { return out };
        for block in blocks {
            if block.get("type").and_then(|v| v.as_str()) != Some("tool_result") {
                continue;
            }
            let Some(id) = block.get("tool_use_id").and_then(|v| v.as_str()) else { continue };
            let Some((tool, input)) = self.pending_tools.remove(id) else { continue };
            let failed = block.get("is_error").and_then(|v| v.as_bool()).unwrap_or(false);
            let output = flatten_result_content(&block["content"]);
            let mut state = json!({
                "status": if failed { "error" } else { "completed" },
                "input": input,
                "output": output,
            });
            if let Some(title) = tool_title(&input) {
                state["title"] = json!(title);
            }
            out.push(self.envelope("tool_use", json!({ "id": id, "type": "tool", "tool": tool, "state": state })));
        }
        out
    }

    fn translate_result(&self, event: &Value) -> Vec<String> {
        let failed = event.get("is_error").and_then(|v| v.as_bool()).unwrap_or(false)
            || event.get("subtype").and_then(|v| v.as_str()).is_some_and(|s| s.starts_with("error"));
        if !failed {
            return Vec::new();
        }
        let detail = event.get("result").and_then(|v| v.as_str()).unwrap_or("").trim();
        let lowered = detail.to_lowercase();
        let message = if lowered.contains("/login") || lowered.contains("not logged in") || lowered.contains("invalid api key") {
            NOT_LOGGED_IN_HINT.to_string()
        } else if detail.is_empty() {
            format!(
                "O Claude Code terminou com erro ({}).",
                event.get("subtype").and_then(|v| v.as_str()).unwrap_or("desconhecido")
            )
        } else {
            detail.to_string()
        };
        vec![json!({ "type": "error", "sessionID": self.session_id, "message": message }).to_string()]
    }
}

// ---------------------------------------------------------------------------------------------
// Settings screen: "is it installed / logged in?"
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct ClaudeCodeStatus {
    pub installed: bool,
    pub version: Option<String>,
    /// `None` when the CLI is installed but its login state couldn't be determined.
    #[serde(rename = "loggedIn")]
    pub logged_in: Option<bool>,
    /// Account email / plan when the CLI reports it.
    pub detail: Option<String>,
}

async fn run_capture(args: &[&str], timeout: Duration) -> Option<(bool, String)> {
    let mut cmd = base_command(&resolve_binary());
    cmd.args(args).stdin(std::process::Stdio::null());
    let output = tokio::time::timeout(timeout, cmd.output()).await.ok()?.ok()?;
    Some((output.status.success(), String::from_utf8_lossy(&output.stdout).trim().to_string()))
}

#[tauri::command]
pub async fn claude_code_status() -> ClaudeCodeStatus {
    let Some((true, version)) = run_capture(&["--version"], Duration::from_secs(10)).await else {
        return ClaudeCodeStatus { installed: false, version: None, logged_in: None, detail: None };
    };
    let version = version.lines().next().map(str::to_string);

    let (mut logged_in, mut detail) = (None, None);
    if let Some((ok, stdout)) = run_capture(&["auth", "status"], Duration::from_secs(15)).await {
        match serde_json::from_str::<Value>(&stdout) {
            Ok(json) => {
                logged_in = json.get("loggedIn").and_then(|v| v.as_bool());
                detail = ["email", "subscriptionType", "authMethod"]
                    .iter()
                    .find_map(|key| json.get(key).and_then(|v| v.as_str()))
                    .map(str::to_string);
            }
            Err(_) => logged_in = Some(ok),
        }
    }
    ClaudeCodeStatus { installed: true, version, logged_in, detail }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(lines: &[&str]) -> Vec<Value> {
        let mut t = Translator::default();
        lines.iter().flat_map(|l| t.translate(l)).map(|l| serde_json::from_str(&l).unwrap()).collect()
    }

    #[test]
    fn text_and_thinking_blocks_get_stable_part_ids() {
        let out = run(&[
            r#"{"type":"system","subtype":"init","session_id":"s1"}"#,
            r#"{"type":"assistant","session_id":"s1","message":{"id":"m1","content":[{"type":"thinking","thinking":"hmm"},{"type":"text","text":"oi"}]}}"#,
        ]);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0]["part"]["type"], "reasoning");
        assert_eq!(out[1]["part"]["id"], "m1:1");
        assert_eq!(out[1]["part"]["text"], "oi");
        assert_eq!(out[1]["sessionID"], "s1");
    }

    #[test]
    fn tool_call_is_emitted_once_when_its_result_arrives() {
        let out = run(&[
            r#"{"type":"assistant","session_id":"s1","message":{"id":"m1","content":[{"type":"tool_use","id":"t1","name":"mcp__iris__read_document","input":{"name":"A.B.cls"}}]}}"#,
            r#"{"type":"user","session_id":"s1","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":[{"type":"text","text":"Class A.B {}"}],"is_error":false}]}}"#,
        ]);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["part"]["tool"], "iris_read_document");
        assert_eq!(out[0]["part"]["state"]["status"], "completed");
        assert_eq!(out[0]["part"]["state"]["title"], "A.B.cls");
    }

    #[test]
    fn failed_tool_result_is_marked_error() {
        let out = run(&[
            r#"{"type":"assistant","message":{"id":"m","content":[{"type":"tool_use","id":"t","name":"mcp__iris__search","input":{"query":"x"}}]}}"#,
            r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t","content":"boom","is_error":true}]}}"#,
        ]);
        assert_eq!(out[0]["part"]["state"]["status"], "error");
        assert_eq!(out[0]["part"]["state"]["output"], "boom");
    }

    #[test]
    fn login_failure_becomes_actionable_error() {
        let out = run(&[r#"{"type":"result","subtype":"success","is_error":true,"result":"Invalid API key · Please run /login","session_id":"s"}"#]);
        assert_eq!(out[0]["type"], "error");
        assert!(out[0]["message"].as_str().unwrap().contains("/login"));
    }

    #[test]
    fn successful_result_and_bookkeeping_emit_nothing() {
        let out = run(&[
            r#"{"type":"system","subtype":"init","session_id":"s"}"#,
            r#"{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s"}"#,
        ]);
        assert!(out.is_empty());
    }

    #[test]
    fn args_resume_and_model() {
        let args = build_args(Path::new("c.json"), Some("opus"), Some("abc"));
        assert!(args.windows(2).any(|w| w == ["--model", "opus"]));
        assert!(args.windows(2).any(|w| w == ["--resume", "abc"]));
        assert!(args.contains(&"--strict-mcp-config".to_string()));
    }
}
