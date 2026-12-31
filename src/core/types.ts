/**
 * Shared data model.
 *
 * Calendar, To-Do, Archive, Notes and Focus are views over these records. An
 * assignment exists exactly once, as an Item; no app keeps its own copy.
 */
export type ID = string;
/** Local calendar date, YYYY-MM-DD. Deliberately not a timestamp: "due Friday" has no time zone. */
export type ISODate = string;
/** Local wall-clock time, HH:mm. */
export type TimeHM = string;

export interface BaseRecord {
  id: ID;
  createdAt: number;
  updatedAt: number;
  /** Set when the record is in Recently deleted. Doubles as a tombstone for future sync. */
  deletedAt: number | null;
  /** Increments on every write. With updatedAt, gives a sync engine what it needs to detect conflicts. */
  rev: number;
  /** Part of the example semester, so it can be removed in one step. */
  sample?: boolean;
}

export type Size = 'S' | 'M' | 'L';
export type PriorityOverride = 'auto' | 'high' | 'medium' | 'low';
/** How long before something starts to say so: the time chosen in Settings, never, or this many minutes. */
export type Reminder = 'default' | 'off' | number;

export interface LinkRef { id: ID; label: string; url: string }
export interface Step { id: ID; text: string; done: boolean }

export interface Recurrence {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  /** 0 = Sunday. Only used by weekly rules. */
  weekdays: number[];
  until: ISODate | null;
}

export interface Item extends BaseRecord {
  typeId: ID;
  title: string;
  description: string;
  notes: string;
  subjectId: ID | null;
  /** Assigned/start date. Null means the item only has a deadline or single date. */
  start: ISODate | null;
  /** Deadline for tasks, last day for events. Null means no date. */
  end: ISODate | null;
  startTime: TimeHM | null;
  endTime: TimeHM | null;
  /** Where it happens, in the person's own words. Empty when there is nowhere to name. Never sent anywhere. */
  location: string;
  reminder: Reminder;
  size: Size | null;
  priority: PriorityOverride;
  completedAt: number | null;
  steps: Step[];
  links: LinkRef[];
  /** Attachments are Course Archive resources, never copies. */
  resourceIds: ID[];
  tags: string[];
  repeat: Recurrence | null;
  /** Occurrence dates removed from a repeating item. */
  skips: ISODate[];
  /** Occurrence date -> completion time, for repeating tasks. */
  done: Record<ISODate, number>;
}

export interface ItemType extends BaseRecord {
  name: string;
  color: string;
  /** One of TYPE_ICONS, so a type can be told apart without its color. */
  icon: string;
  /** Tasks can be completed and appear in To-Do. Events only appear in Calendar. */
  tracksCompletion: boolean;
  /** Leaves To-Do by itself once the date passes, e.g. exams. */
  expires: boolean;
  builtIn: boolean;
  order: number;
}

export interface Subject extends BaseRecord {
  name: string;
  color: string;
  teacher: string;
  room: string;
  order: number;
}

export interface Category extends BaseRecord { name: string; order: number }

export type FolderKind = 'folder' | 'course' | 'unit' | 'topic';
export interface Folder extends BaseRecord {
  name: string;
  kind: FolderKind;
  parentId: ID | null;
  subjectId: ID | null;
}

export interface Resource extends BaseRecord {
  kind: 'file' | 'link';
  name: string;
  description: string;
  fileName: string;
  mime: string;
  size: number;
  blobId: ID | null;
  url: string;
  thumb: string | null;
  subjectId: ID | null;
  folderId: ID | null;
  categoryId: ID | null;
  topic: string;
  tags: string[];
  favorite: boolean;
}

/** TipTap document JSON. Kept opaque here so the data layer does not depend on the editor. */
export type RichDoc = { type: string; content?: unknown[]; [key: string]: unknown };

export interface Note extends BaseRecord {
  title: string;
  content: RichDoc | null;
  /** Plain text mirror of content, for search and previews. */
  text: string;
  subjectId: ID | null;
  categoryId: ID | null;
  topic: string;
  tags: string[];
  pinned: boolean;
  favorite: boolean;
  itemIds: ID[];
  resourceIds: ID[];
}

export interface NoteRevision extends BaseRecord {
  noteId: ID;
  title: string;
  content: RichDoc | null;
  text: string;
}

export interface FocusSession extends BaseRecord {
  itemId: ID | null;
  subjectId: ID | null;
  startedAt: number;
  minutes: number;
  plannedMinutes: number;
}

export interface Tables {
  items: Item;
  itemTypes: ItemType;
  subjects: Subject;
  categories: Category;
  folders: Folder;
  resources: Resource;
  notes: Note;
  revisions: NoteRevision;
  sessions: FocusSession;
}
export type TableName = keyof Tables;
export const TABLES: TableName[] = [
  'items', 'itemTypes', 'subjects', 'categories', 'folders', 'resources', 'notes', 'revisions', 'sessions',
];
export type Snapshot = { [K in TableName]: Tables[K][] };

/** A change set. Every write in the app is a list of these, applied atomically. */
export type Op =
  | { [K in TableName]: { op: 'put'; table: K; value: Tables[K] } }[TableName]
  | { op: 'purge'; table: TableName; id: ID }
  | { op: 'putBlob'; id: ID; blob: Blob }
  | { op: 'purgeBlob'; id: ID };
