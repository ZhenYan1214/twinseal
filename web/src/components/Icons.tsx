import type { ReactNode } from "react";

const Svg = ({ size = 16, children, stroke = 1.8 }: { size?: number; children: ReactNode; stroke?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={stroke}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

/** TwinSeal mark: two interlocking seal halves, the wallet seal and the post-quantum seal. Colors tuned for the dark UI. */
export const Logo = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 -28 321 321" aria-hidden="true">
    <path d="M96.0 0.0 L171.0 0.0 Q180 0 174.9 7.4 L104.0 110.8 Q95 124 106.2 135.4 L148.8 178.6 Q160 190 151.5 203.6 L121.5 251.4 Q113 265 97.0 265.0 L88.0 265.0 Q72 265 60.7 253.7 L11.3 204.3 Q0 193 0.0 177.0 L0.0 98.0 Q0 82 11.2 70.5 L68.8 11.5 Q80 0 96.0 0.0 Z" fill="#e3eee9" />
    <path d="M222.0 0.0 L234.0 0.0 Q250 0 261.3 11.3 L309.7 59.7 Q321 71 321.0 87.0 L321.0 170.0 Q321 186 309.7 197.3 L253.3 253.7 Q242 265 226.0 265.0 L148.0 265.0 Q139 265 144.3 257.7 L212.5 164.9 Q222 152 211.0 140.4 L163.0 89.6 Q152 78 161.1 64.8 L196.9 13.2 Q206 0 222.0 0.0 Z" fill="#4aa385" />
  </svg>
);

export const CheckIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size} stroke={2.4}><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>
);
export const CrossIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size} stroke={2.4}><path d="M7 7l10 10M17 7L7 17" /></Svg>
);
export const WarnIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size} stroke={2.4}><path d="M12 7v6" /><path d="M12 17h.01" /></Svg>
);
export const ClockIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size} stroke={2.2}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l2.5 2" /></Svg>
);
export const DashIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size} stroke={2.4}><path d="M7 12h10" /></Svg>
);
export const ShieldIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="M12 3l7 3v5.5c0 4.4-3 8.2-7 9.5-4-1.3-7-5.1-7-9.5V6l7-3z" /><path d="M9 12l2 2 4-4" /></Svg>
);
export const KeyIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l2 2M14 9l2 2" /></Svg>
);
export const AtomIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="1.4" />
    <ellipse cx="12" cy="12" rx="9" ry="3.6" />
    <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)" />
    <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)" />
  </Svg>
);
export const BoltIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z" /></Svg>
);
export const BotIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 4v4M9 13h.01M15 13h.01" /></Svg>
);
export const GlobeIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z" /></Svg>
);
export const PenIcon =({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="M4 20l4-1 11-11-3-3L5 16l-1 4z" /><path d="M14 6l3 3" /></Svg>
);
export const ArrowRightIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size} stroke={2}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>
);
export const ChevronIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size} stroke={2}><path d="M9 6l6 6-6 6" /></Svg>
);
export const ExternalIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size} stroke={2}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Svg>
);
export const InboxIcon = ({ size = 28 }: { size?: number }) => (
  <Svg size={size} stroke={1.5}><path d="M4 13l2.5-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5z" /><path d="M4 13h4.5l1.5 2h4l1.5-2H20" /></Svg>
);
export const PowerIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size} stroke={2}><path d="M12 3v8M6.3 7a8 8 0 1 0 11.4 0" /></Svg>
);

export const GitHubIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.27-.01-1-.02-1.96-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.770 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.04 11.04 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.13 0 1.54-.01 2.78-.01 3.16 0 .31.21.68.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
  </svg>
);

export const SearchIcon = ({ size = 15 }: { size?: number }) => (
  <Svg size={size}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></Svg>
);
export const MenuIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="M4 7h16M4 12h16M4 17h16" /></Svg>
);
export const InfoIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></Svg>
);
export const CopyIcon = ({ size = 14 }: { size?: number }) => (
  <Svg size={size}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></Svg>
);
export const CodeIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" /></Svg>
);
export const BookIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2V5Z" /><path d="M4 20a2 2 0 0 0 2 2h13v-4" /></Svg>
);
export const PlayIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5 3.5-5 3.5v-7Z" /></Svg>
);
export const LayersIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" /></Svg>
);
export const ListIcon = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></Svg>
);
