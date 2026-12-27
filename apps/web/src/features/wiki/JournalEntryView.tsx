import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { PageView } from './components/PageView';
import type { WikiPage } from './data';
import { reconcileNow } from './runtime';

/**
 * A journal entry shown inside the Today page: the wiki's own page view (editor, preview,
 * history, links, conflicts), so the journal behaves exactly like the wiki. Loaded lazily by
 * the Today feature to keep the editor out of its first chunk.
 */
export default function JournalEntryView({
  page,
  pages,
  edit,
}: {
  page: WikiPage;
  pages: readonly WikiPage[];
  /** Open in the editor (today's entry) rather than reading view. */
  edit: boolean;
}) {
  const navigate = useNavigate();
  useEffect(() => {
    void reconcileNow();
  }, [page.id]);
  return (
    <PageView
      key={page.id}
      page={page}
      pages={pages}
      initialMode={edit ? 'split' : 'read'}
      onCreatePage={(title, parentId) => {
        const q = new URLSearchParams({ new: '1', title });
        if (parentId) q.set('parent', parentId);
        void navigate(`/wiki?${q}`);
      }}
    />
  );
}
