# Changelog

Notable changes to Webfront. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Webfront is not versioned yet, so entries are grouped by date.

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
