import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { LogicalSize, getCurrentWindow } from "@tauri-apps/api/window";
import { isDesktopApp } from "../native.ts";

export type OpenPayload = { selection: { text: string; app: string | null } | null; app: string | null };

export async function onPanelOpen(handler: (payload: OpenPayload) => void) {
  if (!isDesktopApp) return () => {};
  return listen<OpenPayload>("panel-open", (event) => handler(event.payload));
}

export async function hidePanel() {
  if (isDesktopApp) await invoke("hide_panel");
}

export async function openMain() {
  if (isDesktopApp) await invoke("open_main");
}

export async function copyText(text: string) {
  if (isDesktopApp && (await invoke<boolean>("copy_text", { text }))) return true;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function replaceSelection(text: string) {
  if (!isDesktopApp) return false;
  return invoke<boolean>("replace_selection", { text });
}

export async function setTrayStatus(text: string) {
  if (isDesktopApp) await invoke("set_tray_status", { text }).catch(() => undefined);
}

let lastHeight = 0;
export async function fitWindow(height: number) {
  if (!isDesktopApp) return;
  const h = Math.min(Math.max(Math.ceil(height), 120), 760);
  if (Math.abs(h - lastHeight) < 2) return;
  lastHeight = h;
  await getCurrentWindow().setSize(new LogicalSize(720, h));
}
