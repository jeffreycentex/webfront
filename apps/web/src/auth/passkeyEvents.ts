/**
 * "The account's passkeys changed" (added, renamed, removed), with the new count, so other
 * parts of the open Settings page (Finance lock) update without a reload.
 */
const EVENT = 'webfront:passkeys-changed';

export function notifyPasskeysChanged(count: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<number>(EVENT, { detail: count }));
}

export function onPasskeysChanged(listener: (count: number) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (e: Event) => listener((e as CustomEvent<number>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
