mod mac;

use std::sync::Mutex;

use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, State, WindowEvent, Wry,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[derive(Default)]
struct PanelState {
    previous_app: Mutex<Option<String>>,
    tray_status: Mutex<Option<MenuItem<Wry>>>,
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
        .manage(PanelState::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if shortcut == &ask {
                        open_panel(app, false);
                    } else if shortcut == &fix {
                        open_panel(app, true);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![hide_panel, open_main, copy_text, replace_selection, set_tray_status])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            app.global_shortcut().register(ask)?;
            app.global_shortcut().register(fix)?;

            let status = MenuItem::with_id(app, "status", "Connecting to Done…", false, None::<&str>)?;
            let ask_item = MenuItem::with_id(app, "ask", "Ask Done…", true, Some("Alt+Space"))?;
            let fix_item = MenuItem::with_id(app, "fix", "Fix selected text", true, Some("Alt+Shift+Space"))?;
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
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().cloned().expect("app icon is bundled"))
                .icon_as_template(false)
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
