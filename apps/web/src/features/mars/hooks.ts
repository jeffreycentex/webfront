import { marsSettings } from '@webfront/shared';
import { useEffect, useMemo, useState } from 'react';
import { useCollection } from '@/data';
import { useSetting } from '../settings/useSetting';
import { parseNetPresets, type NetPreset } from './logic';
import type { MarsCheckin } from './store';

/** All check-ins, running ones included (undefined while loading). */
export function useCheckins(): MarsCheckin[] | undefined {
  return useCollection('marsCheckins');
}

/** Net presets from Settings. */
export function useNetPresets(): NetPreset[] {
  const [text] = useSetting(marsSettings.nets);
  return useMemo(() => parseNetPresets(text), [text]);
}

/** Current time in ms, ticking every `ms` (1 s by default). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
