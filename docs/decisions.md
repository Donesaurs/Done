# Decisions

Settled choices for Done. Each one can be revisited; when it changes, update this file.

## Shape

Done is a personal assistant that runs 24/7 on a single always-on VM and is used from a Mac desktop app and an Android app over a private network (Tailscale HTTPS). The Mac gets the best experience; it is where most of the day happens. The public repository holds code only. Logins, tokens, browser profiles, agent configuration and personal data live on the VM, outside the repository.

## Hosting

- One ARM64 Linux VM (currently an Oracle Cloud Always Free Ampere instance, 2 cores and 12 GB RAM).
- No dependency on a home computer. Everything Done needs runs on the VM.
- If the free tier stops being reliable, the fallback is a small paid ARM VM with the same architecture.
- Reachable only inside the tailnet. No public ports.
- Exposes a health endpoint for external monitors.

## Stack

Provisional; chosen so work can start and replaceable later.

| Layer | Choice |
| --- | --- |
| Runtime and workspace | Bun, Bun workspaces |
| Server | Elysia |
| Database | SQLite (one user, nightly backups) |
| Contracts | Zod schemas shared by server and client |
| Clients | Mac: React (Vite) in Tauri 2. Android: Expo (React Native) with a home-screen widget. Shared tokens, core logic, contracts and API client |
| Design system | W3C design tokens, theme presets plus custom accent, mascot packs |
| AI engine | An AI gateway with task specs: direct Anthropic or OpenAI API calls for pipeline steps and chat, Hermes Agent for open-ended agent runs, Codex CLI for code drafts; dots as an experiment. See `architecture.md` and `ai-system.md` |
| Browser automation | Playwright with a persistent Chromium profile |

## Core and plugins

A small core owns tasks, the event feed, notifications, the job queue, the agent gateway and settings. Everything that talks to the outside world is a plugin with the same contract: it can poll for new items, turn them into feed events, and expose actions. Plugins are enabled per install and can be added later without touching the core.

Planned plugins:

- **Classroom**: browser automation using the user's own session.
- **GitHub**: issues, pull requests, mentions, review requests, Projects boards.
- **GitLab** and **Jira**: issues, merge requests, cards, mentions.
- **Calendars**: several accounts; one writable calendar, the others read-only.

Integration specifics (repositories, boards, project keys, calendar links) are configuration, not code.

## Agents

- An AI gateway with swappable engines, chosen per task spec: the LLM API for pipeline steps and chat (structured output, exact cost per call), Hermes for open-ended agent work, Codex CLI (`codex exec`, subscription login) for code drafts.
- Agents run in the background from a job queue and can be started from the phone.
- A task can have several agent runs, each with its own output (documents, summaries, plans).
- Agents start only when there is work to do, never on every poll, to respect subscription limits.
- Output language matches the source material.

## Autonomy

- Agents may read everything and may create Done tasks and calendar events on the writable calendar on their own.
- Anything that posts to the outside world (comments, submissions, invites, messages) waits for explicit approval in the app.

## Classroom

- No Classroom API and no Gmail API: the school account is expected to block third-party apps.
- A single headless Chromium with a persistent profile reads the To-do page and each class stream on a modest schedule during the day, plus on demand.
- New items are diffed against what was already seen; attachments are downloaded and summarised by an agent; due dates go to the writable calendar.
- The password is never stored. When the session expires, Done sends a push notification and the user signs in again through a remote view of the VM browser.
- On any sign of a login wall or challenge, the reader stops instead of retrying.
- Scheduled runs are enabled only after the manual trigger has been proven.

## Notifications

- Native notifications for new school items, mentions, deadlines, finished agent runs and re-login requests: the Mac app shows them from a Server-Sent Events stream; Android gets Expo push (FCM) with payloads that carry no content.
- Debounced: repeated failures are reported once, and recovery is reported once.

## Build order

1. Server skeleton on the VM with health endpoint; client proof of concept on the Mac and Android.
2. Classroom reader behind a manual trigger.
3. Tasks with notes, attachments and agent runs.
4. Calendars.
5. GitHub, GitLab and Jira plugins.
6. Scheduled runs, once each piece works on demand.

## Ground rules

- No inline code comments.
- Smooth transitions and animations in the UI; hold-to-confirm for destructive actions.
- Personal data never goes into the repository or into requests to outside services.
- Testing never runs destructive flows against real data.
