# Research (November 2026)

What we checked before committing to a plan, and what changed because of it.

## Conclusions

1. **The plan holds.** Our own app as the only interface, Hermes Agent as the AI layer behind it, a free ARM VM, and a ChatGPT plan for the model.
2. **Most of Done is plain code.** People who kept personal agents running for months keep scheduling, state and data in code and call the model only to draft, summarise and judge. The ones who let the agent run everything gave up on upkeep.
3. **Dots are an experiment, not a dependency.** OpenAI's help center says personal Pro gets custom MCP servers with read/fetch only; the developer guide says write tools work. A dot woken by an MCP event currently does not see the event data (open bug). Test it in one day once Pro is active.
4. **Hermes is the right backend, kept at arm's length.** Its API server covers chat, background runs and scheduled jobs. It moves fast and breaks on updates, so Done pins a version, owns its own data, and talks to it only over HTTP.
5. **The client needs a native shell, not a plain PWA.** Android PWAs cannot have home-screen widgets, and one-tap logging needs one. With the Mac as the main device, the plan is two apps sharing a core: React in Tauri on the Mac, Expo on Android. A single WebView UI (Capacitor) was considered and dropped because the phone would not feel native.
6. **Classroom is solved with a script, not an agent.** An open-source scraper (Glassroom) already uses the approach we need: a persistent signed-in browser profile, known page URLs, export links for attachments, and a redirect to the sign-in page as the "session expired" signal.

## OpenAI plans and Dots

- Pro has three tiers: $100, $200 and $500 a month. Dots are included in all three. Pro plans have no five-hour Codex limit.
- Brazil is a supported ChatGPT country and is not excluded from Dots, but it is not named either.
- Custom MCP on personal Pro: read/fetch only per the help center, read and write per the developer guide. Unresolved until tested.
- MCP Events: draft spec, webhook delivery only, public HTTPS callback, signed payloads up to 256 KiB.
- No API or SDK to message a dot. Channels are the ChatGPT app, voice, Slack and (US only) texting.
- Sign in with ChatGPT: a personal plan may power open-source apps the user runs; one user's plan may not serve other users. Weekly per-app caps can be set.

Sources: learn.chatgpt.com/docs/pricing, help.openai.com/en/articles/9793128, learn.chatgpt.com/docs/dots, help.openai.com/en/articles/20001530, help.openai.com/en/articles/12584461, developers.openai.com/api/docs/guides/developer-mode, developers.openai.com/plugins/build/mcp-events, github.com/openai/codex/issues/50714, help.openai.com/en/articles/20001542, openai.com/policies/sign-in-with-chatgpt-terms

## Assistant platforms

| Option | Verdict |
| --- | --- |
| Hermes Agent (NousResearch) | Chosen as the AI layer. API server, cron with pre-run scripts, browser, skills, MCP, ChatGPT sign-in. Pin the version. |
| CopilotKit OpenDots | Reference only. Needs a pay-per-token key and CopilotKit's hosted conversation service. |
| OpenClaw | Avoid. Remote-code-execution bugs and malicious skills in its store. |
| n8n, Open WebUI, Khoj, Leon | Not a fit as the brain; n8n is good plumbing, Open WebUI is only a chat front end. |
| Hermes front ends (hermes-webui, conduit, hermes-workspace) | Borrow screens for jobs, memory and skills; do not depend on them. |
| hermes-life-os | Closest existing project to Done. Read before building habits and day planning. |
| PageLM | Open NotebookLM clone; reference for flashcards and quizzes. |
| Glassroom | Open-source Classroom scraper; reference for the Classroom pipeline. |

Sources: github.com/NousResearch/hermes-agent, hermes-agent.nousresearch.com/docs/user-guide/features/api-server, github.com/CopilotKit/OpenDots, github.com/nesquena/hermes-webui, github.com/cogwheel0/conduit, github.com/Lethe044/hermes-life-os, github.com/CaviraOSS/PageLM, github.com/sageframe-no-kaji/glassroom

## Known Hermes problems to plan around

- Cron runs that end in an unknown state; a job logged as delivered that never arrived.
- Dashboard memory leak; half-installed state after failed updates.
- ChatGPT provider: long tasks stall; side calls lose credentials after a cooldown.
- An auto-approval deleted a user's file.

Mitigations: pin a version, run Done's own scheduler for anything that must happen on time, keep Hermes approvals strict, check results in Done rather than trusting "delivered".

Sources: github.com/NousResearch/hermes-agent/issues/102511, /77763, /46082, /125437, /131743, /126768, /141346

## Lessons from long-running personal agents

- Keep reminders and schedules as cron plus a state file; call the model at one narrow point.
- Ask for approval only on writes and new outbound hosts; approving everything trains you to click yes.
- Process each email or document in a fresh context to limit prompt injection.
- Errors compound across steps; three 80% steps succeed about half the time.

Sources: news.ycombinator.com/item?id=49896604, dev.to/devbrewery/case-study-a-household-of-agents-32jf, tomtunguz.com/hybrid-state-machine-agents, joca.dev/en/blog/why-i-shut-down-openclaw

## Client and design system

- Android PWAs have no home-screen widgets. Expo SDK 56+ has `expo-widgets` (Android opt-in); `react-native-android-widget` can log from a widget tap without opening the app.
- Mac: the Expo web build, later wrapped in a small Tauri 2 shell for the menu bar and a global hotkey.
- Tokens: W3C DTCG format (stable since October 2025) built with Style Dictionary into a TypeScript theme and CSS variables.
- Styling: Unistyles 3 (works on Android and web, theme as plain TypeScript).
- Charts: Victory Native XL. Motion: Reanimated 4. Mascot: Rive state machines.
- Speech: on-device Android recognition (pt-BR where installed), Web Speech in desktop Chrome, Groq Whisper free tier as fallback.

Sources: docs.expo.dev/versions/latest/sdk/widgets, saleksovski.github.io/react-native-android-widget, v2.tauri.app/plugin, w3.org/community/design-tokens, expo.dev/blog/unistyles-3-0-beyond-react-native-stylesheet, github.com/FormidableLabs/victory-native-xl, rive.app/docs/runtimes/react-native, github.com/jamsch/expo-speech-recognition, console.groq.com/docs/speech-to-text
