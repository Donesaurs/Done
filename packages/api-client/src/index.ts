import { LogHabitResult, TodayHabits, type LogHabitInput } from "@done/contracts";

export type ClientConfig = { baseUrl: string; token?: string; timeZone?: string };

export class DoneApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function createClient(config: ClientConfig) {
  const base = config.baseUrl.replace(/\/$/, "");
  const timeZone = config.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  async function call(path: string, init: RequestInit = {}) {
    const headers: Record<string, string> = { "x-time-zone": timeZone };
    if (init.body) headers["content-type"] = "application/json";
    if (config.token) headers.authorization = `Bearer ${config.token}`;
    const res = await fetch(`${base}${path}`, { ...init, headers });
    if (!res.ok) throw new DoneApiError((await res.text()) || res.statusText, res.status);
    return res.json();
  }

  return {
    health: () => call("/health"),
    today: async () => TodayHabits.parse(await call("/api/habits/today")),
    log: async (input: LogHabitInput) =>
      LogHabitResult.parse(await call("/api/habits/log", { method: "POST", body: JSON.stringify(input) })),
    undo: async (id: string) => TodayHabits.parse(await call(`/api/habits/log/${encodeURIComponent(id)}`, { method: "DELETE" })),
  };
}

export type DoneClient = ReturnType<typeof createClient>;
