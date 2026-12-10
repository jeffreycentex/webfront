// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardWindowScroll } from './windowScrollGuard';

let y = 0;
let off: () => void;
let scrollTo: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  y = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  scrollTo = vi.fn(() => {
    y = 0;
  });
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  off = guardWindowScroll(window);
  scrollTo.mockClear();
});
afterEach(() => {
  off();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('guardWindowScroll', () => {
  it('puts a scrolled window back at the top', () => {
    y = 482; // e.g. an in-page link scrolled the document
    window.dispatchEvent(new Event('scroll'));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(window.scrollY).toBe(0);
  });

  it('leaves the window alone while the user types, and resets when typing ends', () => {
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    y = 180; // iOS panned the page above the keyboard
    window.dispatchEvent(new Event('scroll'));
    expect(scrollTo).not.toHaveBeenCalled();
    input.blur(); // focusout
    vi.advanceTimersByTime(300);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('resets when the app comes back to the front (iOS home-screen app)', () => {
    y = 95;
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(300);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('does nothing when the window is already at the top, and stops when removed', () => {
    window.dispatchEvent(new Event('scroll'));
    expect(scrollTo).not.toHaveBeenCalled();
    off();
    y = 50;
    window.dispatchEvent(new Event('scroll'));
    expect(scrollTo).not.toHaveBeenCalled();
    off = () => undefined;
  });
});
