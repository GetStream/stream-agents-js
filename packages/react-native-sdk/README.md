# Stream Agents React Native SDK

<p align="center">
  <a href="https://www.npmjs.com/package/@stream-io/stream-agents-react-native"><img src="https://img.shields.io/npm/v/@stream-io/stream-agents-react-native" alt="npm" /></a>
  <a href="https://reactnative.dev"><img src="https://img.shields.io/badge/React%20Native-0.80%2B-61dafb" alt="React Native 0.80+" /></a>
  <a href="https://docs.expo.dev/develop/development-builds/introduction/"><img src="https://img.shields.io/badge/Expo-dev%20build-000020" alt="Expo development build" /></a>
</p>

The React Native SDK for the open source [Stream Agents Go framework](https://github.com/getstream/agents). Build AI chat and voice into an iOS and Android app: use the drop-in views, or build your own on the same state.

- **Build quickly**. One component, `AgentSessionView`, gives you a complete assistant: streaming replies, reasoning, tool calls, approvals and a composer with on-device dictation, photos and files.
- **Sovereign AI**. No lock-in to a model, its persistence or its memory: the agent's model is your backend's choice, so swap it without shipping a new build.
- **Performance and edge**. A fast Go backend on an edge network around the world, and voice on Stream's audio-only WebRTC build, without the Stream Video SDK.

Features: drop-in chat and voice views, state stores for a UI of your own, tools that run on the phone, human-in-the-loop approvals, connector sign-in in the system browser, generative UI with A2UI, charts and highlighted code in replies, conversation history, theming and translations. Works with Expo (development builds) and bare React Native.

## UI Components

Drop in `AgentSessionView` and `VoiceView` for a complete assistant experience, or customize any slot with `componentFactory`, `AgentThemeProvider` and `AgentTranslationProvider`. They are the views of [`@stream-io/stream-agents-react`](https://github.com/GetStream/stream-agents-js/tree/main/packages/react-sdk#ui-components), native on iOS and Android:

- **Chat, reasoning and Markdown.** Streaming text, collapsible reasoning, tables and code that scroll sideways, and a composer that rides the keyboard, with dictation, photos and files.
- **Tools, approvals and OAuth.** Tools that run on the phone, human-in-the-loop approval cards, and connector sign-in in the system's sign-in browser.
- **Real-time voice.** `VoiceView` with the Skia-drawn `VoiceGlow` and `VoiceWave`, live captions, the tools the agent calls and a tool's question, over the same conversation as the chat.

<table>
  <tr>
    <td align="center" width="50%">
      <img src="https://raw.githubusercontent.com/GetStream/stream-agents-js/main/docs/images/rn-chat.png" alt="React Native chat with a Markdown comparison table and a syntax-highlighted TypeScript block" width="260" /><br />
      <strong>Chat, Reasoning & Markdown</strong><br />
      <sub>Streaming text, tables and code that scroll sideways, copy, share, regenerate and feedback</sub>
    </td>
    <td align="center" width="50%">
      <img src="https://raw.githubusercontent.com/GetStream/stream-agents-js/main/docs/images/rn-voice.png" alt="React Native VoiceView ready to listen, with the Skia VoiceGlow and call controls" width="260" /><br />
      <strong>Real-Time Voice</strong><br />
      <sub>Skia <code>VoiceGlow</code>, live captions, camera, mute and hang-up controls</sub>
    </td>
  </tr>
</table>

## Generative UI

With `@stream-io/stream-agents-react-native/a2ui`, agents can reply with interactive native components instead of plain text, combining the built-in A2UI components with your own app-specific ones:

<table>
  <tr>
    <td align="center" width="50%">
      <img src="https://raw.githubusercontent.com/GetStream/stream-agents-js/main/docs/images/rn-genui.png" alt="A2UI weekend plan with place cards, a tip, a pace and interests form, and follow-up actions" width="260" /><br />
      <strong>Built-in A2UI Components</strong><br />
      <sub>Cards, tabs, choice chips, buttons and follow-up actions, rendered as native views</sub>
    </td>
    <td align="center" width="50%">
      <img src="https://raw.githubusercontent.com/GetStream/stream-agents-js/main/docs/images/rn-cards.png" alt="Custom native components in an A2UI reply: restaurant cards, an availability gauge, and a table selector" width="260" /><br />
      <strong>Custom Native Components</strong><br />
      <sub>Mix your own components (<code>RestaurantCard</code>, <code>AvailabilityGauge</code>, <code>SeatSelector</code>) into agent replies</sub>
    </td>
  </tr>
</table>

Wire it into `AgentSessionView` with `AIUIHost`, one per conversation:

```tsx
import { useMemo } from 'react';
import {
  AgentSessionView,
  AIUIHost,
  aiUIActionJSON,
  useAgentSessionState,
} from '@stream-io/stream-agents-react-native';
import { createA2UIRenderer } from '@stream-io/stream-agents-react-native/a2ui';
import { api } from './api';
import { myComponents } from './components';

export function Chat() {
  const state = useAgentSessionState(api.agent('my-agent'));
  const ui = useMemo(
    () =>
      state &&
      new AIUIHost({
        components: myComponents,
        renderers: [createA2UIRenderer()],
        send: (action) =>
          state.createResponse(action.label, {
            uiAction: aiUIActionJSON(action),
          }),
      }),
    [state],
  );
  if (!state) return null;
  return <AgentSessionView state={state} ui={ui} />;
}
```

Your own components are made with `defineAIUIComponent`. The renderer needs `@a2ui/web_core`; see [Generative UI](https://getstream.io/agents/docs/ui/?client=react-native#show-it-in-your-app).

## Quick Links

- [Quickstart](https://getstream.io/agents/docs/quickstart/?client=react-native&server=go-golang): build an agent and connect a React Native app to it
- [Documentation](https://getstream.io/agents/docs/?client=react-native): agents, sessions, tools, connectors and auth
- [State](https://getstream.io/agents/docs/state/?client=react-native): a custom UI on `AgentSessionState`
- [UI and theming](https://getstream.io/agents/docs/ui/?client=react-native): themes, translations, component factories and generative UI
- [`react-native-assistant`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/react-native/react-native-assistant): a complete sample app, with a list of conversations, generated UI and voice mode
- [`stream-react-native` agent skill](https://getstream.io/agent-skills/docs/skills/stream-react-native/): teaches Claude Code, Cursor or Codex to build with this SDK. Add it with `getstream skills stream-react-native`, or start from [getstream.io/SKILL.md](https://getstream.io/SKILL.md)
- [MCP server](https://getstream.io/cli/docs/mcp/): gives your coding agent access to your Stream apps

## Requirements

React 19 and React Native 0.80 or later. The package has native code, so an Expo app needs a development build: Expo Go can't run it.

## Packages

Install only what your app uses. Voice, charts, highlighted code and generative UI are separate entry points whose libraries are optional peer dependencies, so an app that only chats never installs WebRTC or a chart library.

| Package                                                | What it provides                                                                                                                                                                              | Needs                                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `@stream-io/stream-agents`                             | The client (`StreamAgents`), sessions, tools (`Tools`), and the conversation state: `AgentSessionState` in `/chat`, `VoiceState` in `/voice`. No UI.                                          |                                                                                        |
| `@stream-io/stream-agents-react-native`                | Drop-in views: `AgentSessionView`, `AgentHistoryView`, `MessageList`, `MessageComposer` with dictation, reasoning, tool call and approval cards, and connector sign-in in the system browser. | `@stream-io/stream-agents`                                                             |
| `@stream-io/stream-agents-react-native/voice`          | A voice call with the agent, `VoiceView`, and its visuals, `VoiceGlow` and `VoiceWave`.                                                                                                       | `@shopify/react-native-skia`, and one WebRTC package for the call: see [Voice](#voice) |
| `@stream-io/stream-agents-react-native/a2ui`           | Renders the interactive UI an agent writes in A2UI. See [Generative UI](#generative-ui).                                                                                                      | `@a2ui/web_core`                                                                       |
| `@stream-io/stream-agents-react-native/plugins/code`   | Highlighted code in replies, with `aiCodePlugin`.                                                                                                                                             | `react-syntax-highlighter`                                                             |
| `@stream-io/stream-agents-react-native/plugins/charts` | Charts in replies, with `aiChartsPlugin`.                                                                                                                                                     | `@shopify/react-native-skia` and `victory-native`                                      |

## Installation

```bash
npx expo install @stream-io/stream-agents @stream-io/stream-agents-react-native \
  react-native-reanimated react-native-worklets react-native-gesture-handler \
  react-native-keyboard-controller react-native-safe-area-context react-native-svg \
  expo-image-picker expo-document-picker expo-clipboard @react-native-community/netinfo
```

`expo-image-picker` lets the composer attach photos, `expo-document-picker` a PDF or Word file (up to 8 MB, one per question; turn it off with `enableFiles={false}` where your router takes none, such as for guests), `expo-clipboard` lets a reply be copied, and `@react-native-community/netinfo` lets the conversation say the device is offline; leave any out to go without. Add `expo-media-library`, with its `savePhotosPermission`, to let people save the photos and videos of a message to their device. Without NetInfo a lost network shows only as reconnecting, unless the app says where its network is with `network.setStatusReporter` or `network.setStatus`. `npx expo install` adds the package's config plugin to `app.json` (check that `plugins` lists `@stream-io/stream-agents-react-native`). It turns on dictation, with the iOS usage texts and the Android permission it needs. Run the app with `npx expo run:ios` or `npx expo run:android`.

In a React Native app without Expo, install with npm, use `react-native-image-picker`, `@react-native-documents/picker` and `@react-native-clipboard/clipboard` in place of the Expo modules, and then:

- Add `react-native-worklets/plugin` last in `babel.config.js`, and run `pod install` in `ios/`.
- For dictation, put `$StreamAgentsEnableDictation = true` above `use_native_modules!` in the Podfile, add `NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription` to `Info.plist`, and add `RECORD_AUDIO` to the Android manifest. iOS stops the app if a usage text is missing.
- For voice, add `NSMicrophoneUsageDescription` and the `audio` entry of `UIBackgroundModes` to `Info.plist`. On Android the package's own manifest declares the microphone foreground service and its permissions, merged only into apps with WebRTC (see [Voice](#voice)).
- For the composer's camera, add `NSCameraUsageDescription` and `CAMERA`.
- To let people save the photos of a message, install `@react-native-camera-roll/camera-roll` and add `NSPhotoLibraryAddUsageDescription`.
- For the camera the agent looks through on a voice call, also put `$StreamAgentsEnableCamera = true` above `use_native_modules!` in the Podfile (see [The camera](#the-camera)).
- An app that React Native 0.88+ builds with Swift Package Manager (`npx react-native spm`) links the package without CocoaPods. The Podfile switch doesn't apply there: turn dictation on with `"stream-agents": { "enableDictation": true }` in the app's `package.json` (CocoaPods reads it too), and reset Xcode's package caches after changing it.

## Quickstart

### 1. Sign in

Create a `StreamAgents` with your Stream API key and set the user. In development, paste a token from `getstream token jlahey --ttl 2h`. In production, pass a function that fetches the token from your backend; it is called again before the token expires. The later steps import this file as `./api`:

```ts
// api.ts
import { StreamAgents } from '@stream-io/stream-agents';

export const api = new StreamAgents({ apiKey: 'your_api_key' });

export async function signIn() {
  await api.setUser('jlahey', 'your_user_token');
}
```

### 2. Show a chat

`useAgentSessionState` opens a session with the agent and closes it when the component unmounts. `AgentSessionView` shows it: messages streaming in, reasoning, tool calls and the composer. The app's root needs `GestureHandlerRootView`, so the starters open with a swipe, stacked photos are swiped through, and code blocks and tables scroll sideways, and `KeyboardProvider`, so the composer rides the keyboard:

```tsx
import { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  AgentSessionView,
  useAgentSessionState,
} from '@stream-io/stream-agents-react-native';
import { api, signIn } from './api';

function Chat() {
  const state = useAgentSessionState(api.agent('my-agent'));
  if (!state) return null;
  return (
    <AgentSessionView state={state} suggestions={['What can you help with?']} />
  );
}

export default function App() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    signIn().then(() => setSignedIn(true), console.error);
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <SafeAreaView style={{ flex: 1 }}>
            {signedIn ? <Chat /> : null}
          </SafeAreaView>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
```

To carry on an earlier conversation, pass its id: `useAgentSessionState(agent, { sessionId })`. To start a new one in place, as a New chat button does, call `state.reset()`; to move to another, `state.switchTo(sessionId)`. Both keep the same state, so the composer and what was typed stay.

### 3. Add real-time voice

The call runs on `@stream-io/stream-agents/voice`, an audio-only call client of the SDK's own, on Stream's audio-only WebRTC build. The app doesn't need the Stream Video SDK. Install it, then rebuild the app:

```bash
npx expo install @stream-io/react-native-webrtc-audio-only @react-native-community/netinfo @shopify/react-native-skia
```

An app that also uses the Stream Video React Native SDK keeps the full `@stream-io/react-native-webrtc` it already has instead: voice runs on whichever of the two is installed, and an app can't have both. On iOS the config plugin adds the microphone usage text and background audio; on Android the package's own manifest brings the microphone foreground service. [Voice](#voice) below has the details, the errors, what voice can't do, and how to move from `/video`.

`VoiceState.forSession(state)` carries the chat's conversation on over a call, so chat and voice share one transcript. `VoiceView` asks for the microphone, plays the call on the speaker, and shows the agent, the captions, the tools it calls and a tool's question. The composer's dictation is off while a call is live:

```tsx
import { useState } from 'react';
import { Button } from 'react-native';
import { VoiceState } from '@stream-io/stream-agents/voice';
import {
  AgentSessionView,
  useAgentSessionState,
} from '@stream-io/stream-agents-react-native';
import { VoiceView } from '@stream-io/stream-agents-react-native/voice';
import { api } from './api';

export function ChatWithVoice() {
  const state = useAgentSessionState(api.agent('my-agent'));
  const [talking, setTalking] = useState(false);
  if (!state) return null;

  if (talking) {
    return (
      <VoiceView
        autoStart
        voice={VoiceState.forSession(state)}
        onHangUp={() => setTalking(false)}
      />
    );
  }
  return (
    <>
      <Button onPress={() => setTalking(true)} title="Talk" />
      <AgentSessionView state={state} />
    </>
  );
}
```

For a call without a chat, use `VoiceState.create(() => VoiceSession.start(api.agent("my-agent")))`, with `VoiceSession` from `@stream-io/stream-agents/voice` too. `viewFactory` swaps any of the view's parts, such as `TopBar` for a way back to the chat.

`VoiceGlow` and `VoiceWave` draw a voice agent as it listens, thinks and speaks on their own too, such as while the person dictates:

```tsx
import { useDictationAudioLevel } from '@stream-io/stream-agents-react-native';
import { VoiceGlow } from '@stream-io/stream-agents-react-native/voice';

export function Listening() {
  const level = useDictationAudioLevel();
  return (
    <VoiceGlow
      audioLevel={level}
      state="listening"
      style={{ height: 240, width: 240 }}
    />
  );
}
```

### 4. Run tools on the phone

A tool you register in the app runs on the device, so it can use what only the phone knows. The agent only sees what the tool returns. Its parameters here are a Zod 4 schema (`npm install zod`); a JSON Schema object works too:

```tsx
import { Tools } from '@stream-io/stream-agents';
import {
  AgentSessionView,
  useAgentSessionState,
} from '@stream-io/stream-agents-react-native';
import { z } from 'zod';
import { api } from './api';
import { orders } from './orders'; // your app's own data

const tools = new Tools().register({
  name: 'lookup_order',
  description: "Look up one of the user's orders by order number.",
  parameters: z.object({ order_id: z.string().describe('The order number') }),
  displayTitle: 'Looking up your order',
  run: async ({ order_id }) => orders.find(order_id),
});

export function Chat() {
  const state = useAgentSessionState(api.agent('my-agent'), { tools });
  if (!state) return null;
  return <AgentSessionView state={state} />;
}
```

Pass `approval` to have the person allow each call before it runs. See [Client-side tools](https://getstream.io/agents/docs/tool-calling-and-dispatch/?client=react-native#client-side-tools).

### Client vs. backend responsibilities

The app only does what a device may: configuring agents, switching models, minting user tokens and moving a guest's history onto an account belong on your backend, through a server SDK or the Stream CLI.

## What else is in the box

- **Custom UI at any depth.** Theme the views with `AgentThemeProvider`, translate them with `AgentTranslationProvider`, replace single slots with `componentFactory`, or build your own views on `AgentSessionState`.
- **Connector sign-ins** open in the system's sign-in browser with `authSessionSignIn()`. See [Each user's account](https://getstream.io/agents/docs/connectors/each-user-account/?client=react-native).
- **Highlighted code and charts in replies** are plugins, so an app bundles their libraries only when it shows them. Without a plugin, code shows plain and a chart as its code. Register them once, around the views:

  ```tsx
  import { AIMarkdownPluginsProvider } from '@stream-io/stream-agents-react-native';
  import { aiChartsPlugin } from '@stream-io/stream-agents-react-native/plugins/charts';
  import { aiCodePlugin } from '@stream-io/stream-agents-react-native/plugins/code';

  const plugins = [aiChartsPlugin(), aiCodePlugin()];

  <AIMarkdownPluginsProvider plugins={plugins}>
    <AgentSessionView state={state} />
  </AIMarkdownPluginsProvider>;
  ```

  `aiCodePlugin` needs `react-syntax-highlighter`, and `aiChartsPlugin` needs `@shopify/react-native-skia` and `victory-native` 42. `aiCodePlugin({ languages: [zig] })` highlights more languages, each a grammar from `react-syntax-highlighter/dist/esm/languages/prism/<language>`. A plugin of your own draws a language's blocks with a view, `{ codeBlocks: { mermaid: MyDiagram } }`, or highlights code, `{ highlighter: MyHighlighter }`.

- **Videos in a person's message** show with its photos and play in place with `expo-video` or `react-native-video`; without either, a video is a file that opens where the device plays it. Give the attachment its `thumb_url`, `original_width`, `original_height` and `duration`: the video itself only loads once it plays, and until then one without a thumbnail is a plain card.
- **Video and audio in a reply's UI** play in place with `expo-video` or `react-native-video`, and `expo-audio` or `react-native-video`; without them each is a link that opens where the device plays it.
- **Conversation history.** `AgentHistoryView` lists an agent's past conversations, with a search. It goes in the drawer your app already has, such as `expo-router/drawer`'s. In the header of the conversation, `AgentHistoryToggle` opens that drawer, and `AgentHistoryMenuButton` pins, renames and deletes the conversation on screen. They show an `AgentHistoryState`, from `useAgentHistoryState`, which reads the list again as each reply ends:

  ```tsx
  import {
    AgentHistoryView,
    useAgentHistoryState,
  } from '@stream-io/stream-agents-react-native';

  // Once the person is signed in.
  const history = useAgentHistoryState(agent, { conversation: state });

  const drawerContent = ({ navigation }) =>
    history && (
      <AgentHistoryView
        state={history}
        selectedId={sessionId}
        onOpen={(item) => {
          setSessionId(item.id);
          navigation.closeDrawer();
        }}
        onNewChat={() => {
          setSessionId(undefined);
          navigation.closeDrawer();
        }}
      />
    );
  ```

  Sessions can be forked too, and a guest's history kept before they sign up.

## Voice

A call with the agent runs on `@stream-io/stream-agents/voice`: `VoiceSession` and `VoiceState` on an audio-only call client of the SDK's own. This package's `/voice` entry hands that client React Native's WebRTC, microphone, network and audio session as it loads, so an app sets nothing up in code. An app with a call screen of its own, on `VoiceState` without `VoiceView`, still imports the entry once: `import '@stream-io/stream-agents-react-native/voice'`.

### What to install

Voice needs one of the two WebRTC packages, both optional peer dependencies of this package:

| Package                                     | For                                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------------------ |
| `@stream-io/react-native-webrtc-audio-only` | An app that uses Stream only for agents. A smaller WebRTC build, without video.      |
| `@stream-io/react-native-webrtc`            | An app that also uses the Stream Video React Native SDK, which needs the full build. |

Install exactly one: the audio-only package at 156.0.2 or a later 156 release, its first on npm, or the full package at 156.0.0 or later. Voice uses the audio-only package when the app has it, and the full one otherwise. Their native builds refuse an app that has both. Without either, a join fails with a `ConfigurationError` that says what to install.

The other peer dependencies voice uses:

- `@shopify/react-native-skia`: `VoiceView`, `VoiceGlow` and `VoiceWave` draw with it.
- `@react-native-community/netinfo`: tells the call when the device goes offline and comes back, so it rejoins as soon as the network returns. Without it the call notices only when its connection drops, unless the app reports the network with `network.setStatusReporter` or `network.setStatus`.

### Permissions and background audio

In an Expo app the config plugin (`@stream-io/stream-agents-react-native` in `app.json`'s `plugins`) sets up iOS for voice when the app has either WebRTC package: it adds `NSMicrophoneUsageDescription`, unless the app has its own, and the `audio` entry of `UIBackgroundModes`, which keeps a call heard while the app is in the background. Its props:

| Prop                         | Default                                   | What it does                                                                            |
| ---------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `enableVoice`                | Whether the app has either WebRTC package | `false` leaves out the iOS entries for voice                                            |
| `microphoneUsageDescription` | A text that names voice and dictation     | The iOS microphone usage text                                                           |
| `enableDictation`            | `true`                                    | `false` leaves dictation out, with its speech recognition text                          |
| `camera`                     | `false`                                   | `true` lets the agent look through the camera on a call (see [The camera](#the-camera)) |
| `cameraUsageDescription`     | A text that names the call                | The iOS camera usage text, with `camera`                                                |

```json
{
  "plugins": [
    [
      "@stream-io/stream-agents-react-native",
      { "microphoneUsageDescription": "Talk with the assistant." }
    ]
  ]
}
```

On Android the config plugin adds nothing for voice: it adds `RECORD_AUDIO` only for dictation, and `CAMERA` only with `camera`. The package's own manifest declares what a call needs: `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `WAKE_LOCK` and the foreground service. Gradle merges it only into an app that links one of the WebRTC packages, so a chat-only app never declares a microphone foreground service. The person still grants the microphone at runtime, which `VoiceView` asks for.

A React Native app without Expo adds the iOS entries itself, as [Installation](#installation) says; Android needs nothing more.

### The Android foreground service

While a call is live, `io.getstream.agents.reactnative.audio.StreamAgentsAudioService`, a foreground service of type `microphone`, keeps it heard in the background and shows a notification. It stops when the call ends. Google Play asks apps that declare a foreground service to say what it is for. To change the notification, override these resources in the app:

| Resource                                           | What it is                                                     |
| -------------------------------------------------- | -------------------------------------------------------------- |
| `@string/stream_agents_voice_notification_channel` | The notification channel's name                                |
| `@string/stream_agents_voice_notification_title`   | The notification's title; empty (the default) for the app name |
| `@string/stream_agents_voice_notification_text`    | The notification's text                                        |
| `@drawable/stream_agents_voice_notification_icon`  | The notification's small icon                                  |

### The camera

The agent can look through the phone's camera on a call, as on Android. The camera is never sent on the call, which stays audio only: the phone samples it twice a second, keeps the newest eight frames (upright, at most 1024 pixels on the longest side, JPEG quality 0.7), and sends frames only when the agent's vision skill asks for them, with `get_video_frames`. The app has no choice of lens: it's the back camera, or the front one on a device that has no back camera.

The camera is opt-in, so an app that doesn't use it declares nothing. In an Expo app, set `camera: true` in the config plugin, then rebuild the app. It adds `NSCameraUsageDescription` (or keeps the app's own) and Android's `CAMERA` permission, with the camera marked as not required so Google Play still offers the app to devices without one, and builds the iOS camera module into the app.

```json
{
  "plugins": [["@stream-io/stream-agents-react-native", { "camera": true }]]
}
```

A React Native app without Expo adds `NSCameraUsageDescription` to `Info.plist` and `CAMERA` to the Android manifest (with `<uses-feature android:name="android.hardware.camera" android:required="false" />`, and the same for `android.hardware.camera.autofocus`, to stay on Google Play for devices without a back camera), and turns the iOS module on with `$StreamAgentsEnableCamera = true` above `use_native_modules!` in the Podfile, `"stream-agents": { "enableCamera": true }` in its `package.json` (which Swift Package Manager builds read too), or `STREAM_AGENTS_ENABLE_CAMERA=1` during `pod install`. Without the module, turning the camera on fails with a `ConfigurationError` that says how to opt in.

Turn it on with the `camera` prop of `VoiceView`, which adds a camera button beside mute and shows what the camera sees while it is on. A call screen of its own uses the state and `VoiceCameraPreview`, which shows nothing while the camera is off:

```tsx
<VoiceView camera voice={voice} />;

// Or on a screen of your own:
voice.setCameraEnabled(true); // a VoiceState, or a VoiceSession
const { isCameraEnabled } = useStateStore(
  voice.state,
  ({ isCameraEnabled }) => ({ isCameraEnabled }),
);
<VoiceCameraPreview voice={voice} style={{ width: 120, height: 160 }} />;
```

`VoiceSession.join({ camera: true })` turns it on as soon as the call is joined, without the join waiting for it (or for the person to answer the permission prompt): `isCameraEnabled` says when it's on, and `isCameraStarting` that it is coming on. The rules match Android's `VoiceSession`:

- It is on only while this device is on the call: turning it on before the call is joined does nothing.
- `setCameraEnabled(true)` asks for the camera permission when the person hasn't answered yet. When the camera can't be had (it was refused, the app didn't opt in, or the device has none), it rejects and sets `state.failure`, and the call goes on.
- It goes off by itself when this device leaves the call, when the call ends, when the app goes to the background, and when the camera fails or another app takes it. That only turns it off, as on Android: `state.failure` stays as it was, and the reason is logged. It stays off until it's turned on again.
- Each time it goes off, the frames it kept are forgotten.

### When a call fails

A join that fails rejects `VoiceSession.join()`. Its error is the voice session's `state.failure`, and `VoiceState` shows it as `error: { kind: 'call', failure }`, which `VoiceView` puts on screen. The call is left before the join rejects, so nothing keeps the microphone.

Joining includes the audio session: the call client starts it once it is on the call, before the microphone opens, and stops it when the call is left. When the session can't start, the join fails:

| What happened                                                                                                                         | `failure`            |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| The app was built without a WebRTC package, so its native build has no voice (native code `unavailable`)                              | `ConfigurationError` |
| The audio session couldn't be had, such as during a phone call (`audio-session`)                                                      | `CallFailedError`    |
| Android refused the foreground service: the microphone permission is missing, or the app was in the background (`foreground-service`) | `CallFailedError`    |

The native error, with its `code`, is the `cause` of a `CallFailedError`'s `cause`.

A token that keeps coming back expired fails the join too: the call asks for a new token at most 3 times, and stops at once when the token provider returns the same one.

Once on the call, these leave it up, or end it, without a `join()` to reject. Each sets `state.failure`, which `VoiceState` shows as it does a failed join:

- **The microphone can't be had.** The person refused it, the call doesn't let this user send audio (no `send-audio` capability), or publishing it failed. The call stays joined and muted, and the agent is still heard: `isMuted` stays `true`, and nothing keeps capturing. Unmuting without `send-audio` is refused before the microphone opens.
- **The call ended without this device leaving it.** It was ended, this device was removed from it, or it couldn't reconnect. The voice session lets go of it: the microphone and the audio session are released, `state.call` clears, and the next `join()` dials a new call.

While a call is live, dictation is off: the composer turns its microphone button off, and `useDictation`'s `start` doesn't listen and sets the dictation `error` to the code `voice-active` instead. The native dictation module refuses with the same code. Dictation that is running when a call starts is stopped first.

### Limitations

- **Audio only.** No video on the call, and no screen share. The agent looks through the camera on the phone itself, as [The camera](#the-camera) says.
- **One WebRTC package per app**, as [What to install](#what-to-install) says.
- **A fast reconnect is a rejoin.** After a short network drop the call joins again on a new connection instead of resuming the one it had, so the audio pauses a little longer.
- **The same `/voice` on the web.** Web apps and `@stream-io/stream-agents-react` use `@stream-io/stream-agents/voice` too, on the browser's WebRTC; `/video` and the Stream Video JS SDK are gone from every package.

### Moving from `/video`

Earlier releases ran voice on `@stream-io/stream-agents/video` and the Stream Video React Native SDK. `/video` is now gone from `@stream-io/stream-agents`. To move an app to `/voice`:

1. **Dependencies.** This package no longer has a peer dependency on `@stream-io/video-react-native-sdk`. If the app doesn't use Stream Video for calls of its own, uninstall `@stream-io/video-react-native-sdk`, `@stream-io/video-client` and `@config-plugins/react-native-webrtc`, drop their entries from `app.json`'s `plugins`, and replace `@stream-io/react-native-webrtc` with `@stream-io/react-native-webrtc-audio-only`. If it does, keep them, with `@stream-io/react-native-webrtc` at 156.0.0 or later. Then rebuild the native app (`npx expo prebuild --clean`, or `pod install`).
2. **Imports.** Import `VoiceSession` and `VoiceState` from `@stream-io/stream-agents/voice` instead of `@stream-io/stream-agents/video`. `VoiceView` and the other views stay in `@stream-io/stream-agents-react-native/voice`, and take `/voice`'s `VoiceState` now. Remove `import '@stream-io/video-react-native-sdk'`: the `/voice` entry registers WebRTC itself.

   ```diff
   - import '@stream-io/video-react-native-sdk';
   - import { VoiceState } from '@stream-io/stream-agents/video';
   + import { VoiceState } from '@stream-io/stream-agents/voice';
     import { VoiceView } from '@stream-io/stream-agents-react-native/voice';
   ```

3. **The camera.** The camera is no longer a video track on the call: the phone samples it itself, and the agent asks for frames as it needs them (see [The camera](#the-camera)). The package no longer samples a camera track as it loads (`registerCameraFrames`, which both entries ran), and its native module `StreamAgentsCameraFrames` is gone. `setCameraEnabled`, `isCameraEnabled` and `join({ camera })` work as before once the app opts in with the config plugin's `camera: true`; without it, keep `NSCameraUsageDescription` and `CAMERA` only if the composer takes photos with the camera.
4. **The audio session.** `StreamAgentsAudio`, this package's own native module, takes the place of Stream Video's `callManager`. The call client starts it as it joins and stops it once it has left, and `VoiceView` no longer starts or stops call audio itself. Remove any `callManager.start()` or `callManager.stop()` the app made around a voice call. An audio session that can't start now fails the join, where the call used to go on without it (see [When a call fails](#when-a-call-fails)).
5. **The state.** `VoiceState` and `VoiceSession` keep their methods and states, less the Stream Video client:

   | `/video`                                                      | `/voice`                                                                                                                           |
   | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
   | `voice.state` `call`: Stream Video's `Call`                   | `VoiceCall`: `cid`, `join`, `setMuted`, `leave`, and `state` with `callingState`, `participants`, `localParticipant` and `isMuted` |
   | `VoiceSession` `state.client`: the `StreamVideoClient`        | Gone                                                                                                                               |
   | `failure`: a `CallFailedError` around what Stream Video threw | A `CallFailedError` around what WebRTC or the audio session threw, or a `ConfigurationError` when the app lacks a piece            |

   `phase`, `status`, `isMuted`, `isCallJoined`, `isCameraEnabled`, `setCameraEnabled`, `join({ camera })`, the captions, tool calls and approvals, `error`, and `VoiceState.create`, `forSession` and `preview` are the same. `isCameraStarting` is new.

## Sample apps

| App                      | Folder                                                                                                                                                       | Shows                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `react-native-assistant` | [`sample-apps/react-native/react-native-assistant`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/react-native/react-native-assistant) | A personal assistant in an Expo app: conversations, voice mode, a tool on the phone, photos and generative UI       |
| `crew-assistant`         | [`sample-apps/react-native/crew-assistant`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/react-native/crew-assistant)                 | A shift assistant for restaurant crews: checklists, quizzes and forms in A2UI, approval cards, and a team lead view |

The agents and backends these apps talk to live in [GetStream/Agents](https://github.com/GetStream/Agents); each app's README says how to run them.

## Development

From the repository root:

```bash
yarn install
cd packages/react-native-sdk && yarn test
```

The native modules, dependencies, the iOS and Android names of each view, and releasing are in [DEVELOPMENT.md](https://github.com/GetStream/stream-agents-js/blob/main/packages/react-native-sdk/DEVELOPMENT.md).

## License

[Apache-2.0](./LICENSE)
