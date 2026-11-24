# VM setup (spike)

Goal: run the spike on the VM for about a week and find out whether the VM is a reliable home for Done.

Assumes Ubuntu 22.04 or 24.04 on ARM64 and the default `ubuntu` user. Steps marked **sudo** are for you to run.

## 1. Account

- Optional but recommended on Oracle: upgrade the account to Pay As You Go and add a small budget alert. Always Free resources stay free, and idle Always Free instances are no longer reclaimed.

## 2. Base packages and Tailscale (sudo)

```sh
sudo apt update && sudo apt install -y git unzip curl
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --ssh
```

## 3. Runtimes

```sh
curl -fsSL https://bun.sh/install | bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
exec $SHELL -l
nvm install --lts
npm install -g @openai/codex
bun --version
```

Bun must be 1.4 or newer; older versions cannot drive Chromium over CDP.

## 4. Code and browser

```sh
git clone https://github.com/Donesaurs/Done.git ~/done
cd ~/done
bun install
cd apps/server
sudo env PATH="$PATH" bunx playwright install-deps chromium
bunx playwright install chromium
```

## 5. Agent logins

```sh
codex login --device-auth
```

Optional second engine: install Claude Code and run `claude` once to sign in.

## 6. Service

```sh
mkdir -p ~/.config/done ~/.config/systemd/user
echo "PATH=$PATH" > ~/.config/done/env
echo "DONE_TOKEN=$(openssl rand -hex 24)" >> ~/.config/done/env
grep DONE_TOKEN ~/.config/done/env
cp ~/done/apps/server/deploy/done.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now done
sudo loginctl enable-linger "$USER"
curl -s localhost:4310/health
```

Data lives in `~/.local/share/done` (database, browser profile, screenshots, push keys). It is never inside the repository.

## 7. Expose on the tailnet (sudo)

```sh
sudo tailscale serve --bg --https=443 http://127.0.0.1:4310
tailscale serve status
```

Open the printed `https://…ts.net` address on the phone, add it to the home screen, then tap **Enable on this device** and **Send test**.

## 8. Classroom sign-in

1. On the Mac: `ssh -N -L 9222:127.0.0.1:9222 <vm>` and leave it running.
2. In Done, tap **Open sign-in**. A browser on the VM opens the Google sign-in page for 15 minutes.
3. On the Mac, open `chrome://inspect`, choose **Configure…**, add `localhost:9222`, then **inspect** the `accounts.google.com` page.
4. Sign in inside the DevTools screencast, including 2FA.
5. Back in Done, tap **Check now**. It should list your classes and To-do items.

## What to watch during the week

- `/health`: memory and load while a Classroom check and an agent run happen together.
- Whether the Classroom session survives several days of checks, or Google asks to sign in again.
- Whether push notifications arrive on the phone with the app closed.
- Whether a Codex run finishes from the phone with the laptop off.
- Whether the instance stays up (no reclaim, no restarts).

Useful commands:

```sh
systemctl --user status done
journalctl --user -u done -f
```
