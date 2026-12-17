import { ScrollView, StyleSheet, View } from 'react-native';
import { textOf } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';
import { A2UIAxisContext } from '../surface/context';
import { A2UIChildren } from '../surface/A2UINode';
import { sharedStyles } from './shared';
import { ALIGN } from './Flex';

export const List = ({ props }: A2UIComponentProps) => {
  const horizontal = textOf(props.direction) === 'horizontal';
  const align = ALIGN[textOf(props.align)] ?? 'stretch';
  if (!horizontal) {
    return (
      <View style={[sharedStyles.flex, { alignItems: align }]}>
        <A2UIChildren nodes={props.children} />
      </View>
    );
  }
  return (
    <A2UIAxisContext.Provider value="row">
      <ScrollView
        contentContainerStyle={[
          sharedStyles.flex,
          styles.row,
          { alignItems: align },
        ]}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        <A2UIChildren nodes={props.children} />
      </ScrollView>
    </A2UIAxisContext.Provider>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
});
