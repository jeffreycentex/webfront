# Webfront

[![CI](https://github.com/jeffreycentex/webfront/actions/workflows/ci.yml/badge.svg)](https://github.com/jeffreycentex/webfront/actions/workflows/ci.yml)

A single-user, local-first personal homepage that replaces your browser's new-tab page: bookmarks in compact category columns, post-its, a shopping list and to-dos, merged read-only calendar feeds, a Markdown wiki with `[[links]]` and backlinks, homelab service status tiles, expenses (Finance, behind a Face ID / Touch ID lock) and a mileage log with monthly CSV exports, 15 colour themes, and an optional 5-day weather forecast (Open-Meteo, set up in Settings, Weather). Every device keeps a full offline copy in IndexedDB and syncs to a small Node server when it can reach it. It is installable as a PWA on Windows, macOS and phones, and reached privately over Tailscale.

Stack: npm workspaces (`packages/shared`, `apps/server` with Hono and SQLite, `apps/web` with React and Vite). See `docs/PLAN.md` for the design and [CHANGELOG.md](CHANGELOG.md) for what changed when.

## Local development

Requires Node 22 or newer.

```
npm install
npm run dev        # server on :8787 and Vite dev server on :5173
npm test
npm run build
```

In development, data is kept in `./data` and the origin is `http://localhost:5173`. The first visit shows the create-account screen.

Before pushing, the same checks CI runs: `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`, and optionally `npm run e2e` (uses the installed Google Chrome).

### Continuous integration

`.github/workflows/ci.yml` runs on every pull request and every push to `main`: format check, typecheck, unit tests and build, then the Playwright end-to-end suite. A failed end-to-end run uploads the Playwright report as an artifact. `.github/dependabot.yml` opens grouped weekly update pull requests for npm packages and GitHub Actions, which CI then checks.

## Deploying to Proxmox (LXC + Tailscale)

Not using Tailscale? See [docs/WITHOUT-TAILSCALE.md](docs/WITHOUT-TAILSCALE.md) for what to skip, the settings to change, and reverse-proxy examples for a home network or the public internet.

The server runs natively under systemd in an unprivileged Debian 13 container; data lives in `/var/lib/webfront`; Tailscale provides HTTPS.

### 1. Create the container

In Proxmox, create a CT from the Debian 13 template with:

- Unprivileged: yes. Features: nesting enabled (needed by some systemd sandboxing).
- 1 vCPU, 512 MB RAM (plus 256 MB swap), 4 GB disk. The first `npm ci` and build is the peak; 1 GB RAM makes it faster if you have it.
- Network: DHCP or a static address with outbound internet access. No port forwarding is needed.

### 2. Pass the tun device to the container

On the **Proxmox host**, append to `/etc/pve/lxc/<id>.conf`:

```
lxc.cgroup2.devices.allow: c 10:200 rwm
lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file
```

Then `pct reboot <id>`. Details and checks: [deploy/README-tailscale.md](deploy/README-tailscale.md).

### 3. Install Webfront

Inside the container as root, copy the project in (`git clone`, or `scp` a tarball) and run the installer:

```
apt-get update && apt-get install -y git
git clone <your repo> /root/webfront && cd /root/webfront
./deploy/install.sh --origin https://webfront.<tailnet>.ts.net
```

If you do not know your tailnet name yet, run it without `--origin`; the service stays stopped until you set `PUBLIC_ORIGIN` in `/etc/webfront/webfront.env`. With a tarball use `--tarball webfront.tar.gz`. The installer is safe to re-run.

It installs Node 22 (checksum-verified from nodejs.org), creates the locked-down `webfront` user, builds the app into `/opt/webfront/releases/<timestamp>` (symlinked as `current`), writes `/etc/webfront/webfront.env` (mode 600), and enables the service and the nightly backup timer.

Environment written to `/etc/webfront/webfront.env`: `NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=8787`, `DATA_DIR=/var/lib/webfront`, `WEB_DIST_DIR`, `LOG_LEVEL=info`, `TRUST_PROXY=true`, `PUBLIC_ORIGIN`.

Optional: `PUSHOVER_APP_TOKEN` and `PUSHOVER_USER_KEY` (30 letters and digits each) for service outage alerts. Usually you enter these in Settings, Notifications instead, where they are stored in the server's database (and therefore in backups). Values in the env file take precedence, are never written to the database, and show as "set in the server's env file" in Settings; restart the service after changing them. See "Pushover notifications" in `docs/SECURITY.md` for what is sent to Pushover.

### 4. Tailscale

```
/opt/webfront/current/deploy/tailscale-setup.sh --hostname webfront
```

Approve the machine via the printed URL. In the Tailscale admin console (DNS page) enable **MagicDNS** and **HTTPS Certificates** first. `PUBLIC_ORIGIN` must equal the resulting `https://<hostname>.<tailnet>.ts.net`. The passkey ID is that hostname, so renaming the machine or tailnet later invalidates passkeys. Full notes: [deploy/README-tailscale.md](deploy/README-tailscale.md).

### 5. First run

Open `https://webfront.<tailnet>.ts.net` from any device on your tailnet. The first visit shows a one-time **create account** screen: choose a username and a strong password. Optionally add a passkey in settings afterwards.

### 6. Install the app on your devices

Install the Tailscale client and sign in to the same tailnet on each device first.

- **Windows (Chrome or Edge):** open the address, then the install icon in the address bar (or menu, Apps, Install this site as an app).
- **macOS:** Chrome or Edge as above; Safari 17+: File, Add to Dock.
- **Phone:** Android Chrome: menu, Install app. iPhone Safari: Share, Add to Home Screen. Keep the Tailscale app connected (or on "always on") for sync.

### 7. Use it as your home and new-tab page

- **Home page:** Chrome/Edge: Settings, Appearance (or On startup), set the home page to your Webfront address and show the Home button. Firefox: Settings, Home, Custom URLs.
- **New tab:** browsers cannot point the new-tab page at a URL natively. Chrome and Edge: use a small "new tab redirect" extension and set it to your address; Firefox: a "new tab override" add-on. Alternatively install the PWA and pin it, and use the in-app search bar.

### 8. Save pages with the bookmarklet

Settings has a **Save-this-page bookmarklet** to drag to your browser's bookmarks bar. Clicking it on any page opens a small Webfront window with the page's title and address. Choose where it goes:

- **Bookmarks:** pick a category and tags.
- **Wiki page:** for links to look into later. Pick a page (or create "To investigate") and add an optional note. The link is added as a checklist line, `- [ ] [Title](url) · 2026-12-07 — note`. If the page has a heading named `Links` (any level), it goes at the end of that section's list; otherwise at the bottom of the page. Tick the box when you have looked at it.

### 9. Finance, Mileage and MARS

- **Finance** (sidebar, `g f`): receipts typed in by hand: date, what, where, amount (US dollars; a negative amount is a refund), purpose, business expense, an optional free-text category and notes. Month and year views with totals (all and business only), a "Business only" filter, and **Export CSV** for the month or year shown (`expenses-2026-12.csv`; `expenses-business-…` when filtered). Columns: Date, What, Where, Amount (USD), Purpose, Business expense, Category, Notes.
- **The Finance lock** hides Finance until you unlock it with a passkey (Face ID, Touch ID, Windows Hello; add one in Settings, Account) or your password. It locks again after a few idle minutes (Settings, Finance lock), when the tab is hidden for a minute, and on sign-out; **Lock** locks it now. While locked, nothing from Finance shows in search, the command palette or Recently deleted. It is a screen lock, not encryption: the data syncs and is stored on each device like everything else.
- **Mileage** (sidebar, `g m`; not locked): save routes you drive often ("New Braunfels → Business Office", 32 mi) and pick one from the **Saved route** list when logging a trip, on the Mileage page or in the Mileage panel on the home page (route, optional purpose, round trip, **Log for today**; it remembers the last route on each device). Round trips double the miles. With more than eight routes, the Saved routes list gets a filter box. Optional reimbursement rates per year (Settings, Mileage; type in the rate you use) add Rate and Amount columns. **Export CSV** for the month or year (`mileage-2026-12.csv`): Date, From, To, Purpose, Miles, Round trip, and Rate (USD/mi), Amount (USD) when a rate is set.
- **MARS net log** (optional, off by default; turn it on in Settings, MARS net log; then sidebar, `g n`): log MARS net check-ins in UTC. Pick a net (the scheduled ones are buttons: 6TX1, 6TX2, 6IX1; during an exercise the Exercise switch turns 6TX1/6TX2 into 6EX1/6EX2; type any name for an unscheduled net), optionally a frequency, NCS and ANCS, then **Start**. **Pause** and **Resume** stop the clock; **End** logs it. Messages (with −/+ buttons) and a comment can be filled in during the net; everything is saved as you go, so a running net survives a reload and can be ended on another device. Time on the net = end − start − paused, **always rounded up to the next 0.1 hour** (6:00 = 0.1, 6:01 = 0.2). Entries can be added or fixed by hand (UTC date, start and end; an end before the start means the next day). The page shows the UTC month's nets, hours and messages; **Export CSV** (`mars-2026-12.csv`): Date (UTC), Net, Start (UTC), End (UTC), Paused (min), Hours, Messages, NCS, ANCS, Exercise, Freq, Comment, and a Total row. The net presets are editable in Settings (`6TX1=6EX1, 6TX2=6EX2, 6IX1`).
- CSV files open in Excel, Numbers and Google Sheets (UTF-8 with BOM, two-decimal amounts). Text that looks like a formula is prefixed with `'` so it cannot run.

### 10. Themes

Settings, Appearance: Light, Paper, Solarized Light, Gruvbox Light, Rosé Pine Dawn, Everforest Light and Catppuccin Latte; Dark, Catppuccin Frappé, Macchiato and Mocha, Adventure Time, Gruvbox Dark, Everforest Dark and Graphite. "Match system" uses your chosen light and dark theme. Every theme is tested for text contrast (WCAG AA), and the newer ones also for telling the status colours apart with red-green or blue-yellow colour blindness.

### 11. Weather (optional)

Settings, Weather: turn it on, search for your city or postal code, and pick the units. The forecast appears at the top of **Today** on the home page. The server fetches it from [Open-Meteo](https://open-meteo.com) (free for non-commercial use, no key), so the container needs outbound HTTPS to `api.open-meteo.com` and `geocoding-api.open-meteo.com`.

**Severe weather alerts (US only):** in the same panel, pick "Severe and extreme" or "Moderate, severe and extreme". The server checks the [National Weather Service](https://www.weather.gov/documentation/services-web-api) for your location every 5 minutes, shows active alerts at the top of Today, and sends each new alert once to your phone through Pushover (set up in step 12; alerts still show in Today without it). Needs outbound HTTPS to `api.weather.gov`.

### 12. Phone alerts for service outages (optional)

Webfront can notify your phone through [Pushover](https://pushover.net) when a service bookmark goes down and when it recovers. In Pushover, create an application (any name, e.g. "Webfront") to get an API token, and copy your user key from the Pushover dashboard. Enter both in Settings, Notifications, turn alerts on, save, and press **Send test**. A service counts as down after two failed checks in a row; alerts fire once per change, several services failing together produce one message, and nothing is sent for services that were already down when they were first checked. The container needs outbound HTTPS to `api.pushover.net`.

## Backup, restore, update

- **Nightly backup** (03:15, timer `webfront-backup.timer`): a consistent SQLite online backup plus attachments, as `webfront-<timestamp>.tar.gz` in `/var/lib/webfront/backups`, kept 14 days. Run one now with `webfront-backup`. Check the schedule with `systemctl list-timers webfront-backup.timer`.
- **Custom destination or retention:** set `BACKUP_DIR=/mnt/backups` and `BACKUP_RETENTION_DAYS=30` in `/etc/webfront/webfront.env`. If the destination is outside `/var/lib/webfront`, mount it into the container and run `systemctl edit webfront-backup.service` adding `[Service]` / `ReadWritePaths=/mnt/backups`. It must be writable by the `webfront` user. For real safety also copy backups off the container (a Proxmox bind mount or `proxmox-backup` of the CT).
- **Restore:** `webfront-restore /var/lib/webfront/backups/webfront-YYYYmmdd-HHMMSS.tar.gz`. It validates the archive, asks you to type `restore`, stops the service, moves current data to `/var/lib/webfront/pre-restore-<timestamp>`, restores, writes a new _sync epoch_ (restore marker) into the restored database, restarts and checks health.
  - **The restored data wins everywhere.** Every browser keeps a full local copy. The next time each device syncs it sees the new epoch, discards its local copy and downloads the restored data, so anything deleted or changed after the backup comes back as it was in the backup, on the server and on every device. The server refuses pushes from devices (or old open tabs) that have not caught up, so nothing a device remembers can overwrite the restore.
  - **Unsynced changes are set aside, not lost silently.** Changes a device had not synced when it noticed the restore (e.g. made offline) are not uploaded. The device shows a notice ("This device was updated to match a restored backup. N unsynced changes from this device were set aside.") with a link to download them as JSON. Re-applying them is manual. Open editors (a wiki page being typed in, a form) are reset and do not save their old text.
  - **Only `webfront-restore` makes a restore authoritative.** If you put a database file in place by hand (copying an old `webfront.db`, a Proxmox file-level restore of `/var/lib/webfront`), it keeps the epoch it had, devices may push their newer state back onto it, and the restore is partly undone. Afterwards run `webfront-restore --new-epoch` (stops the service, writes a new epoch, starts it). The manual equivalent, with the service stopped: `sqlite3 /var/lib/webfront/webfront.db "INSERT INTO meta (key, value) VALUES ('sync_epoch', lower(hex(randomblob(16)))) ON CONFLICT(key) DO UPDATE SET value = excluded.value; PRAGMA wal_checkpoint(TRUNCATE);"`, then `chown webfront:webfront /var/lib/webfront/webfront.db*` and start the service. Restoring the whole container from a Proxmox snapshot or backup restores the database file the same way: run `webfront-restore --new-epoch` after it.
- **Update:** `webfront-update` (pulls the checkout used at install, `git pull --ff-only`), or `webfront-update --tarball new.tar.gz`. It takes a backup, builds a new release alongside the old one, switches, restarts and checks `/api/health`. If the check fails it switches back to the previous release; that rollback only swaps the code and never touches the database or the devices. Database migrations only move forward; if a failed update had already migrated the database, run `webfront-restore` with the backup it printed (which, like every `webfront-restore`, makes every device discard its unsynced changes). The last two releases are kept.
- **Node.js updates:** `webfront-update` (and a re-run of `install.sh`) also installs the latest Node 22.x when it is newer than the one in use, checksum-verified from nodejs.org, before building. Node security releases are frequent, so this keeps the runtime patched with the normal update. Skip it with `webfront-update --no-node`. The previous Node stays in `/usr/local/lib/nodejs/node-v<version>`; to go back, point `/usr/local/lib/nodejs/current` at it and `systemctl restart webfront`. Note that the first `webfront-update` after this change still runs the old update script; Node is refreshed from the update after that (or run `install.sh` once).

## Troubleshooting

- **Logs:** `journalctl -u webfront -f`; backups: `journalctl -u webfront-backup`. Quick check: `curl http://127.0.0.1:8787/api/health`.
- **Service will not start, config error:** the server prints the invalid variable (usually `PUBLIC_ORIGIN` still `CHANGE-ME`, or not `https://`). Edit `/etc/webfront/webfront.env`, `systemctl restart webfront`.
- **`status=226/NAMESPACE`:** enable the container's Nesting feature in Proxmox, or remove the failing sandbox directive from `/etc/systemd/system/webfront.service` (then `systemctl daemon-reload`).
- **Service worker / install button missing:** these only work over HTTPS (or localhost). Use the `ts.net` address, not the container IP or plain `http://`. Confirm `tailscale serve status` shows the proxy.
- **Passkey errors:** `PUBLIC_ORIGIN` must match the hostname in the browser's address bar exactly.
- **`tailscaled` fails / "/dev/net/tun" missing:** the host-side `lxc.*` lines above are absent or the container was not rebooted.
- **Clock skew:** login sessions, passkeys, HTTPS certificates and calendar sync all need a correct clock. Containers share the host clock, so fix NTP on the Proxmox host (`timedatectl`, `chronyc tracking`). Also check phones are on automatic time.
- **`npm ci` fails building `better-sqlite3`:** the installer retries after adding `build-essential` and `python3`; check network access to npm and GitHub.
