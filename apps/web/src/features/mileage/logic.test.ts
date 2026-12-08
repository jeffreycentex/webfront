import { describe, expect, it } from 'vitest';
import { toCsv } from '@/lib/csv';
import {
  amountCents,
  buildCsvRows,
  csvFilename,
  defaultRouteName,
  draftFromRates,
  entryMiles,
  formatMiles,
  formatRate,
  matchScore,
  milesError,
  oneWayMiles,
  parseMiles,
  parseRate,
  periodTotals,
  purposeSuggestions,
  ratesFromDraft,
  sumMiles,
  tripFromRoute,
  tripsInPeriod,
  validateRates,
} from './logic';

const DEC = { kind: 'month', year: 2026, month: 12 } as const;
const Y2026 = { kind: 'year', year: 2026 } as const;

const trip = (date: string, miles: number, extra: Record<string, unknown> = {}) => ({
  id: `id-${date}-${miles}`,
  date,
  from: 'New Braunfels',
  to: 'Business Office',
  miles,
  purpose: 'Clinic',
  roundTrip: false,
  ...extra,
});

describe('miles', () => {
  it('parses "32", "32.5", ".5" and "1,204.3"; rejects junk and out-of-range values', () => {
    expect(parseMiles('32')).toBe(32);
    expect(parseMiles(' 32.5 ')).toBe(32.5);
    expect(parseMiles('.5')).toBe(0.5);
    expect(parseMiles('1,204.3')).toBe(1204.3);
    expect(parseMiles('32.25')).toBe(32.3);
    expect(parseMiles('0')).toBe(0);
    expect(parseMiles('100000')).toBe(100000);
    expect(parseMiles('100000.1')).toBeNull();
    expect(parseMiles('-1')).toBeNull();
    expect(parseMiles('abc')).toBeNull();
    expect(parseMiles('')).toBeNull();
    expect(milesError('')).toMatch(/Enter the miles/);
    expect(milesError('x')).toMatch(/0 to 100,000/);
    expect(milesError('32')).toBeNull();
  });

  it('doubles for a round trip and halves back', () => {
    expect(entryMiles(32, true)).toBe(64);
    expect(entryMiles(16.3, true)).toBe(32.6);
    expect(entryMiles(32, false)).toBe(32);
    expect(oneWayMiles(64, true)).toBe(32);
    expect(oneWayMiles(65, true)).toBe(32.5);
  });

  it('sums without float drift', () => {
    expect(sumMiles([{ miles: 0.1 }, { miles: 0.2 }])).toBe(0.3);
    expect(sumMiles(Array.from({ length: 10 }, () => ({ miles: 0.1 })))).toBe(1);
    expect(formatMiles(1204.3)).toBe('1,204.3');
    expect(formatMiles(32)).toBe('32');
  });
});

describe('logging from a route', () => {
  const route = {
    id: 'r1',
    from: 'New Braunfels',
    to: 'Business Office',
    miles: 32,
    defaultPurpose: 'Clinic',
  };
  it('copies from, to, miles and purpose, and records the route id', () => {
    expect(tripFromRoute(route, '2026-12-07')).toEqual({
      date: '2026-12-07',
      from: 'New Braunfels',
      to: 'Business Office',
      miles: 32,
      purpose: 'Clinic',
      roundTrip: false,
      routeId: 'r1',
      notes: '',
    });
    expect(tripFromRoute(route, '2026-12-07', true)).toMatchObject({ miles: 64, roundTrip: true });
  });
  it('names a typed route "From → To"', () => {
    expect(defaultRouteName(' New Braunfels ', 'Business Office')).toBe(
      'New Braunfels → Business Office',
    );
    expect(defaultRouteName('Home', '')).toBe('Home');
    expect(defaultRouteName('', '')).toBe('Route');
  });
});

describe('totals and amounts', () => {
  it('computes cents with half-up rounding from integer tenths and milli-dollars', () => {
    expect(amountCents(32, 0.7)).toBe(2240);
    expect(amountCents(0.1, 0.725)).toBe(7); // 7.25 cents → 7
    expect(amountCents(0.3, 0.725)).toBe(22); // 21.75 → 22
    expect(amountCents(1.1, 0.655)).toBe(72); // 72.05 → 72
    expect(amountCents(10.1, 0.67)).toBe(677); // 676.7 → 677
    expect(amountCents(0, 0.7)).toBe(0);
  });

  it('totals a period, with an amount only when its year has a rate', () => {
    const trips = [trip('2026-12-01', 32), trip('2026-12-02', 64.1), trip('2026-12-03', 0.2)];
    expect(periodTotals(trips, DEC, {})).toEqual({
      count: 3,
      miles: 96.3,
      rate: null,
      amountCents: null,
    });
    expect(periodTotals(trips, DEC, { '2026': 0.725 })).toEqual({
      count: 3,
      miles: 96.3,
      rate: 0.725,
      amountCents: 6982, // 96.3 × 72.5 = 6981.75
    });
    expect(periodTotals(trips, DEC, { '2025': 0.7 }).amountCents).toBeNull();
  });

  it('lists the period newest first', () => {
    const list = [trip('2026-11-30', 1), trip('2026-12-01', 2), trip('2026-12-09', 3)];
    expect(tripsInPeriod(list, DEC).map((t) => t.date)).toEqual(['2026-12-09', '2026-12-01']);
    expect(tripsInPeriod(list, Y2026)).toHaveLength(3);
  });
});

describe('CSV rows', () => {
  const trips = [
    trip('2026-12-09', 64, { roundTrip: true }),
    trip('2026-12-01', 32),
    trip('2026-11-30', 10),
  ];

  it('without a rate: Date, From, To, Purpose, Miles, Round trip; ascending', () => {
    const { header, rows } = buildCsvRows(trips, DEC, {});
    expect(header).toEqual(['Date', 'From', 'To', 'Purpose', 'Miles', 'Round trip']);
    expect(rows).toEqual([
      ['2026-12-01', 'New Braunfels', 'Business Office', 'Clinic', 32, 'No'],
      ['2026-12-09', 'New Braunfels', 'Business Office', 'Clinic', 64, 'Yes'],
    ]);
  });

  it('with a rate: adds Rate and Amount as numbers (year view uses the year)', () => {
    const { header, rows } = buildCsvRows(trips, Y2026, { '2026': 0.7, '2025': 0.6 });
    expect(header).toEqual([
      'Date',
      'From',
      'To',
      'Purpose',
      'Miles',
      'Round trip',
      'Rate (USD/mi)',
      'Amount (USD)',
    ]);
    expect(rows.map((r) => r.slice(4))).toEqual([
      [10, 'No', 0.7, '7.00'],
      [32, 'No', 0.7, '22.40'],
      [64, 'Yes', 0.7, '44.80'],
    ]);
  });

  it('escapes text and guards against formulas', () => {
    const odd = [
      trip('2026-12-02', 5, { from: '=HYPERLINK("x")', to: 'Office, 2nd floor', purpose: 'a "b"' }),
    ];
    const { header, rows } = buildCsvRows(odd, DEC, { '2026': 0.7 });
    const text = toCsv(header, rows);
    expect(text).toContain('"\'=HYPERLINK(""x"")","Office, 2nd floor","a ""b""",5,No,0.7,3.50\r\n');
  });

  it('names the file by period', () => {
    expect(csvFilename(DEC)).toBe('mileage-2026-12.csv');
    expect(csvFilename(Y2026)).toBe('mileage-2026.csv');
  });
});

describe('rates', () => {
  it('parses dollars per mile with up to 3 decimals', () => {
    expect(parseRate('0.7')).toBe(0.7);
    expect(parseRate('$0.725')).toBe(0.725);
    expect(parseRate('.67')).toBe(0.67);
    expect(parseRate('0.7255')).toBeNull();
    expect(parseRate('11')).toBeNull();
    expect(parseRate('-1')).toBeNull();
    expect(parseRate('')).toBeNull();
    expect(formatRate(0.7)).toBe('$0.70');
    expect(formatRate(0.725)).toBe('$0.725');
  });

  it('validates years and duplicates', () => {
    const r = validateRates([
      { year: '2026', rate: '0.7' },
      { year: '26', rate: '0.7' },
      { year: '2025', rate: 'abc' },
      { year: '2024', rate: '0.6' },
      { year: '2024', rate: '0.6' },
    ]);
    expect(r.ok).toBe(false);
    expect(r.rows[0]).toEqual({});
    expect(r.rows[1]!.year).toBeTruthy();
    expect(r.rows[2]!.rate).toBeTruthy();
    expect(r.rows[3]!.year).toMatch(/twice/);
    expect(validateRates([{ year: '2026', rate: '0.725' }]).ok).toBe(true);
  });

  it('round-trips between the setting and editor rows', () => {
    const stored = { '2025': 0.67, '2026': 0.725 };
    const rows = draftFromRates(stored);
    expect(rows.map((r) => r.year)).toEqual(['2026', '2025']);
    expect(ratesFromDraft(rows)).toEqual(stored);
  });
});

describe('suggestions and search scoring', () => {
  it('suggests earlier purposes, most recent first, without duplicates', () => {
    const list = [
      { date: '2026-12-01', purpose: 'Clinic' },
      { date: '2026-12-05', purpose: 'Bank' },
      { date: '2026-12-03', purpose: 'clinic' },
      { date: '2026-12-04', purpose: '' },
    ];
    expect(purposeSuggestions(list, [{ defaultPurpose: 'Supplies' }])).toEqual([
      'Bank',
      'clinic',
      'Supplies',
    ]);
  });
  it('scores exact, prefix, word and contains matches', () => {
    expect(matchScore('Bank', 'bank')).toBe(1);
    expect(matchScore('Business Office', 'bus')).toBe(0.8);
    expect(matchScore('New Braunfels → Business Office', 'office')).toBe(0.6);
    expect(matchScore('Braunfels', 'aunf')).toBe(0.4);
    expect(matchScore('Braunfels', 'xyz')).toBe(0);
  });
});

describe('review fixes', () => {
  it('the period amount is the sum of the per-trip amounts the CSV shows', async () => {
    const { buildCsvRows } = await import('./logic');
    const DEC = { kind: 'month', year: 2026, month: 12 } as const;
    const trips = Array.from({ length: 20 }, (_, i) => ({
      id: `t${String(i).padStart(2, '0')}`,
      date: '2026-12-03',
      from: 'A',
      to: 'B',
      miles: 12.3,
      purpose: '',
      roundTrip: false,
      notes: '',
      routeId: null,
    }));
    const totals = periodTotals(trips, DEC, { '2026': 0.725 });
    const { rows } = buildCsvRows(trips as never, DEC, { '2026': 0.725 });
    const csvSum = rows.reduce((s, r) => s + Math.round(Number(r[r.length - 1]) * 100), 0);
    expect(totals.amountCents).toBe(csvSum);
    expect(totals.amountCents).toBe(20 * 892); // 12.3 × 0.725 = 8.9175 → $8.92 each
  });

  it('turning round trip on and off gives back the exact one-way distance', async () => {
    const { toggleRoundTrip, draftOneWayMiles } = await import('./TripFields');
    const d = {
      date: '2026-12-07',
      from: 'A',
      to: 'B',
      miles: '12.3',
      roundTrip: false,
      purpose: '',
      notes: '',
    };
    const on = toggleRoundTrip(d, true);
    expect(on.miles).toBe('24.6');
    expect(draftOneWayMiles(on, 24.6)).toBe(12.3);
    expect(toggleRoundTrip(on, false).miles).toBe('12.3');
    const odd = toggleRoundTrip({ ...d, miles: '12.3', roundTrip: true }, false);
    expect(odd.miles).toBe('6.2'); // typed as a round-trip total: halved and rounded
  });
});
