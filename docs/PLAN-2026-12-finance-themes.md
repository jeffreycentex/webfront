# Plan: themes, scroll fix, Finance (expenses + mileage) — December 2026

Status: **decisions made, building** (2026-12-07) · Base: `main` @ `8ea887e` · Branch to create: `feature/finance-themes`

## 1. Verdict

All four requests fit the current framework without new infrastructure:

| Request                                              | Fits because                                                                                                                                                                                                     | Size |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| More themes (light, not white; less blue)            | Themes are one CSS block + one registry entry each; contrast is already unit-tested for every theme                                                                                                              | S–M  |
| Scroll bug (page scrolls past bottom, sidebar moves) | Shell is `h-dvh overflow-hidden` with an inner scrolling `<main>`; fix is in two places                                                                                                                          | S    |
| Locked receipts / expenses with monthly CSV          | New synced collection via the shared registry (sync, backup, restore, offline, Recently deleted, JSON export come for free); passkeys with `userVerification: 'required'` already exist for the biometric unlock | M–L  |
| Mileage tracker with saved trips and monthly CSV     | Two more collections in the same pattern; shares the CSV and month-picker code with expenses                                                                                                                     | M    |

No server migrations are needed: records live in the generic `records` table keyed by the registry. Receipts are typed in by hand (no photos), so attachments are untouched.

## 2. Decisions (agreed 2026-12-07)

Also decided: categories are free text (no preset list); one vehicle (no vehicle or odometer fields); US dollars only (no currency field; CSV header says USD). Theme requests come from other users; Jeff stays on Catppuccin Macchiato/Mocha.

1. **Lock = screen lock**, not encryption. Finance (expenses) is hidden until unlocked with Face ID / Touch ID / Windows Hello, password as fallback; kept out of search, palette and dashboard while locked. Data is stored and synced like everything else. Fine because it is a receipts list, not a ledger.
2. **Mileage is its own unlocked section** ("Mileage" in the sidebar). Logging a trip is a quick, frequent action, often on the phone; a lock adds friction and protects little. It shares the CSV and month code with Finance.
3. **Mileage rate per year**: yes, optional, set in Settings; adds Rate and Amount columns to the CSV.
4. Single account; whoever uses the account sees Finance once unlocked.

## 3. Workstreams

### A. Themes (requested by a user; Jeff is colourblind, so the checks must be automatic)

- Add **light themes that are not bright white**: backgrounds in the OKLCH lightness 0.90–0.95 band with warm or neutral tints, surfaces no brighter than about 0.97. Candidates: **Paper** (warm off-white, own design), **Solarized Light**, **Gruvbox Light**, **Rosé Pine Dawn**, **Everforest Light**, **Nord Light** (Snow Storm). Pick 4–5 after review.
- Add **dark themes that are not blue**: **Gruvbox Dark** (warm brown), **Everforest Dark** (green-grey), **Graphite** (neutral grey, own design). Most current dark themes (Dark, Frappé, Macchiato, Mocha, Adventure Time) are blue-violet.
- Optionally soften the existing **Light** (`--wf-surface` is near white, 0.995).
- **Colour-vision checks in `themes.test.ts`** in addition to the existing WCAG contrast tests: simulate protanopia, deuteranopia and tritanopia (Machado 2009 matrices) and require the status colours (ok / warn / bad) and the accent to stay distinguishable from each other (OKLab ΔE above a threshold) in every theme. Status colours are already paired with text or icons; keep it that way.
- **Preview sheet for the requester:** a Playwright script renders `/dev/ui` (the existing gallery) and the dashboard in every theme and saves one contact-sheet image, so the requesting user can pick without Jeff judging colours.
- Files: `apps/web/src/styles/index.css` (new `[data-theme]` blocks only), `apps/web/src/lib/theme.ts` (`THEMES` entries), `apps/web/src/lib/themes.test.ts`, `public/theme-init.js` if it lists ids.
- Done when: every theme passes contrast + CVD tests; picker shows them; preview sheet produced.

### B. Scroll bug

Likely cause (to confirm by reproducing first): the shell `div.flex.h-dvh.overflow-hidden` is still a scroll container, so (1) the browser scrolls it when following an in-page anchor (Settings' section links use `#hash` and `scrollIntoView`) or focusing an element, and (2) wheel/trackpad scroll chains from `<main>` to the document when `<main>` hits its end. Either moves the whole shell, sidebar included, and nothing scrolls it back.

- Reproduce with Playwright: open Settings, scroll `<main>` to the end, keep wheeling; click a section link; assert `document.scrollingElement.scrollTop === 0` and the shell's top is 0.
- Fix: `overflow: clip` on the shell (cannot be scrolled programmatically), `height: 100%; overflow: hidden` on `html, body`, `overscroll-behavior: contain` on `<main>`, and scroll Settings sections inside `<main>` explicitly.
- Add the reproduction as an e2e regression test (desktop and phone projects).
- Files: `apps/web/src/app/Layout.tsx`, base layer of `index.css`, `features/settings/SettingsPage.tsx`, `e2e/layout.spec.ts`.

### C. Finance lock (biometric step-up)

- **Server** (`apps/server/src/features/auth`): `POST /api/auth/step-up/options` and `/api/auth/step-up/verify` — a WebAuthn assertion for the _current_ session (allowCredentials = the account's passkeys, `userVerification: 'required'`, challenge bound to the session, single use, 2-minute expiry, rate-limited like login). Returns `{ ok, verifiedAt }`; creates no session.
- **Web** (`features/finance/lock/`): `FinanceGate` component and `useFinanceLock()`. Unlock with passkey (online); fallback to the account password via the existing local verifier (works offline). Unlocked state is **memory only** (never stored), relocks after N idle minutes (setting, default 5), when the tab is hidden for more than a minute, on the app's idle lock, and on sign-out.
- **While locked:** Finance routes show the unlock screen; the finance search provider returns nothing; command palette offers only "Open Finance"; no dashboard widget content.
- **Settings > Finance:** relock minutes, "Require passkey" (hide the password fallback).
- Tests: server unit tests with a fake authenticator; e2e with Chrome's virtual WebAuthn authenticator (Playwright CDP).

### D. Expenses (receipts)

- **Collection `expenses`:** `date` (YYYY-MM-DD), `what` (text), `where` (merchant / place), `amountCents` (integer, USD; negative = refund), `purpose` (text), `business` (boolean), `category` (optional free text; earlier values suggested), `notes` (optional). Indexes: `date`.
- **UI:** month view (prev/next, month picker), table with sort, quick-add row (date defaults to today, amount parsed from "12.34" or "$12.34"), edit sheet, business-only filter, totals for the month (all and business). Recent `where` and `purpose` values suggested.
- **CSV export (monthly, plus whole year for taxes):** `expenses-2026-12.csv` / `expenses-2026.csv`, columns `Date, What, Where, Amount (USD), Purpose, Business expense, Category, Notes`; option "business only".

### E. Mileage

- **Section:** own nav entry "Mileage" (`/mileage`), not locked; Settings > Mileage holds the rates.
- **Collection `mileageRoutes`** (saved trips): `name` ("New Braunfels → Business Office"), `from`, `to`, `miles` (one decimal), `defaultPurpose`, `sortKey`.
- **Collection `mileageTrips`:** `date`, `from`, `to`, `miles`, `purpose`, `routeId` (nullable), `roundTrip` (boolean; miles already doubled when set), `notes`. From/to/miles are copied from the route when logging, so editing a route never rewrites history.
- **UI:** "Log a trip": pick a saved route (one tap fills from/to/miles/purpose; round-trip toggle) or type a new one with "Save as route". Month view with totals; manage routes list (reorder, edit, delete).
- **CSV export (monthly, plus whole year):** `mileage-2026-12.csv` / `mileage-2026.csv`, columns `Date, From, To, Purpose, Miles` plus `Rate, Amount` when a rate is set for that year; total miles shown in the UI.

### F. Shared pieces (built first by the coordinator)

- **CSV writer** (`apps/web/src/lib/csv.ts`): RFC 4180 quoting, CRLF, UTF-8 BOM (Excel), and **formula-injection protection** (cells starting with `= + - @` tab or CR get a leading `'`; amounts are written as plain numbers so negatives stay numeric). Download via Blob; no server involvement.
- **Month helpers**: month range, picker component, file naming.
- Money formatting with `Intl.NumberFormat`; amounts stored as integer cents (no floats).

## 4. Orchestration

The coordinator (main session) owns every **shared/central file** so parallel agents never edit the same file. Agents work in separate git worktrees of a cloud clone of the repo and each delivers one branch with tests passing.

**Phase 0 — coordinator, serial (contracts first)**

1. Clone `main`, create `feature/finance-themes`, `npm ci`, confirm a green baseline.
2. Shared contracts: `packages/shared/src/collections/finance.ts` (three field schemas), registry entries, finance settings definitions, `ServerEvents` untouched.
3. Web skeleton: `features/finance/index.tsx` (nav "Finance", route `/finance`, settings panel, search provider) and `features/mileage/index.tsx` (nav "Mileage", route `/mileage`, settings panel for rates), `FinanceGate` **stub** that renders its children, registry and `registry.test.ts`, Recently deleted types, CSV writer + tests, month helpers.
4. Fix the scroll bug (B) — small and touches the shell, so the coordinator does it.
5. Commit "contracts"; every agent branches from it.

**Phase 1 — four agents in parallel**

| Agent    | Owns (may edit)                                                                                               | Must not edit                          | Delivers                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------- |
| Themes   | `styles/index.css` theme blocks, `lib/theme.ts`, `lib/themes.test.ts`, `public/theme-init.js`, preview script | base layer of index.css, anything else | themes + CVD tests + preview sheet                          |
| Lock     | `server/.../auth/*` (new step-up routes + tests), `web/features/finance/lock/*`, auth client helpers          | other finance folders, shared registry | real `FinanceGate`, step-up API, settings controls for lock |
| Expenses | `web/features/finance/expenses/*`                                                                             | shared, lock, mileage                  | pages, forms, CSV, tests                                    |
| Mileage  | `web/features/mileage/*`                                                                                      | shared, lock, finance                  | pages, routes, CSV, tests                                   |

Each agent prompt includes: the plan section, the contracts commit, file ownership, the repo's conventions (features never import each other, `@/data` for writes, `@/ui` components, compact density), and the command set (`npm run typecheck`, `npx vitest run <paths>`, `npx prettier --check`). Agents report: branch, files changed, tests added, open questions.

**Phase 2 — coordinator integrates**

- Merge branches in order: themes → lock → expenses → mileage; resolve conflicts (expected only in `features/finance/index.tsx` exports).
- Wire search/palette/dashboard behaviour to the real lock; e2e specs for finance (unlock with virtual authenticator, add expense, export CSV, log trip from saved route, export CSV) and the scroll regression.
- Docs: README (Finance section, themes), CHANGELOG, `docs/SECURITY.md` (step-up endpoints; what the lock does and does not protect), `docs/CONTRACTS.md` (new collections).
- Full checks: format, typecheck, unit tests, build, e2e where Chrome is available.

**Phase 3 — independent review**

- A fresh agent that did not see the work reviews the diff: lock bypasses (routes, search, palette, deep links, back button, other tabs), CSV injection and encoding, cents rounding, accessibility, theme contrast results.
- Coordinator fixes findings, re-runs checks, pushes `feature/finance-themes` and opens a PR so CI runs; Jeff reviews and merges.

## 5. Database size and purging

Measured on the dev database: records average 100–850 bytes; with sync metadata assume about 1 KB each. Heavy use (5,000 expenses and 2,000 trips a year) is roughly 7 MB a year on the server and on each device, which SQLite and IndexedDB handle easily for decades.

**No purge in this release.** Reasons:

- **It would not shrink much.** A delete keeps a tombstone so other devices learn about it; there is no tombstone compaction yet, so purged rows still leave small records behind.
- **Tax records should be kept.** The IRS generally wants records for 3 years (longer in some cases). Deleting right after a monthly export leaves the CSV as the only copy, which is easy to lose.
- **Clutter is solved by the UI**: views are by month or year, so old entries do not get in the way.

**Later, if size or clutter ever matters:** "Delete entries before <date>", offered only after a full-year export, with typed confirmation and Recently deleted as a safety net; plus server-side compaction of tombstones older than 90 days once every device has synced past them.

## 6. Acceptance

- New light themes: background visibly off-white; all themes pass contrast + CVD tests; requester picks from the preview sheet.
- Scrolling to the end of any long page never moves the sidebar or header; anchor links in Settings work; regression test green on desktop and phone.
- Finance is hidden until unlocked with Face ID / Touch ID / Windows Hello (or password fallback); relocks on idle and tab hide; nothing from Finance appears in search, palette or dashboard while locked.
- Expenses and trips can be added, edited, deleted (and restored from Recently deleted), work offline, and sync.
- Monthly CSVs open correctly in Excel and Numbers (dates, negatives, commas, quotes, accented text) and are formula-safe.

## 7. Risks and notes

- **The lock is not encryption** (decision 1). Stated in Settings and SECURITY.md.
- **Passkeys on each device:** the biometric unlock needs a passkey usable on that device (iCloud Keychain syncs them across Apple devices). Devices without one use the password fallback.
- **Theme taste:** colour choices go to the requesting user via the preview sheet; automated tests guard legibility and colour-blind separation.
- **Housekeeping:** Dependabot opened a major `@types/node` 26 PR; the project targets Node 22, so add an ignore rule for `@types/node` majors in `.github/dependabot.yml`.

## 8. Later / nice to have

- **iOS receipt scanner.** A small native app that photographs a receipt, reads it with Apple's on-device text recognition (Vision), fills in what / where / when / amount, and sends it to Webfront. Needs: a token or passkey sign-in for native apps (today the API is cookie + CSRF), receipt images accepted by attachments and linked to an expense, and a review screen before saving. Deferred: typing four fields is not that hard.
- **Purge and tombstone compaction** (section 5).
- **Per-device history window** (if browser storage ever matters): phones keep e.g. the last 12 months of expenses and trips locally; the server keeps everything and CSV exports still cover any year.
- **Real encryption for Finance** with passkey-derived keys (WebAuthn PRF).
- **Web Share Target** for Android and desktop Chrome/Edge (Save to Webfront from the share menu).
