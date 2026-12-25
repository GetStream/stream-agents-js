import { useEffect, useState } from 'react';
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AgentHistoryView } from '@stream-io/stream-agents-react-native';
import {
  type DrawerContentComponentProps,
  useDrawerStatus,
} from 'expo-router/drawer';

import { AgentConfig } from '../agent/config';
import { useAppContext } from '../contexts/AppContext';
import { Settings } from './Settings';

/** Who is using the app, under the conversations. It opens the settings. */
const Account = () => {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Pressable
        accessibilityHint="Opens the settings"
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.account,
          { opacity: pressed ? 0.6 : 1 },
        ]}
      >
        <View style={styles.avatar}>
          <Text style={styles.initial}>{AgentConfig.user.name[0]}</Text>
        </View>
        <Text style={styles.name}>{AgentConfig.user.name}</Text>
      </Pressable>
      <Modal animationType="slide" onRequestClose={close} visible={open}>
        <SafeAreaView style={styles.settings}>
          <Pressable
            accessibilityRole="button"
            onPress={close}
            style={styles.done}
          >
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
          <ScrollView>
            <Settings />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </>
  );
};

/** The person's conversations with the agent, in the drawer beside the open one. */
export const MenuDrawer = ({ navigation }: DrawerContentComponentProps) => {
  const { history, openConversation, sessionId, startConversation } =
    useAppContext();
  // The drawer itself hides the keyboard only when it is dragged.
  const status = useDrawerStatus();
  useEffect(() => Keyboard.dismiss(), [status]);

  if (!history) {
    return null;
  }
  return (
    <AgentHistoryView
      footer={<Account />}
      onNewChat={() => {
        startConversation({ write: true });
        navigation.closeDrawer();
      }}
      onOpen={(item) => {
        openConversation(item);
        navigation.closeDrawer();
      }}
      selectedId={sessionId}
      state={history}
    />
  );
};

const styles = StyleSheet.create({
  account: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
  },
  avatar: {
    alignItems: 'center',
    backgroundColor: '#E3EDFF',
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  done: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 16,
  },
  doneText: { color: '#005FFF', fontSize: 17, fontWeight: '600' },
  initial: { color: '#005FFF', fontWeight: '600' },
  name: { fontSize: 16, fontWeight: '600' },
  settings: { backgroundColor: '#FFFFFF', flex: 1 },
});
