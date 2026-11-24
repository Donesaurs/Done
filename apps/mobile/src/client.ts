import { createClient } from "@done/api-client";

export const serverUrl = process.env.EXPO_PUBLIC_DONE_API ?? "http://127.0.0.1:4310";

export const client = createClient({
  baseUrl: serverUrl,
  token: process.env.EXPO_PUBLIC_DONE_TOKEN,
});
