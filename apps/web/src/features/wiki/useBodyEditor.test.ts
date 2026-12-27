// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearLocalData, reader } from '@/data';
import { createPage, listRevisions, type WikiPage } from './data';
import { AUTOSAVE_MS, useBodyEditor } from './useBodyEditor';

/** Autosave and manual-save editing over the real local data layer (fake IndexedDB). */

beforeEach(async () => {
  await clearLocalData();
  localStorage.clear();
});

const stored = async (id: string) => (await reader.get('wikiPages', id))!.body;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function page(): Promise<WikiPage> {
  return createPage({ title: '2026-12-26', body: 'Start.', journalDate: '2026-12-26' });
}

describe('useBodyEditor', () => {
  it('autosaves shortly after typing', async () => {
    const p = await page();
    const { result } = renderHook(() => useBodyEditor(p));
    act(() => result.current.setDraft('Start. More.'));
    expect(result.current.state).toBe('unsaved');
    await waitFor(() => expect(result.current.state).toBe('saved'), {
      timeout: AUTOSAVE_MS + 1000,
    });
    expect(await stored(p.id)).toBe('Start. More.');
  });

  it('manual: nothing is written until Save, which also records a version', async () => {
    const p = await page();
    const { result } = renderHook(() => useBodyEditor(p, { manual: true }));
    act(() => result.current.setDraft('Start. Private thought.'));
    await act(() => result.current.flush()); // blur / Read / hidden tab
    await pause(AUTOSAVE_MS + 100);
    expect(result.current.state).toBe('unsaved');
    expect(await stored(p.id)).toBe('Start.');

    await act(() => result.current.save());
    expect(result.current.state).toBe('saved');
    expect(await stored(p.id)).toBe('Start. Private thought.');
    await waitFor(async () =>
      expect((await listRevisions(p.id)).map((r) => r.body)).toContain('Start. Private thought.'),
    );
  });

  it('manual: leaving keeps the unsaved text on the device and brings it back unsaved', async () => {
    const p = await page();
    const first = renderHook(() => useBodyEditor(p, { manual: true }));
    act(() => first.result.current.setDraft('Start. Half a sentence'));
    first.unmount();
    await pause(50);
    expect(await stored(p.id)).toBe('Start.');

    const again = renderHook(() => useBodyEditor(p, { manual: true }));
    expect(again.result.current.draft).toBe('Start. Half a sentence');
    expect(again.result.current.state).toBe('unsaved');

    act(() => again.result.current.discard());
    expect(again.result.current.draft).toBe('Start.');
    expect(again.result.current.state).toBe('saved');
    again.unmount();
    const third = renderHook(() => useBodyEditor(p, { manual: true }));
    expect(third.result.current.draft).toBe('Start.');
  });
});
