// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import { BookmarkForm } from './BookmarkForm';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderForm() {
  render(
    <ToastProvider>
      <BookmarkForm open onClose={() => undefined} categories={[]} bookmarks={[]} tagColours={{}} />
    </ToastProvider>,
  );
}

describe('BookmarkForm title autofill', () => {
  it('fills the fetched title when the title field is not in use', async () => {
    let answer!: (r: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((r) => (answer = r))),
    );
    renderForm();
    const address = screen.getByLabelText('Address');
    fireEvent.change(address, { target: { value: 'https://example.com/' } });
    fireEvent.blur(address);
    await act(async () => answer(new Response(JSON.stringify({ title: 'Example Domain' }))));
    expect(screen.getByLabelText(/^Title/)).toHaveValue('Example Domain');
  });

  it('never writes into the title field while it has focus (typing would merge)', async () => {
    let answer!: (r: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((r) => (answer = r))),
    );
    renderForm();
    const address = screen.getByLabelText('Address');
    const title = screen.getByLabelText(/^Title/);
    fireEvent.change(address, { target: { value: 'https://example.com/' } });
    fireEvent.blur(address);
    title.focus();
    await act(async () => answer(new Response(JSON.stringify({ title: 'Example Domain' }))));
    expect(title).toHaveValue('');
    expect(title).toHaveAttribute('placeholder', 'Example Domain');
    fireEvent.change(title, { target: { value: 'My title' } });
    expect(title).toHaveValue('My title');
  });

  it('fills a held-back title when the field is left empty', async () => {
    let answer!: (r: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((r) => (answer = r))),
    );
    renderForm();
    const address = screen.getByLabelText('Address');
    const title = screen.getByLabelText(/^Title/);
    fireEvent.change(address, { target: { value: 'https://example.com/' } });
    fireEvent.blur(address);
    title.focus();
    await act(async () => answer(new Response(JSON.stringify({ title: 'Example Domain' }))));
    fireEvent.blur(title);
    expect(title).toHaveValue('Example Domain');
  });

  it('forgets a held-back title when the address changes', async () => {
    let answer!: (r: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((r) => (answer = r))),
    );
    renderForm();
    const address = screen.getByLabelText('Address');
    const title = screen.getByLabelText(/^Title/);
    fireEvent.change(address, { target: { value: 'https://a.example/' } });
    fireEvent.blur(address);
    title.focus();
    await act(async () => answer(new Response(JSON.stringify({ title: 'Page A' }))));
    expect(title).toHaveAttribute('placeholder', 'Page A');
    fireEvent.change(address, { target: { value: 'https://b.example/' } });
    expect(title).not.toHaveAttribute('placeholder', 'Page A');
    fireEvent.blur(title);
    expect(title).toHaveValue('');
  });
});
