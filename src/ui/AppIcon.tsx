import { useId, type ReactNode } from 'react';
import type { AppId } from '@/core/preferences';

/**
 * Every app is a divider in the same binder: one silhouette, with the tab cut at
 * a different position so neighbouring icons read as a staggered set.
 */
const LEFT = 'M4 10a7 7 0 0 1 7-7h9c4.200 0 4.800 6 9 6h11a12 12 0 0 1 12 12v19a12 12 0 0 1-12 12H16a12 12 0 0 1-12-12z';
const CENTER = 'M4 21A12 12 0 0 1 16 9h.5c4.200 0 4.800-6 9-6h5c4.200 0 4.800 6 9 6h.5a12 12 0 0 1 12 12v19a12 12 0 0 1-12 12H16A12 12 0 0 1 4 40z';
const RIGHT = 'M52 10a7 7 0 0 0-7-7h-9c-4.200 0-4.800 6-9 6H16A12 12 0 0 0 4 21v19a12 12 0 0 0 12 12h24a12 12 0 0 0 12-12z';

const ART: Record<AppId, { color: string; tab: string; glyph: ReactNode }> = {
  calendar: {
    color: '#D2432E', tab: LEFT,
    glyph: (
      <g fill="#fff">
        {[14, 24.500, 35].map((x) => <rect key={x} x={x} y="19.500" width="7" height="7" rx="2.200" opacity="0.5" />)}
        <rect x="14" y="31" width="7" height="7" rx="2.200" opacity="0.5" />
        <rect x="24.500" y="31" width="17.500" height="7" rx="2.200" />
      </g>
    ),
  },
  todo: { color: '#1A7F56', tab: CENTER, glyph: <path d="M17 31.500l7.500 7.500L40 22.500" fill="none" stroke="#fff" strokeWidth="4.200" strokeLinecap="round" strokeLinejoin="round" /> },
  archive: {
    color: '#A8690A', tab: RIGHT,
    glyph: (
      <g fill="#fff">
        <rect x="13.500" y="19" width="7" height="22" rx="2.200" />
        <rect x="23" y="19" width="7" height="22" rx="2.200" opacity="0.55" />
        <rect x="32.500" y="19" width="7" height="22" rx="2.200" transform="rotate(-14 36 30)" />
      </g>
    ),
  },
  notes: {
    color: '#2F55D4', tab: LEFT,
    glyph: (
      <g fill="none" stroke="#fff" strokeWidth="3.600" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 38l1.800-7.200L33 16.800a3.800 3.800 0 0 1 5.400 5.400L24.200 36.200z" />
        <path d="M31.500 39.500h8" opacity="0.6" />
      </g>
    ),
  },
  focus: {
    color: '#8A3B75', tab: CENTER,
    glyph: (
      <g fill="none" stroke="#fff" strokeLinecap="round">
        <circle cx="28" cy="30" r="10.500" strokeWidth="4" opacity="0.45" />
        <path d="M28 19.500A10.500 10.500 0 0 1 36.700 35.900" strokeWidth="4" />
      </g>
    ),
  },
  insights: {
    color: '#0B7486', tab: RIGHT,
    glyph: (
      <g fill="#fff">
        <rect x="14.500" y="31" width="7" height="9.500" rx="2.200" opacity="0.55" />
        <rect x="24.500" y="25" width="7" height="15.500" rx="2.200" opacity="0.8" />
        <rect x="34.500" y="18.500" width="7" height="22" rx="2.200" />
      </g>
    ),
  },
  exam: {
    color: '#8D9894', tab: LEFT,
    glyph: (
      <g fill="none" stroke="#fff" strokeWidth="3.600" strokeLinecap="round" strokeDasharray="0.1 6.600">
        <path d="M15 36.500c7 0 6-13 13-13s6 7 13 7" />
      </g>
    ),
  },
  settings: {
    color: '#46544F', tab: RIGHT,
    glyph: (
      <g stroke="#fff" strokeWidth="3.600" strokeLinecap="round" fill="#46544F">
        <path d="M15 24.500h26M15 36h26" />
        <circle cx="34" cy="24.500" r="3.800" /><circle cx="22" cy="36" r="3.800" />
      </g>
    ),
  },
};
export const appColor = (id: AppId) => ART[id].color;

export function AppIcon({ id, size = 40, muted = false }: { id: AppId; size?: number; muted?: boolean }) {
  const gid = useId();
  const { color, tab, glyph } = ART[id];
  return (
    <svg className="app-icon" width={size} height={size} viewBox="0 0 56 56" aria-hidden="true" style={muted ? { filter: 'grayscale(1)', opacity: 0.62 } : undefined}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.16" />
          <stop offset="0.600" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="tile" d={tab} fill={color} />
      <path d={tab} fill={`url(#${gid})`} />
      {glyph}
    </svg>
  );
}

/** Two tab dividers interlocked into an S. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M8 13a7 7 0 0 1 7-7h18a7 7 0 0 1 7 7v2.500a3 3 0 0 1-3 3H20a3 3 0 0 0-3 3 3 3 0 0 1-3 3h-1a5 5 0 0 1-5-5z" fill="var(--accent)" />
      <path d="M40 35a7 7 0 0 1-7 7H15a7 7 0 0 1-7-7v-2.500a3 3 0 0 1 3-3h17a3 3 0 0 0 3-3 3 3 0 0 1 3-3h1a5 5 0 0 1 5 5z" fill="currentColor" />
    </svg>
  );
}
export const Wordmark = ({ size = 30 }: { size?: number }) => (
  <span className="wordmark"><Mark size={size} /><span>StudyHub</span></span>
);
