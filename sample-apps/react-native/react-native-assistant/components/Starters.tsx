import { useMemo } from 'react';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import type { Suggestion } from '@stream-io/stream-agents-react-native';

import { useBrand } from './Brand';

type IconProps = { color: string };

const Calendar = ({ color }: IconProps) => (
  <Svg
    fill="none"
    height={20}
    stroke={color}
    strokeWidth={1.75}
    viewBox="0 0 20 20"
    width={20}
  >
    <Rect height={13} rx={2.5} width={14} x={3} y={4.5} />
    <Line x1={3} x2={17} y1={8.5} y2={8.5} />
    <Line strokeLinecap="round" x1={7} x2={7} y1={2.5} y2={6} />
    <Line strokeLinecap="round" x1={13} x2={13} y1={2.5} y2={6} />
  </Svg>
);

const Bell = ({ color }: IconProps) => (
  <Svg
    fill="none"
    height={20}
    stroke={color}
    strokeWidth={1.75}
    viewBox="0 0 20 20"
    width={20}
  >
    <Path d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 2h-13z" strokeLinejoin="round" />
    <Path d="M8.25 17.5a1.9 1.9 0 0 0 3.5 0" strokeLinecap="round" />
  </Svg>
);

const Pin = ({ color }: IconProps) => (
  <Svg
    fill="none"
    height={20}
    stroke={color}
    strokeWidth={1.75}
    viewBox="0 0 20 20"
    width={20}
  >
    <Path
      d="M10 18s5.5-5.2 5.5-9.5a5.5 5.5 0 0 0-11 0C4.5 12.8 10 18 10 18z"
      strokeLinejoin="round"
    />
    <Circle cx={10} cy={8.5} r={2} />
  </Svg>
);

const Bowl = ({ color }: IconProps) => (
  <Svg
    fill="none"
    height={20}
    stroke={color}
    strokeWidth={1.75}
    viewBox="0 0 20 20"
    width={20}
  >
    <Path d="M2.5 9.5h15a7.5 7.5 0 0 1-15 0z" strokeLinejoin="round" />
    <Path
      d="M7 6.5c0-1.5 1.5-1.5 1.5-3M11 6.5c0-1.5 1.5-1.5 1.5-3"
      strokeLinecap="round"
    />
  </Svg>
);

/** The starters of an empty conversation, in the brand's accent. */
export const useStarters = (): Suggestion[] => {
  const {
    brand: { accent },
  } = useBrand();
  return useMemo(
    () => [
      {
        actionTitle: 'Check my calendar',
        description:
          "List today's meetings with their times and who's in each, and flag any that overlap.",
        icon: <Calendar color={accent} />,
        title: "What's on my calendar today?",
      },
      {
        actionTitle: 'Set the reminder',
        icon: <Bell color={accent} />,
        prompt: 'Remind me to call mum at 6pm',
        title: 'Remind me to call mum',
      },
      {
        actionTitle: 'Plan my trip',
        description:
          'Two days of things to see, where to eat and how to get around, for a first visit. Museums, viewpoints and the old trams, with a day trip to Sintra if the weather holds, and a few places to hear fado at night.',
        icon: <Pin color={accent} />,
        title: 'Plan a long weekend in Lisbon with a day trip to Sintra',
      },
      {
        actionTitle: 'Find a recipe',
        description:
          "Ideas for dinner with what's usually in the fridge, ready in under 30 minutes.",
        icon: <Bowl color={accent} />,
        title: 'What should I cook tonight?',
      },
    ],
    [accent],
  );
};

/** The header's way to close the starters' list. */
export const CloseIcon = ({ color }: IconProps) => (
  <Svg
    height={24}
    stroke={color}
    strokeLinecap="round"
    strokeWidth={2}
    viewBox="0 0 24 24"
    width={24}
  >
    <Line x1={6} x2={18} y1={6} y2={18} />
    <Line x1={18} x2={6} y1={6} y2={18} />
  </Svg>
);
