# Architecture

How Done is put together for Phase 1: the pieces, the data, the job queue, the AI gateway, how the apps stay up to date, and what can go wrong. `ai-system.md` covers which task uses which model and what it costs; `infrastructure.md` covers the machine.

Status on 2026-11-24: the AI gateway, job queue, usage ledger, budget guard and proposal store exist as tested code in `apps/server/src/ai/` (not yet wired into `server.ts`). Everything else on this page is the plan.

## Components and boundaries

```
 Mac app (Tauri, menu bar) ──┐                         ┌── Anthropic API / OpenAI API   (gateway only)
 Android app (Expo, widget) ─┼─ Tailscale HTTPS ──┐    ├── Hermes Agent :8642          (agent lane)
                             │                    ▼    ├── codex exec in a worktree     (codex lane)
                             │   ┌──────────── Done server (one Bun process) ───────────────┐
                             │   │ HTTP API (Elysia)   SSE event stream   push sender       │
                             │   │ scheduler ─▶ job queue (SQLite) ─▶ runner, by lane       │
                             │   │ AI gateway: specs, routing, budget, ledger, proposals     │
                             │   │ integrations: Classroom (Chromium), GitHub, Jira, GitLab, │
                             │   │               Google Calendar                             │
                             │   └────────────────────── SQLite (WAL) ──────────────────────┘
                             └── Expo push service ─▶ FCM ─▶ phone   (content-free payloads)
```

| Component | Owns | May call | Never does |
| --- | --- | --- | --- |
| HTTP API | Request validation (Zod from `@done/contracts`), auth | Domain modules, queue | Call a model directly |
| Scheduler | Cron expressions from settings | `enqueue` with a key that names the slot (`briefing.morning:2026-11-24`) | Run work itself |
| Job queue and runner | `queue_jobs`, lanes, retries, leases | Job handlers | Retry a non-retryable error |
| AI gateway | `TaskSpec` registry, routing, budget, `ai_runs`, proposals | Provider adapters | Post anything outside Done |
| Provider adapters | Request shape and error mapping for one vendor | That vendor's API | Hold state |
| Integrations | Polling, diffing, ETags, downloads, text extraction | Outside services (read), calendar (write to the one writable calendar) | Call a model; act on outside text |
| Proposal apply | Turning an accepted card into an action | Calendar, GitHub, Jira, GitLab write APIs | Run without an accepted card |
| Event outbox | `events` table, SSE, push | Push service | Put private content in a push payload |

One process, not a separate worker: the VM has two cores, every job is I/O-bound except Chromium (already a child process) and Codex (a child process). A separate worker adds a second SQLite writer and a deploy unit for no gain at this size. Revisit if a job ever blocks the event loop for more than 100 ms.

## Data model (SQLite)

Conventions: `text` UUIDv7 ids (sortable), times as `integer` Unix milliseconds in UTC, calendar days as `text` `YYYY-MM-DD` in the user's time zone, JSON in `text` columns only for payloads that are never queried. Tables are `STRICT`. Migrations are numbered SQL files applied in order, tracked with `pragma user_version`. One canonical time zone lives in `settings` (`tz`); the `x-time-zone` header is only used to show things.

| Table | Key columns | Notes |
| --- | --- | --- |
| `settings` | `key`, `value` (JSON), `updated_at` | Exists. Routing (`ai.routing`), caps (`ai.monthlyCapUsd`), schedules, `tz`. |
| `devices` | `id`, `name`, `platform`, `token_hash`, `push_token`, `created_at`, `last_seen_at`, `revoked_at` | One row per paired app. |
| `habits` | `id`, `name`, `unit`, `goal`, `schedule` (JSON), `archived_at` | Today the four habits are hard-coded in `@done/contracts`. |
| `habit_logs` | `id`, `habit_id`, `amount`, `source`, `day`, `at`, `deleted_at` | Exists (as `habit`, text). Index on `day`. |
| `tasks` | `id`, `title`, `notes`, `area` (study, work, life), `due_day`, `due_at`, `state` (open, done, dropped), `source`, `source_ref`, `created_at`, `done_at` | `source_ref` links to a Classroom item, PR or Jira key. |
| `calendar_blocks` | `id`, `calendar_id`, `external_id`, `title`, `start_at`, `end_at`, `kind` (study, work, event), `task_id`, `origin` (you, proposal, sync), `etag`, `synced_at` | Mirror of the writable calendar plus read-only copies of the others; `external_id` unique per calendar. |
| `classroom_items` | `id`, `course_id`, `course_name`, `external_id`, `kind`, `title`, `posted_at`, `due_at`, `exam_at`, `content_hash`, `classified_run_id`, `seen_at` | `unique(course_id, external_id)`; `content_hash` decides whether to classify again. |
| `documents` | `id`, `source` (classroom, drive, upload), `source_ref`, `title`, `mime`, `sha256`, `path`, `page_count`, `extracted_at` | Files on disk under the data dir, never in SQLite. `unique(sha256)`. |
| `document_pages` | `document_id`, `page`, `text` | Plus an FTS5 table over `text` for search and citations. |
| `study_guides`, `flashcards` | guide: `id`, `exam_item_id`, `run_id`, `content` (JSON), `rating`; card: `id`, `guide_id`, `front`, `back`, `document_id`, `page`, `due_at`, `interval_days`, `ease` | Spaced repetition state in plain columns. |
| `proposals` | `id`, `job_id`, `run_id`, `kind`, `title`, `payload`, `state` (pending, accepted, rejected, expired, applied), `created_at`, `decided_at` | Exists in code. |
| `queue_jobs` | `id`, `kind`, `lane`, `state`, `idempotency_key` (unique), `input`, `output`, `error_kind`, `error`, `attempts`, `max_attempts`, `run_after`, `lease_until` | Exists in code. Replaces the spike's `jobs` table. |
| `ai_runs` | `id`, `job_id`, `task_id`, `task_version`, `engine`, `provider`, `model`, `tier`, `month`, token columns, `cost_usd`, `duration_ms`, `outcome`, `error_kind` | Exists in code. One row per model that ran, so fallbacks are billed per model. |
| `events` | `id` (integer, autoincrement), `type`, `entity`, `entity_id`, `notify` (0/1), `created_at` | The outbox behind SSE and push. Pruned after 30 days. |
| `notices` | `key`, `created_at` | Exists in code; makes "notify once" idempotent. |

Prompts and run transcripts are not stored by default (they contain Classroom and work content); `ai_runs` keeps numbers only. A debug setting can keep the last N transcripts on disk.

## Job queue

```
              enqueue (idempotency key)
                     │
                     ▼
   ┌────────────▶ queued ──claim (lane has room, run_after ≤ now)──▶ running
   │                ▲                                                  │
   │  retryable     │ backoff: 30 s · 2^(attempt−1), jitter,           │
   │  and attempts  └─ capped at 30 min, at least retry-after ◀────────┤ throws
   │  left                                                             │
   │                                                     ┌─────────────┼──────────────┐
   │                                                     ▼             ▼              ▼
   │                                    waiting_for_you (proposals,  done        failed (not retryable,
   │                                     budget cap, auth)                       or out of attempts)
   └──────────────── retry() by you ◀───────────┴───────────────────────────────────┘
          queued, waiting_for_you ──cancel()──▶ cancelled
          running with an expired lease ──recover() at start──▶ queued
```

| Lane | Limit | Why |
| --- | --- | --- |
| `browser` | 1 | One Chromium; two would need about 1 GB more and confuse the shared profile. |
| `llm` | 3 | API calls are I/O; three keeps chat responsive while a study guide runs. |
| `agent` | 1 | Hermes runs are long and memory-heavy. |
| `codex` | 1 | A build plus Codex can saturate two cores. |

- **Idempotency.** Every scheduled and event-driven job has a key: `classroom.classify:<item>:<content hash>`, `study.guide:<exam>:<sources hash>`, `briefing.morning:<day>`, `chat.turn:<conversation>:<turn>`. Enqueueing an existing key returns the existing job, so a restarted scheduler or a double tap cannot run work twice.
- **Retries** happen only here, for `rate_limited`, `overloaded`, `server`, `network` and `timeout`. Bad input, refusals, schema failures (after the gateway's one repair attempt), truncation and programming errors fail at once. The SDK's own retries are off.
- **Leases.** A claimed job gets a 30-minute lease. On start, jobs whose lease ran out go back to `queued` (the attempt still counts). Jobs that can run longer (Codex, Hermes) must renew the lease; not built yet.
- **Ordering.** Within a lane, oldest `run_after` first. There is no priority yet; chat shares the `llm` lane with background work, and three slots make starvation unlikely. If it shows up, give chat its own lane.

## AI gateway

Code: `apps/server/src/ai/`. Flow for one task:

1. Look up the `TaskSpec`; validate input with its Zod schema.
2. Render the prompt sections; outside text is wrapped as untrusted. Refuse if the estimate (characters ÷ 3) is over `maxInputTokens`.
3. Resolve routes for the spec's tier from `ai.routing`: first provider, then the other.
4. For each route: ask the budget guard; call the provider with the spec's schema, effort and `maxOutputTokens`; check the output against the schema and the spec's `check`; on a failed check, retry once on the same model with the reasons appended.
5. Record every attempt in `ai_runs`, success or not, with cost from the price table.
6. On success with `approval: "proposal"`, create proposal cards and return their ids; the job then waits for you.
7. Fall back to the second route only for provider failures (rate limit, overload, server, network, timeout, auth).

Interfaces (simplified from the code):

```ts
interface Provider { name: ProviderName; complete(request: ProviderRequest): Promise<ProviderResult> }
type ProviderRequest = { taskId; model; system; sections: PromptSection[]; output: ZodType; maxOutputTokens; effort; cacheConversation; timeoutMs };
type ProviderResult = { output: unknown; model: string; usage: UsageSlice[]; stopReason: string };
class GatewayError { kind: ErrorKind; retryable: boolean; fallbackEligible: boolean; retryAfterMs?; usage: UsageSlice[] }
```

- **Anthropic adapter** (`providers/anthropic.ts`): `client.beta.messages.parse` with `output_config.format` from the Zod schema, `output_config.effort`, adaptive thinking, the system prompt as a cached block, automatic caching for conversations, and server-side refusal fallback (`fallbacks: "default"`) on Opus 5.5 and Sonnet 5.5. Structured outputs, not forced tool calls: forced `tool_choice` returns a 400 on Opus 5.5 and Sonnet 5.5. Tested against a stub; no real calls.
- **OpenAI adapter: not written.** It should use the Responses API with a JSON schema output format, map `input_tokens_details.cached_tokens` to cache reads and reasoning tokens to output, and map 429/5xx/timeouts to the same error kinds. It was left out because the request shape for GPT-6.2 could not be confirmed from OpenAI's docs in this pass; the interface above is all it needs to implement.
- **Fake provider** (`providers/fake.ts`): scripted replies and failures per task, deterministic usage; used by every test.
- **Hermes adapter (planned, `agent` lane).** Start a run with `POST /p/<profile>/v1/runs`, read the SSE stream, and record `usage` from the final event. An `approval.request` event becomes a proposal card of kind `agent_approval`; accepting it answers the run. Hermes has no structured output, so its final text always goes through a `smart` formatting spec with a schema before Done stores it. Hermes has no per-request tool limits, so each job type gets its own profile with a fixed tool set (`research`: web read only, no shell, no file writes outside its folder). Done never uses Hermes cron: its jobs cannot post back to Done and their model cannot be set through `POST /api/jobs`.
- **Codex adapter (planned, `codex` lane).** `codex exec` in a fresh git worktree on a local branch; the result is a diff summary and a branch name. Never pushes.

## Updates and notifications

### Mac (menu bar app)

**Server-Sent Events**, with a sync fallback:

- `GET /api/events` streams rows from the `events` outbox. Each event has an increasing id; on reconnect the app sends `Last-Event-ID` and the server replays what it missed. A comment line every 25 seconds keeps Tailscale and the OS from closing an idle connection.
- The browser `EventSource` cannot send an `Authorization` header, so the app reads the stream with `fetch` and a streaming body (a few lines of code) and sends the device token as usual.
- On wake from sleep or a network change, the app reconnects and calls `GET /api/sync?since=<last event id>`; if the id is older than the pruned outbox it reloads everything.
- The app shows native notifications itself (Tauri notification plugin) for events with `notify = 1`. Nothing goes through Apple's push service, so a Mac that is asleep gets the notifications when it wakes. That is fine for a desktop.

Polling every minute would also work but wastes requests and makes the menu bar badge late; WebSockets add nothing because the app writes through ordinary POSTs.

### Android

| Option | Timely when closed | Needs | Verdict |
| --- | --- | --- | --- |
| Expo push (`expo-notifications`) | Yes | A Firebase project for FCM credentials (`google-services.json` and a service account key in EAS); payload passes Expo's and Google's servers | **Recommended.** Free; send content-free payloads ("3 new items") and let the app fetch details over Tailscale. |
| UnifiedPush with ntfy as distributor (`expo-unified-push`, third-party) | Yes | The ntfy app on the phone subscribed to a self-hosted ntfy on the VM; Tailscale connected | The no-Firebase option. Its distributor list also includes an FCM fallback that must not be picked. Library maintenance and Expo SDK support unverified. |
| Background task (WorkManager) plus local notifications | No: 15 minutes at best, deferred in Doze | Nothing | Fine as a backup for the widget, not for "sign in again" alerts. |
| Own foreground service holding a connection | Yes | A permanent notification, battery, Android 14 foreground service rules | Not worth it. |

With Expo push, Firebase is only a credential holder: no Firebase SDK features are used and no data is stored there. In the foreground, the Android app uses the same SSE stream as the Mac. The existing web-push (VAPID) code serves only the spike PWA and goes away with it.

## Auth between apps and server

Today one shared `DONE_TOKEN` is compared as a string, and the Android build embeds it as `EXPO_PUBLIC_DONE_TOKEN`, which ends up readable inside the APK. Phase 1 replaces this:

1. **Tailscale is the first gate.** The server listens on `127.0.0.1`, reachable only through `tailscale serve`; no public ports.
2. **Per-device tokens.** `bun run pair` on the VM prints a one-time code valid for ten minutes. The app sends it to `POST /api/devices/pair` and gets a random 256-bit token, stored in the macOS Keychain (Tauri) or `expo-secure-store` (Android). The server keeps only a SHA-256 of it in `devices`, compares in constant time, and can revoke one device without touching the other.
3. **Optional second check:** `tailscale serve` adds the caller's tailnet identity in `Tailscale-User-Login`; the server can require it to match the owner configured on the VM.
4. CORS stays limited to the Tauri origins. The spike's `/api/agent` endpoint (an arbitrary prompt to a coding agent that can edit files) is removed or limited to fixed job types before anything else ships.

## Secrets

- On the VM only, in `~/.config/done/env` (mode 600) loaded by systemd `EnvironmentFile`: API keys, integration tokens, the Google OAuth refresh token. Never in the repository, never in an app bundle, never in a push payload or log line.
- The Chromium profile holds a live Google session and is treated as a secret: mode 700, included in encrypted backups only.
- Each vendor console gets a spend limit a little above Done's own cap, so a bug in the budget guard cannot run up a bill.
- Hermes and Codex keep their credentials in their own config directories; Done never reads them.

## Prompt-injection defense

Classroom posts, PDFs, emails and pull requests are written by other people. The defense is in layers, most of it structural:

1. **Code decides, the model reads.** Reading outside content is only ever classification, summarizing or writing a guide. Those specs have no tools.
2. **Separate contexts.** Untrusted content never shares a context with write tools. `chat.turn` sees your messages and Done's own records; when it needs an outside item it gets the stored summary, not the raw text.
3. **Marked and neutralized.** Outside text is wrapped in `<untrusted_content>` tags; any tag text inside it is removed so it cannot close its own wrapper; the system prompt says to treat it as data (`untrusted.ts`, tested).
4. **Narrow schemas.** Outputs are enums, dates, short strings and citations, checked by code. There is no field for "an action to take". Dates are checked, citations must point at pages that exist, calendar proposals must fall inside free slots computed by code.
5. **Every outward action is a card.** Comments, replies, invites and pushes to remotes exist only as proposals you accept.
6. **Flag, don't obey.** `classroom.classify` returns `suspiciousInstructions`; the app shows a warning on that item.
7. **No automatic link following** from model output.

What remains: a poisoned document can still mislead a summary or a guide (a wrong date, a wrong fact). Dates shown on the calendar link back to the source post, and you rate guides.

## Backups and rebuild

| State | Where | Backup |
| --- | --- | --- |
| SQLite | `~/.local/share/done/done.sqlite` | `VACUUM INTO` a snapshot nightly, then restic |
| Documents and screenshots | `~/.local/share/done/` | restic |
| Browser profile | `~/.local/share/done/browser-profile` | restic (secret) |
| Settings and secrets | `~/.config/done` | restic (secret) |
| Hermes profiles | Hermes home | restic |
| Codex sign-in | Codex home | Not backed up; sign in again |

Nightly restic to Oracle Object Storage plus a copy to Google Drive; a monthly restore drill into a temporary folder that opens the database and runs the migrations. Recovery point: 24 hours. Recovery time: under an hour with `scripts/provision.sh` (still to be written).

## Walkthroughs

### Classroom sync to study guide

```
scheduler 08:00 ─▶ enqueue classroom.sync:<date>T08 (browser lane)
browser job: open To-do and class streams with the saved profile
   ├─ sign-in page? ─▶ stop, event "sign in again" (push), job waiting_for_you
   └─ diff against classroom_items (external_id, content_hash)
        └─ for each new or changed item:
             download attachments ─▶ documents, document_pages (pdftotext)
             enqueue classroom.classify:<item>:<hash> (llm lane)
classify job ─▶ gateway (fast, Haiku 5.5, effort low) ─▶ ClassifyOutput
   ├─ store kind, due_at, exam_at on the item
   ├─ due or exam date ─▶ calendar block on the writable calendar (allowed without a card), event
   └─ kind = exam ─▶ enqueue study.guide:<exam>:<sources hash>
study.guide job ─▶ gateway (deep, Opus 5.5, effort medium, 15 min timeout)
   ├─ citation check fails ─▶ one repair attempt with the reasons
   └─ ok ─▶ study_guides, flashcards, event "guide ready" (push)
also ─▶ enqueue study schedule (smart) ─▶ proposal cards for study blocks
```

Cost for one exam with one 30-page handout: under $0.01 to classify, about $0.40 for the guide, about $0.03 for the schedule.

### "Study for Thursday 6 pm" to calendar events

```
app ─▶ POST /api/chat {conversationId, turnId, message}
server: load today (events, tasks, habits), free slots until Thursday 18:00 from calendar_blocks
      ─▶ enqueue chat.turn:<conversation>:<turn> (llm lane)
gateway (smart, Sonnet 5.5, effort low, conversation cache)
   ─▶ ChatOutput { reply, proposals: [calendar_block × 3] }
   ─▶ check: each block inside a free slot, end after start (else one repair attempt)
   ─▶ proposals table (pending), job waiting_for_you
server ─▶ SSE event; the app shows the reply and three cards
you tap Accept on two ─▶ POST /api/proposals/:id/accept
apply: create the events on the writable Google Calendar ─▶ calendar_blocks (origin proposal),
       link the study guide, schedule nudges ─▶ proposal applied ─▶ SSE event
the third card expires at its start time
```

The app shows the reply as soon as the job finishes; for a snappier feel, a later version can stream the reply text and add the cards at the end.

### 07:30 morning briefing

```
scheduler 07:30 (settings tz) ─▶ enqueue briefing.morning:<date> (idempotent)
job: code collects today's events, due items, habits at risk, review requests
   ─▶ gateway (fast, Haiku 5.5, effort low) ─▶ { headline, sentences ≤ 3, focus }
      └─ any failure, or budget/provider down ─▶ plain template from the same facts
   ─▶ Today card stored, event (notify) ─▶ Expo push "Good morning: 3 things today"
Mac: SSE event ─▶ native notification; Android: push ─▶ tap opens Today
```

The briefing never depends on the AI: if the call fails, the template version goes out on time.

## Decision records

**D1. Pipeline steps call the model APIs directly; Hermes only runs open-ended agent work.** Rejected: everything through Hermes (no structured output, no per-request tool limits, its cron cannot report back, a ChatGPT-backed provider that stalls on long tasks); everything through Codex CLI (meant for code, no schema). Cost: an API key with a monthly bill, which the ledger and budget guard keep visible. `decisions.md` now says the same.

**D2. The queue is a SQLite table in the server process.** Rejected: Redis with BullMQ (another service and 100+ MB for one user), Hermes cron (cannot deliver to Done, model not settable), systemd timers per job (no idempotency, no lanes, no shared state).

**D3. Structured outputs, checked twice.** The API constrains the shape; Zod and the spec's `check` verify it again, because a valid shape can still cite a page that does not exist. Rejected: forced tool calls for JSON (a 400 on Opus 5.5 and Sonnet 5.5), free text parsed with regexes.

**D4. Only the queue retries.** Rejected: SDK retries plus queue retries (up to 3 × 4 attempts on one outage, and the ledger cannot see SDK retries).

**D5. SSE for the Mac app.** Rejected: polling (late badge, wasted requests), WebSockets (two-way not needed), Apple push (needs an Apple developer account and a relay for no gain on a desktop).

**D6. Expo push through FCM for Android, with content-free payloads.** Rejected for now: UnifiedPush with ntfy (third-party Expo module of unknown upkeep, a second app to install), background polling (15-minute floor, Doze). Revisit if Firebase is unacceptable.

**D7. Per-device tokens behind Tailscale.** Rejected: one shared token baked into the APK (extractable, cannot revoke one device), Tailscale identity alone (no protection if another device on the tailnet is compromised), OAuth (an identity provider for one user).

**D8. One server process.** Rejected: a separate worker process (two SQLite writers, two deploys, no CPU to gain on two cores).

## Risks

| Risk | Likelihood | Impact | Plan |
| --- | --- | --- | --- |
| The $25 cap blocks chat late in the month (the model says about $31 a month with all chat on `smart`) | High | Chat stops answering | Route simple turns to `fast`, set the cap to $35, look at the ledger after two weeks. |
| Oracle reclaims the VM as idle (CPU and network will be under 20%; memory decides) | Medium | Hours of downtime, possible data loss | Keep used memory above 3 GB and alert on it; nightly off-machine backups; know the move to Netcup or Contabo. |
| Classroom sign-in from a datacenter IP keeps expiring | Medium | Classroom features stall | Re-login from the phone; a home-IP proxy over Tailscale if it is daily. |
| Prompt injection misleads a summary or a date | Medium | A wrong date on the calendar | The layers above; dates link to the source; you confirm exams. |
| Hermes update breaks the API | Medium | Research jobs fail | Pinned version; Hermes is optional to every daily feature. |
| Structured output edge cases (a schema feature the API does not accept) | Low | A task always fails | Each spec's schema is converted in a test; a real-call smoke test per spec before enabling it. |
| Server-side fallback bills a model missing from the price table | Low | Ledger under- or over-counts | Unknown models are priced at $10 / $50 (worst case) until added. |
| The shared token in the current APK | Now | Anyone with the APK file can call the API from the tailnet | Per-device pairing in Phase 1; rotate the token. |
| The spike's `/api/agent` runs any prompt with file edits allowed | Now | A stolen token becomes code execution on the VM | Remove it or restrict to fixed job types before Phase 1 ships. |

## Open questions

1. **Budget:** raise the cap to $35, or keep $25 and route simple chat to `fast` (or both)?
2. **Android push:** is a Firebase project (used only for FCM credentials) acceptable, or should Phase 1 try UnifiedPush with ntfy?
3. **OpenAI as the second provider:** worth writing the adapter now, or run Anthropic only until the first outage? The fallback design works with one provider; it just has nothing to fall back to.
4. **Study material in PDF form:** extracted text only (cheaper, loses figures) or pages as images for slide decks?
5. **Transcripts:** keep prompts and outputs for debugging (useful for the test set, but stores school and work content), or numbers only?
6. **Oracle after upgrading to Pay As You Go:** does idle reclaim still apply? Not stated on Oracle's page.
7. **Chat streaming:** is a 3 to 8 second wait for a planning answer acceptable in Phase 3, or does chat need token streaming from the start?
