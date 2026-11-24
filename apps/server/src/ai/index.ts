import type { Database } from "bun:sqlite";
import { BudgetGuard, type BudgetNotifier } from "./budget.ts";
import { Gateway } from "./gateway.ts";
import { UsageLedger } from "./ledger.ts";
import { ProposalStore } from "./proposals.ts";
import { JobQueue, type QueueOptions } from "./queue.ts";
import { defaultRouting, type Routing } from "./routing.ts";
import { createRegistry, type SpecRegistry } from "./specs/index.ts";
import { getSetting, migrateAi } from "./store.ts";
import type { Provider } from "./types.ts";

export type AiRuntimeOptions = {
  db: Database;
  timeZone: string;
  providers: Provider[];
  notify: BudgetNotifier;
  registry?: SpecRegistry;
  queue?: QueueOptions;
  now?: () => number;
};

export function taskJobKind(taskId: string) {
  return `ai:${taskId}`;
}

export function createAiRuntime(options: AiRuntimeOptions) {
  migrateAi(options.db);
  const now = options.now ?? Date.now;
  const registry = options.registry ?? createRegistry();
  const ledger = new UsageLedger(options.db, options.timeZone, now);
  const budget = new BudgetGuard(options.db, ledger, options.timeZone, options.notify, now);
  const proposals = new ProposalStore(options.db, now);
  const gateway = new Gateway({
    registry,
    providers: options.providers,
    ledger,
    budget,
    proposals,
    routing: () => getSetting<Routing>(options.db, "ai.routing", defaultRouting),
    now,
  });
  const queue = new JobQueue(options.db, { now, ...options.queue });

  for (const spec of registry.list()) {
    queue.register(taskJobKind(spec.id), {
      lane: spec.lane,
      handler: async (job) => {
        const result = await gateway.run(spec.id, job.input, { jobId: job.id });
        const state = result.proposalIds.length > 0 ? "waiting_for_you" : "done";
        return { state, output: result };
      },
    });
  }

  function enqueueTask(taskId: string, input: unknown, runAfter?: number) {
    const spec = gateway.spec(taskId);
    const parsed = spec.input.parse(input);
    return queue.enqueue(taskJobKind(taskId), parsed, { idempotencyKey: spec.idempotencyKey?.(parsed), runAfter });
  }

  return { registry, ledger, budget, proposals, gateway, queue, enqueueTask };
}

export type AiRuntime = ReturnType<typeof createAiRuntime>;
