# Stream Agents JS SDKs

<p align="center">
  <a href="https://www.npmjs.com/package/@stream-io/stream-agents"><img src="https://img.shields.io/npm/v/@stream-io/stream-agents" alt="npm" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Node-22%2B-green" alt="Node 22+" /></a>
  <a href="https://react.dev"><img src="https://img.shields.io/badge/React-18%2B-61dafb" alt="React 18+" /></a>
  <a href="https://reactnative.dev"><img src="https://img.shields.io/badge/React%20Native-0.80%2B-61dafb" alt="React Native 0.80+" /></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-ready-blue" alt="TypeScript" /></a>
</p>

JavaScript, React and React Native SDKs for the open source [Stream Agents Go framework](https://github.com/getstream/agents). You probably want to star the main repo.

- **Build quickly**. You can build complicated text and voice agents, for support, legal, healthcare etc. (be sure to get the skills getstream.io/SKILL.md)
- **Sovereign AI**. No lock in to specific model persistence or memory, Swap instantly when better models come out, or when you want a cheaper open model (or your own)
- **Performance and edge**. Fast Go backend, hosted version runs on an edge network around the world for optimal performance. WARP for fast audio.

Features: React and React Native components, state stores, agents and tools from Node.js, Voice & Telephony, Connectors (slack, linear...), Sandboxes, Routing, Search, Cost controls, Progressive tool loading, Memory & knowledge, Video.

## UI Components

Drop in `AgentSessionView` and `VoiceView` for a complete assistant experience, or customize any slot with `componentFactory`, CSS variables and `AgentTranslationProvider`:

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/images/chat.png" alt="Chat UI with a short answer, a Markdown table, and a syntax-highlighted TypeScript block" width="260" /><br />
      <strong>Chat, Reasoning & Markdown</strong><br />
      <sub>Streaming text, collapsible reasoning, tables, highlighted code, dictation & attachments</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/tools.png" alt="A table picked in the chat, and a human-in-the-loop approval card asking to reserve it" width="260" /><br />
      <strong>Tools, Approvals & OAuth</strong><br />
      <sub>Browser tools, human-in-the-loop approval cards, and in-chat connector sign-in</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/images/voice.png" alt="VoiceView speaking, with the call's time, the WebGL VoiceGlow, a live caption, and call controls" width="260" /><br />
      <strong>Real-Time Voice & Vision</strong><br />
      <sub>WebGL <code>VoiceGlow</code>, canvas <code>VoiceWave</code>, live captions, tool activity & camera vision</sub>
    </td>
  </tr>
</table>

The screenshots show `@stream-io/stream-agents-react`. `@stream-io/stream-agents-react-native` has the same views for iOS and Android.

## Generative UI

With `@stream-io/stream-agents-react/openui` and `/a2ui`, agents can reply with interactive React components instead of plain text — combining built-in components (charts, forms, tabs, callouts, follow-ups) with your own app-specific components:

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/genui-openui.png" alt="OpenUI weekend plan with a summary, a map, a calendar check, and day tabs" width="280" /><br />
      <strong>Built-in OpenUI Components</strong><br />
      <sub>Cards, tabs, timelines and follow-ups from the built-in set, around your own map and calendar views</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/genui-custom.png" alt="Custom React components inside an OpenUI card: restaurant cards, an availability gauge, and a table selector" width="280" /><br />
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

Your own components are made with `defineAIUIComponent`. React Native renders A2UI, from `@stream-io/stream-agents-react-native/a2ui`. Each renderer's peer dependencies are in [Generative UI](https://getstream.io/agents/docs/ui/?client=react#show-it-in-your-app).

## Quick Links

- Quickstarts: build an agent and connect a React app to it, with the backend in [Python](https://getstream.io/agents/docs/quickstart/?client=react&server=python), [Go](https://getstream.io/agents/docs/quickstart/?client=react&server=go-golang), [Node](https://getstream.io/agents/docs/quickstart/?client=react&server=javascript), [Ruby](https://getstream.io/agents/docs/quickstart/?client=react&server=ruby), [PHP](https://getstream.io/agents/docs/quickstart/?client=react&server=php), [.NET](https://getstream.io/agents/docs/quickstart/?client=react&server=dotnet-csharp) or [Rust](https://getstream.io/agents/docs/quickstart/?client=react&server=rust). The [React Native quickstart](https://getstream.io/agents/docs/quickstart/?client=react-native&server=go-golang) does the same for a phone.
- [Documentation](https://getstream.io/agents/docs/): agents, sessions, tools, connectors and auth
- [State](https://getstream.io/agents/docs/state/?client=react): a custom UI on `AgentSessionState` and `VoiceState`
- [UI and theming](https://getstream.io/agents/docs/ui/?client=react): CSS variables, translations, component factories and generative UI
- Sample apps: [`react-assistant`](sample-apps/react/react-assistant) and [`react-native-assistant`](sample-apps/react-native/react-native-assistant), complete assistants with a list of conversations, voice, tools, connectors and generative UI
- Agent skills: [`stream-react`](https://getstream.io/agent-skills/docs/skills/stream-react/) and [`stream-react-native`](https://getstream.io/agent-skills/docs/skills/stream-react-native/) teach Claude Code, Cursor or Codex to build with these SDKs. Add one with `getstream skills stream-react`, or start from [getstream.io/SKILL.md](https://getstream.io/SKILL.md)
- [MCP server](https://getstream.io/cli/docs/mcp/): gives your coding agent access to your Stream apps

## Requirements

- `@stream-io/stream-agents`: Node 22 or later, or any browser.
- `@stream-io/stream-agents-react`: React 18 or later. The views render in the browser only: in a server-rendered app such as Next.js, mount them in a `"use client"` component loaded with `ssr: false`.
- `@stream-io/stream-agents-react-native`: React 19 and React Native 0.80 or later. It has native code, so an Expo app needs a development build: Expo Go can't run it.

## Packages

Install only what your app uses. Voice, charts, highlighted code and generative UI are separate entry points whose libraries are optional peer dependencies, so an app that only chats never installs a chart library.

| Package                                                                 | What it provides                                                                                                                                                                                       | Needs                                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `@stream-io/stream-agents`                                              | The client (`StreamAgents`), agents, sessions, tools (`Tools`), past conversations (`AgentHistoryState`), and the conversation state: `AgentSessionState` in `/chat`, `VoiceState` in `/voice`. No UI. |                                                                               |
| `@stream-io/stream-agents-react`                                        | Drop-in React views: `AgentSessionView`, `AgentHistoryView`, `MessageList`, `MessageComposer`, reasoning, tool call and approval cards, connector sign-in, and `styles.css`.                           | `@stream-io/stream-agents`                                                    |
| `@stream-io/stream-agents-react/voice`                                  | A voice call with the agent: `VoiceView`, `VoiceGlow`, `VoiceWave`, `VoiceCameraPreview`.                                                                                                              |                                                                               |
| `@stream-io/stream-agents-react/openui`, `/a2ui`                        | Render the interactive UI an agent writes in OpenUI or A2UI.                                                                                                                                           | The OpenUI or A2UI packages                                                   |
| `@stream-io/stream-agents-react/plugins/charts`, `/plugins/code`        | Charts and highlighted code in replies, opted into with `AIMarkdownPluginsProvider`.                                                                                                                   | `chart.js`, and `prism-react-renderer` with `prismjs`                         |
| `@stream-io/stream-agents-react-native`                                 | Drop-in React Native views: `AgentSessionView`, `MessageList`, `MessageComposer` with dictation, reasoning, tool call and approval cards, and connector sign-in in the system browser.                 | `@stream-io/stream-agents`                                                    |
| `@stream-io/stream-agents-react-native/voice`                           | A voice call with the agent, `VoiceView`, and its visuals, `VoiceGlow` and `VoiceWave`.                                                                                                                | `@shopify/react-native-skia`, `@stream-io/react-native-webrtc-audio-only`     |
| `@stream-io/stream-agents-react-native/a2ui`                            | Renders the interactive UI an agent writes in A2UI.                                                                                                                                                    | `@a2ui/web_core`                                                              |
| `@stream-io/stream-agents-react-native/plugins/charts`, `/plugins/code` | Charts and highlighted code in replies.                                                                                                                                                                | `@shopify/react-native-skia` and `victory-native`, `react-syntax-highlighter` |

## Installation

For React:

```bash
npm install @stream-io/stream-agents @stream-io/stream-agents-react
```

Voice needs nothing more: it runs on the SDK's own audio-only call client, on the page's WebRTC, with no Stream Video SDK.

Reading a conversation needs no Stream Chat SDK: `@stream-io/stream-agents` reads Stream Chat through a client of its own. An app that shows Stream Chat itself can hand its `StreamChat` (stream-chat 9 or 10) to `client.use({ chat })`, so there is one socket.

For React Native, the views need gesture, keyboard, animation and SVG libraries, and dictation and voice need permissions and config plugins. The full list is in [the React Native SDK's installation](packages/react-native-sdk/README.md#installation).

## Quickstart

### 1. Create the client, a session and a response

Create `StreamAgents` with your Stream API key and set the user. In development, paste a token from `getstream token jlahey --ttl 2h`. In production, pass a function that fetches the token from your backend; it is called again before the token expires.

A session is one conversation with an agent, which you name by what it does rather than by its model. `responses.create` asks it something, and the answer streams in on the session's events. The later steps import this file as `./api`:

```ts
// api.ts
import { StreamAgents } from '@stream-io/stream-agents';

export const api = new StreamAgents({ apiKey: 'your_api_key' });

export async function signIn() {
  await api.setUser('jlahey', 'your_user_token');
}

// Without any UI: ask something and log the answer as it arrives
export async function ask() {
  const session = await api.agent('my-agent').sessions.create();
  await session.responses.create('Where is order 1042?');

  for await (const event of session.events()) {
    if (event.kind === 'response_delta') console.log(event.text);
    if (event.kind === 'responded') break;
  }
}
```

### 2. Show a chat screen

`useAgentSessionState` opens a session with the agent and closes it when the component unmounts. `AgentSessionView` shows it: messages streaming in, reasoning, tool calls and the composer, which calls `responses.create` for you:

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
    <AgentSessionView
      state={state}
      suggestions={['What can you help with?', "Summarize today's notes"]}
    />
  );
}
```

Render it once `signIn()` has resolved. To carry on an earlier conversation, pass its id: `useAgentSessionState(agent, { sessionId })`. To start a new one in place, as a New chat button does, call `state.reset()`; to move to another, `state.switchTo(sessionId)`. Both keep the same state, so the composer and what was typed stay. In React Native the same code imports from `@stream-io/stream-agents-react-native`, with no stylesheet, and the app's root needs `GestureHandlerRootView` and `KeyboardProvider`: see [its quickstart](packages/react-native-sdk/README.md#2-show-a-chat).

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
    return <VoiceView voice={voice} onHangUp={() => setTalking(false)} />;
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

For a call without a chat, use `VoiceState.create(() => VoiceSession.start(api.agent("my-agent")))`. To let an agent with the `vision` skill see through the camera, call `voice.setCameraEnabled(true)` once the call is on. React Native's voice setup is in [its quickstart](packages/react-native-sdk/README.md#3-add-real-time-voice).

### 4. Run tools in the browser

A tool you register in the app runs in the browser or on the phone, so it can use what only the app knows. The agent only sees what the tool returns. Its parameters here are a Zod 4 schema (`npm install zod`); a JSON Schema object works too:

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

The agent's `agent.yaml` names the tool in a tool group and defines it with the same description and arguments:

```yaml
tools:
  - name: device
    tools: [lookup_order]
    definitions:
      - name: lookup_order
        description: Look up one of the user's orders by order number.
        display_title: Looking up your order
        parameters:
          type: object
          properties:
            order_id: { type: string, description: The order number }
          required: [order_id]
```

Pass `approval` to have the person allow each call before it runs. See [Client-side tools](https://getstream.io/agents/docs/tool-calling-and-dispatch/?client=react#client-side-tools).

### Client vs. backend responsibilities

The app only does what a browser or a phone may: configuring agents, switching models, minting user tokens, and moving a guest's history onto an account belong on your backend, through a server SDK or the Stream CLI. `@stream-io/stream-agents` is also the Node server SDK: with your API secret, it defines agents, syncs them and runs their tools, as [its README](packages/core/README.md#on-your-server) shows.

## Sample apps

| App                      | Folder                                            | Shows                                         |
| ------------------------ | ------------------------------------------------- | --------------------------------------------- |
| `travel-support-js`      | `sample-apps/node/travel-support-js`              | A text agent from Node.js, with the core      |
| `react-assistant`        | `sample-apps/react/react-assistant`               | The web assistant, with the React SDK         |
| `react-native-assistant` | `sample-apps/react-native/react-native-assistant` | The same assistant, with the React Native SDK |
| `crew-assistant`         | `sample-apps/react-native/crew-assistant`         | A shift assistant for restaurant crews        |

The agents and backends these apps talk to live in [GetStream/Agents](https://github.com/GetStream/Agents); each app's README says how to run them.

## Development

Requires the Node version in `.nvmrc` and any `yarn` binary on your `PATH`: the Yarn release committed under `.yarn/releases` is picked up automatically.

```bash
nvm use
yarn install
```

| Command              | What it does                                       |
| -------------------- | -------------------------------------------------- |
| `yarn build:all`     | Builds every workspace in dependency order         |
| `yarn typecheck:all` | Typechecks every workspace                         |
| `yarn test:ci:all`   | Runs every workspace's tests                       |
| `yarn lint:all`      | ESLint `--fix` and Prettier `--write`              |
| `yarn lint:ci:all`   | ESLint and Prettier in check mode, as CI runs them |
| `yarn changeset`     | Adds a changeset for your change                   |

The SDKs are in `packages/`, the example apps in `sample-apps/<platform>/<app>`, and the repository's scripts (release guards, API snapshots) in `scripts/`. Each package's DEVELOPMENT.md covers building, testing and releasing it, and [CONTRIBUTING.md](./CONTRIBUTING.md) the changeset and release workflow.

## License

[Apache-2.0](./LICENSE)
