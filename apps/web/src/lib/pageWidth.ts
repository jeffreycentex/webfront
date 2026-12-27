/**
 * Page width, a per-device choice (Settings, Appearance). Full width (the default) lifts the
 * reading-width cap that pages marked `wf-page` otherwise have; Comfortable keeps each page's
 * own cap. Applied as `data-page-width` on <html> (styles/index.css).
 */

export type PageWidth = 'full' | 'comfortable';

export const PAGE_WIDTH_KEY = 'wf.pageWidth';

export function readPageWidth(): PageWidth {
  try {
    return localStorage.getItem(PAGE_WIDTH_KEY) === 'comfortable' ? 'comfortable' : 'full';
  } catch {
    return 'full';
  }
}

export function applyPageWidth(width: PageWidth = readPageWidth()): void {
  document.documentElement.dataset.pageWidth = width;
}

export function setPageWidth(width: PageWidth): void {
  try {
    localStorage.setItem(PAGE_WIDTH_KEY, width);
  } catch {
    /* blocked: still applies to this tab */
  }
  applyPageWidth(width);
}

/** Apply now, and follow changes made in other tabs. */
export function initPageWidth(): void {
  applyPageWidth();
  window.addEventListener('storage', (e) => {
    if (e.key === PAGE_WIDTH_KEY || e.key === null) applyPageWidth();
  });
}
