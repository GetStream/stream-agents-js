import React from 'react';

import { StyleSheet } from 'react-native';

import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Drawer } from 'expo-router/drawer';

import { BrandProvider } from '../components/Brand';
import { AppProvider } from '../contexts/AppContext';

import { MenuDrawer } from '../screens/MenuDrawer';

export default function Layout() {
  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <AppProvider>
          <BrandProvider>
            <GestureHandlerRootView style={styles.container}>
              <Drawer
                drawerContent={MenuDrawer}
                screenOptions={{ drawerStyle: { width: 300 } }}
              >
                <Drawer.Screen name={'index'} />
              </Drawer>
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
