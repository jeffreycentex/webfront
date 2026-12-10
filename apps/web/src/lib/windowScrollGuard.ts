/**
 * Keeps the WINDOW scrolled to the top while the app shell is shown. Only <main> and the
 * sidebar are meant to scroll; the document can still be moved by the browser:
 * - iOS Safari pans the page to keep a focused field above the keyboard and does not always
 *   pan it back when the keyboard closes;
 * - the iOS home-screen app can come back from the app switcher with the page shifted down;
 * - an in-page link (#hash), scrollIntoView() or focus() scrolls every scrollable ancestor,
 *   including the document when it is even a few pixels taller than the window.
 * Once the window is off the top, overflow: hidden on <html> means the user cannot scroll it
 * back, so the app looks stuck. This puts it back, except while the user is typing (iOS needs
 * the pan then); it resets when typing ends.
 *
 * Returns a function that removes the listeners.
 */
export function guardWindowScroll(win: Window = window): () => void {
  const doc = win.document;
  const typing = () => {
    const el = doc.activeElement as HTMLElement | null;
    if (!el) return false;
    return (
      el.isContentEditable ||
      (el.tagName === 'INPUT' &&
        !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(
          (el as HTMLInputElement).type,
        )) ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT'
    );
  };
  const reset = () => {
    const se = doc.scrollingElement;
    if (
      win.scrollX !== 0 ||
      win.scrollY !== 0 ||
      (se && (se.scrollTop !== 0 || se.scrollLeft !== 0))
    ) {
      win.scrollTo(0, 0);
      if (se) {
        se.scrollTop = 0;
        se.scrollLeft = 0;
      }
    }
  };
  const onScroll = () => {
    if (!typing()) reset();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    // After the keyboard has closed / the view has settled.
    timer = setTimeout(() => {
      if (!typing()) reset();
    }, 250);
  };
  const onVisible = () => {
    if (doc.visibilityState === 'visible') later();
  };
  win.addEventListener('scroll', onScroll, { passive: true });
  doc.addEventListener('focusout', later);
  doc.addEventListener('visibilitychange', onVisible);
  win.addEventListener('pageshow', later);
  win.addEventListener('resize', later);
  win.addEventListener('orientationchange', later);
  win.visualViewport?.addEventListener('resize', later);
  reset();
  return () => {
    clearTimeout(timer);
    win.removeEventListener('scroll', onScroll);
    doc.removeEventListener('focusout', later);
    doc.removeEventListener('visibilitychange', onVisible);
    win.removeEventListener('pageshow', later);
    win.removeEventListener('resize', later);
    win.removeEventListener('orientationchange', later);
    win.visualViewport?.removeEventListener('resize', later);
  };
}
