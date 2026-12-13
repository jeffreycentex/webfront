import { describe, expect, it } from 'vitest';
import {
  activeMs,
  buildCsvRows,
  checkinsInPeriod,
  draftFrom,
  draftInstants,
  entryErrors,
  fieldsFromDraft,
  formatClock,
  formatTenths,
  isExerciseNet,
  netForExercise,
  parseNetPresets,
  presetChoices,
  runningCheckin,
  tenthsOf,
  totals,
  type LoggedCheckin,
} from './logic';

const MIN = 60_000;
const at = (hhmm: string, day = '2026-12-10') => `${day}T${hhmm}:00.000Z`;

function checkin(over: Partial<LoggedCheckin> = {}): LoggedCheckin {
  return {
    id: over.id ?? Math.random().toString(36),
    net: '6TX1',
    startedAt: at('14:00'),
    endedAt: at('15:00'),
    pausedMs: 0,
    pausedAt: null,
    messages: 0,
    ncs: false,
    ancs: false,
    exercise: false,
    freq: '',
    comment: '',
    ...over,
  };
}

describe('time on the net', () => {
  it('rounds always up to the next 0.1 hour, by whole seconds', () => {
    expect(tenthsOf(0)).toBe(0);
    expect(tenthsOf(999)).toBe(0);
    expect(tenthsOf(1000)).toBe(1);
    expect(tenthsOf(6 * MIN)).toBe(1);
    expect(tenthsOf(6 * MIN + 500)).toBe(1);
    expect(tenthsOf(6 * MIN + 1000)).toBe(2);
    expect(tenthsOf(61 * MIN)).toBe(11);
    expect(formatTenths(11)).toBe('1.1');
    expect(formatTenths(0)).toBe('0.0');
  });

  it('subtracts finished and open pauses', () => {
    const c = checkin({ startedAt: at('14:00'), endedAt: at('15:00'), pausedMs: 10 * MIN });
    expect(activeMs(c)).toBe(50 * MIN);
    const running = checkin({
      endedAt: null,
      pausedMs: 5 * MIN,
      pausedAt: at('14:30'),
    });
    expect(activeMs(running, Date.parse(at('14:40')))).toBe(25 * MIN);
    expect(activeMs(checkin({ endedAt: null }), Date.parse(at('13:00')))).toBe(0);
  });

  it('formats a running clock', () => {
    expect(formatClock(0)).toBe('0:00:00');
    expect(formatClock(3_725_400)).toBe('1:02:05');
  });
});

describe('net presets', () => {
  const presets = parseNetPresets('6TX1=6EX1, 6TX2=6EX2\n6IX1, , 6tx1');
  it('parses names and exercise names, dropping blanks and duplicates', () => {
    expect(presets).toEqual([
      { name: '6TX1', exercise: '6EX1' },
      { name: '6TX2', exercise: '6EX2' },
      { name: '6IX1' },
    ]);
  });
  it('splits on the first = only', () => {
    expect(parseNetPresets('A=B=C, D=')).toEqual([{ name: 'A', exercise: 'B=C' }, { name: 'D' }]);
  });
  it('maps to and from exercise names', () => {
    expect(netForExercise('6TX1', true, presets)).toBe('6EX1');
    expect(netForExercise('6ex2', false, presets)).toBe('6TX2');
    expect(netForExercise('6IX1', true, presets)).toBe('6IX1');
    expect(netForExercise('Special', true, presets)).toBe('Special');
    expect(presetChoices(presets, true)).toEqual(['6EX1', '6EX2', '6IX1']);
    expect(isExerciseNet('6EX1', presets)).toBe(true);
    expect(isExerciseNet('6TX1', presets)).toBe(false);
  });
});

describe('months, totals and CSV (UTC)', () => {
  const dec = { kind: 'month', year: 2026, month: 12 } as const;
  const list = [
    checkin({ id: 'a', startedAt: at('14:00'), endedAt: at('15:01'), messages: 3, ncs: true }),
    checkin({ id: 'b', startedAt: at('23:30', '2026-12-31'), endedAt: at('00:15', '2027-01-01') }),
    checkin({ id: 'c', startedAt: at('01:00', '2027-01-01'), endedAt: at('02:00', '2027-01-01') }),
    checkin({ id: 'run', startedAt: at('16:00'), endedAt: null }),
  ];

  it('selects finished check-ins by UTC start date, newest first', () => {
    expect(checkinsInPeriod(list, dec).map((c) => c.id)).toEqual(['b', 'a']);
    expect(runningCheckin(list)?.id).toBe('run');
  });

  it('sums each entry rounded up', () => {
    // 1:01 → 1.1, 0:45 → 0.8
    expect(totals(checkinsInPeriod(list, dec))).toEqual({ count: 2, tenths: 19, messages: 3 });
  });

  it('builds oldest-first rows with a total row', () => {
    const { header, rows } = buildCsvRows(list, dec);
    expect(header[0]).toBe('Date (UTC)');
    expect(rows).toEqual([
      ['2026-12-10', '6TX1', '14:00', '15:01', 0, '1.1', 3, 'No', 'No', 'No', '', ''].map((v, i) =>
        i === 7 ? 'Yes' : v,
      ),
      ['2026-12-31', '6TX1', '23:30', '00:15', 0, '0.8', 0, 'No', 'No', 'No', '', ''],
      ['Total', '', '', '', '', '1.9', 3, '', '', '', '', ''],
    ]);
  });
});

describe('manual entries', () => {
  const base = draftFrom(null, new Date(at('14:07')));
  it('starts a blank draft at the current UTC time', () => {
    expect(base).toMatchObject({ date: '2026-12-10', start: '14:07', end: '14:07' });
  });

  it('rolls an end before the start to the next day', () => {
    expect(draftInstants({ date: '2026-12-10', start: '23:50', end: '00:20' })).toEqual({
      startedAt: at('23:50'),
      endedAt: at('00:20', '2026-12-11'),
      nextDay: true,
    });
  });

  it('validates and converts', () => {
    const d = {
      ...base,
      start: '14:00',
      end: '15:00',
      pausedMin: '10',
      messages: '4',
      net: ' 6TX2 ',
    };
    expect(entryErrors(d)).toEqual({});
    expect(fieldsFromDraft(d)).toMatchObject({
      net: '6TX2',
      startedAt: at('14:00'),
      endedAt: at('15:00'),
      pausedMs: 10 * MIN,
      messages: 4,
    });
    expect(entryErrors({ ...d, start: '25:00' }).start).toBeTruthy();
    expect(entryErrors({ ...d, pausedMin: '61' }).pausedMin).toBe('Longer than the net.');
    expect(entryErrors({ ...d, messages: '-1' }).messages).toBeTruthy();
  });

  it('round-trips an entry through a draft', () => {
    const c = checkin({ pausedMs: 5 * MIN, messages: 2, comment: 'x' });
    expect(fieldsFromDraft(draftFrom(c))).toMatchObject({
      startedAt: c.startedAt,
      endedAt: c.endedAt,
      pausedMs: c.pausedMs,
      messages: 2,
      comment: 'x',
    });
  });
});
