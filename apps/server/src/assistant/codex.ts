import type { Subprocess } from "bun";
import { type AskEngine, EngineError, type PlanLimits, type PlanWindow, type TurnOutcome, type TurnRequest } from "./engine.ts";

type Pending = { resolve: (value: any) => void; reject: (error: unknown) => void; timer: Timer };
type Notification = { method: string; params: any };
type Listener = (msg: Notification) => void;

export type CodexOptions = {
  bin?: string;
  baseInstructions: string;
  cwd?: string;
  model?: string;
  requestTimeoutMs?: number;
  turnTimeoutMs?: number;
  limitsCacheMs?: number;
};

function windowOf(raw: any): PlanWindow | null {
  if (!raw || typeof raw.usedPercent !== "number") return null;
  return { usedPercent: raw.usedPercent, windowMinutes: raw.windowDurationMins ?? null, resetsAt: raw.resetsAt ?? null };
}

export class CodexAppServer implements AskEngine {
  readonly name = "codex-app-server";
  private proc: Subprocess<"pipe", "pipe", "pipe"> | null = null;
  private starting: Promise<void> | null = null;
  private pending = new Map<number, Pending>();
  private listeners = new Set<Listener>();
  private nextId = 1;
  private lastError: string | null = null;
  private limits: PlanLimits | null = null;

  constructor(private readonly options: CodexOptions) {}

  status() {
    return { ready: this.proc !== null && this.starting === null, error: this.lastError };
  }

  close() {
    this.proc?.kill();
    this.proc = null;
  }

  private send(obj: unknown) {
    if (!this.proc) throw new EngineError("Codex is not running", "unavailable");
    this.proc.stdin.write(JSON.stringify(obj) + "\n");
    this.proc.stdin.flush();
  }

  private request<T = any>(method: string, params: unknown, timeoutMs = this.options.requestTimeoutMs ?? 30_000): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new EngineError(`Codex did not answer ${method} in time`, "timeout"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.send({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  private async readLoop(proc: Subprocess<"pipe", "pipe", "pipe">) {
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of proc.stdout) {
      buffer += decoder.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) this.handle(line);
      }
    }
  }

  private handle(line: string) {
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.id != null && (msg.result !== undefined || msg.error !== undefined)) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new EngineError(msg.error.message ?? "Codex request failed", "failed"));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method) {
      if (msg.id != null) this.send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Done does not allow this" } });
      if (msg.method === "account/rateLimits/updated") this.storeLimits(msg.params);
      for (const l of this.listeners) l(msg);
    }
  }

  private async ensure() {
    if (this.proc && !this.starting) return;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      try {
        const proc = Bun.spawn([this.options.bin ?? "codex", "app-server"], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
        this.proc = proc;
        void this.readLoop(proc);
        void proc.exited.then((code) => {
          if (this.proc !== proc) return;
          this.proc = null;
          this.lastError = `Codex stopped (exit ${code})`;
          for (const [id, p] of this.pending) {
            clearTimeout(p.timer);
            p.reject(new EngineError(this.lastError, "unavailable"));
            this.pending.delete(id);
          }
        });
        await this.request("initialize", {
          clientInfo: { name: "done", title: "Done", version: "0.1.0" },
          capabilities: { experimentalApi: true, requestAttestation: false },
        });
        this.send({ jsonrpc: "2.0", method: "initialized" });
        this.lastError = null;
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error);
        this.proc?.kill();
        this.proc = null;
        throw error instanceof EngineError ? error : new EngineError(`Could not start Codex: ${this.lastError}`, "unavailable");
      } finally {
        this.starting = null;
      }
    })();
    return this.starting;
  }

  private storeLimits(raw: any) {
    const snap = raw?.rateLimitsByLimitId?.codex ?? raw?.rateLimits ?? raw;
    if (!snap) return;
    this.limits = { planType: snap.planType ?? null, shortWindow: windowOf(snap.primary), weekly: windowOf(snap.secondary), checkedAt: Date.now() };
  }

  async planLimits(): Promise<PlanLimits | null> {
    const fresh = this.limits && Date.now() - this.limits.checkedAt < (this.options.limitsCacheMs ?? 60_000);
    if (fresh) return this.limits;
    try {
      await this.ensure();
      this.storeLimits(await this.request("account/rateLimits/read", {}));
    } catch {
      return this.limits;
    }
    return this.limits;
  }

  async run(req: TurnRequest): Promise<TurnOutcome> {
    const started = performance.now();
    await this.ensure();
    let threadId = req.threadId;
    let model: string | null = null;
    if (!threadId) {
      const res = await this.request("thread/start", {
        ephemeral: true,
        sandbox: "read-only",
        approvalPolicy: "never",
        cwd: this.options.cwd ?? "/tmp",
        baseInstructions: this.options.baseInstructions,
        ...(this.options.model ? { model: this.options.model } : {}),
      });
      threadId = res.thread.id as string;
      model = res.model ?? null;
    }
    const tid = threadId;
    let text = "";
    let firstTokenAt: number | null = null;
    let usage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
    let turnId: string | null = null;
    let cancel = () => {};

    const finished = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        if (turnId) void this.request("turn/interrupt", { threadId: tid, turnId }).catch(() => undefined);
        reject(new EngineError("Codex took too long to answer", "timeout"));
      }, this.options.turnTimeoutMs ?? 90_000);
      const onAbort = () => {
        cleanup();
        if (turnId) void this.request("turn/interrupt", { threadId: tid, turnId }).catch(() => undefined);
        reject(new EngineError("Stopped", "aborted"));
      };
      req.signal?.addEventListener("abort", onAbort, { once: true });
      const listener: Listener = (m) => {
        const p = m.params;
        if (!p || p.threadId !== tid) return;
        if (m.method === "item/agentMessage/delta") {
          firstTokenAt ??= performance.now();
          text += p.delta;
          req.onDelta?.(p.delta);
        } else if (m.method === "thread/tokenUsage/updated") {
          const last = p.tokenUsage?.last;
          if (last) usage = { inputTokens: last.inputTokens, cachedInputTokens: last.cachedInputTokens, outputTokens: last.outputTokens };
        } else if (m.method === "error" && p.willRetry === false) {
          cleanup();
          const message = p.error?.message ?? "Codex failed";
          reject(new EngineError(message, /limit|quota|429/i.test(message) ? "rate_limited" : "failed"));
        } else if (m.method === "turn/completed") {
          cleanup();
          const turn = p.turn;
          if (turn?.status === "failed") {
            const message = turn.error?.message ?? "Codex failed";
            reject(new EngineError(message, /limit|quota|429/i.test(message) ? "rate_limited" : "failed"));
          } else if (turn?.status === "interrupted") reject(new EngineError("Stopped", "aborted"));
          else resolve();
        }
      };
      const cleanup = () => {
        clearTimeout(timer);
        req.signal?.removeEventListener("abort", onAbort);
        this.listeners.delete(listener);
      };
      this.listeners.add(listener);
      cancel = () => {
        cleanup();
        reject(new EngineError("Turn did not start", "failed"));
      };
    });

    finished.catch(() => undefined);
    try {
      const turn = await this.request("turn/start", {
        threadId: tid,
        input: [{ type: "text", text: req.prompt, text_elements: [] }],
        ...(req.effort ? { effort: req.effort } : {}),
        ...(req.outputSchema ? { outputSchema: req.outputSchema } : {}),
      });
      turnId = turn?.turn?.id ?? null;
    } catch (error) {
      cancel();
      throw error;
    }
    await finished;
    return {
      threadId: tid,
      text,
      model,
      firstTokenMs: firstTokenAt === null ? null : Math.round(firstTokenAt - started),
      totalMs: Math.round(performance.now() - started),
      usage,
    };
  }
}
