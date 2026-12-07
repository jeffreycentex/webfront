/**
 * Adding a captured link to a wiki page body (save-this-page bookmarklet, "Save to: Wiki page").
 *
 * The link goes into the list under the page's first `Links` heading (any level, outside code
 * fences, case-insensitive, a trailing colon allowed). The section runs to the next heading of the
 * same or a higher level, so a link lands after the section's last line, including any deeper
 * subsections. Without such a heading the link goes to the bottom of the page.
 */

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/;
const LIST_ITEM = /^ {0,3}([-*+]|\d{1,9}[.)])[ \t]/;
/** A line indented under a list item (continuation or nested item). */
const LIST_CONTINUATION = /^(?: {2,}|\t)\S/;

export type LinkPlacement = 'section' | 'bottom';

export function isLinksHeading(text: string): boolean {
  return /^links:?$/i.test(text.trim());
}

/** Escape what would change the meaning of link text: backslashes and square brackets. */
export function escapeLinkText(text: string): string {
  return text.replace(/[\\[\]]/g, (c) => `\\${c}`);
}

/**
 * One Markdown task-list line: `- [ ] [Title](url) · 2026-12-06 — note`. The title and note
 * are flattened to one line and escaped (they come from the bookmarklet's query string). The
 * URL must already be a normalised http(s) URL; one with parentheses uses the `<url>` form.
 */
export function formatLinkLine(input: {
  url: string;
  title: string;
  date: string;
  note?: string;
}): string {
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  const title = escapeLinkText(flat(input.title) || input.url);
  const dest = /[()\s<>]/.test(input.url)
    ? `<${input.url.replace(/[<>\s]/g, encodeURIComponent)}>`
    : input.url;
  const note = input.note ? flat(input.note) : '';
  return `- [ ] [${title}](${dest}) · ${input.date}${note ? ` — ${escapeLinkText(note)}` : ''}`;
}

const isBlank = (l: string) => l.trim() === '';
const joinsList = (l: string) => LIST_ITEM.test(l) || LIST_CONTINUATION.test(l);

/** The body with `line` added (see the file comment for where), and where it went. */
export function insertLink(body: string, line: string): { body: string; placement: LinkPlacement } {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  let fence: { char: string; len: number } | null = null;
  let start = -1;
  let level = 0;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const f = FENCE.exec(l);
    if (f) {
      const mark = f[1]!;
      if (!fence) fence = { char: mark[0]!, len: mark.length };
      else if (mark[0] === fence.char && mark.length >= fence.len && l.trim() === mark)
        fence = null;
      continue;
    }
    if (fence) continue;
    const h = HEADING.exec(l);
    if (!h) continue;
    const lvl = h[1]!.length;
    if (start < 0) {
      if (isLinksHeading(h[2]!)) {
        start = i;
        level = lvl;
      }
    } else if (lvl <= level) {
      end = i;
      break;
    }
  }

  if (start >= 0) {
    let last = end - 1;
    while (last > start && isBlank(lines[last]!)) last--;
    const insert: string[] = [];
    if (last > start && !joinsList(lines[last]!)) insert.push('');
    insert.push(line);
    // Keep a blank line before whatever follows directly (the next heading).
    if (last + 1 < lines.length && !isBlank(lines[last + 1]!)) insert.push('');
    lines.splice(last + 1, 0, ...insert);
    return { body: lines.join('\n'), placement: 'section' };
  }

  while (lines.length > 0 && isBlank(lines[lines.length - 1]!)) lines.pop();
  if (lines.length > 0 && !joinsList(lines[lines.length - 1]!)) lines.push('');
  lines.push(line);
  return { body: lines.join('\n') + '\n', placement: 'bottom' };
}
