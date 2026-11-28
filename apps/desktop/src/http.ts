import { createClient } from "@done/api-client";
import { fetch as nativeFetch } from "@tauri-apps/plugin-http";
import { isDesktopApp } from "./native.ts";

export function doneClient(baseUrl: string, token: string) {
  return createClient({ baseUrl, token, fetch: isDesktopApp ? (nativeFetch as typeof fetch) : undefined });
}
