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
 * Parse typed money into cents: "12", "12.3", "$1,234.56", "-4.50", "-$4.50", "$-4.50",
 * "(4.50)" (accounting negative); a third decimal rounds half away from zero ("0.105" → 11).
 * Commas are accepted only as thousands separators ("1,234"), never inside a number ("1,23").
 * Returns null for anything else, including inner spaces, two signs and more than 3 decimals.
 */
export function parseCents(input: string): number | null {
  let s = input.trim();
  if (!s) return null;
  let neg = false;
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) {
    neg = true;
    s = paren[1]!.trim();
  }
  // At most one minus, before or after the dollar sign.
  const m = /^(-?)(\$?)(-?)(.*)$/.exec(s)!;
  if (m[1] && m[3]) return null;
  if ((m[1] || m[3]) && neg) return null;
  if (m[1] || m[3]) neg = true;
  s = m[2] ? m[4]!.replace(/^ /, '') : m[4]!;
  if (!/^(\d{1,3}(,\d{3})+|\d+)?(\.\d{0,3})?$/.test(s) || !/\d/.test(s)) return null;
  const [whole = '', frac = ''] = s.replace(/,/g, '').split('.');
  const thousandths = Number(whole || '0') * 1000 + Number(frac.padEnd(3, '0'));
  if (!Number.isSafeInteger(thousandths)) return null;
  const cents = Math.round(thousandths / 10);
  if (cents === 0) return 0;
  return neg ? -cents : cents;
}
