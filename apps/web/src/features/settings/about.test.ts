import { describe, expect, it } from 'vitest';
import { appBuild, buildLabel } from './AboutSection';

describe('build info in About', () => {
  it('reads the baked-in build, and is null in development or when malformed', () => {
    expect(
      appBuild(JSON.stringify({ commit: '57c93ff', builtAt: '2026-12-27T03:40:00.000Z' })),
    ).toEqual({ commit: '57c93ff', builtAt: '2026-12-27T03:40:00.000Z' });
    expect(appBuild(undefined)).toBeNull();
    expect(appBuild('null')).toBeNull();
    expect(appBuild('{oops')).toBeNull();
  });

  it('labels the commit and build time, or what is known', () => {
    const label = buildLabel({ commit: '57c93ff', builtAt: '2026-12-27T03:40:00.000Z' }, 'en-US');
    expect(label).toMatch(/^57c93ff · Dec 2[67], 2026, \d{1,2}:40\s?[AP]M$/);
    expect(buildLabel({ commit: null, builtAt: 'nope' })).toBe('unknown commit');
    expect(buildLabel(null)).toBeNull();
  });
});
