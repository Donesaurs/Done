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
