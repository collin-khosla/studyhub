import { addDays, todayISO } from '../dates';
import { SANDBOX } from '../env';
import { TYPE } from '../schema';
import { commit } from '../store';
import type { Op } from '../types';
import { build } from './records';

/** A lot of made-up work, for trying StudyHub at full size. Only ever in the test environment, never next to real work. */
export async function addDemo(size = 600): Promise<number> {
  if (!SANDBOX) throw new Error('Demo data belongs in the test environment.');
  const today = todayISO();
  const subjects = ['subject-mathematics', 'subject-english', 'subject-science', 'subject-history', 'subject-languages'];
  const types = [TYPE.assignment, TYPE.homework, TYPE.task, TYPE.event, TYPE.appointment, TYPE.exam];
  const names = ['Demo assignment', 'Demo homework', 'Demo task', 'Demo event', 'Demo appointment', 'Demo exam'];
  const ops: Op[] = Array.from({ length: size }, (_, i) => {
    const k = i % types.length, day = addDays(today, (i * 7) % 180 - 60), timed = k >= 3;
    const startTime = timed ? `${String(8 + (i % 9)).padStart(2, '0')}:${i % 2 ? '30' : '00'}` : null;
    return { op: 'put', table: 'items', value: { ...build('items', { title: `${names[k]} ${i + 1}`, typeId: types[k], subjectId: subjects[i % subjects.length], start: timed ? day : null, end: day, startTime, endTime: startTime && `${String(9 + (i % 9)).padStart(2, '0')}:15`, location: k === 4 ? `Room ${100 + (i % 40)}` : '', size: (['S', 'M', 'L'] as const)[i % 3], completedAt: !timed && day < today && i % 5 ? Date.now() : null }), sample: true } };
  });
  for (let i = 0; i < size / 5; i++) {
    const text = `Demo text ${i + 1}. `.repeat(40);
    ops.push({ op: 'put', table: 'notes', value: { ...build('notes', { title: `Demo note ${i + 1}`, subjectId: subjects[i % subjects.length], text, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }), sample: true } });
  }
  await commit(ops);
  return ops.length;
}
