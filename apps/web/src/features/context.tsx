import { readSetting } from '@webfront/shared';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useCollection } from '@/data';
import type {
  Command,
  DashboardWidget,
  FeatureDescriptor,
  NavEntry,
  SearchProvider,
  SettingsPanel,
} from './types';

/** Derived, sorted views over the registered features. */
export interface FeatureRegistry {
  features: readonly FeatureDescriptor[];
  nav: NavEntry[];
  dashboardWidgets: DashboardWidget[];
  searchProviders: SearchProvider[];
  settingsPanels: SettingsPanel[];
  commands: Command[];
}

/**
 * Build the sorted views. `isEnabled` decides optional features (`enabledBy`); by default
 * every feature counts as enabled. Settings panels are always included.
 */
export function buildRegistry(
  features: readonly FeatureDescriptor[],
  isEnabled: (f: FeatureDescriptor) => boolean = () => true,
): FeatureRegistry {
  const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;
  const on = features.filter(isEnabled);
  return {
    features,
    nav: on.flatMap((f) => (f.nav ? [f.nav] : [])).sort(byOrder),
    dashboardWidgets: on.flatMap((f) => f.dashboardWidgets ?? []).sort(byOrder),
    searchProviders: on.flatMap((f) => (f.searchProvider ? [f.searchProvider] : [])),
    settingsPanels: features.flatMap((f) => f.settingsPanels ?? []).sort(byOrder),
    commands: on.flatMap((f) => f.commands ?? []),
  };
}

/** Keys of the `enabledBy` settings that are on (a stable string, for memo deps). */
function useEnabledKeys(features: readonly FeatureDescriptor[]): string {
  const settings = useCollection('settings');
  const keys: string[] = [];
  for (const f of features) {
    const def = f.enabledBy;
    if (!def) continue;
    const raw = settings?.find((r) => r.id === def.key)?.value;
    if (readSetting(def, raw)) keys.push(def.key);
  }
  return keys.join('|');
}

const FeatureRegistryContext = createContext<FeatureRegistry | null>(null);

export function FeatureRegistryProvider({
  features,
  children,
}: {
  features: readonly FeatureDescriptor[];
  children: ReactNode;
}) {
  const enabledKeys = useEnabledKeys(features);
  const value = useMemo(() => {
    const on = new Set(enabledKeys.split('|'));
    return buildRegistry(features, (f) => !f.enabledBy || on.has(f.enabledBy.key));
  }, [features, enabledKeys]);
  return (
    <FeatureRegistryContext.Provider value={value}>{children}</FeatureRegistryContext.Provider>
  );
}

/** Access nav entries, dashboard widgets, search providers, settings panels and commands. */
export function useFeatures(): FeatureRegistry {
  const value = useContext(FeatureRegistryContext);
  if (!value) throw new Error('useFeatures must be used inside <FeatureRegistryProvider>');
  return value;
}
