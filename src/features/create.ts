import { CalendarClock, CalendarPlus, FileUp, ListPlus, NotebookPen, Users, Zap } from 'lucide-react';
import { openArchive, setOverlay } from '@/shell/shellStore';
import type { MenuEntry } from '@/ui';
import { chooseFiles, upload } from './files';
import { newAppointment, newAssignment, newEvent, newNote, newTask } from './itemActions';

export const uploadAnywhere = async () => { await upload(await chooseFiles(), {}, () => openArchive('unsorted')); };

/** The global New menu. Every entry writes to the shared records, whichever app is open. */
export const createMenu = (): MenuEntry[] => [
  { label: 'Assignment', icon: CalendarPlus, keys: 'N', onSelect: newAssignment },
  { label: 'Task', icon: ListPlus, onSelect: newTask },
  { label: 'Appointment', icon: CalendarClock, keys: 'P', onSelect: () => newAppointment() },
  { label: 'Event', icon: Users, keys: 'E', onSelect: newEvent },
  { label: 'Note', icon: NotebookPen, onSelect: () => newNote() },
  { label: 'Upload a resource', icon: FileUp, onSelect: () => void uploadAnywhere() },
  'separator',
  { label: 'Quick capture', icon: Zap, keys: 'Q', onSelect: () => setOverlay('capture') },
];
