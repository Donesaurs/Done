# Infrastructure

Where Done runs, how the machine is set up, and what to do if it is lost.

## Hosting options (prices seen 2026-11-24)

| Option | Specs | Monthly | Region | Notes |
| --- | --- | --- | --- | --- |
| **Oracle Cloud Always Free** (current) | 2 ARM OCPUs, 12 GB, 200 GB block storage | $0 | Home region | Cut from 4/24 to 2/12 in June 2026. Idle reclaim rule below. New instances often fail with "out of host capacity" in São Paulo. |
| Contabo Cloud VPS 4 | 4 x86 cores, 8 GB, 100 GB | about €4.40 to €5.50 | US or EU | Cheapest for the size. Oversold; best price needs a 24-month term. |
| Netcup VPS 1000 ARM | 4 ARM cores, 8 GB, 128 GB | about €14.50 | Germany | Same architecture as Oracle, predictable. |
| Hostinger KVM 2 | 2 x86 cores, 8 GB, 100 GB | R$43 intro, R$78 renewal | Brazil | The option for a Brazilian IP. |
| Hetzner CAX21 / CX33 | 4 cores, 8 GB, 80 GB | €9 to €11 | EU | Showed "currently unavailable" on the order page. |
| AWS Lightsail | 2 cores, 4 to 8 GB | $24 to $44 | São Paulo | Reliable, expensive. |
| DigitalOcean, Linode, Vultr | 2 cores, 4 GB | $20 to $30 | US, São Paulo for some | Reliable, expensive. |

Latency does not matter much for Done: it makes API calls and scrapes pages, nothing real-time. US East adds about 120 ms from Brazil.

### Oracle Always Free limits (checked 2026-11-24 on Oracle's page)

| Resource | Limit | What it means for Done |
| --- | --- | --- |
| Ampere A1 compute | 1,500 OCPU hours and 9,000 GB hours a month, which is 2 OCPUs and 12 GB running all month | Matches the VM; nothing else can run on A1 for free. |
| Block volume | 200 GB total, boot and data volumes together, plus 5 volume backups, home region | The boot volume takes 47 GB or more of it. |
| Object Storage | 20 GB total and 50,000 API requests a month on an Always Free-only tenancy; on a paid (Pay As You Go) tenancy it becomes 10 GB Standard, 10 GB Infrequent Access and 10 GB Archive | Backups must fit in 10 GB Standard if the account is upgraded. restic makes many small requests; keep packs large (`--pack-size 64`) and back up once a day so a month stays far below 50,000 requests. |
| Outbound data | 10 TB a month | Not a constraint. |
| Idle reclaim | An instance is idle if, over 7 days, CPU at the 95th percentile is under 20%, network is under 20%, and (A1 only) memory is under 20% | Done is idle most of the day, so CPU and network will be under 20%. Memory is the condition that keeps it alive: Done, Hermes and SQLite's page cache must stay above about 2.4 GB in use. Watch `memoryFreeMb` in `/health` and alert if used memory falls under 3 GB for a day. |

Corrections to the previous version of this page: the idle rule is CPU at the 95th percentile (not average), and memory only counts on A1 shapes; Object Storage is 20 GB only while the tenancy is Always Free, and the request cap (50,000 a month) was missing.

Open question: Oracle's page does not say whether idle reclaim applies after upgrading to Pay As You Go. Community reports say it does not; treat that as unverified.

**Decision:** stay on Oracle Always Free and treat the machine as replaceable: one setup script, nightly off-machine backups, and Contabo or Netcup as the fallback.

Sources: docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm, docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm, infoq.com/news/2026/07/oracle-cloud-free-tier-limits, contabo.com/en/vps, netcup.com/en/server/arm-server, hostinger.com/br/servidor-vps, hetzner.com/cloud/cost-optimized, aws.amazon.com/lightsail/pricing

## The machine

Ubuntu 24.04 ARM64.

| Layer | Setup |
| --- | --- |
| Network | Tailscale with SSH; no public inbound ports (firewall denies everything except Tailscale) |
| HTTPS | `tailscale serve --https=443` to the Done server on `127.0.0.1:4310` |
| Done server | systemd user service, Bun, SQLite in `~/.local/share/done` |
| Hermes | Pinned release, systemd user service, API server on `127.0.0.1:8642`, profiles `chat`, `research`, `code` |
| Browser | One Chromium started by Done on demand with a persistent profile; only one at a time |
| Codex CLI | Signed in with `codex login --device-auth`; worktrees in `~/work` |
| Memory | 4 GB swap file so a browser plus a build cannot exhaust RAM |
| Updates | unattended-upgrades for security patches; Done and Hermes upgraded by hand |

## Secrets

Kept in `~/.config/done/env` (mode 600), never in the repository:

- `DONE_TOKEN`: access token for the apps
- `ANTHROPIC_API_KEY` and/or `OPENAI_API_KEY`, with a spend limit set in each console slightly above Done's own monthly cap, so the vendor limit is the backstop and Done's budget guard is the normal stop
- `GITHUB_TOKEN` (read access to repos, notifications and projects), `JIRA_TOKEN`, `GITLAB_TOKEN`
- Google OAuth refresh token for the personal calendar
- Hermes keys stay in each profile's `.env`

## Backups

- Nightly: SQLite `.backup`, the browser profile, Hermes profiles and `~/.config/done`, encrypted with restic.
- Destination: Oracle Object Storage free tier (20 GB, or 10 GB Standard on a paid tenancy; 50,000 requests a month) plus a second copy to Google Drive with rclone.
- The SQLite backup uses `VACUUM INTO` or the `.backup` command so it is consistent while the server runs; never copy the live file.
- Monthly: restore test into a temporary folder.

## Monitoring

- `GET /health` on the Done server, watched by Elsewhere from the Mac.
- A free healthchecks.io check pinged by the scheduler every 15 minutes; it emails if the pings stop.
- Done notifies you on: Classroom sign-in needed, provider budget at 80%, backup failed, disk over 80%.

## Rebuild in under an hour

`scripts/provision.sh` (to be written in Phase 0) installs everything above idempotently. To move hosts: create the new machine, join Tailscale, run the script, restore the latest backup, sign in to Classroom and Codex again.

## Google sign-in from a datacenter

If Google keeps asking to sign in again on the VM, route only the browser through home: a tiny proxy on an always-on home device (an old phone or a Raspberry Pi) listening on its Tailscale address, set as Playwright's proxy. Classroom then sees a Brazilian home IP. Residential proxy services exist ($16 to $29 a month for static IPs) but are not worth it here.
