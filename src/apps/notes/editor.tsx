import { getSchema, Node, mergeAttributes, type Editor, type JSONContent } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Highlight from '@tiptap/extension-highlight';
import { Placeholder } from '@tiptap/extensions';
import { NodeViewWrapper, ReactNodeViewRenderer, useEditorState, type NodeViewProps } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Code, Highlighter, ImagePlus, Italic, Link2, List, ListChecks, ListOrdered, Minus, Quote, Redo2, SquareCode, Strikethrough, Underline, Undo2, X, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { cleanDoc, safeUrl } from '@/core/schema';
import { fmtBytes, KIND_LABEL, kindOf, openExternal } from '@/core/services/files';
import { useRecord } from '@/core/store';
import type { RichDoc } from '@/core/types';
import { FileGlyph, useBlobUrl } from '@/features/files';
import { openResource } from '@/shell/shellStore';
import { Button, cx, IconButton, Input, MOD, Popover, Select } from '@/ui';

/** A Course Archive resource shown inside a note. Stores only the id; the file stays in one place. */
function ResourceView({ node, selected, deleteNode, editor }: NodeViewProps) {
  const r = useRecord('resources', String(node.attrs.id));
  const image = !!r && kindOf(r) === 'image';
  const { url } = useBlobUrl(image ? r : undefined);
  return (
    <NodeViewWrapper className={cx('embed', image && 'image', selected && 'selected')} data-drag-handle contentEditable={false}>
      {!r ? <span className="embed-missing">This attachment was deleted from Course Archive.</span> : (
        <button type="button" onClick={() => openResource(r.id)} aria-label={`Open ${r.name}`}>
          {image ? <img src={url ?? r.thumb ?? undefined} alt={r.description || r.name} draggable={false} /> : <><FileGlyph resource={r} /><span className="truncate"><strong>{r.name}</strong><small>{KIND_LABEL[kindOf(r)]}{r.size ? ` · ${fmtBytes(r.size)}` : ''}</small></span></>}
        </button>
      )}
      {editor.isEditable && <IconButton small icon={X} label="Remove from note" className="embed-x" onClick={deleteNode} />}
    </NodeViewWrapper>
  );
}
const ResourceNode = Node.create({
  name: 'resource', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({ id: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-resource'), renderHTML: (a: Record<string, unknown>) => ({ 'data-resource': a.id }) } }),
  parseHTML: () => [{ tag: 'div[data-resource]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes)],
  renderText: () => '',
  addNodeView: () => ReactNodeViewRenderer(ResourceView),
});

export const extensions = [
  StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, defaultProtocol: 'https', isAllowedUri: (url) => !!safeUrl(url), HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } } }),
  TaskList, TaskItem.configure({ nested: true }), Highlight, ResourceNode,
  Placeholder.configure({ placeholder: 'Start writing. Type # for a heading, - for a list or [ ] for a checklist.' }),
];
export type { JSONContent };

let schema: ReturnType<typeof getSchema> | null = null;
/**
 * Checks a stored note before the editor sees it. The editor quietly shows an empty page for
 * content it can't parse, and the next keystroke would then save that emptiness over the note.
 */
export function openable(content: RichDoc | null, text: string): { content: JSONContent | ''; damaged: boolean } {
  const clean = cleanDoc(content);
  if (!clean) return text ? plainDoc(text) : { content: '', damaged: false };
  try {
    (schema ??= getSchema(extensions)).nodeFromJSON(clean).check();
    return { content: clean as JSONContent, damaged: false };
  } catch { return plainDoc(text); }
}
const plainDoc = (text: string) => ({ damaged: true, content: { type: 'doc', content: text.split('\n').map((t) => ({ type: 'paragraph', ...(t && { content: [{ type: 'text', text: t }] }) })) } });

const STYLES = [{ value: 'p', label: 'Text' }, { value: '1', label: 'Heading 1' }, { value: '2', label: 'Heading 2' }, { value: '3', label: 'Heading 3' }] as const;

export function Toolbar({ editor, onAttach }: { editor: Editor; onAttach: () => void }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [bad, setBad] = useState(false);
  const s = useEditorState({ editor, selector: ({ editor: e }) => ({
    bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'), highlight: e.isActive('highlight'), code: e.isActive('code'),
    bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), task: e.isActive('taskList'), quote: e.isActive('blockquote'), block: e.isActive('codeBlock'), link: e.isActive('link'),
    href: String(e.getAttributes('link').href ?? ''), level: ([1, 2, 3].find((l) => e.isActive('heading', { level: l })) ?? 'p').toString(), undo: e.can().undo(), redo: e.can().redo(),
  }) });
  const chain = () => editor.chain().focus();
  const btn = (icon: LucideIcon, label: string, on: boolean, run: () => void, keys?: string) => <IconButton small icon={icon} label={label} keys={keys} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={run} />;
  const applyLink = () => {
    if (!url.trim()) chain().extendMarkRange('link').unsetLink().run();
    else {
      const href = safeUrl(url);
      if (!href) return setBad(true);
      if (editor.state.selection.empty && !s.link) chain().insertContent({ type: 'text', text: url.trim(), marks: [{ type: 'link', attrs: { href } }] }).run();
      else chain().extendMarkRange('link').setLink({ href }).run();
    }
    setLinkOpen(false);
  };
  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <Select className="style-select" label="Text style" value={s.level as '1'} options={STYLES as unknown as { value: '1'; label: string }[]}
        onChange={(v) => { const l = Number(v); if (l) chain().setHeading({ level: l as 1 | 2 | 3 }).run(); else chain().setParagraph().run(); }} />
      <i />
      {btn(Bold, 'Bold', s.bold, () => chain().toggleBold().run(), `${MOD} B`)}
      {btn(Italic, 'Italic', s.italic, () => chain().toggleItalic().run(), `${MOD} I`)}
      {btn(Underline, 'Underline', s.underline, () => chain().toggleUnderline().run(), `${MOD} U`)}
      {btn(Strikethrough, 'Strikethrough', s.strike, () => chain().toggleStrike().run())}
      {btn(Highlighter, 'Highlight', s.highlight, () => chain().toggleHighlight().run())}
      <i />
      {btn(List, 'Bulleted list', s.bullet, () => chain().toggleBulletList().run())}
      {btn(ListOrdered, 'Numbered list', s.ordered, () => chain().toggleOrderedList().run())}
      {btn(ListChecks, 'Checklist', s.task, () => chain().toggleTaskList().run())}
      <i />
      {btn(Quote, 'Quote', s.quote, () => chain().toggleBlockquote().run())}
      {btn(Code, 'Inline code', s.code, () => chain().toggleCode().run())}
      {btn(SquareCode, 'Code block', s.block, () => chain().toggleCodeBlock().run())}
      {btn(Minus, 'Divider', false, () => chain().setHorizontalRule().run())}
      <i />
      <Popover label="Link" className="link-pop" open={linkOpen} onOpenChange={(o) => { setLinkOpen(o); setUrl(s.href); setBad(false); }}
        trigger={<button type="button" className="icon-btn sm" aria-label="Link" title="Link" aria-pressed={s.link}><Link2 size={16} aria-hidden /></button>}>
        <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); applyLink(); }}>
          <Input autoFocus aria-label="Web address" aria-invalid={bad} placeholder="example.com/page" value={url} onChange={(e) => { setUrl(e.target.value); setBad(false); }} />
          {bad && <p className="field-error" role="alert">That isn’t a web address.</p>}
          <div>{s.href && <Button size="sm" variant="ghost" onClick={() => openExternal(s.href)}>Open</Button>}{s.link && <Button size="sm" variant="ghost" onClick={() => { chain().extendMarkRange('link').unsetLink().run(); setLinkOpen(false); }}>Remove</Button>}<Button size="sm" variant="primary" type="submit">Apply</Button></div>
        </form>
      </Popover>
      <IconButton small icon={ImagePlus} label="Insert image or file" onClick={onAttach} />
      <span className="grow" />
      <IconButton small icon={Undo2} label="Undo" keys={`${MOD} Z`} disabled={!s.undo} onClick={() => chain().undo().run()} />
      <IconButton small icon={Redo2} label="Redo" disabled={!s.redo} onClick={() => chain().redo().run()} />
    </div>
  );
}
