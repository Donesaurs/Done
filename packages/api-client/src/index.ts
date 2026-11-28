import { AskEvent, AskStats, HistoryItem, LogHabitResult, TodayHabits, type AskRequest, type LogHabitInput } from "@done/contracts";

export type ClientConfig = { baseUrl: string; token?: string; timeZone?: string; fetch?: typeof fetch };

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
  const doFetch = config.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));

  function headersFor(init: RequestInit) {
    const headers: Record<string, string> = { "x-time-zone": timeZone };
    if (init.body) headers["content-type"] = "application/json";
    if (config.token) headers.authorization = `Bearer ${config.token}`;
    return headers;
  }

  async function call(path: string, init: RequestInit = {}) {
    const res = await doFetch(`${base}${path}`, { ...init, headers: headersFor(init) });
    if (!res.ok) throw new DoneApiError((await res.text()) || res.statusText, res.status);
    return res.json();
  }

  async function ask(req: AskRequest, onEvent: (event: AskEvent) => void, signal?: AbortSignal) {
    const init: RequestInit = { method: "POST", body: JSON.stringify(req), signal };
    const res = await doFetch(`${base}/api/ask`, { ...init, headers: headersFor(init) });
    if (!res.ok || !res.body) throw new DoneApiError((await res.text()) || res.statusText, res.status);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let split: number;
      while ((split = buffer.indexOf("\n\n")) >= 0) {
        const chunk = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        const data = chunk
          .split("\n")
          .filter((line) => line.startsWith("data: "))
          .map((line) => line.slice(6))
          .join("\n");
        if (!data) continue;
        const parsed = AskEvent.safeParse(JSON.parse(data));
        if (parsed.success) onEvent(parsed.data);
      }
    }
  }

  return {
    health: () => call("/health"),
    today: async () => TodayHabits.parse(await call("/api/habits/today")),
    log: async (input: LogHabitInput) =>
      LogHabitResult.parse(await call("/api/habits/log", { method: "POST", body: JSON.stringify(input) })),
    undo: async (id: string) => TodayHabits.parse(await call(`/api/habits/log/${encodeURIComponent(id)}`, { method: "DELETE" })),
    ask,
    history: async (opts: { q?: string; limit?: number; saved?: boolean } = {}) => {
      const params = new URLSearchParams();
      if (opts.q) params.set("q", opts.q);
      if (opts.limit) params.set("limit", String(opts.limit));
      if (opts.saved) params.set("saved", "1");
      return HistoryItem.array().parse(await call(`/api/ask/history?${params}`));
    },
    setSaved: async (id: string, saved: boolean) =>
      HistoryItem.parse(await call(`/api/ask/history/${encodeURIComponent(id)}/saved`, { method: "POST", body: JSON.stringify({ saved }) })),
    deleteHistory: (id: string) => call(`/api/ask/history/${encodeURIComponent(id)}`, { method: "DELETE" }),
    askStats: async () => AskStats.parse(await call("/api/ask/stats")),
  };
}

export type DoneClient = ReturnType<typeof createClient>;
