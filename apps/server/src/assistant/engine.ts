export type TurnUsage = { inputTokens: number; cachedInputTokens: number; outputTokens: number };

export type TurnRequest = {
  threadId?: string;
  prompt: string;
  outputSchema?: object;
  effort?: "low" | "medium" | "high";
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
};

export type TurnOutcome = {
  threadId: string;
  text: string;
  model: string | null;
  firstTokenMs: number | null;
  totalMs: number;
  usage: TurnUsage;
};

export type PlanWindow = { usedPercent: number; windowMinutes: number | null; resetsAt: number | null };
export type PlanLimits = { planType: string | null; shortWindow: PlanWindow | null; weekly: PlanWindow | null; checkedAt: number };

export interface AskEngine {
  readonly name: string;
  run(req: TurnRequest): Promise<TurnOutcome>;
  planLimits(): Promise<PlanLimits | null>;
  status(): { ready: boolean; error: string | null };
  close(): void;
}

export class EngineError extends Error {
  constructor(
    message: string,
    readonly kind: "unavailable" | "failed" | "timeout" | "aborted" | "rate_limited",
  ) {
    super(message);
  }
}
