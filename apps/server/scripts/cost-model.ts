import { assumptions, monthlyCost, scenarios, scenarioTotal, usageOf } from "../src/ai/cost-model.ts";
import { costUsd } from "../src/ai/prices.ts";
import { defaultRouting } from "../src/ai/routing.ts";

const money = (value: number) => `$${value < 0.01 ? value.toFixed(4) : value.toFixed(2)}`;

console.log("| Task | Per month | Tier | Requests | Prompt tokens per run | Output tokens per run | Anthropic per run | Anthropic per month | OpenAI per month |");
console.log("| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const task of assumptions) {
  const usage = usageOf(task);
  const anthropic = defaultRouting.models.anthropic![task.tier]!;
  const openai = defaultRouting.models.openai![task.tier]!;
  const prompt = usage.inputTokens + usage.cacheReadTokens + usage.cacheWrite5mTokens;
  console.log(
    `| ${task.task} | ${task.perMonth} | \`${task.tier}\` | ${task.requests} | ${prompt.toLocaleString("en-US")} | ${usage.outputTokens.toLocaleString("en-US")} | ${money(costUsd(anthropic, usage))} | ${money(monthlyCost(task, anthropic))} | ${money(monthlyCost(task, openai))} |`,
  );
}

console.log("\n| Scenario | Anthropic | OpenAI |");
console.log("| --- | ---: | ---: |");
for (const scenario of scenarios) {
  console.log(`| ${scenario.name} | ${money(scenarioTotal(scenario, "anthropic"))} | ${money(scenarioTotal(scenario, "openai"))} |`);
}
