import { DATA_VERSION, normalizeSnapshot, repairReferences } from '../schema';
import { commit, flush, getAdapter, useData, useStorage } from '../store';
import { TABLES, type BaseRecord, type ID, type Op, type Snapshot } from '../types';
import { build } from './records';

/** What a check found. The words never include a title or a name. */
export interface Finding { id: 'storage' | 'version' | 'records' | 'memory' | 'links' | 'files' | 'loose'; name: string; state: 'ok' | 'warn' | 'bad'; count: number; detail: string }
export interface IntegrityReport { at: number; ms: number; records: number; files: number; findings: Finding[]; /** File contents no record points to. */ loose: ID[] }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const byId = (s: Snapshot) => new Map(TABLES.flatMap((t) => (s[t] as BaseRecord[]).map((r) => [`${t}/${r.id}`, r] as const)));
/** The records that change when links to missing things are cut. Files and folder loops included. */
const broken = (s: Snapshot): Op[] => {
  const before = byId(s), fixed = repairReferences(s);
  const kept = byId(fixed);
  return [
    ...TABLES.flatMap((table) => (fixed[table] as BaseRecord[]).filter((r) => JSON.stringify(before.get(`${table}/${r.id}`)) !== JSON.stringify(r)).map((value) => ({ op: 'put', table, value }) as Op)),
    ...s.revisions.filter((r) => !kept.has(`revisions/${r.id}`)).map((r): Op => ({ op: 'purge', table: 'revisions', id: r.id })),
  ];
};
const looseIds = async (s: Snapshot) => { const used = new Set(s.resources.map((r) => r.blobId)); return (await getAdapter().blobIds()).filter((id) => !used.has(id)); };

/** Reads everything back from the database and looks for damage. Changes nothing. */
export async function checkIntegrity({ openFiles = false } = {}): Promise<IntegrityReport> {
  const started = performance.now();
  await flush();
  const adapter = getAdapter();
  const findings: Finding[] = [];
  const add = (id: Finding['id'], name: string, count: number, ok: string, wrong: string, state: 'warn' | 'bad' = 'bad') => findings.push({ id, name, count, state: count ? state : 'ok', detail: count ? wrong : ok });
  const temporary = useStorage.getState().kind === 'memory';
  add('storage', 'Storage', temporary ? 1 : 0, 'Everything is saved in this browser’s database.', 'Nothing is being saved. This tab is running from memory only.');

  const disk = await adapter.loadAll();
  const { snapshot, dropped } = normalizeSnapshot(disk.snapshot);
  const total = TABLES.reduce((n, t) => n + snapshot[t].length, 0);
  add('version', 'Data version', disk.version === DATA_VERSION ? 0 : 1, `Version ${DATA_VERSION}, which is current.`, `The database says version ${disk.version}, and this app expects ${DATA_VERSION}. Reload StudyHub.`);
  add('records', 'Records', dropped, `All ${total} can be read.`, `${plural(dropped, 'record')} can’t be read. They are left where they are. If something is missing, import your latest backup and combine it.`);

  // What is on screen should be what is on disk. Links are repaired while loading, so only the time of the last change is compared.
  const live = useData.getState(), saved = byId(snapshot);
  const shown = TABLES.flatMap((t) => (Object.values(live[t]) as BaseRecord[]).map((r) => [`${t}/${r.id}`, r.updatedAt] as const));
  const differs = shown.filter(([k, at]) => saved.get(k)?.updatedAt !== at).length + [...saved.keys()].filter((k) => { const [t, id] = [k.slice(0, k.indexOf('/')), k.slice(k.indexOf('/') + 1)]; return t !== 'revisions' && !(id in live[t as keyof typeof live]); }).length;
  add('memory', 'On screen and on disk', differs, 'What you see is what is saved.', `${plural(differs, 'record')} on screen ${differs === 1 ? 'differs' : 'differ'} from what is saved. Reload StudyHub, then check again.`);

  const links = broken(snapshot).length;
  add('links', 'Links between records', links, 'Every link leads somewhere.', `${plural(links, 'record')} ${links === 1 ? 'points' : 'point'} to something that no longer exists. Repairing removes only the broken links.`, 'warn');

  const ids = new Set(await adapter.blobIds());
  const files = snapshot.resources.filter((r) => r.kind === 'file');
  let missing = 0;
  for (const r of files) {
    if (!r.blobId || !ids.has(r.blobId)) missing++;
    else if (openFiles) { const blob = await adapter.getBlob(r.blobId).catch(() => null); if (!blob || blob.size !== r.size) missing++; }
  }
  add('files', 'File contents', missing, files.length ? `${files.length === 1 ? 'The file is' : `All ${files.length} files are`} there${openFiles ? ', opened and the right size' : ''}.` : 'No files are stored.', `${plural(missing, 'file')} ${missing === 1 ? 'has' : 'have'} lost ${missing === 1 ? 'its' : 'their'} contents. A backup that includes ${missing === 1 ? 'it' : 'them'} can bring ${missing === 1 ? 'it' : 'them'} back.`);
  const loose = await looseIds(snapshot);
  add('loose', 'Loose files', loose.length, 'No file is left without its record.', `${plural(loose.length, 'stored file')} ${loose.length === 1 ? 'has' : 'have'} no record, so ${loose.length === 1 ? 'it can’t' : 'they can’t'} be opened from anywhere.`, 'warn');
  return { at: Date.now(), ms: Math.round(performance.now() - started), records: total, files: files.length, findings, loose };
}

const current = (): Snapshot => Object.fromEntries(TABLES.map((t) => [t, Object.values(useData.getState()[t])])) as unknown as Snapshot;
/** Cuts links to records that no longer exist. Every record itself stays. */
export async function repairLinks(): Promise<number> {
  await flush();
  const stored = normalizeSnapshot((await getAdapter().loadAll()).snapshot).snapshot;
  // Written from what is on screen, so a repair can't bring back an older copy.
  const now = byId(repairReferences(current()));
  const ops = broken(stored).map((o) => { const value = o.op === 'put' && now.get(`${o.table}/${o.value.id}`); return value ? ({ ...o, value } as Op) : o; });
  await commit(ops);
  return ops.length;
}
/** Gives loose file contents a record again, so they show up in Course Archive to be looked at. */
export async function recoverLoose(): Promise<number> {
  const ids = await looseIds(current());
  const ops: Op[] = [];
  for (const id of ids) {
    const blob = await getAdapter().getBlob(id).catch(() => null);
    if (blob) ops.push({ op: 'put', table: 'resources', value: build('resources', { kind: 'file', name: `Recovered file ${ops.length + 1}`, fileName: `recovered-${ops.length + 1}${{ 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'text/plain': '.txt' }[blob.type] ?? ''}`, mime: blob.type, size: blob.size, blobId: id }) });
  }
  await commit(ops);
  return ops.length;
}
export async function deleteLoose(): Promise<number> {
  const ids = await looseIds(current());
  await commit(ids.map((id): Op => ({ op: 'purgeBlob', id })));
  return ids.length;
}
