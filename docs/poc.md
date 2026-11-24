# Client proof of concept

Goal: prove the two-app setup before Phase 1. Each app logs water on the Done server, and the entries show up on the other.

| Check | How |
| --- | --- |
| Mac hotkey logs water from any app | Press ⌘⇧D with Done in the background |
| Mac menu bar logs water | Menu bar icon → Log 250 ml water |
| Closing the window keeps Done in the menu bar | Close the window, then menu bar → Open Done |
| Android widget logs water without opening the app | Add the "Done. water" widget, tap +250 ml |
| Both apps see the same day | Log on one, pull to refresh on the other |
| Themes come from the shared core | Mac: Settings (⌘, or the , key) → Theme |

## 1. Server

Any machine on the tailnet works for the test; the VM is the real home.

```sh
bun install
cd apps/server
DONE_TOKEN=pick-a-long-random-string bun src/server.ts
```

Without `DONE_TOKEN` the API is open to anyone who can reach it; set it everywhere except quick local tests.

## 2. Mac app

Needs Rust (`curl https://sh.rustup.rs -sSf | sh`) and Xcode command line tools (`xcode-select --install`).

```sh
bun install
cd apps/desktop
bun run dev
```

The first run asks for notification permission. Open Settings with the `,` key and enter the server address (the Tailscale `https://…ts.net` address, or `http://127.0.0.1:4310` when the server runs on the Mac) and the token.

A release build: `bun run build` creates `src-tauri/target/release/bundle/macos/Done.app`.

## 3. Android app

The app and widget read the server address and token at build time:

```sh
cd apps/mobile
cat > .env.local <<'ENV'
EXPO_PUBLIC_DONE_API=https://your-machine.your-tailnet.ts.net
EXPO_PUBLIC_DONE_TOKEN=the-same-token
ENV
```

Two ways to get it on the phone:

- **Cloud build, nothing to install:** `bunx eas-cli build:configure` once, then `bunx eas-cli build --profile development --platform android` (needs a free Expo account), then install the APK from the link on the phone and run `bunx expo start --dev-client`.
- **Local build:** with Android Studio and the phone connected by USB, `bunx expo run:android`.

Then long-press the home screen → Widgets → Done. → Done. water.

The phone needs Tailscale running to reach the server.

## What was verified on the PC

- Shared core tests: theme contrast for every preset and every hue in both modes, habit totals, mascot fallbacks.
- Server: token required, invalid input rejected, CORS allows the Tauri origin.
- Desktop UI in a browser against the real server: logging by button and keyboard, totals, undo, themes.
- The Tauri Rust shell compiles (on Linux; the Mac build needs the Mac).
- The Expo app typechecks, bundles for Android, and passes all `expo-doctor` checks.

Not verified: the Mac app on macOS, the widget on a real phone, notifications.
