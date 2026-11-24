# Build plan

## The idea in one paragraph

Done is one app on the phone and the Mac. It shows the day, tracks habits, plans study and work, and lets you ask for things by voice or text. Most of it is ordinary code: trackers, charts, calendars, reminders and checks for new posts cost nothing to run and never make things up. The AI is called only for work that needs judgement or writing: planning a week with you, a study guide, a summary of a pull request. It sits behind one interface so the engine can change (Hermes today, maybe a dot later) without touching the app.

## How the AI part works

### What a harness is

A language model on its own only turns text into text. It cannot open a browser, read a file or remember yesterday. The **harness** is the program around it that gives it hands and rules:

| Part | Plain words | In Done |
| --- | --- | --- |
| Loop | The model asks to use a tool, the harness runs it, shows the result, and repeats until the task is done. | Hermes runs the loop. |
| Tools | The things it may do. | Done's own tools: read today, find free time, create a calendar block, log a habit, read a Classroom item, save a study guide. |
| Instructions | The standing rules read at the start of every run. | A short system prompt plus your profile. |
| Skills | Step-by-step playbooks for one kind of job, loaded only when needed. | `study-guide`, `plan-my-week`, `pr-prep`, versioned in this repository. |
| Output shape | A form the answer must fill in, checked by code. | JSON schemas: a study guide has sections, each flashcard cites its source page. |
| Memory | What it keeps between runs. | Done's database is the memory. Hermes's own notes only hold preferences. |
| Guard rails | What needs your OK. | It may create tasks and calendar blocks. Anything posted outside waits for a tap. |
| Logbook | A record of every run. | Every run is stored with its inputs, tool calls, output and cost. |

### Why "just ask GPT to go into Classroom" is the wrong design

If the model drives the browser every time, it improvises clicks on a page it has never seen, every run. Small errors add up, it is slow, and it spends usage on navigation. So the work is split:

- **Code does everything that has one right way:** open Classroom with your saved login, visit known pages, notice what is new, download attachments, extract the text, put dates on the calendar.
- **The model does what needs reading and writing:** decide whether a post is an exam, a homework or a material; write the study guide; make flashcards that cite the page they came from.
- **You step in only when Google asks you to sign in again,** from your phone, in a view of the server's browser. Your password is never stored.

### Classroom pipeline

| Step | Who | What happens |
| --- | --- | --- |
| 0 | You, once | Sign in on the server's browser from your phone. The login is kept in a private profile on the VM. |
| 1 | Code | A few times a day, open your classes and To-do list. |
| 2 | Code | If Google shows the sign-in page, stop and send you a "sign in again" notification. |
| 3 | Code | Compare with what was already seen. Nothing new: stop here, no AI used. |
| 4 | Code | Download new attachments (PDF, Docs, Slides) and extract the text. |
| 5 | AI | Classify each new item and pull out dates and topics, as a checked form. |
| 6 | Code | Put due dates and exams on your calendar; propose study blocks. |
| 7 | AI | For exams: write the study guide and flashcards, following the `study-guide` skill. |
| 8 | Code | Check the result (every card cites a source, nothing empty), save it, notify you. |
| 9 | You | Rate the guide. Bad ones go into the test set so the skill improves. |

### "I need to study for the test on Thursday at 6 pm"

1. You say it into Done (keyboard microphone or the voice button).
2. Done sends it to the AI with the tools above. The AI reads your calendar for this week, your habits (you study best in the morning) and what the exam covers.
3. It answers with **cards, not paragraphs**: three proposed study blocks, each with a time and what to cover.
4. You tap the ones you want. Done creates the events, links the study guide, and schedules nudges.
5. If a block is missed, Done proposes a new slot in the evening wrap-up.

### How we keep quality up

- **Skills live in git.** When a study guide gets worse, the change that caused it is visible.
- **Every answer fills a schema** checked by code. A broken answer is retried once, then reported, never shown as if fine.
- **A test set** of about ten real past items with guides you rated good. Re-run it whenever a skill or model changes.
- **Every run is logged** with its cost, so you can see what uses your plan.
- **Nothing is processed twice.** Items are keyed by class, item and file hash.
- **New documents and emails are read in a fresh context,** so text inside them cannot take over the assistant.

## Architecture

```
Mac app (React + Tauri 2) ─┐                   ┌─ Hermes Agent (pinned) ── ChatGPT Pro
Android app (Expo)  ───────┼─ Tailscale HTTPS ─ Done server ─┤        (HTTP only, localhost)
                           │              │  Bun + Elysia    └─ Codex CLI (code drafts in worktrees)
                           │              │
                                          │  SQLite (+ backups)
                                          ├─ Scheduler: briefings, nudges, polls
                                          ├─ Workers: Classroom (Playwright profile), GitHub, Jira, GitLab, Google Calendar, Gmail, Drive
                                          ├─ Push notifications
                                          └─ Done MCP server: the tools any AI engine uses
                                                └─ optional: a dot, through ChatGPT (experiment)
```

- **Done owns every record.** Habits, tasks, study items, flashcards, runs. Engines come and go; the data stays.
- **Done's scheduler is the clock.** Briefings and nudges must arrive on time even if the AI is down; the AI only adds a sentence when it can.
- **One `Brain` interface** with adapters: Hermes, Codex exec, and an experimental dot adapter.
- **SQLite** instead of Postgres: one user, less memory, one file to back up nightly.

## Clients

The Mac is where most of the day happens, and the phone is used in short bursts. They get separate apps, each built for its platform, sharing everything except the components.

- **Mac: React (Vite) in Tauri 2.** Wide multi-pane layouts, keyboard shortcuts, menu bar, global hotkey for quick capture, native notifications, launch at login.
- **Android: Expo (React Native).** Native scrolling, gestures and haptics, a home-screen widget that logs without opening the app, on-device speech recognition, push.
- **Shared packages:** design tokens (built to CSS variables and a TypeScript theme), `core` (streaks, goals, scheduling rules, theme generator, mascot state machine and pack loader), `contracts` (Zod schemas), and a typed API client.
- **Same component names and props on both sides** (`Button`, `HabitRing`, `ProposalCard`), each app with a catalog screen, and lint rules that reject raw values in both.
- **Voice:** on-device recognition on Android; the native speech API on the Mac through Tauri, with Groq Whisper through the server as fallback.

```
apps/server     apps/desktop     apps/mobile
packages/tokens packages/core    packages/contracts   packages/api-client
packs/themes    packs/mascots
```

A proof of concept comes first: the Mac hotkey and menu bar and the Android widget each log water on the spike server.

## Design system

A strict system shared by code and UX, decided before the first screen. See `design-system.md` and `design/tokens/`.

- Tokens in the W3C format, built into CSS variables. Code can only use tokens: lint rules reject raw colors, sizes and spacing.
- Themes: preset packs (Forest is the default) in dark and light, plus any accent color the user picks; the palette is generated from it and contrast-checked.
- Mascots: packs with art for each state, a mascot per area (study, work, habits), and an in-app dino customizer. Community packs live in the repository and are validated automatically.
- A small component set, each with states (default, pressed, disabled, loading, empty, error) shown in a catalog page.
- UX rules that every screen follows: one-tap logging, cards over paragraphs, one primary action per screen, undo over confirm, motion that explains.
- The dino reacts to real events and celebrates finished work.

## Phases

Each phase ends with a check that decides whether to continue.

| Phase | Goal | Done when |
| --- | --- | --- |
| 0. Prove the ground (this week) | VM with Hermes signed in to Pro; spike server talking to it; Classroom sign-in on the VM; one-day dot test; client proof of concept (Tauri on the Mac, Expo and a widget on Android). | Hermes answers through its API on the VM; a Classroom check lists your classes; we know whether a dot can call a write tool; the hotkey and the widget both log water on the server. |
| 1. Foundation | Monorepo, tokens, theme engine, core components, catalog page, lint rules, data model, single-user login, backups. | The catalog renders on the Mac and Android in every theme; a raw color in code fails the check. |
| 2. Daily loop | Today screen (wide on the Mac, single column on the phone), habits with streaks and charts, tasks, morning briefing, evening wrap-up, menu bar and hotkey capture, Android widget, notifications. | You open Done every day for 14 days. |
| 3. Planning | Google Calendar (personal writable, others read-only), chat with cards, find free time, auto-reschedule proposals, voice input. | "Study for Thursday" ends with real events on your calendar. |
| 4. College | Classroom pipeline, study guides, flashcards with spaced repetition, study schedule, exam countdown. | A real exam gets a guide you rate good, on time. |
| 5. Work | GitHub, Jira, GitLab inbox; prep summaries; PR pre-reviews; code drafts in local branches; draft replies. | Your review queue and cards appear in the morning briefing with a summary each. |
| 6. The rest | Gym log, routines, notes, weekly review, Gmail, Drive, mascot packs, dino customizer, per-area mascots, theme presets. | Picked by what you miss most after phase 5. |

## Costs

| Item | Monthly |
| --- | --- |
| ChatGPT Pro (building with Codex, running Hermes, a dot) | $100 |
| Oracle VM | $0 |
| Speech fallback (Groq free tier) | $0 |
| Backups (Oracle Object Storage free tier) | $0 |

After the build, Pro can drop back to Plus if usage allows.

## Risks

| Risk | Plan |
| --- | --- |
| Google ends the Classroom session often | Re-login from the phone takes a minute; if it happens daily, we look at a home IP route. |
| Classroom changes its pages | A layout check warns before the scraper breaks; selectors live in one file. |
| Hermes update breaks something | Pinned version; upgrades only after the test set passes. |
| The ChatGPT plan runs out | Per-app cap for Hermes; core features need no AI. |
| Dots cannot write to Done | Done works without them; the dot adapter stays off. |
| Scope grows faster than use | Phase 2's 14-day check comes before anything else. |
| Free ARM capacity or idle reclaim | Pay As You Go upgrade with a budget alert; nightly backups off the VM. |
