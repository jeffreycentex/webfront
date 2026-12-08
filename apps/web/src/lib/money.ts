/**
 * US dollar amounts, stored as integer cents (never floats).
 */

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** "$1,234.56", "-$12.30". */
export function formatCents(cents: number): string {
  return USD.format(cents / 100);
}

/** Plain decimal for CSV: 1234.56, -12.3 → "-12.30" style precision as a number string. */
export function centsToDecimal(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const s = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  return neg ? `-${s}` : s;
}

/**
 * Parse typed money into cents: "12", "12.3", "$1,234.56", "-4.50", "(4.50)" (accounting
 * negative), " 12.345 " rounds half away from zero to 1235. Returns null when it is not a
 * number or has more than 2 decimals beyond rounding sense (anything after 3 decimals).
 */
export function parseCents(input: string): number | null {
  let s = input.trim().replace(/[\s,]/g, '');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-')) {
    neg = !neg;
    s = s.slice(1);
  }
  s = s.replace(/^\$/, '');
  if (s.startsWith('-')) {
    neg = !neg;
    s = s.slice(1);
  }
  if (!/^(\d+(\.\d{0,3})?|\.\d{1,3})$/.test(s)) return null;
  const [whole = '0', frac = ''] = s.split('.');
  const thousandths = Number(whole || '0') * 1000 + Number(frac.padEnd(3, '0'));
  if (!Number.isSafeInteger(thousandths)) return null;
  const cents = Math.round(thousandths / 10);
  return neg ? -cents : cents;
}
