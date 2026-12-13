// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { marsSettings } from '@webfront/shared';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLocalData, put, reader } from '@/data';
import { ToastProvider } from '@/ui';
import { FeatureRegistryProvider, useFeatures } from '../context';
import { features } from '../registry';
import { MarsPage } from './MarsPage';
import MarsSettings from './MarsSettings';
import { marsSearchProvider } from './search';
import { endCheckin, pauseCheckin, resumeCheckin, startCheckin, undoEnd } from './store';

const T0 = Date.parse('2026-12-10T14:00:00.000Z');
const MIN = 60_000;

beforeEach(async () => {
  await clearLocalData();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const enable = () => put('settings', { value: true }, { id: marsSettings.enabled.key });

const wrap = (ui: React.ReactNode, path = '/mars') =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </ToastProvider>,
  );

const checkins = () => reader.list('marsCheckins');

describe('MARS page', () => {
  it('starts, pauses, resumes and ends a net; hours round up', async () => {
    await enable();
    const user = userEvent.setup();
    wrap(<MarsPage />);
    await user.click(await screen.findByRole('button', { name: '6TX1' }));
    await user.type(screen.getByLabelText('Freq (optional)'), '5.4 MHz');
    await user.click(screen.getByRole('switch', { name: 'NCS' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(async () => expect(await checkins()).toHaveLength(1));
    expect((await checkins())[0]).toMatchObject({
      net: '6TX1',
      freq: '5.4 MHz',
      ncs: true,
      startedAt: '2026-12-10T14:00:00.000Z',
      endedAt: null,
    });

    vi.setSystemTime(T0 + 20 * MIN);
    await user.click(await screen.findByRole('button', { name: 'Pause' }));
    vi.setSystemTime(T0 + 30 * MIN);
    await user.click(await screen.findByRole('button', { name: 'Resume' }));
    await user.click(screen.getByRole('button', { name: 'One more message' }));
    await user.click(screen.getByRole('button', { name: 'One more message' }));
    vi.setSystemTime(T0 + 61 * MIN);
    await user.click(screen.getByRole('button', { name: 'End' }));

    await waitFor(async () => expect((await checkins())[0]?.endedAt).not.toBeNull());
    expect((await checkins())[0]).toMatchObject({
      endedAt: '2026-12-10T15:01:00.000Z',
      pausedMs: 10 * MIN,
      pausedAt: null,
      messages: 2,
    });
    // 51 minutes on the net → 0.9 h (always up)
    const list = await screen.findByRole('list', { name: 'Check-ins' });
    expect(within(list).getByText('0.9 h')).toBeInTheDocument();
    const totals = screen.getByLabelText('Totals');
    expect(totals).toHaveTextContent(/Hours\s*0\.9/);
    expect(totals).toHaveTextContent(/Messages\s*2/);
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
  });

  it('exercise toggle swaps scheduled nets to their exercise names', async () => {
    await enable();
    const user = userEvent.setup();
    wrap(<MarsPage />);
    await user.click(await screen.findByRole('button', { name: '6TX2' }));
    await user.click(screen.getByRole('switch', { name: 'Exercise' }));
    expect(screen.getByLabelText('Net')).toHaveValue('6EX2');
    expect(screen.getByRole('button', { name: '6EX1' })).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Exercise' }));
    expect(screen.getByLabelText('Net')).toHaveValue('6TX2');
  });

  it('adds an entry by hand', async () => {
    await enable();
    const user = userEvent.setup();
    wrap(<MarsPage />);
    await user.click(await screen.findByRole('button', { name: 'Add' }));
    const form = await screen.findByRole('form', { name: 'Add check-in' });
    const f = within(form);
    await user.type(f.getByLabelText('Net'), 'Special');
    await user.clear(f.getByLabelText('Start (UTC)'));
    await user.type(f.getByLabelText('Start (UTC)'), '0100');
    await user.clear(f.getByLabelText('End (UTC)'));
    await user.type(f.getByLabelText('End (UTC)'), '0230');
    await user.type(f.getByLabelText('Messages'), '7');
    await user.click(f.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await checkins()).toHaveLength(1));
    expect((await checkins())[0]).toMatchObject({
      net: 'Special',
      startedAt: '2026-12-10T01:00:00.000Z',
      endedAt: '2026-12-10T02:30:00.000Z',
      messages: 7,
    });
    expect(await screen.findByText('1.5 h')).toBeInTheDocument();
  });

  it('shows a notice while switched off', async () => {
    wrap(<MarsPage />);
    expect(await screen.findByText('MARS net log is off')).toBeInTheDocument();
  });

  it('finds check-ins in search', async () => {
    await put('marsCheckins', {
      net: '6IX1',
      startedAt: '2026-12-10T01:00:00.000Z',
      endedAt: '2026-12-10T02:00:00.000Z',
    });
    const r = await marsSearchProvider.search('6ix', 5);
    expect(r[0]).toMatchObject({ title: '6IX1' });
    expect(r[0]!.subtitle).toContain('1.0 h');
  });
});

describe('MARS store', () => {
  it('Pause, Resume and End use the stored record, not a stale one', async () => {
    const info = { net: '6TX1', freq: '', exercise: false, ncs: false, ancs: false };
    const stale = await startCheckin(info, T0);
    await pauseCheckin(stale, T0 + 20 * MIN);
    await resumeCheckin(stale, T0 + 30 * MIN); // stale has no pausedAt: must re-read
    const done = await endCheckin(stale, { ...info, messages: 1, comment: '' }, T0 + 61 * MIN);
    expect(done).toMatchObject({ pausedMs: 10 * MIN, pausedAt: null, messages: 1 });
    // Ending twice keeps the first end.
    const again = await endCheckin(stale, { ...info, messages: 9, comment: '' }, T0 + 90 * MIN);
    expect(again.endedAt).toBe(done.endedAt);
    // Undo End from a stale copy still reads the stored record.
    const undone = await undoEnd(stale);
    expect(undone).toMatchObject({ endedAt: null, pausedAt: done.endedAt, messages: 1 });
    expect(await undoEnd(stale)).toMatchObject({ endedAt: null }); // second undo: no-op
  });
});

function NavLabels() {
  const { nav, commands, settingsPanels } = useFeatures();
  return (
    <div>
      <span data-testid="nav">{nav.map((n) => n.label).join(',')}</span>
      <span data-testid="cmds">{commands.map((c) => c.id).join(',')}</span>
      <span data-testid="panels">{settingsPanels.map((p) => p.id).join(',')}</span>
    </div>
  );
}

describe('MARS on/off', () => {
  it('is off by default and the settings switch shows it', async () => {
    const user = userEvent.setup();
    wrap(
      <FeatureRegistryProvider features={features}>
        <NavLabels />
        <MarsSettings />
      </FeatureRegistryProvider>,
      '/settings',
    );
    await screen.findByRole('switch', { name: 'Show the MARS net logger' });
    expect(screen.getByTestId('nav')).not.toHaveTextContent('MARS');
    expect(screen.getByTestId('cmds')).not.toHaveTextContent('mars.open');
    expect(screen.getByTestId('panels')).toHaveTextContent('mars');
    await user.click(screen.getByRole('switch', { name: 'Show the MARS net logger' }));
    await waitFor(() => expect(screen.getByTestId('nav')).toHaveTextContent('MARS'));
    expect(screen.getByTestId('cmds')).toHaveTextContent('mars.open');
    expect(await screen.findByLabelText('Nets')).toHaveValue('6TX1=6EX1, 6TX2=6EX2, 6IX1');
    await act(async () => {});
  });
});
