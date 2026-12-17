import { View, type ViewStyle } from 'react-native';
import { textOf } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';
import { A2UIAxisContext } from '../surface/context';
import { A2UIChildren } from '../surface/A2UINode';
import { sharedStyles } from './shared';

const JUSTIFY: Record<string, ViewStyle['justifyContent']> = {
  center: 'center',
  end: 'flex-end',
  spaceAround: 'space-around',
  spaceBetween: 'space-between',
  spaceEvenly: 'space-evenly',
  start: 'flex-start',
  stretch: 'flex-start',
};

export const ALIGN: Record<string, ViewStyle['alignItems']> = {
  center: 'center',
  end: 'flex-end',
  start: 'flex-start',
  stretch: 'stretch',
};

const Flex = ({
  direction,
  props,
}: A2UIComponentProps & { direction: 'column' | 'row' }) => (
  <A2UIAxisContext.Provider value={direction}>
    <View
      style={[
        sharedStyles.flex,
        {
          alignItems:
            ALIGN[textOf(props.align)] ??
            (direction === 'row' ? 'center' : 'stretch'),
          flexDirection: direction,
          justifyContent: JUSTIFY[textOf(props.justify)] ?? 'flex-start',
        },
      ]}
    >
      <A2UIChildren nodes={props.children} />
    </View>
  </A2UIAxisContext.Provider>
);

export const Row = (props: A2UIComponentProps) => (
  <Flex {...props} direction="row" />
);

export const Column = (props: A2UIComponentProps) => (
  <Flex {...props} direction="column" />
);
