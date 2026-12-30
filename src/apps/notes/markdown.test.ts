import { expect, it } from 'vitest';
import { toMarkdown } from './markdown';

const t = (text: string, ...marks: string[]) => ({ type: 'text', text, marks: marks.map((type) => ({ type, attrs: { href: 'https://a.org' } })) });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });
it('exports headings, marks, nested lists, checklists and attachments', () => {
  const doc = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [t('Plan')] }, p(t('a '), t('b', 'bold'), t(' '), t('c', 'link')),
    { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('one')), { type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [p(t('inner'))] }] }] }] },
    { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(t('done'))] }] }, { type: 'resource', attrs: { id: 'r1' } },
  ] };
  expect(toMarkdown('N', doc, () => 'graph.png')).toBe('# N\n\n## Plan\n\na **b** [c](https://a.org)\n\n- one\n  1. inner\n\n- [x] done\n\n*Attachment: graph.png*\n');
});
