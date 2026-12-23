import React from 'react';

import { StyleSheet } from 'react-native';

import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  type AIMarkdownPlugin,
  AIMarkdownPluginsProvider,
} from '@stream-io/stream-agents-react-native';
import { aiChartsPlugin } from '@stream-io/stream-agents-react-native/plugins/charts';
import { aiCodePlugin } from '@stream-io/stream-agents-react-native/plugins/code';
import { Drawer } from 'expo-router/drawer';

import { BrandProvider } from '../components/Brand';
import { ConversationMenu, HistoryToggle } from '../components/HeaderButtons';
import { AppProvider } from '../contexts/AppContext';

import { MenuDrawer } from '../screens/MenuDrawer';

// Charts and highlighted code in replies: each plugin brings its own libraries, which an app
// installs only for what it shows.
const markdownPlugins: readonly AIMarkdownPlugin[] = [
  aiChartsPlugin(),
  aiCodePlugin(),
];

export default function Layout() {
  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <AppProvider>
          <BrandProvider>
            <GestureHandlerRootView style={styles.container}>
              <AIMarkdownPluginsProvider plugins={markdownPlugins}>
                <Drawer
                  drawerContent={MenuDrawer}
                  screenOptions={({ navigation }) => ({
                    drawerStyle: { width: 330 },
                    headerLeft: () => (
                      <HistoryToggle onPress={() => navigation.openDrawer()} />
                    ),
                    headerRight: ConversationMenu,
                    headerShadowVisible: false,
                    headerTitleAlign: 'center',
                  })}
                >
                  <Drawer.Screen
                    name={'index'}
                    options={{ title: 'Assistant' }}
                  />
                </Drawer>
              </AIMarkdownPluginsProvider>
            </GestureHandlerRootView>
          </BrandProvider>
        </AppProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
