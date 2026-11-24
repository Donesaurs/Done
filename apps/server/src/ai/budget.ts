import type { Database } from "bun:sqlite";
import type { UsageLedger } from "./ledger.ts";
import { claimNotice, getSetting, monthKey } from "./store.ts";
import type { ProviderName, Tier } from "./types.ts";

export type BudgetDecision = { allowed: boolean; spentUsd: number; capUsd: number; ratio: number };

export type BudgetNotifier = (message: { provider: ProviderName; level: "warn" | "block"; spentUsd: number; capUsd: number }) => void;

export const defaultMonthlyCapUsd = 25;
export const warnRatio = 0.8;

const alwaysAllowed = new Set<Tier>(["fast"]);

export class BudgetGuard {
  constructor(
    private readonly db: Database,
    private readonly ledger: UsageLedger,
    private readonly timeZone: string,
    private readonly notify: BudgetNotifier,
    private readonly now: () => number = Date.now,
  ) {}

  capFor(provider: ProviderName) {
    const caps = getSetting<Partial<Record<ProviderName, number>>>(this.db, "ai.monthlyCapUsd", {});
    return caps[provider] ?? defaultMonthlyCapUsd;
  }

  check(provider: ProviderName, tier: Tier): BudgetDecision {
    const capUsd = this.capFor(provider);
    const spentUsd = this.ledger.monthToDate(provider);
    const ratio = capUsd > 0 ? spentUsd / capUsd : 1;
    const month = monthKey(this.now(), this.timeZone);
    if (ratio >= 1) {
      if (claimNotice(this.db, `budget:${provider}:${month}:block`, this.now())) {
        this.notify({ provider, level: "block", spentUsd, capUsd });
      }
      return { allowed: alwaysAllowed.has(tier), spentUsd, capUsd, ratio };
    }
    if (ratio >= warnRatio && claimNotice(this.db, `budget:${provider}:${month}:warn`, this.now())) {
      this.notify({ provider, level: "warn", spentUsd, capUsd });
    }
    return { allowed: true, spentUsd, capUsd, ratio };
  }
}
