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

Tasks ask for a tier. Settings map tiers to models (`ai.routing`), so a cheaper or better model is a config change.

| Tier | Anthropic | OpenAI | Used for |
| --- | --- | --- | --- |
| `fast` | Claude Haiku 5.5: $0.10 in, $0.50 out, $0.01 cache read | GPT-6 Luna: $0.10 in, $0.50 out, $0.01 cached | Parsing, classification, short summaries, briefing text |
| `smart` | Claude Sonnet 5.5: $2 in, $10 out, $0.10 cache read | GPT-6.2 Sol: $2 in, $10 out, $0.10 cached | Chat, planning, PR pre-review, replies |
| `deep` | Claude Opus 5.5: $4 in, $20 out, $0.20 cache read | GPT-6.2 Astra: $8 in, $40 out, $0.40 cached | Study guides and flashcards, hard planning |

Prices per 1M tokens, checked on the vendors' own pages on 2026-11-24 and kept in code in `apps/server/src/ai/prices.ts`.

Details that change the math:

- **Cache reads are not always 10%.** On Opus 5.5 and Sonnet 5.5 a cache hit costs 0.05x the input price; on Haiku 5.5 it is 0.1x. Writing to the 5-minute cache costs 1.25x, to the 1-hour cache 2x. The minimum cacheable prefix on these models is 512 tokens; shorter prompts silently don't cache.
- **Haiku 5.5 has a second price card.** A request whose prompt is over 100,000 tokens (cache reads included) pays $0.50 in and $2.50 out. Keep `fast` prompts under 100K.
- **OpenAI long context.** Over 272K input tokens, GPT-6.x prices roughly double. OpenAI caching is automatic with no write premium.
- **Batch is 50% off on both vendors.** OpenAI's Flex tier is being wound down and is not offered on GPT-6.2.
- **Thinking is billed as output.** Opus 5.5 and Sonnet 5.5 always think (Opus cannot turn it off); `effort` is the control. Every spec sets an effort level.
- **Tokenizer.** Claude 4.7 and later count about 30% more tokens for the same text than older Claude models. All token figures below are in the new tokenizer and assume Portuguese text.
- **Web search** on the Claude API is $10 per 1,000 searches plus the tokens of the results.

Corrections to the previous version of this page: OpenAI `smart` is GPT-6.2 Sol (GPT-6.1 Sol has the same price but an older model); GPT-6.2 Astra's $8 / $40 is now confirmed on OpenAI's page rather than "reported"; the cost model assumed a 10% cache read everywhere and doubled output for reasoning instead of modelling thinking per task.

Sources: platform.claude.com/docs/en/about-claude/pricing, developers.openai.com/api/docs/pricing

## Task specs

Implemented in `apps/server/src/ai/types.ts`; the four built-in specs live in `apps/server/src/ai/specs/`.

```ts
type TaskSpec<Input, Output> = {
  id: string;                       // "classroom.classify", "study.guide", "briefing.morning", "chat.turn"
  version: number;                  // stored with every run, bump when the prompt changes
  engine: "llm";                    // Hermes and Codex run through their own adapters, see architecture.md
  tier: "fast" | "smart" | "deep";
  effort: "low" | "medium" | "high";
  lane: "browser" | "llm" | "agent" | "codex";
  system: string;                   // stable text, cached
  input: ZodType<Input>;            // checked before any call
  output: ZodType<Output>;          // sent as the structured output schema and checked again
  render: (input) => PromptSection[];   // outside text is marked untrusted here
  check?: (output, input) => string[];  // semantic checks, e.g. every citation points at a real page
  budget: { maxInputTokens; maxOutputTokens; maxCostUsd };
  approval: "none" | "proposal";
  toProposals?: (output, input) => ProposalDraft[];
  idempotencyKey?: (input) => string;
};
```

A bad output (schema or `check`) is retried once on the same model with the reasons appended; a second failure is reported, never shown as fine. A test asserts that each spec's worst case (`maxInputTokens` written to cache plus `maxOutputTokens`) costs less than its `maxCostUsd` on every routed model.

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
- **Budget guard:** a monthly cap per provider in settings (default $25, but see the cost estimate: set $35 or route simple chat to `fast`). At 80% Done notifies you once; at 100% `smart` and `deep` calls on that provider are refused (the other provider is tried, then the job waits for you) and `fast` keeps running. Months follow your time zone.
- **Fallback:** on a rate limit, overload, server, network, timeout or auth error, the same tier on the other provider is tried once. Bad requests and refusals are not retried elsewhere. On Opus 5.5 and Sonnet 5.5, Anthropic's server-side refusal fallback (`fallbacks: "default"`) is on, and each model that ran is billed in the ledger at its own price.
- **Retries:** only the queue retries, with exponential backoff and jitter (30 s base, 30 min cap, `retry-after` respected) for retryable errors; the SDK's own retries are off so attempts are not multiplied.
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

Generated by `bun apps/server/scripts/cost-model.ts` from the assumptions in `apps/server/src/ai/cost-model.ts` and the price table. Change an assumption there and re-run; do not edit the numbers here by hand.

### Token assumptions, checked

- **Chat turn with tools and today's context.** A request carries the system prompt and Done's tool definitions (about 3K tokens, plus Anthropic's 286-token tool preamble), today's events, tasks, habits and free slots (about 2.5K), recent history (about 2K) and the message. A planning turn usually takes two requests (one tool round or a schema retry), so about 15K prompt tokens per turn, most of it a cache hit or write. Output is the reply and proposal cards (about 400 visible tokens per request) plus thinking (about 800 per request at `effort: low`). The previous estimate (about $0.019 a turn) assumed one request and too little thinking; this one is about $0.04 on Sonnet 5.5.
- **Study guide from a 30-page PDF.** Lecture slides run 150 to 400 words a page; 30 pages of mixed slides is about 9K words, about 20 to 25K tokens of extracted Portuguese text, plus the prompt: about 30K in. Sending the PDF itself instead adds page images (roughly 1.5K to 3K tokens a page, 45K to 90K for 30 pages); send extracted text and attach page images only for pages that are mostly figures. Output: a guide of 4 to 8 sections plus 20 to 30 cards is about 8K tokens, plus about 6K of thinking at `effort: medium`. About $0.40 on Opus 5.5, $0.20 in Batch; 20% added for retries.
- **Classification, briefing and inbox lines** stay under a tenth of a cent each on Haiku 5.5. They are not where the money goes.

| Task | Per month | Tier | Requests | Prompt tokens per run | Output tokens per run | Anthropic per run | Anthropic per month | OpenAI per month |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chat turn | 450 | `smart` | 2 | 15,200 | 2,400 | $0.04 | $18.33 | $17.62 |
| Quick capture parse | 300 | `fast` | 1 | 1,500 | 350 | $0.0003 | $0.10 | $0.10 |
| Briefing and wrap-up text | 60 | `fast` | 1 | 3,000 | 600 | $0.0006 | $0.04 | $0.04 |
| Wrap-up reschedule | 60 | `smart` | 1 | 5,000 | 1,000 | $0.02 | $1.26 | $1.26 |
| Classroom classify | 90 | `fast` | 1 | 2,500 | 550 | $0.0005 | $0.05 | $0.05 |
| Study guide | 9 | `deep` | 1 | 30,000 | 14,000 | $0.40 | $4.32 | $8.64 |
| Study schedule | 9 | `smart` | 1 | 6,000 | 1,500 | $0.03 | $0.26 | $0.26 |
| Work inbox line | 180 | `fast` | 1 | 1,500 | 250 | $0.0003 | $0.05 | $0.05 |
| PR pre-review | 60 | `smart` | 1 | 12,000 | 4,200 | $0.07 | $4.16 | $4.16 |
| Draft reply | 60 | `smart` | 1 | 4,000 | 1,200 | $0.02 | $1.20 | $1.20 |
| Research document (format step) | 9 | `smart` | 1 | 10,000 | 4,000 | $0.06 | $0.57 | $0.57 |
| Weekly review | 4 | `smart` | 1 | 15,000 | 3,500 | $0.07 | $0.26 | $0.26 |

| Scenario | Anthropic | OpenAI |
| --- | ---: | ---: |
| Recommended tier mix | $30.59 | $34.20 |
| Mix, study guides and weekly review in Batch | $28.30 | $29.75 |
| Mix, half of chat turns routed to fast | $21.89 | $25.84 |
| Everything on smart | $32.88 | $32.17 |
| Everything on fast | $1.67 | $1.63 |
| Everything on deep | $65.76 | $128.69 |

What this says:

1. **Chat is 60% of the bill.** Everything else on the recommended mix totals about $12.
2. **The $25 default cap is too low for the planned usage** if all chat runs on `smart`. Either route simple turns (logging, questions about today) to `fast` with a code rule, which brings the mix to about $22, or set the cap to $35. Recommended: do both, and look at the ledger after two weeks of real use; the chat assumptions are the least certain numbers here.
3. **`deep` on OpenAI costs twice Anthropic's** (Astra is $8 / $40 against Opus 5.5's $4 / $20).
4. **Batch** saves little here because the batchable tasks are small; worth it for study guides only when the exam is days away.

Not included: Hermes research runs (on the ChatGPT subscription; through an API they would be about $0.30 to $0.60 each on Sonnet 5.5 with ten searches), code drafts (Codex on the subscription; through the API, roughly $1 to $3 each), and Groq speech fallback.

## Subscription or API key

| Option | Monthly | Notes |
| --- | --- | --- |
| ChatGPT Pro, everything through Hermes and Codex | $100 | Includes Codex for building and a dot; no structured output for pipeline steps through Hermes |
| ChatGPT Plus + API key for Done | $20 + about $22 to $31 | Codex on Plus for code drafts; Done's pipeline on the API |
| API key only | about $22 to $50 | No subscription; code drafts billed per token |

Recommended while building: ChatGPT Pro (or Claude Max) for building the app, plus an API key with a $35 cap (or $25 with simple chat on `fast`) for Done's runtime. After the build: Plus plus the API key, about $45 to $55 a month. Subscription prices on this page were not re-checked on 2026-11-24.
