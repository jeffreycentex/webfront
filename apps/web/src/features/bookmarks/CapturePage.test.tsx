// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { reader } from '@/data';
import { CapturePage } from './CapturePage';

afterEach(cleanup);

function renderAt(search: string) {
  render(
    <MemoryRouter initialEntries={[`/capture${search}`]}>
      <CapturePage />
    </MemoryRouter>,
  );
}

describe('CapturePage (bookmarklet window: query string is attacker-controlled)', () => {
  it('drops a javascript: URL from the query string and renders the title as text', async () => {
    renderAt(
      `?url=${encodeURIComponent('javascript:alert(1)')}&title=${encodeURIComponent('<img src=x onerror=alert(1)>')}`,
    );
    expect(screen.getByLabelText('Address')).toHaveValue('');
    expect(screen.getByLabelText('Title')).toHaveValue('<img src=x onerror=alert(1)>');
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('refuses to save a non-http(s) address typed into the field', async () => {
    const user = userEvent.setup();
    renderAt(`?url=${encodeURIComponent('https://example.com/')}&title=Example`);
    const address = screen.getByLabelText('Address');
    await user.clear(address);
    await user.type(address, 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/http/);
    const saved = await reader.list('bookmarks');
    expect(saved.some((b) => !/^https?:/.test(b.url))).toBe(false);
  });
});

describe('CapturePage: save to a wiki page', () => {
  it('adds the link under the Links section of the chosen page and remembers the choice', async () => {
    const user = userEvent.setup();
    localStorage.clear();
    const { createPage } = await import('../wiki/data');
    const page = await createPage({
      title: 'Reading',
      body: '# Reading\n\n## Links\n\n- [ ] [Old](https://old.test/)\n\n## Notes\n',
    });
    renderAt(
      `?url=${encodeURIComponent('https://new.test/a')}&title=${encodeURIComponent('[New] page')}`,
    );
    await user.click(screen.getByRole('radio', { name: 'Wiki page' }));
    expect(screen.getByRole('heading', { name: 'Save link to wiki' })).toBeInTheDocument();
    await user.selectOptions(await screen.findByLabelText('Wiki page'), page.id);
    await user.type(screen.getByLabelText('Note'), 'compare with NAS');
    // Save waits for the wiki page list to load.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Added under Links on Reading')).toBeInTheDocument();
    const saved = await reader.get('wikiPages', page.id);
    expect(saved?.body).toMatch(
      /- \[ \] \[Old\]\(https:\/\/old\.test\/\)\n- \[ \] \[\\\[New\\\] page\]\(https:\/\/new\.test\/a\) · \d{4}-\d{2}-\d{2} — compare with NAS\n\n## Notes/,
    );
    expect(localStorage.getItem('wf.capture.target')).toBe('wiki');
    expect(localStorage.getItem('wf.capture.wikiPage')).toBe(page.id);
    expect((await reader.list('bookmarks')).some((b) => b.url === 'https://new.test/a')).toBe(
      false,
    );
  });

  it('creates a "To investigate" page when the wiki is empty of a match and none is chosen', async () => {
    const user = userEvent.setup();
    localStorage.clear();
    localStorage.setItem('wf.capture.target', 'wiki');
    localStorage.setItem('wf.capture.wikiPage', '__new');
    renderAt(`?url=${encodeURIComponent('https://x.test/')}&title=X`);
    expect(screen.getByLabelText('New page title')).toHaveValue('To investigate');
    // Save waits for the wiki page list to load.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Added to the bottom of To investigate')).toBeInTheDocument();
    const pages = await reader.list('wikiPages');
    const created = pages.find((p) => p.title === 'To investigate');
    expect(created?.body).toMatch(/^- \[ \] \[X\]\(https:\/\/x\.test\/\) · /);
  });
});
