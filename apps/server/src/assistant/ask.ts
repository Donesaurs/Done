import type { AskEvent, AskMetrics, AskRequest, AskResult } from "@done/contracts";
import { detectMode } from "@done/core";
import { type AskEngine, EngineError } from "./engine.ts";
import { failEntry, finishEntry, startEntry, threadOf } from "./history.ts";
import { buildPrompt, outputSchemaFor, parseStructured } from "./prompts.ts";

const friendly: Record<EngineError["kind"], string> = {
  unavailable: "Codex isn't running on the server. Check that it is installed and signed in.",
  failed: "Codex couldn't answer this one. Try again.",
  timeout: "Codex took too long. Try again, or ask something shorter.",
  aborted: "Stopped.",
  rate_limited: "Your ChatGPT plan limit is used up for now. It resets soon; check the menu for the time.",
};

export async function* ask(engine: AskEngine, req: AskRequest, signal?: AbortSignal): AsyncGenerator<AskEvent> {
  const id = crypto.randomUUID();
  const detected = req.mode ? { mode: req.mode, text: req.text } : detectMode(req.text, !!req.selection);
  const mode = detected.mode;
  startEntry({ id, mode, input: req.text, selection: req.selection });
  yield { type: "start", id, mode };

  const queue: string[] = [];
  let wake: (() => void) | null = null;
  const started = performance.now();
  const threadId = req.followUpOf ? (threadOf(req.followUpOf) ?? undefined) : undefined;

  const run = engine.run({
    threadId,
    prompt: buildPrompt({ mode, text: detected.text, selection: req.selection, tone: req.tone }),
    outputSchema: outputSchemaFor(mode),
    effort: "low",
    signal,
    onDelta: (t) => {
      queue.push(t);
      wake?.();
    },
  });
  let settled = false;
  run.finally(() => {
    settled = true;
    wake?.();
  }).catch(() => undefined);

  while (!settled || queue.length) {
    if (queue.length) {
      yield { type: "delta", text: queue.splice(0).join("") };
      continue;
    }
    await new Promise<void>((resolve) => (wake = resolve));
    wake = null;
  }

  try {
    const outcome = await run;
    const result: AskResult = mode === "ask" ? { mode, text: outcome.text } : ({ mode, data: parseStructured(mode, outcome.text) } as AskResult);
    const metrics: AskMetrics = {
      engine: engine.name,
      model: outcome.model,
      firstTokenMs: outcome.firstTokenMs,
      totalMs: outcome.totalMs,
      inputTokens: outcome.usage.inputTokens,
      cachedInputTokens: outcome.usage.cachedInputTokens,
      outputTokens: outcome.usage.outputTokens,
    };
    finishEntry(id, result, outcome.threadId, metrics);
    yield { type: "result", result };
    yield { type: "done", id, metrics };
  } catch (error) {
    const message = error instanceof EngineError ? friendly[error.kind] : "The answer came back in an unexpected shape. Try again.";
    failEntry(id, error instanceof Error ? error.message : String(error), Math.round(performance.now() - started));
    yield { type: "error", message };
  }
}
