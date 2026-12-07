import { describe, expect, it } from 'vitest';
import { formatLinkLine, insertLink } from './linkCapture';

const L = '- [ ] [New](https://n.test/) · 2026-12-06';

describe('formatLinkLine', () => {
  it('builds a task-list line with date and note', () => {
    expect(
      formatLinkLine({
        url: 'https://a.test/x',
        title: 'A  page',
        date: '2026-12-06',
        note: 'read\nlater',
      }),
    ).toBe('- [ ] [A page](https://a.test/x) · 2026-12-06 — read later');
  });

  it('escapes brackets and backslashes from the (untrusted) title', () => {
    expect(
      formatLinkLine({ url: 'https://a.test/', title: '[x](javascript:alert(1)) \\', date: 'd' }),
    ).toBe('- [ ] [\\[x\\](javascript:alert(1)) \\\\](https://a.test/) · d');
  });

  it('uses the <url> form for URLs with parentheses and falls back to the URL as title', () => {
    expect(formatLinkLine({ url: 'https://w.test/A_(b)', title: ' ', date: 'd' })).toBe(
      '- [ ] [https://w.test/A_(b)](<https://w.test/A_(b)>) · d',
    );
  });
});

describe('insertLink', () => {
  it('appends to the list in the Links section, before the next heading', () => {
    const body =
      '# Notes\n\nIntro.\n\n## Links\n\n- [x] [Old](https://o.test/)\n\n## Later\n\nText\n';
    const r = insertLink(body, L);
    expect(r.placement).toBe('section');
    expect(r.body).toBe(
      `# Notes\n\nIntro.\n\n## Links\n\n- [x] [Old](https://o.test/)\n${L}\n\n## Later\n\nText\n`,
    );
  });

  it('matches the heading case-insensitively, with a colon, at any level, and runs to EOF', () => {
    const r = insertLink('### links:\n- a\n  more about a\n', L);
    expect(r.body).toBe(`### links:\n- a\n  more about a\n${L}\n`);
  });

  it('includes deeper subsections but stops at a same-level heading', () => {
    const r = insertLink('## Links\n- a\n### Sub\n- b\n## Other\n', L);
    expect(r.body).toBe(`## Links\n- a\n### Sub\n- b\n${L}\n\n## Other\n`);
  });

  it('fills an empty Links section and separates a paragraph from the new item', () => {
    expect(insertLink('## Links\n## Next', L).body).toBe(`## Links\n${L}\n\n## Next`);
    expect(insertLink('## Links\nSome text.\n', L).body).toBe(`## Links\nSome text.\n\n${L}\n`);
  });

  it('ignores a Links heading inside a code fence and appends at the bottom', () => {
    const body = '```md\n## Links\n```\n\nEnd of page.\n\n\n';
    const r = insertLink(body, L);
    expect(r.placement).toBe('bottom');
    expect(r.body).toBe(`\`\`\`md\n## Links\n\`\`\`\n\nEnd of page.\n\n${L}\n`);
  });

  it('continues a list at the bottom and handles an empty page', () => {
    expect(insertLink('Intro\n\n- one\n', L).body).toBe(`Intro\n\n- one\n${L}\n`);
    expect(insertLink('', L)).toEqual({ body: `${L}\n`, placement: 'bottom' });
  });

  it('does not treat "Links to read" as the Links section', () => {
    expect(insertLink('## Links to read\n- a\n', L).placement).toBe('bottom');
  });
});
