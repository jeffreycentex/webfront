import { MAX_AMOUNT_CENTS } from '@webfront/shared';
import { parseCents } from '@/lib/money';
import { isValidDate } from './logic';

/** Form parsing and per-device preferences for the expenses page. */

export interface ExpenseDraft {
  date: string;
  what: string;
  where: string;
  amount: string;
  purpose: string;
  business: boolean;
  category: string;
  notes: string;
}

export interface ParsedExpense {
  date: string;
  what: string;
  where: string;
  amountCents: number;
  purpose: string;
  business: boolean;
  category: string;
  notes: string;
}

export type DraftErrors = Partial<Record<'date' | 'what' | 'amount', string>>;

/** Inline error for the amount box, or null when it is fine (empty is reported on submit). */
export function amountError(amount: string): string | null {
  if (!amount.trim()) return null;
  const cents = parseCents(amount);
  if (cents === null) return 'Enter an amount like 12.34';
  if (Math.abs(cents) > MAX_AMOUNT_CENTS) return 'Amount is too large';
  return null;
}

/** Validate a draft: the expense to save, or the errors to show. */
export function parseDraft(
  d: ExpenseDraft,
): { ok: true; value: ParsedExpense } | { ok: false; errors: DraftErrors } {
  const errors: DraftErrors = {};
  if (!isValidDate(d.date)) errors.date = 'Pick a date';
  const what = d.what.trim();
  if (!what) errors.what = 'What did you buy?';
  const amountMsg = d.amount.trim() ? amountError(d.amount) : 'Enter an amount';
  if (amountMsg) errors.amount = amountMsg;
  const cents = parseCents(d.amount);
  if (Object.keys(errors).length || cents === null) return { ok: false, errors };
  return {
    ok: true,
    value: {
      date: d.date,
      what,
      where: d.where.trim(),
      amountCents: cents,
      purpose: d.purpose.trim(),
      business: d.business,
      category: d.category.trim(),
      notes: d.notes.trim(),
    },
  };
}

/** Device-local (localStorage; cleared on sign-out with the other `webfront.*` keys). */
const BUSINESS_KEY = 'webfront.finance.lastBusiness';

export function readLastBusiness(): boolean {
  try {
    return localStorage.getItem(BUSINESS_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeLastBusiness(value: boolean): void {
  try {
    localStorage.setItem(BUSINESS_KEY, value ? '1' : '0');
  } catch {
    /* storage blocked: the default is fine */
  }
}
