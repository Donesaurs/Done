# Ask panel proof of concept (Mac)

Goal: find out whether Codex on the VM, signed in with the ChatGPT plan, is fast and cheap enough to be Done's assistant. You use it for a week; the numbers decide the next step.

Design: the Figma file "Done. Ask — Mac POC" (screens 01 to 10).

## What it does

| Shortcut | What happens |
| --- | --- |
| ⌥Space | Opens the panel in the middle of the screen. Type and press ↵. Esc closes it. |
| ⌥⇧Space | Copies the text you have selected in any app, then opens the panel with it attached. |

The panel picks the mode from what you type, or you click a tab:

| You type | Mode | You get |
| --- | --- | --- |
| a question | Ask | A streamed answer. Typing again asks a follow-up in the same conversation. |
| `tr: …`, or select text and type `translate` | Translate | Neutral and casual versions. ⌘1 and ⌘2 copy them. |
| an English word, or `define: …` | Word | Meaning in Portuguese, pronunciation, examples, similar words. ⌘S saves it. |
| `como digo … em inglês?` | Say it | English options grouped by meaning, with tone and examples. ⌘S saves it. |
| select text, then `fix` | Fix | A natural rewrite and what changed. ⌘↵ pastes it back where you were typing. |

- ⌘K or `/h` searches your history; ↑↓ and ↵ open an old answer.
- Voice: press the dictation key (🎤 or Fn twice) while the panel is open.
- Every answer shows the test numbers in the footer: time to the first word, total time, tokens.
- The menu bar menu shows today's count, the average time and how much of the weekly ChatGPT limit is used.

## How it is wired

```
Mac panel (Tauri) ── Tailscale ──► Done server on the VM ──► codex app-server (ChatGPT sign-in)
                                    └─ SQLite: history, saved words, timings
```

- The server keeps one Codex process running and starts a short-lived conversation per question, with Done's own short instructions instead of Codex's coding instructions.
- Translate, Word, Say it and Fix ask Codex for a fixed JSON shape; the panel draws the cards while the JSON arrives.
- The VM serves it at `http://your-vm:4310` (your VM's Tailscale name), reachable only on the tailnet, protected by a token.

## Run it on the Mac

Needs Rust (`curl https://sh.rustup.rs -sSf | sh`), the Xcode command line tools (`xcode-select --install`) and Bun.

1. Get the code and install:

   ```sh
   bun install
   cd apps/desktop
   bun run dev
   ```

2. Done has no Dock icon; look for the dino in the menu bar. Choose **Open Done**, press `,` for Settings, and enter:
   - Server address: `http://your-vm:4310`
   - Access token: the `DONE_TOKEN` value from `/home/done/.config/done/env` on the VM (`ssh ubuntu@your-vm sudo cat /home/done/.config/done/env`)
3. Press ⌥Space.
4. The first ⌥⇧Space or Replace asks for permission to control your computer: allow Done (or the Terminal running `bun run dev`) in System Settings → Privacy & Security → Accessibility, and allow it to control System Events when asked.

A release build: `bun run build` creates `src-tauri/target/release/bundle/macos/Done.app`.

## Update the server on the VM

From a checkout on a machine on the tailnet:

```sh
rsync -az --rsync-path="sudo -n rsync" --chown=done:done \
  --exclude node_modules --exclude .git --exclude .context --exclude apps/mobile \
  --exclude apps/desktop/src-tauri/target --exclude dist --exclude design --exclude .claude \
  ./ ubuntu@your-vm:/home/done/done/
ssh ubuntu@your-vm 'sudo -n -u done -H bash -lc "cd ~/done && ~/.bun/bin/bun install --filter @done/server && XDG_RUNTIME_DIR=/run/user/\$(id -u) systemctl --user restart done.service"'
```

## What to watch during the week

| Question | Where to look |
| --- | --- |
| Is it fast enough to use without thinking? | The footer times. Target: first word under 2 s, answers under 5 s. |
| Is the plan enough? | Menu bar: weekly limit %. A normal day should use a small share. |
| Does the sign-in hold? | The hourly canary on the VM (`~/.local/state/done/codex-canary.jsonl`). |
| Which modes do you actually use? | History (⌘K). |

## Measured so far (28 Nov 2026, ChatGPT Plus)

| Mode | First word | Total | Tokens |
| --- | --- | --- | --- |
| Ask | 1.4 to 2.6 s | 2.5 to 3.6 s | about 11 to 15k |
| Translate | 1.9 s | 3.9 s | about 15k |
| Word | 1.5 s | 5.5 s | about 15k |
| Say it | 1.7 to 1.9 s | 8.6 to 8.8 s | about 15k |
| Fix | 1.4 s | 3.9 s | about 15k |

Five questions moved the 5-hour window from 12% to 14% on Plus. Most of the 15k tokens are Codex's built-in tool definitions, which Done does not use; trimming them is the next optimization.

## Not verified yet

- The panel, hotkeys, selection capture and Replace on macOS (built and type-checked on Linux; the UI was tested in a browser against the real server).
- Transparency and window sizing of the panel on macOS.
