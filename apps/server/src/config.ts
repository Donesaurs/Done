import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const dataDir = process.env.DONE_DATA_DIR ?? join(homedir(), ".local/share/done");

export const config = {
  dataDir,
  profileDir: join(dataDir, "browser-profile"),
  shotsDir: join(dataDir, "shots"),
  workDir: join(dataDir, "agent-work"),
  dbPath: join(dataDir, "done.sqlite"),
  host: process.env.DONE_HOST ?? "127.0.0.1",
  port: Number(process.env.DONE_PORT ?? 4310),
  debugPort: Number(process.env.DONE_BROWSER_DEBUG_PORT ?? 9222),
  pushSubject: process.env.DONE_PUSH_SUBJECT ?? "mailto:done@localhost",
  token: process.env.DONE_TOKEN ?? "",
  corsOrigins: (process.env.DONE_CORS_ORIGINS ?? "tauri://localhost,http://tauri.localhost,http://localhost:1420")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  askEngine: process.env.DONE_ASK_ENGINE ?? "codex",
  codexBin: process.env.DONE_CODEX_BIN ?? "codex",
  codexModel: process.env.DONE_CODEX_MODEL ?? "",
};

for (const dir of [config.dataDir, config.profileDir, config.shotsDir, config.workDir]) {
  mkdirSync(dir, { recursive: true });
}
