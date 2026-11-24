import type { BudgetGuard } from "./budget.ts";
import { asGatewayError, GatewayError } from "./errors.ts";
import type { UsageLedger } from "./ledger.ts";
import { costOfSlices } from "./prices.ts";
import type { ProposalStore } from "./proposals.ts";
import { defaultRouting, type Route, type Routing, routesFor } from "./routing.ts";
import type { AnySpec, SpecRegistry } from "./specs/index.ts";
import type { PromptSection, Provider, ProviderName, ProviderResult } from "./types.ts";
import { estimateTokens, renderSections } from "./untrusted.ts";

export type GatewayDeps = {
  registry: SpecRegistry;
  providers: Provider[];
  ledger: UsageLedger;
  budget: BudgetGuard;
  proposals: ProposalStore;
  routing?: () => Routing;
  now?: () => number;
};

export type TaskResult<Output = unknown> = {
  output: Output;
  provider: ProviderName;
  model: string;
  costUsd: number;
  runIds: string[];
  proposalIds: string[];
};

const defaultTimeoutMs = 2 * 60 * 1000;
const schemaAttempts = 2;

export class Gateway {
  private readonly providers: Map<ProviderName, Provider>;
  private readonly now: () => number;

  constructor(private readonly deps: GatewayDeps) {
    this.providers = new Map(deps.providers.map((provider) => [provider.name, provider]));
    this.now = deps.now ?? Date.now;
  }

  spec(taskId: string): AnySpec {
    const spec = this.deps.registry.get(taskId);
    if (!spec) throw new GatewayError("unknown_task", `No task spec named ${taskId}`);
    return spec;
  }

  async run<Output = unknown>(taskId: string, rawInput: unknown, context: { jobId?: string } = {}): Promise<TaskResult<Output>> {
    const spec = this.spec(taskId);
    const parsed = spec.input.safeParse(rawInput);
    if (!parsed.success) throw new GatewayError("invalid_request", `Bad input for ${taskId}: ${parsed.error.message}`);
    const input = parsed.data;
    const sections = spec.render(input);
    const estimated = estimateTokens(spec.system) + estimateTokens(renderSections(sections));
    if (estimated > spec.budget.maxInputTokens) {
      throw new GatewayError("input_too_large", `${taskId} input is about ${estimated} tokens, limit ${spec.budget.maxInputTokens}`);
    }
    const routing = this.deps.routing?.() ?? defaultRouting;
    const routes = routesFor(spec.tier, routing, new Set(this.providers.keys()));
    if (routes.length === 0) throw new GatewayError("no_provider", `No provider configured for tier ${spec.tier}`);

    let lastError: GatewayError | undefined;
    for (const route of routes.slice(0, 2)) {
      const decision = this.deps.budget.check(route.provider, spec.tier);
      if (!decision.allowed) {
        lastError = new GatewayError("budget_blocked", `${route.provider} reached its monthly cap of $${decision.capUsd}`);
        continue;
      }
      try {
        return await this.attempt<Output>(spec, input, sections, route, context.jobId);
      } catch (error) {
        lastError = asGatewayError(error);
        if (!lastError.fallbackEligible) throw lastError;
      }
    }
    throw lastError ?? new GatewayError("no_provider", `No provider could run ${taskId}`);
  }

  private async attempt<Output>(
    spec: AnySpec,
    input: unknown,
    sections: PromptSection[],
    route: Route,
    jobId: string | undefined,
  ): Promise<TaskResult<Output>> {
    const provider = this.providers.get(route.provider);
    if (!provider) throw new GatewayError("no_provider", `${route.provider} is not configured`);
    const runIds: string[] = [];
    let feedback: string[] = [];
    let lastError: GatewayError | undefined;

    for (let attempt = 1; attempt <= schemaAttempts; attempt += 1) {
      const started = this.now();
      let result: ProviderResult;
      try {
        result = await provider.complete({
          taskId: spec.id,
          model: route.model,
          system: spec.system,
          sections:
            feedback.length > 0
              ? [...sections, { text: `A previous answer was rejected for these reasons:\n${feedback.join("\n")}\nFix them.` }]
              : sections,
          output: spec.output,
          maxOutputTokens: spec.budget.maxOutputTokens,
          effort: spec.effort,
          cacheConversation: spec.cacheConversation ?? false,
          timeoutMs: spec.timeoutMs ?? defaultTimeoutMs,
        });
      } catch (error) {
        const failure = asGatewayError(error);
        runIds.push(...this.record(spec, route, jobId, failure.usage, started, failure));
        if (failure.kind !== "schema" || attempt === schemaAttempts) throw failure;
        lastError = failure;
        feedback = [failure.message];
        continue;
      }

      const checked = spec.output.safeParse(result.output);
      const issues = checked.success ? (spec.check?.(checked.data, input) ?? []) : [checked.error.message];
      if (issues.length > 0) {
        const failure = new GatewayError("schema", `${spec.id} output rejected: ${issues.join("; ")}`);
        runIds.push(...this.record(spec, route, jobId, result.usage, started, failure));
        lastError = failure;
        feedback = issues;
        continue;
      }

      runIds.push(...this.record(spec, route, jobId, result.usage, started));
      const output = checked.data as Output;
      const proposalIds =
        spec.approval === "proposal" && spec.toProposals
          ? this.deps.proposals.create(spec.toProposals(output, input), { jobId, runId: runIds.at(-1) })
          : [];
      return {
        output,
        provider: route.provider,
        model: result.model,
        costUsd: costOfSlices(result.usage),
        runIds,
        proposalIds,
      };
    }
    throw lastError ?? new GatewayError("schema", `${spec.id} produced no valid output`);
  }

  private record(
    spec: AnySpec,
    route: Route,
    jobId: string | undefined,
    usage: ProviderResult["usage"],
    started: number,
    error?: GatewayError,
  ) {
    return this.deps.ledger.record({
      jobId,
      taskId: spec.id,
      taskVersion: spec.version,
      engine: spec.engine,
      provider: route.provider,
      tier: spec.tier,
      usage,
      durationMs: this.now() - started,
      outcome: error ? "error" : "ok",
      errorKind: error?.kind,
    });
  }
}
