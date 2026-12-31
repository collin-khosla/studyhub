import { ClipboardCopy, Download, FileCheck2, RefreshCw, RotateCcw, ScanSearch, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fmtAgo, toISO } from '@/core/dates';
import { clearStorageKeys, SANDBOX } from '@/core/env';
import { usePrefs } from '@/core/preferences';
import { DATA_VERSION, starterSnapshot } from '@/core/schema';
import { compareBackup, type Backup } from '@/core/services/backup';
import { browserName, buildReport, countData, offlineState, type OfflineState } from '@/core/services/diagnostics';
import { clearDrafts } from '@/core/services/drafts';
import { fmtBytes, saveAs, storageEstimate } from '@/core/services/files';
import { checkIntegrity, deleteLoose, recoverLoose, repairLinks, type IntegrityReport } from '@/core/services/integrity';
import { checkIndex, rebuildIndex, type IndexHealth } from '@/core/services/search';
import { deployment, type Deployment } from '@/core/state/admin';
import { logAdmin } from '@/core/state/adminLog';
import { clearErrors, useErrors } from '@/core/state/errors';
import { currentSnapshot, replaceEverything, useData, useStorage } from '@/core/store';
import { FAMILIES, themeName, type FamilyId, type Scheme } from '@/core/themes';
import { exportBackup, lastBackup } from '@/features/backup';
import { applyTheme, restoreThemeDefaults, ThemeGallery } from '@/features/ThemeGallery';
import { auditAll, readTokens, type ThemeResult } from '@/features/themeAudit';
import { usePwa } from '@/shell/pwa';
import { Button, Checkbox, confirm, Dialog, Empty, Segmented, Select, toast } from '@/ui';
import { count, ImportDialog, pickBackup, RecentlyDeleted, StorageRows } from '../Data';
import { Group, Row } from '../Row';
import { Reading } from '../sections';
import { Check, Facts, stillAdmin, when } from './parts';

const useOffline = () => { const [s, set] = useState<OfflineState | null>(null); useEffect(() => { void offlineState().then(set); }, []); return s; };
const useSpace = () => { const [s, set] = useState<Awaited<ReturnType<typeof storageEstimate>>>(null); const items = useData((d) => d.resources); useEffect(() => { void storageEstimate().then(set); }, [items]); return s; };
const useProtected = () => { const [s, set] = useState<boolean | null>(null); useEffect(() => { void navigator.storage?.persisted?.().then(set, () => {}); }, []); return s; };
const yes = (v: boolean | null | undefined, on: string, off: string) => (v === null || v === undefined ? null : v ? on : off);
const offlineText = (o: OfflineState | null) => (!o ? null : !o.supported ? 'Not supported by this browser' : !o.registered ? 'Not set up. That’s normal in development and on the very first visit.' : o.waiting ? 'Running, with an update waiting' : o.controls ? 'Running' : 'Set up, and used from the next visit on');

export function OverviewPanel() {
  const data = useData(), n = countData(data);
  const store = useStorage(), space = useSpace(), safe = useProtected(), offline = useOffline(), { installed, offlineReady } = usePwa();
  const { family, theme } = usePrefs((p) => p.appearance);
  const last = lastBackup();
  const [host, setHost] = useState<Deployment | null | 'asking'>('asking');
  useEffect(() => { void deployment().then(setHost); }, []);
  return (
    <>
      <Group title="In StudyHub now"><div>
        <ul className="tiles">{([['Tasks', n.tasks], ['Appointments', n.appointments], ['Events', n.events], ['Notes', n.notes], ['Files and links', n.files + n.links], ['Recently deleted', n.deleted]] as const).map(([k, v]) => <li key={k}><b className="num">{v.toLocaleString()}</b><span>{k}</span></li>)}</ul>
        <p className="muted small">A repeating item counts once.{n.examples > 0 && ` ${n.examples.toLocaleString()} of these records are examples.`}</p></div>
      </Group>
      <Group title="The app"><Facts rows={[
        ['Version', __APP_VERSION__], ['Build', __BUILD__.commit ? `${__BUILD__.commit}${__BUILD__.changed ? ', with changes that aren’t committed' : ''}${__BUILD__.date ? `, ${when(Date.parse(__BUILD__.date))}` : ''}` : null],
        ['Environment', SANDBOX ? 'Test environment' : host === 'asking' ? 'Asking the server…' : host ? { production: 'Production, on Vercel', preview: 'Preview, on Vercel', development: 'Vercel development', local: 'This computer' }[host.environment] ?? host.environment : null],
        ['Browser', browserName()], ['Theme', themeName(family, theme)],
        ['Installed as an app', yes(installed, 'Yes', 'No, running in a browser tab')], ['Service worker', offlineText(offline)], ['Works offline', yes(offlineReady, 'Yes', 'Not yet')],
      ]} />{host !== 'asking' && host?.shortPassword && <p className="notice-box">Your administrator password is shorter than 12 characters. It works, but a few unrelated words together would be much harder to guess.</p>}</Group>
      <Group title="Storage"><Facts rows={[
        ['Database', store.kind === 'memory' ? 'Not available. Nothing is being saved.' : store.damaged ? `Open, with ${count('items', store.damaged).replace(/ .*/, '')} unreadable records` : 'Open and working'], ['Waiting to be saved', store.pending ? String(store.pending) : 'Nothing'],
        ['Used', space ? fmtBytes(space.usage) : null], ['Allowed by the browser', space?.quota ? `About ${fmtBytes(space.quota)}` : null],
        ['Protected from cleanup', yes(safe, 'Yes', 'No')], ['Last backup', last ? `${fmtAgo(last)} (${when(last)})` : 'Never'],
      ]} /></Group>
    </>
  );
}

function BackupFacts({ backup }: { backup: Backup }) {
  const s = backup.snapshot, diff = compareBackup(currentSnapshot(), s);
  const wrong = backup.dropped + backup.damagedFiles + backup.missingFiles;
  return (
    <div className="dialog-body stack">
      <ul className="findings"><Check state={wrong ? 'warn' : 'ok'} name={wrong ? 'Readable, with something missing' : 'This backup is complete'}>{wrong ? [backup.dropped && `${backup.dropped} damaged records`, backup.damagedFiles && `${backup.damagedFiles} damaged files`, backup.missingFiles && `${backup.missingFiles} missing files`].filter(Boolean).join(', ') + '. Everything else can be restored.' : 'Every record can be read and every file matches its checksum. Nothing here was changed.'}</Check></ul>
      <Facts rows={[
        ['Made', backup.exportedAt ? when(Date.parse(backup.exportedAt)) : null], ['Data version', backup.about.dataVersion === DATA_VERSION ? `${DATA_VERSION}, current` : `${backup.about.dataVersion}, updated to ${DATA_VERSION} when imported`], ['Size', fmtBytes(backup.about.size)],
        ...(['items', 'notes', 'resources', 'subjects', 'folders', 'sessions', 'revisions'] as const).map((t): [string, string] => [{ items: 'Tasks and events', notes: 'Notes', resources: 'Files and links', subjects: 'Subjects', folders: 'Folders', sessions: 'Focus sessions', revisions: 'Note versions' }[t], String(s[t].filter((r) => r.deletedAt === null).length)]),
        ['Combining it would', `add ${diff.added}, update ${diff.updated} and leave ${diff.kept + diff.same + diff.deleted} as they are`],
      ]} />
    </div>
  );
}

function Integrity({ report, setReport }: { report: IntegrityReport | null; setReport: (r: IntegrityReport) => void }) {
  const [busy, setBusy] = useState(false);
  const [openFiles, setOpenFiles] = useState(false);
  const run = async (quiet = false) => {
    setBusy(true);
    try { const r = await checkIntegrity({ openFiles }); setReport(r); if (!quiet) logAdmin('integrity', `${r.findings.filter((f) => f.state !== 'ok').length} findings`); } catch { toast('The database couldn’t be read. Close other StudyHub tabs and try again.', { tone: 'error' }); }
    setBusy(false);
  };
  const fix = async (work: () => Promise<number>, what: 'repair' | 'recover' | 'remove', done: (n: number) => string) => {
    if (!(await stillAdmin())) return;
    try { const n = await work(); logAdmin(what, String(n)); toast(done(n)); await run(true); } catch { toast('That didn’t work, and nothing was changed.', { tone: 'error' }); }
  };
  const drop = async () => { if (await confirm({ title: `Delete ${report!.loose.length} loose ${report!.loose.length === 1 ? 'file' : 'files'}?`, body: 'Nothing in StudyHub uses them, but they may be the only copy of something. Recovering them first lets you look.', action: 'Delete permanently', danger: true, typeToConfirm: 'delete' })) await fix(deleteLoose, 'remove', (n) => `Deleted ${n} loose ${n === 1 ? 'file' : 'files'}`); };
  return (
    <>
      <Row label="Check everything" hint={report ? `Last run ${fmtAgo(report.at).toLowerCase()}. ${report.records.toLocaleString()} records and ${report.files} files in ${report.ms} ms.` : 'Reads it all back from the database and looks for damage. Nothing is changed.'}><Button icon={ScanSearch} variant="primary" disabled={busy} onClick={() => void run()}>{busy ? 'Checking…' : 'Run the check'}</Button></Row>
      <label className="check-line pad"><Checkbox checked={openFiles} onChange={setOpenFiles} label="Open every file as well" /><span>Open every file as well <span className="muted">(slower with large files)</span></span></label>
      {report && <ul className="findings" aria-label="Results">{report.findings.map((f) => (
        <Check key={f.id} state={f.state} name={f.name} action={f.state === 'ok' ? undefined
          : f.id === 'links' ? <Button size="sm" onClick={() => void fix(repairLinks, 'repair', (n) => `Repaired ${n} ${n === 1 ? 'record' : 'records'}`)}>Repair</Button>
          : f.id === 'loose' ? <span className="finding-do"><Button size="sm" onClick={() => void fix(recoverLoose, 'recover', (n) => `${n} ${n === 1 ? 'file is' : 'files are'} back in Course Archive, under Unsorted`)}>Recover</Button><Button size="sm" variant="ghost" onClick={() => void drop()}>Delete</Button></span> : undefined}>{f.detail}</Check>
      ))}</ul>}
    </>
  );
}

function SearchIndex({ health, setHealth }: { health: IndexHealth | null; setHealth: (h: IndexHealth) => void }) {
  const look = () => setHealth(checkIndex(useData.getState()));
  return (
    <>
      <Row label="Search index" hint="Built in memory from your records, a little at a time as you search. It holds nothing of its own."><Button size="sm" onClick={look}>Check</Button><Button size="sm" icon={RefreshCw} onClick={() => { const n = rebuildIndex(useData.getState()); look(); logAdmin('search', `${n} records`); toast(`Index rebuilt from ${n.toLocaleString()} records`); }}>Rebuild</Button></Row>
      {health && <ul className="findings"><Check state={health.stale || health.lost ? 'bad' : 'ok'} name={health.stale || health.lost ? 'Search is missing something' : 'Search is working'}>{health.stale || health.lost ? `${health.stale} outdated entries, and ${health.lost} of ${health.tried} test searches came back without the right record. Rebuild the index.` : `${health.records.toLocaleString()} records can be searched. ${health.tried} were looked up by title and all of them were found, in ${health.ms < 1 ? 'under 1' : `about ${Math.round(health.ms)}`} ms each.`}</Check></ul>}
    </>
  );
}

export function DataPanel() {
  const data = useData(), n = countData(data), last = lastBackup();
  const [importing, setImporting] = useState<Backup | null>(null);
  const [checked, setChecked] = useState<Backup | null>(null);
  const [report, setReport] = useState<IntegrityReport | null>(null);
  const [health, setHealth] = useState<IndexHealth | null>(null);
  const reset = async () => {
    const ok = await confirm({
      title: SANDBOX ? 'Clear the test environment?' : 'Reset StudyHub in this browser?', danger: true, action: 'Reset everything', typeToConfirm: 'reset studyhub',
      body: `This permanently deletes ${n.tasks + n.events + n.appointments} tasks and events, ${n.notes} notes, ${n.files + n.links} files and links, what’s in Recently deleted, and every setting. A backup is downloaded first, and if that fails nothing is deleted. Other browsers and other people aren’t affected.`,
    });
    if (!ok || !(await stillAdmin()) || !(await exportBackup('before-reset'))) return;
    try {
      await replaceEverything(starterSnapshot(), new Map());
      clearDrafts();
      logAdmin('reset');
      clearStorageKeys(['adminLog']);
      location.hash = '#/';
      location.reload();
    } catch { toast('Nothing was deleted, because the browser refused the change. Try again.', { tone: 'error' }); }
  };
  return (
    <>
      <Group title="Backup">
        <Row label="Export" hint={last ? `Last backup: ${fmtAgo(last)}` : 'No backup has been made yet'}><Button icon={Download} variant="primary" onClick={() => void exportBackup().then((ok) => { if (ok) logAdmin('export'); })}>Export backup</Button></Row>
        <Row label="Check a backup" hint="Opens a backup and tests every record and file in it. Nothing is imported."><Button icon={FileCheck2} onClick={() => void pickBackup().then((b) => { if (b) { setChecked(b); logAdmin('validate'); } })}>Choose a file</Button></Row>
        <Row label="Import" hint="You’ll see what’s inside before anything changes"><Button icon={Upload} onClick={() => void pickBackup().then((b) => b && setImporting(b))}>Choose a backup</Button></Row>
      </Group>
      <Group title="What’s stored"><Facts rows={[['Tasks', n.tasks], ['Appointments', n.appointments], ['Events', n.events], ['Repeating', n.repeating], ['Notes', n.notes], ['Note versions', n.noteVersions], ['Files', `${n.files} (${fmtBytes(n.fileBytes)})`], ['Links', n.links], ['Folders', n.folders], ['Subjects', n.subjects], ['Types', n.types], ['Focus sessions', n.focusSessions], ['Recently deleted', n.deleted]].map(([k, v]) => [String(k), v.toLocaleString()])} /></Group>
      <Group title="Integrity"><Integrity report={report} setReport={setReport} /></Group>
      <Group title="Search"><SearchIndex health={health} setHealth={setHealth} /></Group>
      <Group title="Storage"><StorageRows /></Group>
      <Group title="Recently deleted" about="Kept for 30 days, then removed for good."><RecentlyDeleted onChange={(what) => logAdmin(what)} /></Group>
      <section className="danger-zone" aria-label="Danger zone"><h3>Danger zone</h3><Row label={SANDBOX ? 'Clear the test environment' : 'Reset everything'} hint="Deletes all work and settings in this browser and starts fresh. You type a phrase to confirm, and a backup is downloaded first."><Button variant="danger" onClick={() => void reset()}>Reset everything</Button></Row></section>
      <Dialog open={!!importing} onClose={() => setImporting(null)} title="Import this backup?">{importing && <ImportDialog backup={importing} close={() => setImporting(null)} before={stillAdmin} done={(mode) => logAdmin('import', mode === 'merge' ? 'combined' : 'replaced')} />}</Dialog>
      <Dialog open={!!checked} onClose={() => setChecked(null)} title="Backup check" width={520} footer={<Button variant="primary" onClick={() => setChecked(null)}>Done</Button>}>{checked && <BackupFacts backup={checked} />}</Dialog>
    </>
  );
}

const schemes = (id: FamilyId) => { const f = FAMILIES.find((x) => x.id === id)!; return (['light', 'dark'] as const).filter((s) => f[s]); };
export function ThemesPanel() {
  const [family, setFamily] = useState<FamilyId>(usePrefs.getState().appearance.family);
  const [scheme, setScheme] = useState<Scheme>('light');
  const [high, setHigh] = useState(false);
  const [results, setResults] = useState<ThemeResult[] | null>(null);
  const shown = schemes(family).includes(scheme) ? scheme : schemes(family)[0];
  const failing = results?.filter((r) => r.failing.length) ?? [];
  return (
    <>
      <Group title="Themes" about="Applies to your own StudyHub. What new visitors start with is under Defaults and categories."><ThemeGallery onApply={(l) => { applyTheme(l); logAdmin('theme', themeName(l.family, l.theme)); }} />
        <div className="set-actions"><Button size="sm" icon={RotateCcw} onClick={() => { restoreThemeDefaults(); logAdmin('theme', 'Back to the default'); }}>Restore the default theme</Button></div></Group>
      <Group title="Contrast check" about="Measures text, edges, controls and every subject color in each theme, exactly as this browser draws them. Text needs 4.5 to 1, or 7 to 1 in high contrast. Edges need 3 to 1.">
        <div className="set-actions"><Button icon={ScanSearch} onClick={() => setResults(auditAll())}>Check every theme</Button></div>
        {results && <><p role="status" className="notice-box">{failing.length ? `${failing.length} of ${results.length} variants have something below the line.` : `All ${results.length} variants pass, with ${results.reduce((n, r) => n + r.measured, 0).toLocaleString()} color pairs measured.`}</p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Contrast results"><table className="admin-table"><thead><tr><th scope="col">Theme</th><th scope="col">Variant</th><th scope="col">Closest to the line</th><th scope="col">Result</th></tr></thead><tbody>{results.map((r) => <tr key={`${r.family}${r.scheme}${r.high}`}><th scope="row">{r.name}</th><td>{r.scheme === 'light' ? 'Light' : 'Dark'}{r.high && ', high contrast'}</td><td className="num">{r.lowest.ratio.toFixed(2)} of {r.lowest.needs} <span className="muted">{r.lowest.pair}</span></td><td><span className={`chip ${r.failing.length ? 'alert' : 'good'}`}>{r.failing.length ? `${r.failing.length} below` : 'Passes'}</span></td></tr>)}</tbody></table></div></>}
      </Group>
      <Group title="Look inside a theme">
        <Row label="Theme"><Select label="Theme to inspect" value={family} onChange={(v) => v && setFamily(v)} options={FAMILIES.map((f) => ({ value: f.id, label: f.name }))} />{schemes(family).length > 1 && <Segmented label="Variant to inspect" value={shown} onChange={setScheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />}</Row>
        <label className="check-line pad"><Checkbox checked={high} onChange={setHigh} label="With high contrast" /><span>With high contrast</span></label>
        <ul className="tokens">{readTokens(family, shown, high).map((t) => <li key={t.token}><i style={{ background: t.hex }} aria-hidden /><code>{t.token}</code><span className="muted num">{t.hex}</span></li>)}</ul>
      </Group>
      <Reading />
    </>
  );
}

export function DiagnosticsPanel() {
  const store = useStorage(), offline = useOffline(), space = useSpace(), safe = useProtected(), { installed, offlineReady } = usePwa();
  const errors = useErrors((s) => s.list);
  const [report, setReport] = useState<IntegrityReport | null>(null);
  const [health, setHealth] = useState<IndexHealth | null>(null);
  const [text, setText] = useState<string | null>(null);
  const full = space?.quota ? space.usage / space.quota : 0;
  return (
    <>
      <Group title="Health"><ul className="findings">
        <Check state={store.kind === 'memory' ? 'bad' : store.damaged ? 'warn' : 'ok'} name="Database">{store.kind === 'memory' ? 'The browser isn’t allowing storage, so nothing is being saved.' : store.damaged ? `Open, but ${store.damaged} records can’t be read.` : `Open, and saving to this browser. Data version ${DATA_VERSION}.`}</Check>
        <Check state={full > 0.9 ? 'bad' : full > 0.7 ? 'warn' : 'ok'} name="Space">{space?.quota ? `${fmtBytes(space.usage)} used of about ${fmtBytes(space.quota)}.` : 'This browser doesn’t say how much space is left.'}</Check>
        <Check state={safe ? 'ok' : 'warn'} name="Protection from cleanup">{safe ? 'The browser won’t clear this data by itself.' : 'The browser may clear this data if the disk fills up. You can ask it not to under Data.'}</Check>
        <Check state={offlineReady ? 'ok' : 'warn'} name="Offline use">{offlineText(offline) ?? 'Looking…'}{offline?.caches.length ? `. Kept for offline use: ${offline.caches.map((c) => `${c.name.toLowerCase()}, ${c.entries} files`).join('; ')}.` : ''}</Check>
        <Check state="ok" name="Installed as an app">{installed ? 'Yes.' : 'No. It runs in a browser tab, which works just as well.'}</Check>
        <Check state={errors.length ? 'warn' : 'ok'} name="Recent errors">{errors.length ? `${errors.length} on this device. They’re listed below.` : 'None on this device.'}</Check>
      </ul></Group>
      <Group title="Integrity"><Integrity report={report} setReport={setReport} /></Group>
      <Group title="Search"><SearchIndex health={health} setHealth={setHealth} /></Group>
      <Group title="Errors" about="Kept on this device only. Anything in quotes, addresses and long numbers are blanked out before an error is stored.">
        {errors.length ? <><div className="table-scroll" tabIndex={0} role="region" aria-label="Recent errors"><table className="admin-table"><thead><tr><th scope="col">When</th><th scope="col">Where</th><th scope="col">What</th></tr></thead><tbody>{[...errors].reverse().map((e, i) => <tr key={i}><td className="num">{when(e.at)}</td><td>{{ app: 'An app', page: 'The page', storage: 'Storage', backup: 'Backup' }[e.from]}</td><td>{e.name}: {e.message}</td></tr>)}</tbody></table></div><div className="set-actions"><Button size="sm" onClick={() => { clearErrors(); logAdmin('errors'); }}>Clear the list</Button></div></> : <Empty title="No errors">Anything that goes wrong in the app shows up here.</Empty>}
      </Group>
      <Group title="Diagnostic report" about="A text file for whoever helps you. It has counts, settings and technical details. It leaves out titles, notes, descriptions, places, file names, subjects, your name and anything to do with passwords. You see all of it before saving, and StudyHub doesn’t send it anywhere.">
        <div className="set-actions"><Button icon={FileCheck2} onClick={() => void buildReport({ integrity: report, index: health }).then((r) => setText(JSON.stringify(r, null, 2)))}>Prepare a report</Button></div>
      </Group>
      <Dialog open={!!text} onClose={() => setText(null)} title="Diagnostic report" width={680} description="This is everything the file will contain."
        footer={<><Button icon={ClipboardCopy} onClick={() => void navigator.clipboard.writeText(text!).then(() => toast('Report copied'), () => toast('The browser didn’t allow copying. Use Download instead.', { tone: 'error' }))}>Copy</Button><Button variant="primary" icon={Download} onClick={() => { saveAs(new Blob([text!], { type: 'application/json' }), `studyhub-diagnostics-${toISO(new Date())}.json`); logAdmin('report'); }}>Download</Button></>}>
        <div className="dialog-body"><pre className="report" tabIndex={0} aria-label="Report contents">{text}</pre></div>
      </Dialog>
    </>
  );
}
