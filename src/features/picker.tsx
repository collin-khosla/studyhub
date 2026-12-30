import { FileUp, NotebookPen, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { create } from 'zustand';
import { search } from '@/core/services/search';
import { liveSubjects, useData } from '@/core/store';
import type { ID } from '@/core/types';
import { AppIcon, Button, cx, Dialog, Empty, SearchField } from '@/ui';
import { chooseFiles, FileGlyph, upload } from './files';

/** "Choose a note / file / assignment to link" - one dialog for every relationship in the app. */
type Kind = 'resources' | 'notes' | 'items';
interface Request { kind: Kind; exclude: ID[]; resolve: (id: ID | null) => void }
const usePicker = create<{ req: Request | null }>()(() => ({ req: null }));
export const pickRecord = (kind: Kind, exclude: ID[] = []) => new Promise<ID | null>((resolve) => usePicker.setState({ req: { kind, exclude, resolve } }));

const COPY = {
  resources: { title: 'Attach from Course Archive', find: 'Search files and links', app: 'archive', none: 'Nothing in Course Archive matches. Upload a file to attach it.' },
  notes: { title: 'Link a note', find: 'Search notes', app: 'notes', none: 'No notes match.' },
  items: { title: 'Link an assignment or event', find: 'Search assignments and events', app: 'calendar', none: 'Nothing matches.' },
} as const;

function Body({ req, done }: { req: Request; done: (id: ID | null) => void }) {
  const [q, setQ] = useState('');
  const state = useData();
  const rows = useMemo(() => {
    const ok = (id: ID) => !req.exclude.includes(id);
    if (q.trim()) return search(state, q, 200).filter((h) => h.table === req.kind && ok(h.id)).slice(0, 30).map((h) => ({ id: h.id, title: h.title, detail: `${h.label}${h.detail ? ` · ${h.detail}` : ''}` }));
    return (Object.values(state[req.kind]) as { id: ID; deletedAt: number | null; updatedAt: number; title?: string; name?: string; subjectId: ID | null }[])
      .filter((r) => r.deletedAt === null && ok(r.id)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30)
      .map((r) => ({ id: r.id, title: r.title || r.name || 'Untitled note', detail: liveSubjects(state)[r.subjectId ?? '']?.name ?? '' }));
  }, [q, state, req]);
  const copy = COPY[req.kind];
  return (
    <>
      <div className="dialog-body picker">
        <SearchField value={q} onChange={setQ} label={copy.find} autoFocus />
        {rows.length ? (
          <ul>{rows.map((r) => (
            <li key={r.id}><button type="button" className="pick-row" onClick={() => done(r.id)}>
              {req.kind === 'resources' ? <FileGlyph resource={state.resources[r.id]} /> : <AppIcon id={copy.app} size={26} />}
              <span className="truncate"><strong>{r.title}</strong><small>{r.detail}</small></span>
            </button></li>
          ))}</ul>
        ) : <Empty icon={req.kind === 'notes' ? NotebookPen : Search} title="Nothing to show">{copy.none}</Empty>}
      </div>
      {req.kind === 'resources' && (
        <footer className="dialog-foot"><Button icon={FileUp} onClick={async () => { const r = await upload(await chooseFiles()); if (r.added[0]) done(r.added[0].id); }}>Upload a file</Button></footer>
      )}
    </>
  );
}
export function PickerHost() {
  const req = usePicker((s) => s.req);
  const [shown, setShown] = useState(req);
  if (req && req !== shown) setShown(req);
  const done = (id: ID | null) => { req?.resolve(id); usePicker.setState({ req: null }); };
  if (!shown) return null;
  return <Dialog open={!!req} onClose={() => done(null)} title={COPY[shown.kind].title} width={520} className={cx('picker-dialog')}><Body key={String(!!req)} req={shown} done={done} /></Dialog>;
}
