# Stream Agents React SDK

<p align="center">
  <a href="https://www.npmjs.com/package/@stream-io/stream-agents-react"><img src="https://img.shields.io/npm/v/@stream-io/stream-agents-react" alt="npm" /></a>
  <a href="https://react.dev"><img src="https://img.shields.io/badge/React-18%2B-61dafb" alt="React 18+" /></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-ready-blue" alt="TypeScript" /></a>
</p>

The React SDK for the open source [Stream Agents Go framework](https://github.com/getstream/agents). Build AI chat and voice into a web app: use the drop-in views, or build your own on the same state.

- **Build quickly**. One component, `AgentSessionView`, gives you a complete assistant: streaming replies, reasoning, tool calls, approvals and a composer with dictation and attachments.
- **Sovereign AI**. No lock-in to a model, its persistence or its memory: the agent's model is your backend's choice, so swap it without touching the app.
- **Performance and edge**. A fast Go backend on an edge network around the world, and WebRTC for real-time voice.

Features: drop-in chat and voice views, state stores for a UI of your own, tools that run in the browser, human-in-the-loop approvals, connector sign-in, generative UI, charts and highlighted code in replies, conversation history, theming and translations.

## UI Components

Drop in `AgentSessionView` and `VoiceView` for a complete assistant experience, or customize any slot with `componentFactory`, CSS variables and `AgentTranslationProvider`:

<table>
  <tr>
    <td align="center" width="33%">
      <img src="https://raw.githubusercontent.com/GetStream/stream-agents-js/main/docs/images/chat.png" alt="Chat UI with a short answer, a Markdown table, and a syntax-highlighted TypeScript block" width="260" /><br />
      <strong>Chat, Reasoning & Markdown</strong><br />
      <sub>Streaming text, collapsible reasoning, tables, highlighted code, dictation & attachments</sub>
    </td>
    <td align="center" width="33%">
      <img src="https://raw.githubusercontent.com/GetStream/stream-agents-js/main/docs/images/tools.png" alt="A table picked in the chat, and a human-in-the-loop approval card asking to reserve it" width="260" /><br />
      <strong>Tools, Approvals & OAuth</strong><br />
      <sub>Browser tools, human-in-the-loop approval cards, and in-chat connector sign-in</sub>
    </td>
    <td align="center" width="33%">
      <img src="https://raw.githubusercontent.com/GetStream/stream-agents-js/main/docs/images/voice.png" alt="VoiceView speaking, with the call's time, the WebGL VoiceGlow, a live caption, and call controls" width="260" /><br />
      <strong>Real-Time Voice & Vision</strong><br />
      <sub>WebGL <code>VoiceGlow</code>, canvas <code>VoiceWave</code>, live captions, tool activity & camera vision</sub>
    </td>
  </tr>
</table>

## Generative UI

With `@stream-io/stream-agents-react/openui` and `/a2ui`, agents can reply with interactive React components instead of plain text, combining built-in components (charts, forms, tabs, callouts, follow-ups) with your own app-specific components:

<table>
  <tr>
    <td align="center" width="50%">
      <img src="https://raw.githubusercontent.com/GetStream/stream-agents-js/main/docs/images/genui-openui.png" alt="OpenUI weekend plan with a summary, a map, a calendar check, and day tabs" width="280" /><br />
      <strong>Built-in OpenUI Components</strong><br />
      <sub>Cards, tabs, timelines and follow-ups from the built-in set, around your own map and calendar views</sub>
    </td>
    <td align="center" width="50%">
      <img src="https://raw.githubusercontent.com/GetStream/stream-agents-js/main/docs/images/genui-custom.png" alt="Custom React components inside an OpenUI card: restaurant cards, an availability gauge, and a table selector" width="280" /><br />
      <strong>Custom React Components</strong><br />
      <sub>Mix your own branded components (<code>RestaurantCard</code>, <code>AvailabilityGauge</code>, <code>SeatSelector</code>) into agent replies</sub>
    </td>
  </tr>
</table>

Wire one or both renderers into `AgentSessionView` with `AIUIHost`, one per conversation:

```tsx
import { useMemo } from 'react';
import {
  AgentSessionView,
  AIUIHost,
  aiUIActionJSON,
  useAgentSessionState,
} from '@stream-io/stream-agents-react';
import { createOpenUIRenderer } from '@stream-io/stream-agents-react/openui';
import { api } from './api';
import { myComponents } from './components';

export function Chat() {
  const state = useAgentSessionState(api.agent('my-agent'));
  const ui = useMemo(
    () =>
      state &&
      new AIUIHost({
        components: myComponents,
        renderers: [createOpenUIRenderer()],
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

Your own components are made with `defineAIUIComponent`. Each renderer's peer dependencies are in [Generative UI](https://getstream.io/agents/docs/ui/?client=react#show-it-in-your-app).

## Quick Links

- Quickstarts: build an agent and connect a React app to it, with the backend in [Python](https://getstream.io/agents/docs/quickstart/?client=react&server=python), [Go](https://getstream.io/agents/docs/quickstart/?client=react&server=go-golang), [Node](https://getstream.io/agents/docs/quickstart/?client=react&server=javascript), [Ruby](https://getstream.io/agents/docs/quickstart/?client=react&server=ruby), [PHP](https://getstream.io/agents/docs/quickstart/?client=react&server=php), [.NET](https://getstream.io/agents/docs/quickstart/?client=react&server=dotnet-csharp) or [Rust](https://getstream.io/agents/docs/quickstart/?client=react&server=rust)
- [Documentation](https://getstream.io/agents/docs/?client=react): agents, sessions, tools, connectors and auth
- [State](https://getstream.io/agents/docs/state/?client=react): a custom UI on `AgentSessionState` and `VoiceState`
- [UI and theming](https://getstream.io/agents/docs/ui/?client=react): CSS variables, translations, component factories and generative UI
- [`react-assistant`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/react/react-assistant): a complete sample app, with a list of conversations, voice, tools, connectors and generative UI
- [`stream-react` agent skill](https://getstream.io/agent-skills/docs/skills/stream-react/): teaches Claude Code, Cursor or Codex to build with this SDK. Add it with `getstream skills stream-react`, or start from [getstream.io/SKILL.md](https://getstream.io/SKILL.md)
- [MCP server](https://getstream.io/cli/docs/mcp/): gives your coding agent access to your Stream apps

## Requirements

React 18 or later. The views render in the browser only: in a server-rendered app such as Next.js, mount them in a `"use client"` component loaded with `ssr: false`.

## Packages

Install only what your app uses. Voice, charts, highlighted code and generative UI are separate entry points whose libraries are optional peer dependencies, so an app that only chats never installs a chart library.

| Package                                                          | What it provides                                                                                                                                                                               | Needs                                                 |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `@stream-io/stream-agents`                                       | The client (`StreamAgents`), sessions, tools (`Tools`), past conversations (`AgentHistoryState`), and the conversation state: `AgentSessionState` in `/chat`, `VoiceState` in `/voice`. No UI. |                                                       |
| `@stream-io/stream-agents-react`                                 | Drop-in views: `AgentSessionView`, `AgentHistoryView`, `MessageList`, `MessageComposer`, reasoning, tool call and approval cards, connector sign-in, and `styles.css`.                         | `@stream-io/stream-agents`                            |
| `@stream-io/stream-agents-react/voice`                           | A voice call with the agent: `VoiceView`, `VoiceGlow`, `VoiceWave`, `VoiceCameraPreview`.                                                                                                      |                                                       |
| `@stream-io/stream-agents-react/openui`, `/a2ui`                 | Render the interactive UI an agent writes, in OpenUI or A2UI. See [Generative UI](#generative-ui).                                                                                             | The OpenUI or A2UI packages                           |
| `@stream-io/stream-agents-react/plugins/charts`, `/plugins/code` | Charts and highlighted code in replies, opted into with `AIMarkdownPluginsProvider`. See [Charts and code](#charts-and-code).                                                                  | `chart.js`, and `prism-react-renderer` with `prismjs` |

## Installation

```bash
npm install @stream-io/stream-agents @stream-io/stream-agents-react
```

Voice needs nothing more: it runs on the core's own audio-only call client, in the page's WebRTC.

The conversation's messages are read through `@stream-io/stream-agents`'s own chat client, so there is no `stream-chat` to install. An app that shows Stream Chat itself can hand its `StreamChat` (stream-chat 10) to `client.use({ chat })`, so there is one socket.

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

`useAgentSessionState` opens a session with the agent and closes it when the component unmounts. `AgentSessionView` shows it: messages streaming in, reasoning, tool calls and the composer.

```tsx
import {
  AgentSessionView,
  useAgentSessionState,
} from '@stream-io/stream-agents-react';
import '@stream-io/stream-agents-react/styles.css';
import { api } from './api';

export function Chat() {
  const state = useAgentSessionState(api.agent('my-agent'));
  if (!state) return null;
  return (
    <AgentSessionView state={state} suggestions={['What can you help with?']} />
  );
}
```

Render it once `signIn()` has resolved. To carry on an earlier conversation, pass its id: `useAgentSessionState(agent, { sessionId })`. To start a new one in place, as a New chat button does, call `state.reset()`; to move to another, `state.switchTo(sessionId)`. Both keep the same state, so the composer and what was typed stay.

### 3. Add real-time voice

`VoiceState.forSession(state)` carries the chat's conversation on over a call, so chat and voice share one transcript. A browser opens the microphone only after a click, so start the call from one:

```tsx
import { useState } from 'react';
import { VoiceState } from '@stream-io/stream-agents/voice';
import {
  AgentSessionView,
  useAgentSessionState,
} from '@stream-io/stream-agents-react';
import { VoiceView } from '@stream-io/stream-agents-react/voice';
import { api } from './api';

export function ChatWithVoice() {
  const state = useAgentSessionState(api.agent('my-agent'));
  const [talking, setTalking] = useState(false);
  if (!state) return null;
  const voice = VoiceState.forSession(state);

  if (talking)
    return <VoiceView voice={voice} onClose={() => setTalking(false)} />;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          voice.start();
          setTalking(true);
        }}
      >
        Talk
      </button>
      <AgentSessionView state={state} />
    </>
  );
}
```

For a call without a chat, use `VoiceState.create(() => VoiceSession.start(api.agent("my-agent")))`.

`VoiceView` plays the agent through the call itself; where the browser's autoplay policy blocks it, it shows a "Tap to hear the agent" button (`voice.resumeAudio()`). To pick the speaker, call `voice.setAudioOutput(deviceId)` with one of `navigator.mediaDevices.enumerateDevices()`'s `audiooutput` devices, where the browser supports it (not iOS Safari).

`onClose` is called once the call is over: hung up, left by the agent, or lost. A call that could not be joined stays on the screen, with the reason and a Retry button; its chat button goes back, through `onOpenChat`, or `onClose` where there is none. The captions show what the agent says; to show the person's words as they say them too, open the session with `interim: true`.

#### Back to the chat during a call

The call goes on while its screen is closed. Give `VoiceView` an `onOpenChat`, which adds a chat button, and show `VoiceCallBar` over the conversation: it has the call's time, mute and hang up, and goes back to the call. When the agent put something in the chat for the person, such as choices to pick from, `onOpenChat` gets it, and `revealTurnId` opens the conversation there.

```tsx
import { createContext, useContext, useState } from 'react';
import { VoiceState } from '@stream-io/stream-agents/voice';
import {
  AgentSessionView,
  MessageComposer,
  type MessageComposerProps,
  useAgentSessionState,
} from '@stream-io/stream-agents-react';
import { VoiceCallBar, VoiceView } from '@stream-io/stream-agents-react/voice';
import { api } from './api';

const CallContext = createContext<{
  isCallShown: boolean;
  openCall(): void;
  voice: VoiceState;
}>(null!);

// Outside of `Assistant`, so the bar stays the same one and can close smoothly.
const TopBar = () => {
  const { isCallShown, openCall, voice } = useContext(CallContext);
  return (
    <VoiceCallBar
      isVisible={!isCallShown}
      onOpenCall={openCall}
      voice={voice}
    />
  );
};
const Composer = (props: MessageComposerProps) => (
  <MessageComposer {...props} onStartVoice={useContext(CallContext).openCall} />
);

export function Assistant() {
  const state = useAgentSessionState(api.agent('my-agent'));
  const [isCallShown, setCallShown] = useState(false);
  const [waitingTurnId, setWaitingTurnId] = useState<string>();
  if (!state) return null;
  const voice = VoiceState.forSession(state);
  const openCall = () => {
    voice.start(); // A call that is up already is left as it is.
    setCallShown(true);
  };

  return (
    <CallContext.Provider value={{ isCallShown, openCall, voice }}>
      <div style={{ height: '100%', position: 'relative' }}>
        {/* Only hidden: what the person was writing, and their place, are there as they come back. */}
        <div
          style={{
            height: '100%',
            visibility: isCallShown ? 'hidden' : 'visible',
          }}
        >
          <AgentSessionView
            componentFactory={{ MessageComposer: Composer, TopBar }}
            revealTurnId={waitingTurnId}
            state={state}
          />
        </div>
        {isCallShown && (
          <div style={{ inset: 0, position: 'absolute' }}>
            <VoiceView
              onClose={() => setCallShown(false)}
              onOpenChat={(waiting) => {
                setWaitingTurnId(waiting?.turnId);
                setCallShown(false);
              }}
              voice={voice}
            />
          </div>
        )}
      </div>
    </CallContext.Provider>
  );
}
```

The button that hangs up goes away with the call: move the focus on to the chat then, for whoever uses the keyboard or a screen reader.

#### Ask for the microphone first

The browser asks for the microphone as a call starts. To say what it is for before that, ask with `useVoicePermission` first: it shows a dialog over the page, only while the person hasn't decided yet.

```tsx
import { useVoicePermission } from '@stream-io/stream-agents-react/voice';

const { dialog, ensure } = useVoicePermission();
const startVoice = async () => {
  if (await ensure()) openCall();
};
```

Render `dialog` anywhere, and pass `startVoice` as the composer's `onStartVoice`.

To let an agent with the `vision` skill see through the camera, pass `camera` to `VoiceView`: a camera button shows beside mute, and the preview while it is on. The frames stay in the page until the agent asks for them; no video goes on the call. The camera stays on while the page is hidden, as behind another tab, until the person turns it off or the call ends. A call screen of your own can use `VoiceCameraPreview`, or `useSessionCamera(session)` and `SessionCameraPreview` where it holds the session. The camera works on calls only: in a text chat the agent doesn't ask for frames.

Moving from `@stream-io/stream-agents/video`: import `VoiceState` from `/voice`, uninstall `@stream-io/video-client`, and remove `CallAudio`, which is gone: the call plays the agent. The [core's README](https://github.com/GetStream/stream-agents-js/tree/main/packages/core#moving-from-video) lists the rest.

### 4. Run tools in the browser

A tool you register in the app runs in the browser, so it can use what only the page knows. The agent only sees what the tool returns. Its parameters here are a Zod 4 schema (`npm install zod`); a JSON Schema object works too:

```tsx
import { Tools } from '@stream-io/stream-agents';
import {
  AgentSessionView,
  useAgentSessionState,
} from '@stream-io/stream-agents-react';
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

Pass `approval` to have the person allow each call before it runs. See [Client-side tools](https://getstream.io/agents/docs/tool-calling-and-dispatch/?client=react#client-side-tools).

### Client vs. backend responsibilities

The app only does what a browser may: configuring agents, switching models, minting user tokens and moving a guest's history onto an account belong on your backend, through a server SDK or the Stream CLI.

## What else is in the box

- **Custom UI at any depth.** Restyle the views with `--str-agents__` CSS variables (the dark theme is the `str-agents__theme-dark` class), translate them with `AgentTranslationProvider`, replace single slots with `componentFactory`, or build your own views on `AgentSessionState` and `VoiceState`.
- **Charts and code in replies are plugins.** <a id="charts-and-code"></a>Without one, code shows plain. Install what you want drawn and register it:

  ```bash
  npm install chart.js prism-react-renderer prismjs
  ```

  ```tsx
  import { AIMarkdownPluginsProvider } from '@stream-io/stream-agents-react';
  import { aiChartsPlugin } from '@stream-io/stream-agents-react/plugins/charts';
  import { aiCodePlugin } from '@stream-io/stream-agents-react/plugins/code';

  const plugins = [aiChartsPlugin(), aiCodePlugin()];

  <AIMarkdownPluginsProvider plugins={plugins}>
    <AgentSessionView state={state} />
  </AIMarkdownPluginsProvider>;
  ```

  Your own highlighter, such as one on Shiki, plugs in as `{ highlighter: MyHighlighter }`, and a view of any code block language as `{ codeBlocks: { weather: WeatherCard } }`.

- **Images in replies stay links** until you allow their hosts with `AIMarkdownImageUrlProvider`, since loading one sends a request wherever the model pointed it.
- **Connector sign-ins** open in a popup with `popupSignIn()`. See [Each user's account](https://getstream.io/agents/docs/connectors/each-user-account/?client=react).
- **Conversation history.** `AgentHistoryView` lists an agent's past conversations, with a search, and pins, renames and deletes them; `AgentHistoryLayout` puts it beside the conversation. The view shows an `AgentHistoryState`, from `useAgentHistoryState`, which reads the list again as each reply ends:

  ```tsx
  import type { AgentSessionStateValue } from '@stream-io/stream-agents/chat';
  import {
    AgentHistoryLayout,
    AgentHistoryToggle,
    AgentHistoryView,
    AgentSessionView,
    useAgentHistoryState,
    useAgentSessionState,
    useStateStore,
  } from '@stream-io/stream-agents-react';
  import { api } from './api';

  const opened = ({ session }: AgentSessionStateValue) => ({ id: session?.id });

  export function Assistant() {
    const agent = api.agent('my-agent');
    // A session opens with the first question, so a visit without one leaves no empty conversation.
    const state = useAgentSessionState(agent, { startsImmediately: false });
    const history = useAgentHistoryState(agent, { conversation: state });
    const selectedId = useStateStore(state?.state, opened)?.id;
    if (!state) return null;
    const sidebar = history && (
      <AgentHistoryView
        state={history}
        selectedId={selectedId}
        onOpen={({ id }) => {
          void state.switchTo(id);
          // At once, to show what was said in it.
          state.open();
        }}
        onNewChat={() => void state.reset()}
      />
    );
    return (
      <AgentHistoryLayout sidebar={sidebar}>
        <AgentHistoryToggle />
        <AgentSessionView state={state} />
      </AgentHistoryLayout>
    );
  }
  ```

  A search or a filter is a list of its own, and any number of them can be open at once, such as for tabs. `history.state` stays every conversation, and a rename, a pin or a delete shows in each list:

  ```tsx
  const health = useAgentHistoryList(history, {
    filter: { project_id: 'health' },
  });
  const refunds = useAgentHistoryList(history, { query: 'refund' });
  const lists = { all: undefined, health, refunds };

  <AgentHistoryView state={history} list={lists[tab]} {...rest} />;
  ```

  As a reply ends only `history.state` is read again. For conversations a list doesn't have yet, call its `reload()`, such as when its tab is picked, or make it with `reloadsWithHistory: true`, which is one more request each time. The sidebar's search stays within the filter of the `list` given to it, and a list with a query has none beside it.

  Or query, search, pin, rename and fork sessions yourself, and keep a guest's history before they sign up.

## Sample apps

| App               | Folder                                                                                                                           | Shows                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `react-assistant` | [`sample-apps/react/react-assistant`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/react/react-assistant) | A complete assistant: conversations, voice, tools, connectors, generative UI |

The agent and backend it talks to live in [GetStream/Agents](https://github.com/GetStream/Agents); the app's README says how to run them.

## Development

From the repository root:

```bash
yarn install && yarn build:libs
cd packages/react-sdk && yarn test
```

Dependencies, the iOS and Android names of each view, and releasing are in [DEVELOPMENT.md](https://github.com/GetStream/stream-agents-js/blob/main/packages/react-sdk/DEVELOPMENT.md).

## License

[Apache-2.0](./LICENSE)
