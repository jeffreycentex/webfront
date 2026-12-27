import { put, reader, useRecord } from '@/data';
import { readSetting, type SettingDef } from '@webfront/shared';
import { useCallback } from 'react';

/** A synced setting: its current value (the default while loading or unset) and a setter. */
export function useSetting<T>(def: SettingDef<T>): [T, (next: T) => Promise<void>] {
  const record = useRecord('settings', def.key);
  const value = readSetting(def, record?.value);
  const set = useCallback(
    async (next: T) => {
      await put('settings', { value: next as never }, { id: def.key });
    },
    [def.key],
  );
  return [value, set];
}

/**
 * A synced setting read from storage now: for actions that must not act on the default a hook
 * shows while its record is still loading (e.g. creating a journal entry from the template).
 */
export async function getSetting<T>(def: SettingDef<T>): Promise<T> {
  const record = await reader.get('settings', def.key);
  return readSetting(def, record?.value);
}
