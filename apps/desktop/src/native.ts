import { listen } from "@tauri-apps/api/event";
import { register, unregister } from "@tauri-apps/plugin-global-shortcut";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";

export const isDesktopApp = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function bindHotkey(accelerator: string, onPress: () => void) {
  if (!isDesktopApp) return () => {};
  await unregister(accelerator).catch(() => undefined);
  await register(accelerator, (event) => {
    if (event.state === "Pressed") onPress();
  });
  return () => void unregister(accelerator).catch(() => undefined);
}

export async function onTrayLogWater(handler: () => void) {
  if (!isDesktopApp) return () => {};
  return listen("tray-log-water", handler);
}

export async function notify(title: string, body: string) {
  if (!isDesktopApp) return;
  let granted = await isPermissionGranted();
  if (!granted) granted = (await requestPermission()) === "granted";
  if (granted) sendNotification({ title, body });
}

export async function setPanelShortcuts(ask: string, fix: string) {
  if (!isDesktopApp) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("set_panel_shortcuts", { ask, fix });
}

export async function showPanel() {
  if (!isDesktopApp) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("show_panel");
}

export function prettyShortcut(accelerator: string) {
  const mac = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);
  return accelerator
    .split("+")
    .map((part) => {
      const p = part.toLowerCase();
      if (["commandorcontrol", "cmdorctrl", "cmdorcontrol"].includes(p)) return mac ? "⌘" : "Ctrl";
      if (["command", "cmd", "super", "meta"].includes(p)) return "⌘";
      if (["alt", "option"].includes(p)) return mac ? "⌥" : "Alt";
      if (p === "shift") return mac ? "⇧" : "Shift";
      if (["control", "ctrl"].includes(p)) return mac ? "⌃" : "Ctrl";
      if (/^key[a-z]$/.test(p)) return part.slice(3).toUpperCase();
      if (/^digit\d$/.test(p)) return part.slice(5);
      return part.length === 1 ? part.toUpperCase() : part;
    })
    .join(mac ? "" : "+");
}

export function acceleratorFromEvent(e: KeyboardEvent): string | null {
  if (["Meta", "Alt", "Shift", "Control"].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.metaKey) parts.push("Command");
  if (e.ctrlKey) parts.push("Control");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  const fkey = /^F\d{1,2}$/.test(e.code);
  if (!parts.length && !fkey) return null;
  parts.push(e.code);
  return parts.join("+");
}
