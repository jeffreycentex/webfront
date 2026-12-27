import { API, buildInfoSchema, healthResponseSchema, type BuildInfo } from '@webfront/shared';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { Button, useShellActions } from '@/ui';

/** This app's own build (vite.config.ts bakes in build-info.json); null in development. */
export function appBuild(raw: unknown = import.meta.env.VITE_BUILD_INFO): BuildInfo | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = buildInfoSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** "57c93ff · Dec 26, 2026, 9:40 PM", or the parts that are known. */
export function buildLabel(b: BuildInfo | null | undefined, locale?: string): string | null {
  if (!b) return null;
  const when = new Date(b.builtAt);
  const date = Number.isNaN(when.getTime())
    ? null
    : when.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  return [b.commit ?? 'unknown commit', date].filter(Boolean).join(' · ');
}

type Insets = { top: number; right: number; bottom: number; left: number };

/** The safe-area insets the browser reports, measured with a probe padded by env(). */
function measureInsets(): Insets | null {
  if (typeof document === 'undefined') return null;
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const px = (v: string) => Math.round(parseFloat(v) || 0);
  const out = {
    top: px(cs.paddingTop),
    right: px(cs.paddingRight),
    bottom: px(cs.paddingBottom),
    left: px(cs.paddingLeft),
  };
  probe.remove();
  return out;
}

function useScreenInfo(): string | null {
  const [info, setInfo] = useState<string | null>(null);
  useEffect(() => {
    const update = () => {
      const i = measureInsets();
      if (!i) return;
      const standalone = window.matchMedia?.('(display-mode: standalone)').matches;
      setInfo(
        `${window.innerWidth}×${window.innerHeight}, ${standalone ? 'installed app' : 'browser'}, ` +
          `safe areas top ${i.top} · right ${i.right} · bottom ${i.bottom} · left ${i.left}`,
      );
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return info;
}

export default function AboutSection() {
  const screen = useScreenInfo();
  const { openShortcuts } = useShellActions();
  const [server, setServer] = useState<{ version: string; build: BuildInfo | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const app = appBuild();
  useEffect(() => {
    let live = true;
    apiFetch(API.health, { schema: healthResponseSchema })
      .then((h) => live && setServer({ version: h.version, build: h.build ?? null }))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);
  const serverLabel = server
    ? [server.version, buildLabel(server.build)].filter(Boolean).join(' · ')
    : failed
      ? 'unavailable (offline?)'
      : '…';
  // Both builds known and different: this tab runs an older (or newer) app than the server.
  const behind =
    server?.build && app && server.build.builtAt !== app.builtAt
      ? server.build.builtAt > app.builtAt
      : false;
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <p>
        Webfront server: <strong>{serverLabel}</strong>
      </p>
      <p>
        This app: <strong>{buildLabel(app) ?? 'development build'}</strong>
        {behind && (
          <span className="text-warn-text"> (older than the server: reload to update)</span>
        )}
      </p>
      {screen && <p className="text-fg-3">Screen: {screen}</p>}
      <p className="text-fg-3">
        Your data lives on your own server and in this browser. No telemetry.
      </p>
      <div>
        <Button size="sm" onClick={openShortcuts}>
          Keyboard shortcuts (?)
        </Button>
      </div>
    </div>
  );
}
