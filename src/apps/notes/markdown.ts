import type { RichDoc } from '@/core/types';

interface Node { type: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: Node[] }

const inline = (nodes: Node[] = []): string =>
  nodes.map((n) => {
    if (n.type === 'hardBreak') return '  \n';
    let t = (n.text ?? '').replace(/([\\`*_[\]])/g, '\\$1');
    for (const m of n.marks ?? []) {
      if (m.type === 'code') t = `\`${n.text ?? ''}\``;
      else if (m.type === 'bold') t = `**${t}**`;
      else if (m.type === 'italic') t = `*${t}*`;
      else if (m.type === 'strike') t = `~~${t}~~`;
      else if (m.type === 'underline') t = `<u>${t}</u>`;
      else if (m.type === 'highlight') t = `==${t}==`;
      else if (m.type === 'link') t = `[${t}](${String(m.attrs?.href ?? '')})`;
    }
    return t;
  }).join('');

const indent = (text: string, pad: string) => text.split('\n').map((l, i) => (i && l ? pad + l : l)).join('\n');

const block = (n: Node, nameOf: (id: string) => string): string => {
  const kids = () => (n.content ?? []).map((c) => block(c, nameOf));
  switch (n.type) {
    case 'heading': return `${'#'.repeat(Number(n.attrs?.level ?? 1))} ${inline(n.content)}`;
    case 'bulletList': return kids().map((k) => `- ${indent(k, '  ')}`).join('\n');
    case 'orderedList': return kids().map((k, i) => `${i + Number(n.attrs?.start ?? 1)}. ${indent(k, '   ')}`).join('\n');
    case 'taskList': return (n.content ?? []).map((c) => `- [${c.attrs?.checked ? 'x' : ' '}] ${indent(block(c, nameOf), '  ')}`).join('\n');
    case 'listItem': case 'taskItem': return kids().join('\n');
    case 'blockquote': return kids().join('\n\n').split('\n').map((l) => `> ${l}`).join('\n');
    case 'codeBlock': return `\`\`\`${String(n.attrs?.language ?? '')}\n${(n.content ?? []).map((c) => c.text ?? '').join('')}\n\`\`\``;
    case 'horizontalRule': return '---';
    case 'resource': return `*Attachment: ${nameOf(String(n.attrs?.id))}*`;
    default: return n.content ? inline(n.content) : '';
  }
};

/** Portable export, so notes are never locked into StudyHub. */
export const toMarkdown = (title: string, doc: RichDoc | null, nameOf: (id: string) => string = () => 'file') =>
  `# ${title || 'Untitled note'}\n\n${((doc?.content ?? []) as Node[]).map((n) => block(n, nameOf)).join('\n\n')}\n`;
