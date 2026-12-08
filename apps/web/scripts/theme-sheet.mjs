// Theme preview sheets: screenshots the /dev/ui design-system gallery once per theme and
// combines them into labelled contact-sheet PNGs, so people can pick a theme from a picture
// (the owner is colour-blind; legibility and colour-blind separation are checked by
// src/lib/themes.test.ts, taste is checked here).
//
//   node apps/web/scripts/theme-sheet.mjs [out-dir]        (from the repo root)
//
// Options (environment):
//   E2E_PORT_A / E2E_PORT_B / E2E_CONTROL_PORT   ports for the throwaway servers
//                                                (default 8811 / 8812 / 8813)
//   E2E_SKIP_BUILD=1                             reuse an existing `npm run build`
//   THEMES=paper,graphite                        only these theme ids
//
// How: starts `e2e/servers.mjs` (production build, fresh temporary data directory, never the
// dev server or its data), creates the account through first-run setup, then opens /dev/ui in
// Google Chrome (Playwright, `channel: 'chrome'`) with each theme stored as the preference. The
// gallery normally shows a fixed Light and a fixed Dark scope; for the sheet the first scope is
// re-scoped to the page theme and the second is hidden. Output: themes-all.png (every theme),
// themes-light.png and themes-dark.png, plus one PNG per theme under tiles/. The servers and
// their data are removed at the end.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const outDir = path.resolve(process.argv[2] ?? path.join(root, 'theme-sheets'));
const PORT_A = Number(process.env.E2E_PORT_A ?? 8811);
const PORT_B = Number(process.env.E2E_PORT_B ?? 8812);
const CONTROL = Number(process.env.E2E_CONTROL_PORT ?? 8813);
const BASE = `http://localhost:${PORT_A}`;
const USER = { username: 'theme-sheet', password: 'theme sheet preview password' };
const TILE = { width: 1000, height: 1150 };

/** THEMES from src/lib/theme.ts (read from the source so this script needs no TypeScript). */
function readThemes() {
  const src = readFileSync(path.join(root, 'apps/web/src/lib/theme.ts'), 'utf8');
  const list = src.slice(src.indexOf('export const THEMES'), src.indexOf('] as const'));
  const out = [];
  for (const m of list.matchAll(/id: '([^']+)',\s*name: '([^']+)',\s*mode: '(light|dark)'/g)) {
    out.push({ id: m[1], name: m[2], mode: m[3] });
  }
  if (out.length === 0) throw new Error('no themes found in src/lib/theme.ts');
  const only = process.env.THEMES?.split(',').map((s) => s.trim());
  return only ? out.filter((t) => only.includes(t.id)) : out;
}

async function waitHealthy(child) {
  for (let i = 0; i < 2400; i++) {
    if (child.exitCode !== null) throw new Error(`servers exited with ${child.exitCode}`);
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

function startServers() {
  const child = spawn(process.execPath, [path.join(root, 'e2e/servers.mjs')], {
    cwd: root,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: {
      ...process.env,
      E2E_PORT_A: String(PORT_A),
      E2E_PORT_B: String(PORT_B),
      E2E_CONTROL_PORT: String(CONTROL),
    },
  });
  const stop = () =>
    new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', resolve);
      child.kill('SIGTERM');
    });
  return { child, stop };
}

async function shoot(browser, themes) {
  const context = await browser.newContext({
    viewport: { width: TILE.width, height: TILE.height },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    colorScheme: 'light',
  });
  const page = await context.newPage();
  const setup = await page.request.post(`${BASE}/api/auth/setup`, {
    data: USER,
    headers: { origin: BASE },
  });
  if (!setup.ok()) throw new Error(`first-run setup failed: ${setup.status()}`);
  const tiles = [];
  for (const t of themes) {
    await page.goto(`${BASE}/`);
    await page.evaluate((id) => {
      localStorage.removeItem('wf.theme.boot');
      localStorage.setItem('wf.theme', id);
      localStorage.setItem('wf.sidebar', 'collapsed');
    }, t.id);
    await page.goto(`${BASE}/dev/ui`);
    await page.getByRole('heading', { name: 'Design system' }).waitFor();
    const applied = await page.evaluate(() => document.documentElement.dataset.theme);
    if (applied !== t.id) throw new Error(`theme ${t.id} not applied (got ${applied})`);
    // Re-scope the gallery to the page theme: first scope follows the page, second is hidden.
    await page.evaluate(() => {
      const scopes = [...document.querySelectorAll('main div.light, main div.dark')].filter((el) =>
        el.querySelector(':scope > p.label-caps'),
      );
      scopes[0]?.classList.remove('light', 'dark');
      const label = scopes[0]?.querySelector(':scope > p.label-caps');
      if (label) label.textContent = 'gallery';
      scopes.slice(1).forEach((el) => (el.style.display = 'none'));
      document.querySelector('[role="toolbar"][aria-label="Page theme"]')?.remove();
      for (const el of document.querySelectorAll('main span')) {
        if (el.textContent?.startsWith('Left: Light scope')) el.remove();
      }
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    const png = await page.screenshot({ clip: { x: 0, y: 0, ...TILE } });
    const bg = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--wf-bg').trim(),
    );
    writeFileSync(path.join(outDir, 'tiles', `${t.id}.png`), png);
    tiles.push({ ...t, bg, png: png.toString('base64') });
    process.stdout.write(`  ${t.id}\n`);
  }
  await context.close();
  return tiles;
}

/** Lays the tiles out in a grid with captions (an HTML page, screenshotted by Chrome). */
async function sheet(browser, tiles, title, file, maxCols = 4) {
  const cols = Math.min(maxCols, tiles.length);
  const scale = 0.6;
  const w = Math.round(TILE.width * scale);
  const h = Math.round(TILE.height * scale);
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:24px;background:#808080;font:16px/1.3 system-ui,sans-serif;color:#000}
    h1{margin:0 0 16px;font-size:22px}
    .grid{display:grid;grid-template-columns:repeat(${cols},${w + 18}px);gap:20px}
    figure{margin:0;background:#fff;padding:8px;border-radius:6px}
    figcaption{font-weight:600;margin-bottom:6px}
    figcaption small{font-weight:400;color:#333;margin-left:6px}
    img{display:block;width:${w}px;height:${h}px;border:1px solid #000}
  </style><h1>${title}</h1><div class="grid">${tiles
    .map(
      (t, i) =>
        `<figure><figcaption>${i + 1}. ${t.name}<small>${t.mode} · ${t.id}</small></figcaption><img src="data:image/png;base64,${t.png}"></figure>`,
    )
    .join('')}</div>`;
  const page = await browser.newPage({ viewport: { width: cols * (w + 36) + 48, height: 600 } });
  await page.setContent(html);
  await page.screenshot({ path: path.join(outDir, file), fullPage: true });
  await page.close();
  process.stdout.write(`wrote ${path.join(outDir, file)}\n`);
}

const themes = readThemes();
mkdirSync(path.join(outDir, 'tiles'), { recursive: true });
const servers = startServers();
let browser;
try {
  await waitHealthy(servers.child);
  browser = await chromium.launch({ channel: 'chrome' });
  const tiles = await shoot(browser, themes);
  const date = new Date().toISOString().slice(0, 10);
  await sheet(browser, tiles, `Webfront themes (${date})`, 'themes-all.png', 5);
  const light = tiles.filter((t) => t.mode === 'light');
  const dark = tiles.filter((t) => t.mode === 'dark');
  if (light.length)
    await sheet(browser, light, `Webfront light themes (${date})`, 'themes-light.png', 4);
  if (dark.length)
    await sheet(browser, dark, `Webfront dark themes (${date})`, 'themes-dark.png', 4);
} finally {
  await browser?.close();
  await servers.stop();
}
