import { addDays, todayISO, weekday } from '../dates';
import { TYPE } from '../schema';
import { commit, useData } from '../store';
import { TABLES, type Item, type Note, type Op, type RichDoc, type TableName, type Tables } from '../types';
import { build } from './records';

/** An example semester around today's date, so every view has something real to show. Removable in one step. */
const text = (t: string, mark?: string) => ({ type: 'text', text: t, ...(mark && { marks: [{ type: mark }] }) });
const p = (...c: ReturnType<typeof text>[]) => ({ type: 'paragraph', content: c });
const h = (level: number, t: string) => ({ type: 'heading', attrs: { level }, content: [text(t)] });
const ul = (...items: string[]) => ({ type: 'bulletList', content: items.map((t) => ({ type: 'listItem', content: [p(text(t))] })) });
const todo = (...items: [string, boolean][]) => ({ type: 'taskList', content: items.map(([t, checked]) => ({ type: 'taskItem', attrs: { checked }, content: [p(text(t))] })) });
const doc = (...content: unknown[]): RichDoc => ({ type: 'doc', content });
const plain = (d: unknown): string => {
  const n = d as { text?: string; content?: unknown[]; type?: string };
  return n.text ?? (n.content ?? []).map(plain).join(n.type === 'paragraph' || n.type === 'heading' ? '' : '\n');
};

export async function loadSample() {
  const today = todayISO();
  const d = (n: number) => addDays(today, n);
  const next = (wd: number) => { const n = (wd - weekday(today) + 7) % 7; return d(n - 7); };
  const S = { math: 'subject-mathematics', eng: 'subject-english', sci: 'subject-science', his: 'subject-history', lang: 'subject-languages' };
  const ops: Op[] = [];
  const add = <K extends TableName>(table: K, draft: Parameters<typeof build<K>>[1], ageDays = 3) => {
    const r = { ...build(table, draft, Date.now() - ageDays * 86_400_000 + ops.length * 1000), sample: true };
    ops.push({ op: 'put', table, value: r } as Op);
    return r;
  };
  const item = (o: Partial<Item>, age?: number) => add('items', { size: 'M', ...o }, age);

  const lab = add('folders', { name: 'Unit 3: Enzymes', kind: 'unit', subjectId: S.sci });
  add('folders', { name: 'Cold War', kind: 'topic', subjectId: S.his });
  const khan = add('resources', { kind: 'link', name: 'Enzymes, explained', url: 'https://www.khanacademy.org/science/biology/energy-and-enzymes', description: 'Short videos on activation energy and enzyme activity', subjectId: S.sci, folderId: lab.id, categoryId: 'category-reference', tags: ['enzymes'] });
  add('resources', { kind: 'link', name: 'Desmos graphing calculator', url: 'https://www.desmos.com/calculator', subjectId: S.math, categoryId: 'category-reference', favorite: true });
  add('resources', { kind: 'link', name: 'Purdue OWL citation guide', url: 'https://owl.purdue.edu', description: 'MLA and APA formats', subjectId: S.eng, categoryId: 'category-reference', tags: ['citations'] });

  const report = item({ typeId: TYPE.assignment, title: 'Lab report: enzyme kinetics', subjectId: S.sci, start: d(-2), end: d(3), endTime: '17:00', size: 'L', description: 'Four pages with one graph per trial. Include the error analysis from class.', resourceIds: [khan.id], tags: ['enzymes'],
    steps: [['Clean up trial data', true], ['Plot reaction rates', true], ['Write discussion', false], ['Proofread', false]].map(([t, done], i) => ({ id: `s${i}`, text: t as string, done: done as boolean })) });
  item({ typeId: TYPE.assignment, title: 'Essay: The Great Gatsby', subjectId: S.eng, start: d(1), end: d(9), size: 'L', description: '1,500 words on wealth and illusion.' });
  item({ typeId: TYPE.homework, title: 'Problem set 7: derivatives', subjectId: S.math, end: d(1), size: 'M' });
  item({ typeId: TYPE.homework, title: 'Read pages 112 to 130', subjectId: S.his, end: d(0), size: 'S' });
  item({ typeId: TYPE.homework, title: 'Verb conjugation worksheet', subjectId: S.lang, end: d(-1), size: 'S' });
  item({ typeId: TYPE.project, title: 'Cold War podcast project', subjectId: S.his, start: d(0), end: d(17), size: 'L', description: 'Groups of three. Ten-minute episode plus sources.' });
  const midterm = item({ typeId: TYPE.exam, title: 'Calculus midterm', location: 'Science Hall 101', subjectId: S.math, start: d(6), end: d(6), startTime: '09:00', endTime: '10:30', size: 'L' });
  item({ typeId: TYPE.task, title: 'Return library books', size: 'S', end: d(4) });
  item({ typeId: TYPE.task, title: 'Ask about summer internship', size: 'S' });
  item({ typeId: TYPE.homework, title: 'Vocabulary practice', subjectId: S.lang, size: 'S', start: next(1), end: next(1), repeat: { freq: 'weekly', interval: 1, weekdays: [1, 3, 5], until: d(120) } });
  item({ typeId: TYPE.event, title: 'Biology lecture', location: 'Science Hall 204', subjectId: S.sci, start: next(2), end: next(2), startTime: '10:00', endTime: '11:15', repeat: { freq: 'weekly', interval: 1, weekdays: [2, 4], until: d(120) } });
  item({ typeId: TYPE.event, title: 'Calculus', subjectId: S.math, start: next(1), end: next(1), startTime: '09:00', endTime: '09:50', repeat: { freq: 'weekly', interval: 1, weekdays: [1, 3, 5], until: d(120) } });
  item({ typeId: TYPE.activity, title: 'Orchestra rehearsal', location: 'Music building, main stage', start: next(3), end: next(3), startTime: '16:00', endTime: '18:00', repeat: { freq: 'weekly', interval: 1, weekdays: [3], until: d(120) } });
  item({ typeId: TYPE.appointment, title: 'Dentist', location: '18 Harbor Street, 2nd floor', start: d(2), end: d(2), startTime: '15:30', endTime: '16:15' });
  item({ typeId: TYPE.event, title: 'Debate tournament', location: 'Civic Center', subjectId: S.eng, start: d(11), end: d(12) });
  for (const [title, subjectId, size, ago] of [['Limits worksheet', S.math, 'S', 1], ['Poetry response', S.eng, 'M', 2], ['Cell diagram', S.sci, 'M', 2], ['Treaty timeline', S.his, 'S', 4], ['Listening quiz prep', S.lang, 'S', 5], ['Problem set 6', S.math, 'M', 8], ['Chapter 3 summary', S.eng, 'S', 9], ['Osmosis lab', S.sci, 'L', 12]] as const)
    item({ typeId: TYPE.homework, title, subjectId, size, end: d(-ago), completedAt: Date.now() - ago * 86_400_000 }, ago + 4);

  const note = (n: Partial<Note> & { content: RichDoc }, age: number) => add('notes', { ...n, text: plain(n.content).replace(/\n+/g, '\n').trim() }, age);
  note({ title: 'Enzyme kinetics', subjectId: S.sci, categoryId: 'category-lecture', topic: 'Enzymes', tags: ['enzymes'], pinned: true, itemIds: [report.id], resourceIds: [khan.id], content: doc(
    h(2, 'What enzymes do'), p(text('They lower the '), text('activation energy', 'bold'), text(' of a reaction without being used up.')),
    ul('Substrate binds at the active site', 'Shape changes slightly: induced fit', 'Products release and the enzyme is free again'),
    h(2, 'What changes the rate'), p(text('Temperature and pH both have an optimum. Past it, the enzyme '), text('denatures', 'highlight'), text('.')), todo(['Review Vmax and Km', true], ['Finish graph for trial 3', false])) }, 1);
  note({ title: 'Derivative rules', subjectId: S.math, topic: 'Calculus', favorite: true, itemIds: [midterm.id], content: doc(h(2, 'Rules to know cold'), ul('Power rule: d/dx of x to the n is n times x to the n minus 1', 'Product rule: first times derivative of second, plus second times derivative of first', 'Chain rule: outside, then inside'), p(text('Most mistakes on the last quiz were chain rule. Practice those first.', 'italic'))) }, 2);
  note({ title: 'Gatsby: quotes to use', subjectId: S.eng, topic: 'The Great Gatsby', content: doc(p(text('Look for images of light, distance and money. The green light works for the opening paragraph.')), ul('Party scenes, chapter 3', 'The reunion, chapter 5', 'Final page')) }, 4);
  for (const [ago, minutes, subjectId] of [[0, 25, S.sci], [1, 50, S.math], [1, 25, S.sci], [2, 25, S.eng], [4, 75, S.math], [5, 25, S.his], [6, 50, S.sci], [8, 25, S.math]] as const)
    add('sessions', { subjectId, minutes, plannedMinutes: 25, startedAt: Date.now() - ago * 86_400_000 - minutes * 60_000 }, ago);
  await commit(ops);
}

export const hasSample = (s: ReturnType<typeof useData.getState>) => TABLES.some((t) => Object.values(s[t]).some((r) => r.sample));
/** Examples that were opened and changed. Ticking something off doesn't count as making it your own. */
const isOwn = (table: TableName, r: Tables[TableName]) => {
  if (r.rev === 1) return false;
  if (table !== 'items') return true;
  const i = r as Item;
  return i.rev > 1 + (i.completedAt ? 1 : 0) + Object.keys(i.done).length;
};
export const changedSample = () => { const s = useData.getState(); return TABLES.reduce((n, t) => n + Object.values(s[t]).filter((r) => r.sample && r.deletedAt === null && isOwn(t, r)).length, 0); };
/** Removes example records. The ones that were changed can be kept as the person's own work. */
export const removeSample = (keepChanged = true) => {
  const s = useData.getState();
  const ops: Op[] = [];
  for (const table of TABLES) for (const r of Object.values(s[table])) {
    if (!r.sample) continue;
    if (!keepChanged || r.deletedAt !== null || !isOwn(table, r)) ops.push({ op: 'purge', table, id: r.id });
    else { const { sample: _, ...own } = r; ops.push({ op: 'put', table, value: own } as Op); }
  }
  return commit(ops);
};
