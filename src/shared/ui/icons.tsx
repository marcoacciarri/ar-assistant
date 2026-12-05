// Decorative line icons. Each sits next to a text label, so they are hidden from screen readers.
import type { ReactNode } from "react";

function Icon({ size = 24, strokeWidth = 2, children }: { size?: number; strokeWidth?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** The app's mark: a camera viewfinder around a single point of attention. */
export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      stroke="var(--accent)"
      strokeWidth={3.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 16V10a4 4 0 0 1 4-4h6" />
      <path d="M32 6h6a4 4 0 0 1 4 4v6" />
      <path d="M42 32v6a4 4 0 0 1-4 4h-6" />
      <path d="M16 42h-6a4 4 0 0 1-4-4v-6" />
      <circle cx="24" cy="24" r="6" />
    </svg>
  );
}

export const KeyIcon = () => (
  <Icon size={22}>
    <circle cx="8" cy="15" r="4" />
    <path d="M11 12l9-9" />
    <path d="M16 7l3 3" />
  </Icon>
);

export const MicIcon = () => (
  <Icon>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0" />
    <path d="M12 18v3" />
  </Icon>
);

export const ListIcon = () => (
  <Icon>
    <path d="M4 6h16" />
    <path d="M4 12h16" />
    <path d="M4 18h10" />
  </Icon>
);

export const PersonIcon = () => (
  <Icon>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </Icon>
);

export const MicOffIcon = () => (
  <Icon>
    <path d="M9 9v2a3 3 0 0 0 5 2.2" />
    <path d="M15 9.5V6a3 3 0 0 0-5.7-1.3" />
    <path d="M5 11a7 7 0 0 0 11.5 5.4" />
    <path d="M19 11a7 7 0 0 1-.4 2.3" />
    <path d="M12 18v3" />
    <path d="M4 3l16 16" />
  </Icon>
);

export const DownloadIcon = () => (
  <Icon>
    <path d="M12 4v11" />
    <path d="M7 11l5 5 5-5" />
    <path d="M5 20h14" />
  </Icon>
);

export const CameraIcon = () => (
  <Icon>
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </Icon>
);

export const CameraOffIcon = () => (
  <Icon>
    <path d="M9.5 5H15l2 3h3v9" />
    <path d="M17 19H4V8h2" />
    <path d="M3 3l18 18" />
  </Icon>
);
