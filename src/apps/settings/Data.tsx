import { Download, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { diffDays, fmt, fmtAgo, toISO } from '@/core/dates';
import { moveToStorage } from '@/core/boot';
import { prefs, replacePrefs, resetPrefs } from '@/core/preferences';
import { starterSnapshot } from '@/core/schema';
import { compareBackup, mergeBackup, readBackup, type Backup } from '@/core/services/backup';
import { clearDrafts } from '@/core/services/drafts';
import { fmtBytes, requestPersistence, storageEstimate } from '@/core/services/files';
import { deletedRecords, emptyTrash, purge, restore } from '@/core/services/records';
import { hasSample } from '@/core/services/sample';
import { currentSnapshot, getAdapter, replaceEverything, saveAll, useData, useStorage } from '@/core/store';
import type { TableName } from '@/core/types';
import { exportBackup, lastBackup } from '@/features/backup';
import { chooseFiles } from '@/features/files';
import { removeExamples } from '@/features/examples';
import { Button, Checkbox, confirm, Dialog, Empty, IconButton, Segmented, toast } from '@/ui';
import { Group, Row } from './Row';

const NAME: Record<TableName, [string, string]> = { items: ['assignment, task or event', 'assignments, tasks and events'], notes: ['note', 'notes'], resources: ['file or link', 'files and links'], subjects: ['subject', 'subjects'], folders: ['folder', 'folders'], categories: ['category', 'categories'], itemTypes: ['type', 'types'], sessions: ['focus session', 'focus sessions'], revisions: ['note version', 'note versions'] };
export const count = (t: TableName, n: number) => `${n} ${NAME[t][n === 1 ? 0 : 1]}`;
const titleOf = (r: object) => ('title' in r && r.title ? String(r.title) : 'name' in r && r.name ? String(r.name) : 'Untitled');

export function ImportDialog({ backup, close, before, done }: { backup: Backup; close: () => void; /** Has to agree before anything changes. */ before?: () => Promise<boolean>; done?: (mode: 'merge' | 'replace') => void }) {
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [safety, setSafety] = useState(true);
  const s = backup.snapshot;
  const diff = useMemo(() => compareBackup(currentSnapshot(), s), [s]);
  const live = (t: TableName) => s[t].filter((r) => r.deletedAt === null).length;
  const run = async () => {
    setBusy(true);
    try {
      if (before && !(await before())) return setBusy(false);
      await saveAll();
      if (mode === 'replace') {
        // Without the safety copy there is no way back, so a failed one stops here.
        if (safety && !(await exportBackup('before-import'))) return setBusy(false);
        await replaceEverything(s, backup.blobs);
        clearDrafts();
        replacePrefs({ ...backup.prefs, entrance: { ...backup.prefs.entrance, pin: prefs().entrance.pin }, home: { ...backup.prefs.home, welcomed: true } });
      } else await mergeBackup(backup, getAdapter());
      close();
      done?.(mode);
      toast(mode === 'replace' ? 'Everything was replaced by the backup' : 'Backup combined with what was here');
    } catch (e) {
      setBusy(false);
      toast(`The import didn’t finish, and nothing was changed. ${e instanceof Error ? e.message : ''}`, { tone: 'error' });
    }
  };
  return (
    <>
      <div className="dialog-body stack">
        <p>From {backup.exportedAt ? fmt(toISO(new Date(backup.exportedAt)), { dateStyle: 'long' }) : 'an unknown date'}. It contains:</p>
        <ul className="contains">{(['items', 'notes', 'resources', 'subjects', 'folders', 'sessions'] as const).filter((t) => live(t)).map((t) => <li key={t}>{count(t, live(t))}</li>)}</ul>
        {backup.dropped > 0 && <p className="notice-box">{backup.dropped} damaged {backup.dropped === 1 ? 'entry was' : 'entries were'} left out.</p>}
        {backup.damagedFiles > 0 && <p className="notice-box">{backup.damagedFiles} {backup.damagedFiles === 1 ? 'file is' : 'files are'} damaged in this backup, so {backup.damagedFiles === 1 ? 'its contents were' : 'their contents were'} left out. If you have another copy of the backup, try that one.</p>}
        {backup.missingFiles > 0 && <p className="notice-box">{backup.missingFiles} {backup.missingFiles === 1 ? 'file is' : 'files are'} listed but missing from the backup.</p>}
        <div className="field"><span className="field-label">What should happen to what’s here now?</span><Segmented fill label="Import mode" value={mode} onChange={setMode} options={[{ value: 'merge', label: 'Keep it and combine' }, { value: 'replace', label: 'Replace it' }]} /></div>
        {mode === 'merge' ? (
          <div className="muted stack-sm"><p>If something exists in both places, the most recently edited copy is kept. Your preferences don’t change.</p>
            <p>{[diff.added && `${diff.added} added`, diff.updated && `${diff.updated} updated from the backup`, diff.kept && `${diff.kept} kept because yours ${diff.kept === 1 ? 'is' : 'are'} newer`, diff.deleted && `${diff.deleted} you’ve deleted since ${diff.deleted === 1 ? 'stays' : 'stay'} deleted`].filter(Boolean).join(', ') || 'Nothing would change'}.</p></div>
        ) : (
          <><p className="muted">Everything here now, including preferences, is replaced by the backup. This can’t be undone from inside StudyHub.</p>
            <label className="check-line"><Checkbox checked={safety} onChange={setSafety} label="Download a backup of what’s here first" /><span>Download a backup of what’s here first</span></label></>
        )}
      </div>
      <footer className="dialog-foot"><Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button><Button variant={mode === 'replace' ? 'danger' : 'primary'} disabled={busy} onClick={() => void run()}>{busy ? 'Importing…' : mode === 'merge' ? 'Combine' : 'Replace everything'}</Button></footer>
    </>
  );
}

/** Lets someone pick a backup and reads it. Null if they changed their mind or it isn't one. */
export const pickBackup = async (): Promise<Backup | null> => {
  const [file] = await chooseFiles('.zip,application/zip');
  if (!file) return null;
  try { return await readBackup(file); } catch (e) { toast(e instanceof Error ? e.message : 'That file couldn’t be read.', { tone: 'error' }); return null; }
};

export function StorageRows() {
  const state = useData();
  const [space, setSpace] = useState<{ usage: number; quota: number } | null>(null);
  const [safe, setSafe] = useState<boolean | null>(null);
  const store = useStorage();
  const files = Object.values(state.resources).reduce((n, r) => n + r.size, 0);
  useEffect(() => { void storageEstimate().then(setSpace); void navigator.storage?.persisted?.().then(setSafe); }, [state.resources, state.notes]);
  return (
    <>
        <Row label="Where your work is" hint={store.kind === 'memory' ? 'Only in this tab. It’s gone when the tab closes, because the browser isn’t allowing storage.' : 'In this browser, on this device. No other browser or device can see it, and clearing this site’s data deletes it.'}>
          {store.kind === 'memory' ? <><span className="chip alert">Not saved</span><Button size="sm" onClick={() => void moveToStorage().then(() => toast('Storage works again. Everything is saved in this browser.'), () => toast('The browser still isn’t allowing it.', { tone: 'error' }))}>Try again</Button></> : <span className="chip good">Saved</span>}
        </Row>
        {store.damaged > 0 && <p className="notice-box">{store.damaged} stored {store.damaged === 1 ? 'entry is' : 'entries are'} damaged and can’t be shown. If something is missing, import your latest backup and choose “Keep it and combine”.</p>}
        <Row label="Used by StudyHub" hint={space?.quota ? `This browser allows up to about ${fmtBytes(space.quota)}` : undefined} stack>
          {space ? <div className="storage"><strong>{fmtBytes(space.usage)}</strong><div className="meter" role="img" aria-label={`${fmtBytes(space.usage)} used`}><i style={{ width: `${Math.max(0.6, Math.min(100, (space.usage / (space.quota || 1)) * 100))}%` }} /></div></div> : <span className="muted">This browser doesn’t report storage use.</span>}
          <p className="muted small">{[count('items', Object.values(state.items).filter((r) => r.deletedAt === null).length), count('notes', Object.values(state.notes).filter((r) => r.deletedAt === null).length), count('resources', Object.values(state.resources).filter((r) => r.deletedAt === null).length)].join(', ')}.{files > 0 && ` Files take up ${fmtBytes(files)}.`}</p>
        </Row>
        {store.kind === 'indexeddb' && <Row label="Protected from cleanup" hint={safe ? 'The browser won’t clear this data to free up space.' : 'When a disk is nearly full, browsers can clear site data. Protection asks yours not to.'}>{safe ? <span className="chip good">On</span> : <Button size="sm" onClick={async () => { const ok = await requestPersistence(); setSafe(ok); if (!ok) toast('The browser declined for now. Installing StudyHub or using it more often usually changes that. Backups protect you either way.'); }}>Turn on</Button>}</Row>}
    </>
  );
}

export function RecentlyDeleted({ onChange }: { onChange?: (what: 'restore' | 'empty') => void }) {
  const state = useData();
  const [showAll, setShowAll] = useState(false);
  const deleted = deletedRecords(state).filter((d) => d.table !== 'revisions');
  return (
    <>
        {deleted.length ? <>{(showAll ? deleted : deleted.slice(0, 6)).map(({ table, record }) => (
          <div key={`${table}/${record.id}`} className="sort-row"><div className="main"><span className="truncate">{titleOf(record)}</span><span className="muted small">{NAME[table][0].replace('assignment, task or event', 'item')}, {30 - Math.min(30, diffDays(toISO(new Date(record.deletedAt!)), toISO(new Date())))} days left</span></div><Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => void restore([{ table, id: record.id }]).then(() => { onChange?.('restore'); toast(`Restored “${titleOf(record)}”${table === 'folders' ? ' and what was deleted with it' : ''}`); }, () => {})}>Restore</Button><IconButton small icon={Trash2} label={`Delete ${titleOf(record)} permanently`} onClick={async () => { if (await confirm({ title: `Delete “${titleOf(record)}” permanently?`, body: 'It can’t be restored after this.', action: 'Delete permanently', danger: true })) void purge(table, record.id); }} /></div>
        ))}<div className="set-actions">{deleted.length > 6 && <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${deleted.length}`}</Button>}<Button size="sm" onClick={async () => { if (await confirm({ title: 'Empty Recently deleted?', body: `${deleted.length} deleted ${deleted.length === 1 ? 'item' : 'items'} will be removed for good, including any files.`, action: 'Empty', danger: true })) void emptyTrash().then(() => onChange?.('empty'), () => {}); }}>Empty</Button></div></> : <Empty title="Nothing here">Things you delete can be restored from here.</Empty>}
    </>
  );
}

export function Data() {
  const state = useData();
  const [backup, setBackup] = useState<Backup | null>(null);
  const last = lastBackup();
  const clearAll = async () => {
    const ok = await confirm({ title: 'Delete everything?', danger: true, action: 'Delete everything', typeToConfirm: 'delete', body: 'This permanently deletes every assignment, note, file and subject in this browser. It can’t be undone. Export a backup first if you might want any of it.' });
    if (!ok) return;
    try {
      await replaceEverything(starterSnapshot(), new Map());
      clearDrafts();
      toast('Everything was deleted');
    } catch { toast('Nothing was deleted, because the browser refused the change. Try again.', { tone: 'error' }); }
  };
  return (
    <>
      <Group title="Backup" about="A backup is a regular .zip with your records, preferences and original files. PINs aren’t included.">
        <Row label="Export" hint={last ? `Last backup: ${fmtAgo(last)}` : 'You haven’t made a backup yet'}><Button icon={Download} variant="primary" onClick={() => void exportBackup()}>Export backup</Button></Row>
        <Row label="Import" hint="You’ll see what’s inside before anything changes"><Button icon={Upload} onClick={() => void pickBackup().then((b) => b && setBackup(b))}>Choose a backup</Button></Row>
      </Group>
      <Group title="Storage">
        <StorageRows />
      </Group>
      <Group title="Recently deleted" about="Kept for 30 days, then removed for good.">
        <RecentlyDeleted />
      </Group>
      <Group title="Start over">
        {hasSample(state) && <Row label="Example data" hint="Removes the example semester and leaves your own work alone."><Button onClick={() => void removeExamples()}>Remove examples</Button></Row>}
        <Row label="Preferences" hint="Back to the original look and behavior. Your work isn’t touched."><Button onClick={async () => { if (await confirm({ title: 'Reset preferences?', body: 'Theme, layout, widgets and app settings go back to how they started. Your name, assignments, notes and files stay.', action: 'Reset' })) { const before = prefs(); resetPrefs(); toast('Preferences reset', { action: { label: 'Undo', run: () => replacePrefs(before) } }); } }}>Reset preferences</Button></Row>
        <Row label="All data" hint="Deletes everything you’ve made in this browser"><Button variant="danger" onClick={() => void clearAll()}>Delete everything</Button></Row>
      </Group>
      <Dialog open={!!backup} onClose={() => setBackup(null)} title="Import this backup?">{backup && <ImportDialog backup={backup} close={() => setBackup(null)} />}</Dialog>
    </>
  );
}
