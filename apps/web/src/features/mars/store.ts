import { patch, put, reader, remove, restore, type RecordOf } from '@/data';
import { fieldsFromDraft, type EntryDraft } from './logic';

/** Data writes for the MARS net log. Times are UTC ISO instants. */

export type MarsCheckin = RecordOf<'marsCheckins'>;

export interface SessionInfo {
  net: string;
  freq: string;
  exercise: boolean;
  ncs: boolean;
  ancs: boolean;
}

/** Details that can change while a net is running and are saved on End. */
export interface SessionDetails extends SessionInfo {
  messages: number;
  comment: string;
}

const nowIso = (now: number) => new Date(now).toISOString();

/**
 * The stored record, not the one last rendered: Pause, Resume and End pressed in quick
 * succession must each see the previous one's write.
 */
async function latest(c: MarsCheckin): Promise<MarsCheckin> {
  return (await reader.get('marsCheckins', c.id)) ?? c;
}

export function startCheckin(info: SessionInfo, now: number = Date.now()): Promise<MarsCheckin> {
  return put('marsCheckins', {
    net: info.net.trim(),
    freq: info.freq.trim(),
    exercise: info.exercise,
    ncs: info.ncs,
    ancs: info.ancs,
    startedAt: nowIso(now),
    endedAt: null,
    pausedAt: null,
    pausedMs: 0,
  });
}

export async function pauseCheckin(
  rendered: MarsCheckin,
  now: number = Date.now(),
): Promise<MarsCheckin> {
  const c = await latest(rendered);
  if (c.pausedAt || c.endedAt) return c;
  return patch('marsCheckins', c.id, { pausedAt: nowIso(now) });
}

/** Pause time so far including an open pause (ms). */
function pausedTotal(c: MarsCheckin, now: number): number {
  return c.pausedMs + (c.pausedAt ? Math.max(0, now - Date.parse(c.pausedAt)) : 0);
}

export async function resumeCheckin(
  rendered: MarsCheckin,
  now: number = Date.now(),
): Promise<MarsCheckin> {
  const c = await latest(rendered);
  if (!c.pausedAt || c.endedAt) return c;
  return patch('marsCheckins', c.id, { pausedMs: pausedTotal(c, now), pausedAt: null });
}

/** Save details during a running net (survive reloads, visible on other devices). */
export function saveDetails(c: MarsCheckin, d: Partial<SessionDetails>): Promise<MarsCheckin> {
  const fields: Partial<SessionDetails> = { ...d };
  if (fields.net !== undefined) fields.net = fields.net.trim();
  if (fields.freq !== undefined) fields.freq = fields.freq.trim();
  if (fields.comment !== undefined) fields.comment = fields.comment.trim();
  return patch('marsCheckins', c.id, fields);
}

/** End the net: closes an open pause and logs the entry. */
export async function endCheckin(
  rendered: MarsCheckin,
  d: SessionDetails,
  now: number = Date.now(),
): Promise<MarsCheckin> {
  const c = await latest(rendered);
  if (c.endedAt) return c;
  return patch('marsCheckins', c.id, {
    net: d.net.trim(),
    freq: d.freq.trim(),
    exercise: d.exercise,
    ncs: d.ncs,
    ancs: d.ancs,
    messages: d.messages,
    comment: d.comment.trim(),
    pausedMs: pausedTotal(c, now),
    pausedAt: null,
    endedAt: nowIso(Math.max(now, Date.parse(c.startedAt))),
  });
}

/** Undo End: back to running, paused from the moment it ended (Resume to carry on). */
export async function undoEnd(rendered: MarsCheckin): Promise<MarsCheckin> {
  const c = await latest(rendered);
  if (!c.endedAt) return c; // already running again
  return patch('marsCheckins', c.id, { endedAt: null, pausedAt: c.endedAt });
}

export function addEntry(d: EntryDraft): Promise<MarsCheckin> {
  return put('marsCheckins', fieldsFromDraft(d));
}

export function updateEntry(id: string, d: EntryDraft): Promise<MarsCheckin> {
  return patch('marsCheckins', id, fieldsFromDraft(d));
}

export const deleteCheckin = (id: string) => remove('marsCheckins', id);
export const restoreCheckin = (id: string) => restore('marsCheckins', id);
