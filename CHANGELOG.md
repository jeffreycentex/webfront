# Changelog

Notable changes to Webfront. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Webfront is not versioned yet, so entries are grouped by date.

## 2026-12-27

### Added

- **Shopping: import a list from CSV.** Import on the Shopping page (also in each list's menu and the command palette) takes pasted text or a `.csv` file with the columns item, quantity, category and note. The header is optional, Markdown code fences and tab-separated text from a spreadsheet work too. A preview groups the items by section with a checkbox each and says what will happen to items already on the list (quantities added up, items in the trolley put back). Categories match sections ignoring case and "and"/"&"; unknown ones can be added as sections. Undo in the toast takes the import back.
- **`skills/meal-prep`:** a Claude skill that plans weekend batch cooking for a rotating freezer of single portions and writes the shopping list in the import's CSV format.

## 2026-12-26

### Added

- **Today page: daily habits and journal (optional, off by default).** Switch it on in Settings, Today. Habits are checkboxes, numbers (with − and +), scales (mood, energy) or timed events (with an optional value, such as Bristol type), on chosen days of the week, each with an optional note per day. Habits live on the server only. Any day can be filled in; `[` and `]` step through days. Trends show week, month or year: done rate, streaks, averages, target days, a year grid and event times, with a table view and CSV export.
- **Journal entries in the wiki**, one per day, filed under Journal / year / month. An entry is created only when you press Write today's entry (or Write an entry for this day), from a template (date, forecast, calendar events, an optional prompt). Journal entries save only when you press Save or ⌘S; unsaved text stays on the device and comes back when you reopen the entry, and Discard drops it (Settings, Today switches back to saving as you type). The current day keeps an hourly snapshot; once a day is over it keeps only its last revision. Two entries for one day (made offline on two devices) can be merged.
- **Page width (Settings, Appearance):** pages now use the full window width by default; Comfortable brings back the narrower pages. Remembered per device.
- **Settings, About shows which build is running:** the server's commit and build time, and this app's own, with a hint to reload when the app is older than the server. `npm run build` writes `build-info.json`; `webfront-update` passes the checkout's commit to it (`+changes` marks a build with uncommitted edits).

## 2026-12-12

### Security

- Offline lock verifier: PBKDF2 raised from 150k to 600k iterations; existing verifiers upgrade on the next unlock.
- SECURITY.md: documents the residual outbound-request risks for a stolen session (reachability probing, no DNS pinning).

- Bookmarklet: the capture window opens unnamed with `noopener`, so the page you capture from has no handle on it.
- Wiki: protocol-relative links (`//host`) are external (new tab, `noopener noreferrer`); the renderer uses its own DOMPurify instance and only accepts `blob:` URLs for images still uploading.
- Idle lock: when the server is reachable, the password is checked there first, so an old password stops working after a change on another device.
- Sync: timestamps with impossible dates are rejected per change instead of failing the whole push with a server error.
- Sign-in limits: a busy password hasher no longer counts as a wrong password.
- Startup warning when `TRUST_PROXY` is on and the server listens on a non-loopback address.
- Export: the description lists Finance, Mileage and MARS and says Finance data is in the file in clear text even while locked.

### Fixed

- MARS: Undo after End reads the stored entry first; net presets split on the first `=` only.
- Attachment cleanup removes the file before its row, so a failed delete is retried next time.
- Favicons: `truncated` is only set when bytes were actually cut.
- Sync: stopping while sync starts no longer keeps the leader lock; sign-out waits for the leader and drops pages downloaded for the old data; a tab that read data before another tab reset it cannot write it back; a push answer missing results backs off instead of looping.
- Attachments: unique temp files for concurrent uploads of the same image; uploading an image again protects it from the unused-image cleanup.
- Server: SSE writes to a disconnected client no longer cause unhandled rejections; favicon images over the size limit are dropped as soon as their length is known, and the fetch queue is capped.
- `backup.sh`: a first manual run as root leaves the backup folder owned by the service user.
- Wiki: a malformed `#` link no longer throws.
- Capture: the duplicate check matches `example.com` with `https://example.com/`; saving to the wiki waits for the page list.
- Bookmark import: the size limit counts UTF-8 bytes; links inside `<noscript>` are skipped even in very deep files.
- Finance lock: adding or removing a passkey in Settings updates "Require passkey" at once; if the passkey list cannot be loaded, the password is offered.
- Command palette selection resets when results change; the idle-lock setting follows changes made in other tabs; dashboard search opens internal pages in a new tab with `noopener`.

## 2026-12-10

### Added

- **MARS net log (optional, off by default).** Switch it on in Settings, MARS net log. Start, Pause/Resume and End a net check-in in UTC; time on the net (minus pauses) is rounded up to the next 0.1 hour. Net presets (6TX1, 6TX2, 6IX1, with exercise names 6EX1/6EX2 when Exercise is on) or any name for unscheduled nets; messages, NCS, ANCS, Exercise, frequency and comment. The running net is a synced record (survives reloads, can be ended on another device). Add or edit entries by hand, UTC-month totals of hours and messages, and CSV export with a Total row.
- Features can now be optional: a feature with an on/off setting is left out of the sidebar, search, command palette and home page while it is off; its settings stay visible.

### Changed

- **Touchscreens without a mouse (open iPhone Duo, iPads) get finger-sized controls** at any width (44px rows, 40px fields, larger switches, checkboxes and sidebar items), and the edit/delete buttons on bookmarks, tasks, post-its, shopping items and wiki pages are always visible instead of appearing on mouse hover.
- **Short landscape phones (closed iPhone Duo held sideways) show the tabs as a side rail** instead of a bottom bar, giving the content about a fifth more height.
- **Sidebar: new "Automatic" choice, the default** (Settings, Appearance): icons only below 1,100px wide, labels above. Expanded and Collapsed still work, and the Collapse button sets one of them.
- **Mileage: saved routes are picked from a dropdown** instead of a row of buttons, on the Mileage page and in the home-page panel, so 40–60+ routes stay usable (on iPhone and iPad it opens the system picker). The home-page panel logs the chosen route for today with an optional purpose and round trip, and remembers the last route per device. The Saved routes list gets a filter box once there are more than eight.

### Fixed

- Shopping: list counters like "1 of 1" no longer wrap onto two lines.
- **iOS Safari: long pages could not be scrolled, and the home-screen app shifted down after switching apps.** The previous scroll fix pinned the page body (`position: fixed`), which iOS mishandles after the keyboard closes or the app resumes. The body is no longer pinned. The underlying cause of the original bug is fixed instead: visually hidden labels and checkboxes inside the page were positioned against the document and made it thousands of pixels taller than the window, so links and scripts could scroll it; the scrolling page area is now their positioning container. As a safety net for iOS, the window is put back at the top whenever it moves (except while typing, so iOS can still keep a field above the keyboard), including when the home-screen app comes back to the front.

## 2026-12-08

### Added

- **Finance (expenses).** Receipts typed in by hand (what, when, where, amount in US dollars, purpose, business expense, category, notes) with month and year views, totals, a business-only filter, and monthly or yearly CSV export. Behind the **Finance lock**: a passkey (Face ID / Touch ID / Windows Hello) or the password unlocks it; it relocks after idle minutes, when the tab is hidden, and on sign-out, and nothing from Finance appears in search, the palette or Recently deleted while locked. New server endpoints `POST /api/auth/step-up/{options,verify,password}` check the owner again without creating a session. It is a screen lock, not encryption.
- **Mileage.** Saved routes, one-tap trip logging (page and home-page panel), round trips, totals, optional reimbursement rate per year, and monthly or yearly CSV export.
- **Eight themes.** Light themes that are not bright white (Paper, Solarized Light, Gruvbox Light, Rosé Pine Dawn, Everforest Light) and dark themes that are not blue (Gruvbox Dark, Everforest Dark, Graphite). The theme picker is grouped into Light and Dark. Theme tests now also simulate colour blindness (protanopia, deuteranopia, tritanopia) and check that status colours stay distinguishable; all new themes pass, and the older themes that do not are listed as known exceptions.
- Recently deleted covers expenses (while unlocked), trips and saved routes.

### Fixed

- **Scrolling past the end of a page moved the whole app, sidebar included** (Safari rubber-banding, and in-page links such as the Settings section links scrolling the window). The window itself no longer scrolls while the app is shown; regression test added.
- **Bookmark title typed while the page title was loading could merge with it** ("127.0.0.1My title"). While you are in the Title field, the fetched title is shown as the placeholder and used only if you leave the field empty. This also was the cause of the end-to-end sync test failing in CI.
- A sync push refused because its security token was out of date (right after coming back online) now refreshes the session and retries instead of waiting for the next attempt.
- CI end-to-end tests: the phone shopping test waits for sync before checking the page.

### Changed

- CSV amounts keep two decimals (`15.00`, `-4.50`) and stay numeric.
- Dependabot no longer proposes `@types/node` major versions (the app targets Node 22).

## 2026-12-07

### Added

- **Weather in Today.** An optional 5-day forecast (icon, high/low, chance of precipitation) at the top of the dashboard's Today panel. Settings, Weather: turn it on, search for a place by name or postal code, choose °F, °C or automatic for each device. The server fetches forecasts from Open-Meteo through a new `/api/weather` proxy and caches them for 30 minutes, serving a copy up to 24 hours old (marked "as of") if Open-Meteo is down. Each device keeps the last forecast for offline use.
- **Severe weather alerts (US only).** Optional, at Severe and Extreme or Moderate and above. The server polls the National Weather Service for the saved location every 5 minutes, shows active alerts as a banner in Today, and sends each new alert once through the existing Pushover notifications. Updates to an alert already sent are not repeated, nor are alerts after a restart.
- **Save links to a wiki page.** The save-this-page bookmarklet window can now save to a wiki page instead of Bookmarks, with an optional note. The link is added as a task-list line (`- [ ] [Title](url) · date — note`) to the list under the page's `Links` heading, or at the bottom of the page when it has none. A "To investigate" page can be created from the window. Uses the wiki's merging save, so edits made elsewhere at the same time are kept.
- **Continuous integration.** A GitHub Actions workflow runs the format check, typecheck, unit tests and build on every pull request and push to `main`, then the Playwright end-to-end suite in Chrome. Dependabot now opens grouped weekly update pull requests for npm packages and GitHub Actions.
- Server: a `notify.push` event lets any feature send a phone notification through the Pushover notifier.

### Changed

- Dependencies updated to their latest versions within range, including hono 4.13.23, vite 8.4.1, react-router 8.5.3, better-sqlite3 13.2.0, dompurify 3.5.1, lucide-react 1.88.0 and vitest 5.1.2. `@testing-library/jest-dom` moves to 8.0.0. This also covers the open Dependabot updates for cross-spawn (7.1.2) and terser (5.51.4).
- Outbound hosts now include `api.open-meteo.com`, `geocoding-api.open-meteo.com` and `api.weather.gov`, used only when weather is turned on (see `docs/SECURITY.md`).

### Known issues

- `npm audit` reports 4 moderate advisories in glob and minimatch, pulled in by `vite-plugin-pwa` through `workbox-build`. They run at build time only; npm's only offered fix is a downgrade to `vite-plugin-pwa` 1.1.0.

## 2026-12-06

### Security

- dompurify 3.4.17 → 3.5.0 (Dependabot, #1).

## 2026-11-15

### Added

- Bookmarks: import from a browser's bookmarks export, with a preview, duplicate handling and Undo.
- Tasks: repeat rules (daily, weekly on chosen days, monthly, yearly); completing a recurring task rolls its due date forward. Quick add understands phrases such as "every friday".
- Shopping: per-list staples that survive Clear checked.
- Services: Pushover notifications for confirmed outages and recoveries; credentials stored server-side only.
- Settings: a Recently deleted view to restore deleted bookmarks, categories, post-its, tasks, shopping lists, wiki pages and feeds.
- Docs: `docs/WITHOUT-TAILSCALE.md` for nginx with Let's Encrypt, Nginx Proxy Manager or Caddy.

### Changed

- Restore is authoritative: `webfront-restore` writes a new sync epoch; devices discard their local copy and set unsynced changes aside, and the server rejects pushes from devices that have not caught up. Adds `--new-epoch` for databases put in place by hand.
- Readability: bookmark letter icons and checked shopping rows no longer use white text on palette colours.

## 2026-11-14

### Added

- First version: a local-first homepage with bookmarks, service status tiles, post-its, to-dos, shopping lists, ICS calendars and a Markdown wiki; password and passkey sign-in; offline sync; PWA install; LXC and Tailscale deployment scripts; nightly backups.
- Colour themes (Catppuccin Latte, Frappé, Macchiato, Mocha and Adventure Time alongside Light and Dark), a Tasks dashboard panel, and post-it titles from the first line.

### Fixed

- The web data layer was missing from the first commit (an unanchored `data/` ignore rule), so builds from a clone failed.
- Deploy: the installer and updater install build tools even when `NODE_ENV=production`.
