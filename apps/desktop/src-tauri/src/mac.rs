#[cfg(target_os = "macos")]
use std::{
    io::Write,
    process::{Command, Stdio},
    thread::sleep,
    time::Duration,
};

#[cfg(target_os = "macos")]
fn osascript(script: &str) -> Option<String> {
    let out = Command::new("osascript").arg("-e").arg(script).output().ok()?;
    if !out.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

#[cfg(target_os = "macos")]
pub fn read_clipboard() -> String {
    Command::new("pbpaste")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default()
}

#[cfg(target_os = "macos")]
pub fn write_clipboard(text: &str) -> bool {
    let Ok(mut child) = Command::new("pbcopy").stdin(Stdio::piped()).spawn() else {
        return false;
    };
    if let Some(stdin) = child.stdin.as_mut() {
        let _ = stdin.write_all(text.as_bytes());
    }
    child.wait().map(|s| s.success()).unwrap_or(false)
}

#[cfg(target_os = "macos")]
pub fn frontmost_app() -> Option<String> {
    osascript("tell application \"System Events\" to get name of first application process whose frontmost is true")
        .filter(|name| !name.is_empty() && name != "Done" && name != "done-desktop")
}

#[cfg(target_os = "macos")]
pub fn copy_selection() -> Option<String> {
    let previous = read_clipboard();
    let marker = format!("done-selection-{}", std::process::id());
    write_clipboard(&marker);
    osascript("tell application \"System Events\" to keystroke \"c\" using command down")?;
    let mut copied = String::new();
    for _ in 0..12 {
        sleep(Duration::from_millis(40));
        copied = read_clipboard();
        if copied != marker {
            break;
        }
    }
    write_clipboard(&previous);
    if copied == marker || copied.trim().is_empty() {
        None
    } else {
        Some(copied)
    }
}

#[cfg(target_os = "macos")]
pub fn paste_into(app: Option<&str>, text: &str) -> bool {
    let previous = read_clipboard();
    if !write_clipboard(text) {
        return false;
    }
    if let Some(name) = app {
        let escaped = name.replace('\\', "\\\\").replace('"', "\\\"");
        let _ = osascript(&format!("tell application \"{escaped}\" to activate"));
        sleep(Duration::from_millis(180));
    }
    let ok = osascript("tell application \"System Events\" to keystroke \"v\" using command down").is_some();
    std::thread::spawn(move || {
        sleep(Duration::from_millis(600));
        write_clipboard(&previous);
    });
    ok
}

#[cfg(not(target_os = "macos"))]
pub fn write_clipboard(_text: &str) -> bool {
    false
}

#[cfg(not(target_os = "macos"))]
pub fn frontmost_app() -> Option<String> {
    None
}

#[cfg(not(target_os = "macos"))]
pub fn copy_selection() -> Option<String> {
    None
}

#[cfg(not(target_os = "macos"))]
pub fn paste_into(_app: Option<&str>, _text: &str) -> bool {
    false
}
