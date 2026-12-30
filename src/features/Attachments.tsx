import { X } from 'lucide-react';
import { fmtBytes, KIND_LABEL, kindOf } from '@/core/services/files';
import { useData } from '@/core/store';
import type { ID } from '@/core/types';
import { openResource } from '@/shell/shellStore';
import { IconButton } from '@/ui';
import { FileGlyph } from './files';

export function AttachmentList({ ids, onRemove }: { ids: ID[]; onRemove?: (id: ID) => void }) {
  const all = useData((s) => s.resources);
  const list = ids.map((id) => all[id]).filter((r) => r && r.deletedAt === null);
  if (!list.length) return null;
  return (
    <ul className="attachments">
      {list.map((r) => (
        <li key={r.id}>
          <button type="button" className="attachment" onClick={() => openResource(r.id)}>
            <FileGlyph resource={r} /><span className="truncate"><strong>{r.name}</strong><small>{KIND_LABEL[kindOf(r)]}{r.size ? ` · ${fmtBytes(r.size)}` : ''}</small></span>
          </button>
          {onRemove && <IconButton small icon={X} label={`Remove ${r.name}`} onClick={() => onRemove(r.id)} />}
        </li>
      ))}
    </ul>
  );
}
