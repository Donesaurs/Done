import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as webpush from "web-push";
import type { PushSubscription } from "web-push";
import { config } from "./config.ts";
import { db } from "./db.ts";

const keyPath = join(config.dataDir, "vapid.json");

function loadKeys() {
  if (existsSync(keyPath)) return JSON.parse(readFileSync(keyPath, "utf8")) as { publicKey: string; privateKey: string };
  const keys = webpush.generateVAPIDKeys();
  writeFileSync(keyPath, JSON.stringify(keys), { mode: 0o600 });
  return keys;
}

const keys = loadKeys();
webpush.setVapidDetails(config.pushSubject, keys.publicKey, keys.privateKey);

export const vapidPublicKey = keys.publicKey;

export function saveSubscription(sub: PushSubscription) {
  db.query("insert or replace into push_subscriptions (endpoint, json, created_at) values (?, ?, ?)").run(
    sub.endpoint,
    JSON.stringify(sub),
    Date.now(),
  );
}

export async function notify(title: string, body: string, url = "/") {
  const rows = db.query("select endpoint, json from push_subscriptions").all() as { endpoint: string; json: string }[];
  const payload = JSON.stringify({ title, body, url });
  await Promise.all(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(JSON.parse(row.json), payload);
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) db.query("delete from push_subscriptions where endpoint = ?").run(row.endpoint);
        else console.error("push failed", status ?? error);
      }
    }),
  );
  return rows.length;
}
