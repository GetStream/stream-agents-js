import type { ReactNode } from 'react';

import type { IconProps } from '../icons.js';
import { cx } from '../internal/utils.js';

// The call's icons, drawn in strokes on a 24 × 24 grid.
const strokeIcon = (name: string, content: ReactNode) => {
  const Icon = ({ className, ...props }: IconProps) => (
    <svg
      aria-hidden
      className={cx('str-agents__icon', `str-agents__icon--${name}`, className)}
      fill="none"
      focusable={false}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.8}
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      {content}
    </svg>
  );
  return Icon;
};

export const IconMicrophone = strokeIcon(
  'microphone',
  <>
    <rect height="12" rx="3" width="6" x="9" y="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </>,
);

export const IconMicrophoneOff = strokeIcon(
  'microphone-off',
  <path d="M15 9.3V6a3 3 0 0 0-5.7-1.3M9 9v3a3 3 0 0 0 4.9 2.3M5 11a7 7 0 0 0 11.4 5.4M19 11a7 7 0 0 1-.6 2.9M12 18v3M3 3l18 18" />,
);

export const IconCamera = strokeIcon(
  'camera',
  <>
    <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.7l1.5-2h6.6l1.5 2h1.7A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
    <path d="M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7" />
  </>,
);

export const IconCameraOff = strokeIcon(
  'camera-off',
  <path d="M9.2 4h5.6l1.5 2h2.2A2.5 2.5 0 0 1 21 8.5v8.3M18.4 20H5.5A2.5 2.5 0 0 1 3 17.5v-9A2.5 2.5 0 0 1 5.5 6M9.6 10.1a3.5 3.5 0 0 0 4.8 4.9M3 3l18 18" />,
);

export const IconSpeaker = strokeIcon(
  'speaker',
  <path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />,
);

export const IconHangUp = strokeIcon(
  'hang-up',
  <path
    d="M3.5 14.5c-.6-.6-.6-1.6 0-2.2C5.9 9.9 8.9 8.7 12 8.7s6.1 1.2 8.5 3.6c.6.6.6 1.6 0 2.2l-1.6 1.6a1.2 1.2 0 0 1-1.6.1l-2-1.6a1.2 1.2 0 0 1-.4-1v-1.8a10 10 0 0 0-5.8 0v1.8c0 .4-.2.8-.5 1l-2 1.6a1.2 1.2 0 0 1-1.6-.1z"
    fill="currentColor"
    stroke="none"
  />,
);
