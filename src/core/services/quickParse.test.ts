import { describe, expect, it } from 'vitest';
import { defaultSubjects, TYPE } from '../schema';
import { quickParse } from './quickParse';

const today = '2026-12-29'; // a Tuesday
const p = (s: string) => quickParse(s, today, defaultSubjects());

describe('quickParse', () => {
  it('reads a full sentence', () => {
    expect(p('Lab report due fri 5pm large #science !high')).toMatchObject({
      title: 'Lab report', end: '2027-01-01', endTime: '17:00', startTime: null, size: 'L', subjectId: 'subject-science', priority: 'high', typeId: TYPE.assignment,
    });
  });
  it.each([
    ['Read chapter 4 tomorrow', 'Read chapter 4', '2026-12-30'],
    ['Essay by jan 12', 'Essay', '2027-01-12'],
    ['Essay 3 feb', 'Essay', '2027-02-03'],
    ['Pay fees in 2 weeks', 'Pay fees', '2027-01-12'],
    ['Quiz next friday', 'Quiz', '2027-01-08'],
    ['Finish draft tue', 'Finish draft', '2027-01-05'],
    ['Pack bag tonight', 'Pack bag', '2026-12-29'],
    ['Plain idea', 'Plain idea', null],
  ])('%s', (text, title, end) => expect(p(text)).toMatchObject({ title, end }));
  it('reads time ranges as events', () => {
    expect(p('Chess club thu 3-4:30pm')).toMatchObject({ title: 'Chess club', end: '2026-12-31', startTime: '15:00', endTime: '16:30', typeId: TYPE.activity });
    expect(p('Workshop 11-1pm')).toMatchObject({ startTime: '11:00', endTime: '13:00', end: today });
  });
  it('leaves ordinary words and numbers alone', () => {
    expect(p('Large numbers worksheet')).toMatchObject({ title: 'Large numbers worksheet', size: null, end: null });
    expect(p('March essay plan')).toMatchObject({ title: 'March essay plan', end: null });
    expect(p('Do problems 1 to 20')).toMatchObject({ title: 'Do problems 1 to 20', startTime: null });
  });
  it('turns unknown hashtags into tags', () => {
    expect(p('Buy folder #supplies')).toMatchObject({ title: 'Buy folder', tags: ['supplies'], subjectId: null });
  });
  it('rejects impossible dates', () => expect(p('Thing feb 31').end).toBeNull());
  it('reads appointments, with a length and a place', () => {
    expect(p('Dentist thu 3pm for 45 min @ Elm Street 12')).toMatchObject({ title: 'Dentist', typeId: TYPE.appointment, end: '2026-12-31', startTime: '15:00', endTime: '15:45', location: 'Elm Street 12' });
    expect(p('Doctor appointment tomorrow 9:30-10am')).toMatchObject({ typeId: TYPE.appointment, end: '2026-12-30', startTime: '09:30', endTime: '10:00' });
  });
  it('carries a late one into the next day', () => {
    expect(p('Shift today 11pm-1am')).toMatchObject({ start: today, end: '2026-12-30', startTime: '23:00', endTime: '01:00' });
  });
  it('leaves an address in a title alone', () => expect(p('Email sam@school.edu')).toMatchObject({ title: 'Email sam@school.edu', location: '' }));
});
