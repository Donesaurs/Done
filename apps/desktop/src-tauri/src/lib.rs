mod mac;

use std::sync::Mutex;

use serde::Serialize;
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, State, WindowEvent, Wry,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

struct PanelState {
    previous_app: Mutex<Option<String>>,
    tray_status: Mutex<Option<MenuItem<Wry>>>,
    tray_items: Mutex<Option<(MenuItem<Wry>, MenuItem<Wry>)>>,
    shortcuts: Mutex<(Shortcut, Shortcut)>,
}

const DEFAULT_ASK: &str = "Alt+Space";
const DEFAULT_FIX: &str = "Alt+Shift+Space";

fn parse_shortcut(value: &str) -> Result<Shortcut, String> {
    value.parse::<Shortcut>().map_err(|_| format!("“{value}” is not a shortcut Done understands"))
}

#[derive(Clone, Serialize)]
struct SelectionPayload {
    text: String,
    app: Option<String>,
}

#[derive(Clone, Serialize)]
struct OpenPayload {
    selection: Option<SelectionPayload>,
    app: Option<String>,
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn open_panel(app: &AppHandle, with_selection: bool) {
    let Some(panel) = app.get_webview_window("panel") else {
        return;
    };
    if !with_selection && panel.is_visible().unwrap_or(false) {
        let _ = panel.hide();
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        let previous = mac::frontmost_app();
        let selection = if with_selection {
            mac::copy_selection().map(|text| SelectionPayload { text, app: previous.clone() })
        } else {
            None
        };
        if let Some(state) = handle.try_state::<PanelState>() {
            if let Ok(mut slot) = state.previous_app.lock() {
                *slot = previous.clone();
            }
        }
        let _ = handle.emit_to("panel", "panel-open", OpenPayload { selection, app: previous });
        if let Some(panel) = handle.get_webview_window("panel") {
            let _ = panel.show();
            let _ = panel.set_focus();
        }
    });
}

#[tauri::command]
fn hide_panel(app: AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        let _ = panel.hide();
    }
}

#[tauri::command]
fn show_panel(app: AppHandle) {
    open_panel(&app, false);
}

#[tauri::command]
fn open_main(app: AppHandle) {
    hide_panel(app.clone());
    show_main(&app);
}

#[tauri::command]
fn copy_text(text: String) -> bool {
    mac::write_clipboard(&text)
}

#[tauri::command]
fn replace_selection(app: AppHandle, state: State<'_, PanelState>, text: String) -> bool {
    hide_panel(app);
    let previous = state.previous_app.lock().ok().and_then(|slot| slot.clone());
    mac::paste_into(previous.as_deref(), &text)
}

#[tauri::command]
fn set_panel_shortcuts(app: AppHandle, state: State<'_, PanelState>, ask: String, fix: String) -> Result<(), String> {
    let new_ask = parse_shortcut(&ask)?;
    let new_fix = parse_shortcut(&fix)?;
    if new_ask == new_fix {
        return Err("The two shortcuts must be different".into());
    }
    let mut current = state.shortcuts.lock().map_err(|_| "Shortcut state is unavailable".to_string())?;
    if current.0 == new_ask && current.1 == new_fix {
        return Ok(());
    }
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister(current.0);
    let _ = shortcuts.unregister(current.1);
    let registered = shortcuts.register(new_ask).and_then(|_| shortcuts.register(new_fix));
    if let Err(error) = registered {
        let _ = shortcuts.unregister(new_ask);
        let _ = shortcuts.register(current.0);
        let _ = shortcuts.register(current.1);
        return Err(format!("macOS refused that shortcut, it may be taken by another app ({error})"));
    }
    *current = (new_ask, new_fix);
    if let Ok(items) = state.tray_items.lock() {
        if let Some((ask_item, fix_item)) = items.as_ref() {
            let _ = ask_item.set_accelerator(Some(ask.as_str()));
            let _ = fix_item.set_accelerator(Some(fix.as_str()));
        }
    }
    Ok(())
}

#[tauri::command]
fn set_tray_status(state: State<'_, PanelState>, text: String) {
    if let Ok(slot) = state.tray_status.lock() {
        if let Some(item) = slot.as_ref() {
            let _ = item.set_text(text);
        }
    }
}

pub fn run() {
    let ask = Shortcut::new(Some(Modifiers::ALT), Code::Space);
    let fix = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::Space);

    let app = tauri::Builder::default()
        .manage(PanelState {
            previous_app: Mutex::new(None),
            tray_status: Mutex::new(None),
            tray_items: Mutex::new(None),
            shortcuts: Mutex::new((ask, fix)),
        })
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    let Some(state) = app.try_state::<PanelState>() else {
                        return;
                    };
                    let Ok(current) = state.shortcuts.lock().map(|s| *s) else {
                        return;
                    };
                    if shortcut == &current.0 {
                        open_panel(app, false);
                    } else if shortcut == &current.1 {
                        open_panel(app, true);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![show_panel, hide_panel, open_main, copy_text, replace_selection, set_tray_status, set_panel_shortcuts])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            app.global_shortcut().register(ask)?;
            app.global_shortcut().register(fix)?;

            let status = MenuItem::with_id(app, "status", "Connecting to Done…", false, None::<&str>)?;
            let ask_item = MenuItem::with_id(app, "ask", "Ask Done…", true, Some(DEFAULT_ASK))?;
            let fix_item = MenuItem::with_id(app, "fix", "Fix selected text", true, Some(DEFAULT_FIX))?;
            let log_water = MenuItem::with_id(app, "log-water", "Log 250 ml water", true, None::<&str>)?;
            let open = MenuItem::with_id(app, "open", "Open Done", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Done", true, Some("CmdOrCtrl+Q"))?;
            let menu = Menu::with_items(
                app,
                &[
                    &status,
                    &PredefinedMenuItem::separator(app)?,
                    &ask_item,
                    &fix_item,
                    &PredefinedMenuItem::separator(app)?,
                    &log_water,
                    &open,
                    &PredefinedMenuItem::separator(app)?,
                    &quit,
                ],
            )?;
            if let Ok(mut slot) = app.state::<PanelState>().tray_status.lock() {
                *slot = Some(status.clone());
            }
            if let Ok(mut slot) = app.state::<PanelState>().tray_items.lock() {
                *slot = Some((ask_item.clone(), fix_item.clone()));
            }
            TrayIconBuilder::with_id("main")
                .icon(Image::from_bytes(include_bytes!("../icons/tray@2x.png"))?)
                .icon_as_template(true)
                .tooltip("Done.")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "ask" => open_panel(app, false),
                    "fix" => open_panel(app, true),
                    "log-water" => {
                        let _ = app.emit("tray-log-water", ());
                    }
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
            }
            WindowEvent::Focused(false) if window.label() == "panel" => {
                let _ = window.hide();
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("failed to build Done");

    app.run(|_app, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            show_main(_app);
        }
    });
}
