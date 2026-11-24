# AI system

How Done calls AI: which engine runs which task, how runs are scheduled, queued, approved and paid for.

## Principles

1. **Code first.** Polling, diffing, dates, totals, reminders and calendar math are plain code. AI is called only to read, write or judge.
2. **Done owns the clock and the data.** Done's scheduler starts every job; engines never hold state Done depends on.
3. **Every AI call is a task with a spec.** Inputs, output schema, model tier, tools, budget and approval rule are declared in code, not improvised.
4. **Engines are swappable.** A task names a tier and capabilities, not a vendor.
5. **Nothing posts outside without a tap.** Agents may create Done tasks and blocks on the writable calendar; everything else becomes a proposal card.

## Engines

| Engine | What it is | Use it for | Cost model |
| --- | --- | --- | --- |
| **LLM API** | Direct calls to the Anthropic or OpenAI API with a key | Every pipeline step: classify, summarize, study guide, briefing text, chat with Done's tools | Pay per token, exact cost per call |
| **Hermes** | Hermes Agent on the VM, through its `/v1/runs` API, one profile per job type | Open-ended agent work: research with web search and browsing, multi-step investigations | ChatGPT subscription or an API key |
| **Codex CLI** | `codex exec` in a git worktree on the VM | Code drafts in a local branch, PR pre-review with the repo checked out | ChatGPT subscription |
| **Dot** (experiment) | OpenAI's always-on agent through Done's MCP tools | Only if write tools work on personal Pro | Included in Pro |

Why the LLM API is the default for pipeline steps: it supports schema-checked JSON output, an exact tool list per call, prompt caching and per-call usage. Hermes's HTTP API has none of the first two, and its scheduled jobs cannot post results back to Done.

## Tiers

Tasks ask for a tier. Settings map tiers to models, so a cheaper or better model is a config change.

| Tier | Anthropic | OpenAI | Used for |
| --- | --- | --- | --- |
| `fast` | Claude Haiku 5.5 ($0.10 / $0.50 per 1M tokens) | GPT-6 Luna ($0.10 / $0.50) | Parsing, classification, short summaries, briefing text |
| `smart` | Claude Sonnet 5.5 ($2 / $10) | GPT-6.1 Sol ($2 / $10) | Chat, planning, PR pre-review, research, replies |
| `deep` | Claude Opus 5.5 ($4 / $20) | GPT-6.2 Astra ($8 / $40, reported) | Study guides and flashcards, hard planning |

Prices from the Anthropic API reference (cached 2026-11-03) and third-party OpenAI price trackers (November 2026); confirm on the vendors' pricing pages before budgeting.

## Task specs

```ts
type TaskSpec = {
  id: "classroom.classify" | "study.guide" | "chat.turn" | ...;
  engine: "llm" | "hermes" | "codex";
  tier: "fast" | "smart" | "deep";
  prompt: string;              // file in ai/prompts/, versioned in git
  output?: ZodSchema;          // checked; one retry on failure, then reported
  tools?: DoneToolName[];      // exact list, nothing else is callable
  budget: { maxInputTokens: number; maxOutputTokens: number; maxCostUsd: number };
  concurrency: "browser" | "llm" | "agent" | "codex";
  approval: "none" | "proposal";  // proposal = the result is a card you accept
  cacheKey?: (input) => string;   // same key, no second run
};
```

## Orchestration

```
triggers ──▶ job queue ──▶ runner ──▶ engine ──▶ result
 schedule      SQLite      lanes:      LLM API     saved record
 event         retries     browser 1   Hermes      proposal card
 you           dedupe      llm 3       Codex       notification
                           agent 1                 usage ledger
                           codex 1
```

- **Triggers:** Done's scheduler (cron expressions in settings), events (a new Classroom item, a review request), and you (chat, buttons, widget, hotkey).
- **Queue:** a SQLite `jobs` table with states `queued → running → waiting_for_you → done | failed`, an idempotency key, retries with backoff for network and rate-limit errors only.
- **Lanes** keep the 2-core VM healthy: one browser at a time, three LLM calls, one agent run, one Codex run.
- **Usage ledger:** every call records task, engine, model, tokens in and out, cached tokens, cost, duration and outcome. The app shows month-to-date cost per task.
- **Budget guard:** a monthly cap per provider (default $25). At 80% Done notifies you; at 100% `smart` and `deep` tasks wait and `fast` tasks keep running.
- **Fallback:** if a provider fails or is rate-limited, the same tier on the other provider is tried once.
- **Approvals:** proposal cards in the app; Hermes approval requests (`approval.request` events) become Approve / Deny cards.

## Every task

| Task | Trigger | Code does | AI step | Result |
| --- | --- | --- | --- | --- |
| Quick capture | You type or speak | Rules handle "drank 500 ml", "slept 7h" | `fast`, only if rules don't match | Logged habit or new task |
| Chat and planning | You | Loads today, calendar, habits, open tasks | `smart` with Done tools | Reply plus proposal cards |
| Morning briefing | 07:30 | Collects due items, classes, reviews, habits | `fast` writes 3 sentences | Push notification and Today card |
| Evening wrap-up | 21:30 | Lists done, missed, habits left | `fast` writes the summary; `smart` proposes tomorrow if blocks were missed | Card with Add / Skip |
| Nudges | Calendar and habit rules | Everything | None | Notification |
| Classroom sync | 08:00, 12:00, 16:00, 20:00 and on demand | Browser, diff, downloads, text extraction | `fast` classifies new items into a schema | Items, due dates on calendar |
| Study guide | New exam or material | Gathers the extracted text | `deep` writes guide and cards with citations, checked | Study page and flashcards |
| Study schedule | New exam | Finds free slots before the date | `smart` picks and explains | Proposal cards |
| Work inbox | Every 15 min | GitHub, Jira, GitLab polling with ETags | `fast` one-line summary per new item | Inbox entries |
| PR pre-review | Review requested | Fetches the diff | `smart` (or Codex with the repo) | Findings card |
| Code draft | You tap "Start it" | Creates a worktree and branch | Codex | Local branch, never pushed |
| Draft reply | You open a mention | Fetches the thread | `smart` | Draft you can edit and post |
| Research document | You ask | Creates the job | Hermes with web search, then `smart` formats | Document in Done (and Drive later) |
| Weekly review | Sunday 19:00 | Aggregates the week | `smart` | Review page |

## Cost estimate

Assumptions per month: 450 chat turns, 300 capture parses, 60 briefings and wrap-ups, 90 Classroom items, 9 study guides, 180 work items, 60 PR pre-reviews, 60 replies, 60 reschedules, 9 research documents, 4 weekly reviews. Half of each prompt is a cached prefix (billed at 10%); output tokens are doubled to account for reasoning.

| Setup | Anthropic | OpenAI |
| --- | --- | --- |
| Recommended tier mix | **about $21** | **about $24** |
| Everything on `smart` | about $27 | about $27 |
| Everything on `fast` | about $1.40 | about $1.40 |
| Everything on `deep` | about $55 | about $109 |

Where the money goes in the mix (Anthropic): chat $8.40, PR pre-review $4.40, study guides $3, research $2.90, everything else under $3 together.

Not included: code drafts. Run through the API, an agentic coding task is roughly $1 to $3 each, so ten a month is $10 to $30. Keeping code drafts on the ChatGPT subscription avoids that.

Ways to cut it: batch non-urgent work at 50% off (study guides, weekly review), move chat to `fast` for simple turns, drop PR pre-review to on demand.

## Subscription or API key

| Option | Monthly | Notes |
| --- | --- | --- |
| ChatGPT Pro, everything through Hermes and Codex | $100 | Includes Codex for building and a dot; no structured output for pipeline steps through Hermes |
| ChatGPT Plus + API key for Done | $20 + about $20 | Codex on Plus for code drafts; Done's pipeline on the API |
| API key only | about $20 to $50 | No subscription; code drafts billed per token |

Recommended while building: ChatGPT Pro (or Claude Max) for building the app, plus an API key with a $25 cap for Done's runtime. After the build: Plus plus the API key, about $40 a month.
