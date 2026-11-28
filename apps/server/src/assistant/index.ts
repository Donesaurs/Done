import type { AskStats } from "@done/contracts";
import { config } from "../config.ts";
import { CodexAppServer } from "./codex.ts";
import type { AskEngine } from "./engine.ts";
import { FakeEngine } from "./fake.ts";
import { todayStats } from "./history.ts";
import { baseInstructions } from "./prompts.ts";

export { ask } from "./ask.ts";
export { deleteHistory, getHistory, listHistory, setSaved } from "./history.ts";

export function createEngine(): AskEngine {
  if (config.askEngine === "fake") return new FakeEngine(() => "This is a test answer from the fake engine.");
  return new CodexAppServer({ bin: config.codexBin, baseInstructions, cwd: config.workDir, model: config.codexModel || undefined });
}

function startOfToday(timeZone: string) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return now.getTime() - ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000 - now.getMilliseconds();
}

export async function stats(engine: AskEngine, timeZone: string): Promise<AskStats> {
  const s = engine.status();
  return { today: todayStats(startOfToday(timeZone)), plan: await engine.planLimits(), engine: { name: engine.name, ready: s.ready, error: s.error } };
}
