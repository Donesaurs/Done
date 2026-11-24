import type { Database } from "bun:sqlite";
import type { ErrorKind } from "./errors.ts";
import { costUsd } from "./prices.ts";
import { monthKey } from "./store.ts";
import type { ProviderName, Tier, UsageSlice } from "./types.ts";

export type RunRecord = {
  jobId?: string;
  taskId: string;
  taskVersion: number;
  engine: string;
  provider: ProviderName;
  tier: Tier;
  usage: UsageSlice[];
  durationMs: number;
  outcome: "ok" | "error";
  errorKind?: ErrorKind;
};

export type MonthSummary = { provider: string; taskId: string; runs: number; costUsd: number };

export class UsageLedger {
  constructor(
    private readonly db: Database,
    private readonly timeZone: string,
    private readonly now: () => number = Date.now,
  ) {}

  record(run: RunRecord) {
    const at = this.now();
    const month = monthKey(at, this.timeZone);
    if (run.usage.length === 0) return [this.insert(run, at, month, null)];
    return run.usage.map((slice) => this.insert(run, at, month, slice));
  }

  private insert(run: RunRecord, at: number, month: string, slice: UsageSlice | null) {
    const id = crypto.randomUUID();
    this.db
      .query(
        `insert into ai_runs (id, job_id, task_id, task_version, engine, provider, model, tier, month,
          input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, duration_ms, outcome, error_kind, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        run.jobId ?? null,
        run.taskId,
        run.taskVersion,
        run.engine,
        run.provider,
        slice?.model ?? "none",
        run.tier,
        month,
        slice?.inputTokens ?? 0,
        slice?.outputTokens ?? 0,
        slice?.cacheReadTokens ?? 0,
        (slice?.cacheWrite5mTokens ?? 0) + (slice?.cacheWrite1hTokens ?? 0),
        slice ? costUsd(slice.model, slice) : 0,
        run.durationMs,
        run.outcome,
        run.errorKind ?? null,
        at,
      );
    return id;
  }

  monthToDate(provider: ProviderName) {
    const month = monthKey(this.now(), this.timeZone);
    const row = this.db
      .query("select coalesce(sum(cost_usd), 0) as total from ai_runs where provider = ? and month = ?")
      .get(provider, month) as { total: number };
    return row.total;
  }

  summary(): MonthSummary[] {
    const month = monthKey(this.now(), this.timeZone);
    return this.db
      .query(
        `select provider, task_id as taskId, count(*) as runs, sum(cost_usd) as costUsd
         from ai_runs where month = ? group by provider, task_id order by costUsd desc`,
      )
      .all(month) as MonthSummary[];
  }
}
