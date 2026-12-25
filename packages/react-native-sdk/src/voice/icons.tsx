import { type ReactNode } from 'react';
import Svg, { Path, Rect } from 'react-native-svg';

// The call's icons, drawn in strokes on a 24 × 24 grid, as on the web. Decorative: their
// buttons' labels say what they do.

type CallIconProps = { color: string; size?: number };

const strokeIcon = (content: ReactNode) => {
  const Icon = ({ color, size = 24 }: CallIconProps) => (
    <Svg
      accessibilityElementsHidden
      fill="none"
      height={size}
      importantForAccessibility="no-hide-descendants"
      stroke={color}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.8}
      viewBox="0 0 24 24"
      width={size}
    >
      {content}
    </Svg>
  );
  return Icon;
};

export const MicrophoneIcon = strokeIcon(
  <>
    <Rect height={12} rx={3} width={6} x={9} y={3} />
    <Path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </>,
);

export const CameraIcon = strokeIcon(
  <>
    <Path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.7l1.5-2h6.6l1.5 2h1.7A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
    <Path d="M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7" />
  </>,
);

export const CameraOffIcon = strokeIcon(
  <Path d="M9.2 4h5.6l1.5 2h2.2A2.5 2.5 0 0 1 21 8.5v8.3M18.4 20H5.5A2.5 2.5 0 0 1 3 17.5v-9A2.5 2.5 0 0 1 5.5 6M9.6 10.1a3.5 3.5 0 0 0 4.8 4.9M3 3l18 18" />,
);
