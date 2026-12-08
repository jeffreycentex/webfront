import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { THEMES } from './theme';

/**
 * Contrast guard for every theme, computed from the CSS source (src/styles/index.css), so a new
 * theme cannot ship unreadable. WCAG 2.x relative luminance; colours are `#rrggbb` or `oklch()`.
 */
const css = readFileSync(fileURLToPath(new URL('../styles/index.css', import.meta.url)), 'utf8');

const KEYS = [
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'teal',
  'cyan',
  'blue',
  'indigo',
  'violet',
  'pink',
];

function block(id: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1]!;
    const hit =
      sel.includes(`[data-theme='${id}']`) ||
      (id === 'light' && /(^|\s|,):root\s*[,{]?/.test(sel) && sel.includes('.light'));
    if (!hit) continue;
    for (const d of m[2]!.matchAll(/--wf-([a-z0-9-]+):\s*([^;]+);/g)) out[d[1]!] = d[2]!.trim();
  }
  return out;
}

function oklchToRgb(L: number, C: number, H: number): [number, number, number] {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((v) => Math.min(1, Math.max(0, v))) as [number, number, number];
}

/** Linear-light RGB 0..1. */
function toLinear(value: string): [number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
  }
  const ok = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value);
  if (ok) return oklchToRgb(Number(ok[1]), Number(ok[2]), Number(ok[3]));
  throw new Error(`unsupported colour: ${value}`);
}
const lum = (v: string) => {
  const [r, g, b] = toLinear(v);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function ratio(a: string, b: string): number {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const TOKENS = [
  'bg', 'surface', 'surface-2', 'surface-3', 'line', 'line-strong', 'fg', 'fg-2', 'fg-3',
  'accent', 'accent-hover', 'accent-fg', 'accent-soft', 'accent-text',
  'ok', 'ok-soft', 'ok-text', 'warn', 'warn-soft', 'warn-text', 'bad', 'bad-soft', 'bad-text',
  'overlay', 'shadow', 'shadow-sm',
  ...KEYS.flatMap((k) => [k, `${k}-soft`]),
]; // prettier-ignore

describe.each(THEMES.map((t) => [t.id, t] as const))('theme %s', (id, def) => {
  const t = block(id);
  const pair = (fg: string, bg: string, min: number) => {
    const r = ratio(t[fg]!, t[bg]!);
    expect(r, `${fg} on ${bg} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(min);
  };

  it('defines every token', () => {
    expect(TOKENS.filter((k) => !t[k])).toEqual([]);
  });

  it('registry matches the CSS', () => {
    expect(def.chrome.toLowerCase()).toMatch(/^#[0-9a-f]{6}$/);
    if (/^#/.test(t.bg!)) expect(def.chrome).toBe(t.bg);
    expect(t['fg']).toBeTruthy();
    // Mode is reflected in lightness of the background.
    expect(lum(t.bg!) > 0.25).toBe(def.mode === 'light');
    expect(css).toContain(def.mode === 'dark' ? 'color-scheme: dark' : 'color-scheme: light');
    expect(def.swatch).toHaveLength(5);
  });

  it('body text is AA on bg, surfaces and panels', () => {
    for (const bg of ['bg', 'surface', 'surface-2', 'surface-3']) pair('fg', bg, 4.5);
    pair('fg-2', 'bg', 4.5);
    pair('fg-2', 'surface', 4.5);
  });

  it('muted text (fg-3) is at least 3:1 and in practice AA', () => {
    for (const bg of ['bg', 'surface', 'surface-2']) pair('fg-3', bg, 3);
  });

  it('accent button and link text are readable', () => {
    pair('accent-fg', 'accent', 4.5);
    pair('accent-fg', 'accent-hover', 4.5);
    for (const bg of ['bg', 'surface', 'accent-soft']) pair('accent-text', bg, 4.5);
    pair('fg', 'accent-soft', 4.5);
    // Focus ring / outline uses --wf-accent against the page.
    pair('accent', 'bg', 3);
  });

  it('status text is readable on bg, surface and its soft background', () => {
    for (const s of ['ok', 'warn', 'bad']) {
      for (const bg of ['bg', 'surface', `${s}-soft`]) pair(`${s}-text`, bg, 4.5);
      pair('fg', `${s}-soft`, 4.5);
    }
    // Danger buttons: white (light themes) or accent-fg (dark themes) text on the bad colour.
    const on = def.mode === 'light' ? '#ffffff' : t['accent-fg']!;
    expect(ratio(on, t.bad!)).toBeGreaterThanOrEqual(4.5);
  });

  it('every palette -soft background takes normal text; strong colours are visible markers', () => {
    for (const k of KEYS) {
      pair('fg', `${k}-soft`, 4.5);
      pair('fg-2', `${k}-soft`, 4);
      // Dots, edges and chips (not body text). Official Latte yellow/peach/sky sit near 2.3.
      pair(k, 'surface', 2.2);
    }
  });
});

/* ---------------------------------------------------------------- colour-vision deficiency */

/**
 * Colour-blind separation. The owner is colour-blind and cannot judge colours by eye, so this is
 * the check: the strong status colours (ok / warn / bad) and the accent must stay apart from each
 * other for people with protanopia, deuteranopia and tritanopia, not only for typical vision.
 *
 * Simulation: Machado, Oliveira & Fernandes (2009), "A Physiologically-based Model for
 * Simulation of Color Vision Deficiency", severity 1.0 (full dichromacy, the worst case),
 * applied to linear-light sRGB and clamped to the gamut. The simulated colours are compared in
 * OKLab with the Euclidean distance (ΔE_OK).
 *
 * Threshold: ΔE_OK ≥ 0.06. CSS Color 4 uses ΔE_OK 0.02 as the just-noticeable difference (for
 * large patches side by side). Status dots, chips and edges are small and seen one at a time, so
 * we ask for three JNDs: clearly different at a glance, not merely different under scrutiny.
 * (Status colours are always paired with text or an icon too; this keeps the colour useful.)
 */
const CVD_MIN = 0.06;

type Mat = readonly [readonly number[], readonly number[], readonly number[]];
const MACHADO: Record<'protanopia' | 'deuteranopia' | 'tritanopia', Mat> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
const VISIONS = ['typical', ...(Object.keys(MACHADO) as (keyof typeof MACHADO)[])] as const;
type Vision = (typeof VISIONS)[number];

function simulate(rgb: [number, number, number], vision: Vision): [number, number, number] {
  if (vision === 'typical') return rgb;
  return MACHADO[vision].map((r) =>
    Math.min(1, Math.max(0, r[0]! * rgb[0] + r[1]! * rgb[1] + r[2]! * rgb[2])),
  ) as [number, number, number];
}

/** Linear sRGB -> OKLab (Björn Ottosson). */
function oklab([r, g, b]: [number, number, number]): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function deltaE(a: string, b: string, vision: Vision): number {
  const x = oklab(simulate(toLinear(a), vision));
  const y = oklab(simulate(toLinear(b), vision));
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

const STRONG = ['ok', 'warn', 'bad', 'accent'] as const;
const PAIRS = STRONG.flatMap((a, i) => STRONG.slice(i + 1).map((b) => [a, b] as const));

/**
 * Known failures in themes that existed before this check (their look is not changed here; the
 * Catppuccin ones are the official palette). Key: `<theme> <vision> <a>-<b>`, value: ΔE_OK when
 * recorded. Status colours there are still paired with text or icons. A stale entry fails the
 * test, so fixing a theme means deleting its line here.
 */
const KNOWN_CVD_EXCEPTIONS: Record<string, number> = {
  'light deuteranopia ok-bad': 0.052, // green and red at similar lightness
  'dark protanopia ok-warn': 0.057,
  'dark deuteranopia ok-bad': 0.034,
  'latte protanopia ok-warn': 0.013, // official Latte green / yellow
  'frappe protanopia ok-warn': 0.009, // official Frappé green / yellow
  'frappe deuteranopia ok-warn': 0.036,
  'macchiato protanopia ok-warn': 0.015, // official Macchiato green / yellow
  'macchiato deuteranopia ok-warn': 0.048,
  'mocha protanopia ok-warn': 0.029, // official Mocha green / yellow
  'adventure-time deuteranopia ok-bad': 0.038,
  'adventure-time tritanopia ok-accent': 0.042, // green and blue accent
};

describe.each(THEMES.map((t) => [t.id] as const))('theme %s: colour-blind separation', (id) => {
  const t = block(id);
  it.each(VISIONS.map((v) => [v] as const))(
    'ok, warn, bad and accent stay apart (%s)',
    (vision) => {
      for (const [a, b] of PAIRS) {
        const d = deltaE(t[a]!, t[b]!, vision);
        const key = `${id} ${vision} ${a}-${b}`;
        if (key in KNOWN_CVD_EXCEPTIONS) {
          expect(d, `${key} now passes: remove it from KNOWN_CVD_EXCEPTIONS`).toBeLessThan(CVD_MIN);
          continue;
        }
        expect(d, `${key}: ΔE_OK ${d.toFixed(3)}`).toBeGreaterThanOrEqual(CVD_MIN);
      }
    },
  );
});

describe('colour-vision simulation', () => {
  it('keeps neutrals and white unchanged and merges the classic confusion pairs', () => {
    for (const v of VISIONS) expect(deltaE('#ffffff', '#ffffff', v)).toBe(0);
    for (const v of Object.keys(MACHADO) as Vision[]) {
      // Each Machado row sums to 1, so greys stay grey.
      const [r, g, b] = simulate(toLinear('#808080'), v);
      expect(Math.abs(r - g) + Math.abs(g - b)).toBeLessThan(1e-3);
    }
    // Red vs green of the same lightness: far apart normally, close for deuteranopes.
    const red = 'oklch(0.6 0.15 30)';
    const green = 'oklch(0.6 0.15 140)';
    expect(deltaE(red, green, 'typical')).toBeGreaterThan(0.2);
    expect(deltaE(red, green, 'deuteranopia')).toBeLessThan(deltaE(red, green, 'typical') / 3);
    // Blue vs green collapses for tritanopes but not for deuteranopes.
    const blue = 'oklch(0.6 0.12 240)';
    const teal = 'oklch(0.6 0.12 180)';
    expect(deltaE(blue, teal, 'tritanopia')).toBeLessThan(deltaE(blue, teal, 'deuteranopia'));
  });
});

/* ------------------------------------------------------------- light themes are not white */

describe('light themes (other than the original Light) are off-white, not bright white', () => {
  const L = (v: string) => oklab(toLinear(v))[0];
  it.each(THEMES.filter((t) => t.mode === 'light' && t.id !== 'light').map((t) => [t.id] as const))(
    '%s',
    (id) => {
      const t = block(id);
      expect(L(t.bg!), 'bg OKLab L').toBeGreaterThanOrEqual(0.88);
      expect(L(t.bg!), 'bg OKLab L').toBeLessThanOrEqual(0.955);
      for (const s of ['surface', 'surface-2', 'surface-3']) {
        expect(L(t[s]!), `${s} OKLab L`).toBeLessThanOrEqual(0.975);
      }
    },
  );
});
