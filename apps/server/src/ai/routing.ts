import type { ProviderName, Tier } from "./types.ts";

export type Routing = {
  order: ProviderName[];
  models: Partial<Record<ProviderName, Partial<Record<Tier, string>>>>;
};

export type Route = { provider: ProviderName; model: string };

export const defaultRouting: Routing = {
  order: ["anthropic", "openai"],
  models: {
    anthropic: { fast: "claude-haiku-5-5", smart: "claude-sonnet-5-5", deep: "claude-opus-5-5" },
    openai: { fast: "gpt-6-luna", smart: "gpt-6.2-sol", deep: "gpt-6.2-astra" },
  },
};

export function routesFor(tier: Tier, routing: Routing, available: ReadonlySet<ProviderName>): Route[] {
  return routing.order.flatMap((provider) => {
    const model = routing.models[provider]?.[tier];
    return model && available.has(provider) ? [{ provider, model }] : [];
  });
}
