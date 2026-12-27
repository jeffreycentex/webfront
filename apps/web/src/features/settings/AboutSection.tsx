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

export default function AboutSection() {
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
