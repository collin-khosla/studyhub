import { BookOpen, Blocks, Briefcase, CalendarClock, CalendarDays, ClipboardList, Flag, GraduationCap, HeartPulse, House, Music, Phone, Plane, SquareCheck, Star, Trophy, Users, Utensils, type LucideIcon } from 'lucide-react';
import { TYPE_ICONS, type TypeIcon } from '@/core/schema';
import { cx, tone } from './controls';

const ICONS: Record<TypeIcon, [LucideIcon, string]> = {
  clipboard: [ClipboardList, 'Clipboard'], book: [BookOpen, 'Book'], blocks: [Blocks, 'Blocks'], graduation: [GraduationCap, 'Graduation cap'], check: [SquareCheck, 'Checkbox'], people: [Users, 'People'],
  trophy: [Trophy, 'Trophy'], appointment: [CalendarClock, 'Calendar and clock'], calendar: [CalendarDays, 'Calendar'], star: [Star, 'Star'], health: [HeartPulse, 'Health'], work: [Briefcase, 'Briefcase'],
  music: [Music, 'Music'], travel: [Plane, 'Plane'], food: [Utensils, 'Food'], home: [House, 'House'], phone: [Phone, 'Phone'], flag: [Flag, 'Flag'],
};

/** The icon of a kind of item, in its color. Always next to the type's name or a title, so it is hidden from screen readers. */
export const TypeGlyph = ({ type, size = 15, plain }: { type?: { icon: string; color: string }; size?: number; /** Takes the color of the text around it. */ plain?: boolean }) => {
  const [Icon] = ICONS[type?.icon as TypeIcon] ?? ICONS.calendar;
  return <Icon size={size} strokeWidth={2.1} aria-hidden className={cx('type-glyph', !plain && 'tone')} style={plain ? undefined : tone(type?.color)} />;
};

export const IconPicker = ({ value, color, onChange, label }: { value: string; color: string; onChange: (icon: TypeIcon) => void; label: string }) => (
  <div className="icon-picks" role="radiogroup" aria-label={label}>
    {TYPE_ICONS.map((k) => <button key={k} type="button" role="radio" aria-checked={k === value} aria-label={ICONS[k][1]} title={ICONS[k][1]} onClick={() => onChange(k)}><TypeGlyph type={{ icon: k, color }} size={18} /></button>)}
  </div>
);
