import type { TemperatureUnit } from '@webfront/shared';

export { weatherSettings } from '@webfront/shared';

/** Regions that use Fahrenheit for everyday temperatures. */
const FAHRENHEIT_REGIONS = new Set([
  'US',
  'LR',
  'MM',
  'BS',
  'BZ',
  'KY',
  'PW',
  'FM',
  'MH',
  'PR',
  'GU',
  'VI',
  'AS',
]);

export function localeUnit(
  language: string | undefined = globalThis.navigator?.language,
): TemperatureUnit {
  if (!language) return 'celsius';
  let region: string | undefined;
  try {
    region = new Intl.Locale(language).maximize().region;
  } catch {
    region = language.split('-')[1]?.toUpperCase();
  }
  return region && FAHRENHEIT_REGIONS.has(region) ? 'fahrenheit' : 'celsius';
}

export function resolveUnit(setting: 'auto' | TemperatureUnit, language?: string): TemperatureUnit {
  return setting === 'auto' ? localeUnit(language) : setting;
}
