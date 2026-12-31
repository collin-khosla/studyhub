import { useMemo, useState, type FormEvent } from 'react';
import { addDays, diffDays, fmt, fmtTime } from '@/core/dates';
import { usePrefs } from '@/core/preferences';
import { clashes, endAfter, lengthOf } from '@/core/services/schedule';
import { get, useData, useItems } from '@/core/store';
import type { Item } from '@/core/types';
import { reschedule, useShell } from '@/shell/shellStore';
import { Button, DateField, Dialog, Field, TimeField } from '@/ui';
import { ClashNote, LengthField } from './ItemEditor';
import { moveItem } from './itemActions';

function Form({ item, occurrence, close }: { item: Item; occurrence: string | null; close: () => void }) {
  const items = useItems(), types = useData((s) => s.itemTypes);
  const from = occurrence ?? item.start ?? item.end!;
  const span = item.start && item.end ? diffDays(item.start, item.end) : 0;
  const [date, setDate] = useState(from);
  const [time, setTime] = useState(item.startTime);
  const [length, setLength] = useState(lengthOf(item));
  const [saving, setSaving] = useState(false);
  // Without a length to keep, only the days move, and an end time that makes no sense on its own goes.
  const next = useMemo(() => (time && length ? { start: date, startTime: time, ...endAfter(date, time, length) } : { start: date, end: addDays(date, span), startTime: time, endTime: null }), [date, time, length, span]);
  const found = useMemo(() => clashes(items, types, next, item.id), [items, types, next, item.id]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    if (await moveItem(item, occurrence, next)) close();
    setSaving(false);
  };
  const quick = (label: string, days: number) => <Button size="sm" onClick={() => setDate(addDays(from, days))}>{label}</Button>;
  return (
    <form onSubmit={(e) => void save(e)} noValidate>
      <div className="dialog-body reschedule">
        <div className="form-grid">
          <Field label="New date">{(id) => <DateField id={id} label="New date" clearable={false} value={date} onChange={(d) => d && setDate(d)} />}</Field>
          <Field label="New time">{(id) => <TimeField id={id} value={time} placeholder="All day" onChange={(t) => { setTime(t); if (!t) setLength(null); }} />}</Field>
          {time && <LengthField value={length} onChange={setLength} />}
        </div>
        <div className="date-quick" role="group" aria-label="Move by">{quick('A day later', 1)}{quick('A week later', 7)}{quick('Two weeks later', 14)}</div>
        <div role="status"><ClashNote found={found} /></div>
      </div>
      <footer className="dialog-foot"><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" aria-disabled={saving}>Move</Button></footer>
    </form>
  );
}

/** Changes only when something happens, without opening the whole editor. */
export function RescheduleHost() {
  const target = useShell((s) => s.moving);
  const mode = usePrefs((p) => p.calendar.timeFormat);
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);
  const item = get('items', shown?.id);
  const day = shown?.occurrence ?? item?.start ?? item?.end;
  return (
    <Dialog open={!!target} onClose={() => reschedule(null)} width={460} title="Reschedule" onOpenAutoFocus={() => {}}
      description={item && day ? `“${item.title}” is on ${fmt(day, { weekday: 'long', month: 'long', day: 'numeric' })}${item.startTime ? ` at ${fmtTime(item.startTime, mode)}` : ''}.` : undefined}>
      {shown && item && day && <Form key={`${shown.id}${shown.occurrence}`} item={item} occurrence={shown.occurrence} close={() => reschedule(null)} />}
    </Dialog>
  );
}
