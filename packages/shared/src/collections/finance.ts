import { z } from 'zod';
import { isoDateSchema } from '../record.js';
import { sortKeySchema } from '../sortKey.js';
import { defineSetting } from './settings.js';
import { nameField, notesField, nullableRef, shortTextField } from './common.js';

/**
 * Finance (expenses, behind the Finance screen lock) and Mileage (saved routes and logged trips,
 * not locked). Typed in by hand; no attachments. Amounts are US dollars.
 *
 * Dates are LOCAL calendar dates `YYYY-MM-DD` (zone-less, compared as strings), like task due
 * dates. Monthly and yearly CSV exports select by this field.
 */

/** Largest absolute amount accepted: $10,000,000.00. */
export const MAX_AMOUNT_CENTS = 1_000_000_000;
/** Largest distance accepted for one route or trip. */
export const MAX_MILES = 100_000;

export const expenseFields = z.object({
  /** When: local date of the purchase. */
  date: isoDateSchema,
  /** What was bought ("Printer paper"). */
  what: nameField,
  /** Where: merchant or place ("Office Depot, New Braunfels"). */
  where: shortTextField.default(''),
  /** How much, in cents (USD). Negative = refund or credit. Never a float. */
  amountCents: z.int().min(-MAX_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS),
  /** Why it was bought. */
  purpose: shortTextField.default(''),
  /** Counts as a business expense. */
  business: z.boolean().default(false),
  /** Free text ("Meals", "Supplies"); earlier values are suggested. '' = none. */
  category: shortTextField.default(''),
  notes: notesField.default(''),
});

/** A saved trip to pick when logging ("New Braunfels → Business Office", 32 mi). */
export const mileageRouteFields = z.object({
  name: nameField,
  from: shortTextField.default(''),
  to: shortTextField.default(''),
  /** One-way distance in miles, at most one decimal place. */
  miles: z.number().min(0).max(MAX_MILES),
  /** Purpose filled in when the route is picked. */
  defaultPurpose: shortTextField.default(''),
  sortKey: sortKeySchema,
});

/**
 * A logged trip. `from`, `to`, `miles` and `purpose` are COPIED from the route when logging, so
 * editing or deleting a route never changes past trips; `routeId` only records where it came
 * from (null = typed by hand, or the route was deleted).
 */
export const mileageTripFields = z.object({
  date: isoDateSchema,
  from: shortTextField.default(''),
  to: shortTextField.default(''),
  /** Total distance of this entry in miles (already doubled for a round trip), one decimal. */
  miles: z.number().min(0).max(MAX_MILES),
  purpose: shortTextField.default(''),
  routeId: nullableRef,
  /** The entry is there and back (informational; `miles` already includes both legs). */
  roundTrip: z.boolean().default(false),
  notes: notesField.default(''),
});

/** Round a distance to one decimal place (store and sum through this to avoid float drift). */
export function roundMiles(miles: number): number {
  return Math.round(miles * 10) / 10;
}

export const financeSettings = {
  /** Minutes without input before Finance locks again. */
  relockMinutes: defineSetting('finance.relockMinutes', z.int().min(1).max(240), 5),
  /** Only a passkey (Face ID / Touch ID / Windows Hello) unlocks; no password fallback. */
  requirePasskey: defineSetting('finance.requirePasskey', z.boolean(), false),
} as const;

export const YEAR_KEY_PATTERN = /^\d{4}$/;

export const mileageSettings = {
  /**
   * Reimbursement rate per year in dollars per mile (e.g. { "2026": 0.7 }), typed in by the
   * owner. When the trip's year has a rate, the CSV adds Rate and Amount columns.
   */
  rates: defineSetting(
    'mileage.rates',
    z.record(z.string().regex(YEAR_KEY_PATTERN), z.number().min(0).max(10)),
    {} as Record<string, number>,
  ),
} as const;
