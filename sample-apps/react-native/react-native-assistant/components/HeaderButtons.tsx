import { StyleSheet, View } from 'react-native';

import {
  AgentHistoryMenuButton,
  AgentHistoryToggle,
} from '@stream-io/stream-agents-react-native';

import { useAppContext } from '../contexts/AppContext';

/** Opens the drawer with the conversations. */
export const HistoryToggle = ({ onPress }: { onPress: () => void }) => (
  <View style={styles.leading}>
    <AgentHistoryToggle onPress={onPress} />
  </View>
);

/** Pins, renames and deletes the open conversation. */
export const ConversationMenu = () => {
  const { history, openItem, startConversation } = useAppContext();
  if (!history) {
    return null;
  }
  return (
    <View style={styles.trailing}>
      <AgentHistoryMenuButton
        item={openItem}
        onNewChat={() => startConversation()}
        state={history}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  leading: { marginStart: 8 },
  trailing: { marginEnd: 8 },
});
