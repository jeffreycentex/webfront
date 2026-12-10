import { z } from 'zod';
import { isoDateTimeSchema } from '../record.js';
import { defineSetting } from './settings.js';
import { notesField, shortTextField } from './common.js';

/**
 * MARS net log (Military Auxiliary Radio System): one record per net check-in. Optional
 * feature, OFF by default (`marsSettings.enabled`).
 *
 * All times are UTC ISO instants. A check-in is RUNNING while `endedAt` is null; Start, Pause,
 * Resume and End write to that record, so a session survives reloads and can be ended on
 * another device. Time on the net = endedAt − startedAt − pausedMs (see the web feature's
 * logic for the rounding: always UP to the next 0.1 hour).
 */

export const MAX_MARS_MESSAGES = 100_000;
/** Paused time is capped at a week (anything larger is a data error). */
export const MAX_MARS_PAUSED_MS = 7 * 24 * 3_600_000;

export const marsCheckinFields = z.object({
  /** Net name ("6TX1", "6EX1" during an exercise, or anything for an unscheduled net). */
  net: shortTextField.default(''),
  startedAt: isoDateTimeSchema,
  /** null = still running. */
  endedAt: isoDateTimeSchema.nullable().default(null),
  /** Total of finished pauses, in milliseconds. */
  pausedMs: z.int().min(0).max(MAX_MARS_PAUSED_MS).default(0),
  /** Set while paused: when the current pause began. */
  pausedAt: isoDateTimeSchema.nullable().default(null),
  messages: z.int().min(0).max(MAX_MARS_MESSAGES).default(0),
  /** Was Net Control Station. */
  ncs: z.boolean().default(false),
  /** Was Alternate Net Control Station. */
  ancs: z.boolean().default(false),
  /** Exercise net. */
  exercise: z.boolean().default(false),
  /** Frequency, free text ("5.4035 MHz"). */
  freq: shortTextField.default(''),
  comment: notesField.default(''),
});

export const marsSettings = {
  /** Show the MARS logger (nav, search, commands). Off by default. */
  enabled: defineSetting('mars.enabled', z.boolean(), false),
  /**
   * Net presets, comma or newline separated. `NAME=EXERCISE` gives the name used when the
   * Exercise toggle is on ("6TX1=6EX1").
   */
  nets: defineSetting('mars.nets', z.string().max(2000), '6TX1=6EX1, 6TX2=6EX2, 6IX1'),
} as const;
