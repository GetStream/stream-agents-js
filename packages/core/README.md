# Stream Agents for JavaScript

<p align="center">
  <a href="https://www.npmjs.com/package/@stream-io/stream-agents"><img src="https://img.shields.io/npm/v/@stream-io/stream-agents" alt="npm" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Node-22%2B-green" alt="Node 22+" /></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-ready-blue" alt="TypeScript" /></a>
</p>

`@stream-io/stream-agents` is the JavaScript SDK for the open source [Stream Agents Go framework](https://github.com/getstream/agents): text and voice AI agents that Stream runs for you. One package covers both ends: a Node process that defines agents and runs their tools, and a browser that holds a conversation with one.

- **Build quickly**. Define an agent, its tools and its pipeline in a few lines of TypeScript, then talk to it from Node or a browser.
- **Sovereign AI**. No lock-in to a model, its persistence or its memory: swap models when better or cheaper ones come out, or run your own.
- **Performance and edge**. Stream does the inference and the media on a fast Go backend, on an edge network around the world. It joins the call, hears the caller, answers and speaks.

This package configures the agent, opens sessions, follows what happens in them and runs the tools you register, because those run in your process. For drop-in views, use [`@stream-io/stream-agents-react`](https://github.com/GetStream/stream-agents-js/tree/main/packages/react-sdk) and [`@stream-io/stream-agents-react-native`](https://github.com/GetStream/stream-agents-js/tree/main/packages/react-native-sdk), both built on this package.

## Quick Links

- [Quickstart](https://getstream.io/agents/docs/quickstart/?client=react&server=javascript): build an agent in Node and connect an app to it
- [Documentation](https://getstream.io/agents/docs/?client=react&server=javascript): agents, sessions, tools, connectors and auth
- [Auth](https://getstream.io/agents/docs/auth/?client=react&server=javascript): API keys, user tokens, guests and self-hosted routers
- [Creating an agent](https://getstream.io/agents/docs/creating-an-agent/?client=react&server=javascript), [knowledge and skills](https://getstream.io/agents/docs/knowledge-and-skills/?client=react&server=javascript) and [tool calling and dispatch](https://getstream.io/agents/docs/tool-calling-and-dispatch/?client=react&server=javascript)
- [Sessions API](https://getstream.io/agents/docs/sessions/?client=react&server=javascript), [state](https://getstream.io/agents/docs/state/?client=react&server=javascript) and [memory and persistence](https://getstream.io/agents/docs/memory-and-persistence/?client=react&server=javascript)
- [User connections](https://getstream.io/agents/docs/connectors/each-user-account/?client=react&server=javascript), [simulations and evals](https://getstream.io/agents/docs/simulations-and-evals/?client=react&server=javascript) and [spend limits](https://getstream.io/agents/docs/spend-limits/?client=react&server=javascript)
- [`travel-support-js`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/node/travel-support-js): a text agent from Node.js, with this package
- [MCP server](https://getstream.io/cli/docs/mcp/): gives your coding agent access to your Stream apps

## Requirements

Node 22 or later, or any browser.

## Entry points

| Import                                       | What it is for                                                                                                                                       |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@stream-io/stream-agents`                   | The client (`StreamAgents`), agents, sessions, tools and the REST resources, and `AgentHistoryState` for a history list. Works in Node and browsers. |
| `@stream-io/stream-agents/node`              | Node-only helpers that need a filesystem, such as `loadFolder` for an agent kept as a directory.                                                     |
| `@stream-io/stream-agents/chat`              | `AgentChat`, and `AgentSessionState` for a conversation as a screen shows it.                                                                        |
| `@stream-io/stream-agents/video`             | Stream Video for `session.video()`, and `VoiceSession` for a page on the agent's call.                                                               |
| `@stream-io/stream-agents/voice`             | `VoiceSession` and `VoiceState` on an audio-only call of this package's own, without Stream Video.                                                   |
| `@stream-io/stream-agents/react`             | React hooks over a session and an agent's history: `useAgentHistoryState`, `useAgentHistoryList`, `useStateStore`, `useTool`, `useToolCall`.         |
| `@stream-io/stream-agents/react/a2ui`        | The A2UI runtime the React views share. Needs `@a2ui/web_core`.                                                                                      |
| `@stream-io/stream-agents/react/a2ui-engine` | The A2UI engine without `@a2ui/web_core`, for loading the A2UI core later.                                                                           |

`/video` loads `@stream-io/video-client`, so import it only where you use it.

`Message`, `User`, `Call` and `RequestOptions` share their names with types in `stream-chat` and `@stream-io/video-client`. If you import both, rename ours: `import { type Message as AgentMessage } from '@stream-io/stream-agents'`.

## Installation

```bash
npm install @stream-io/stream-agents
# Only for voice in a browser
npm install @stream-io/video-client
```

`session.chat()` reads Stream Chat through a small client of this package's own, so an app needs no `stream-chat` for it. An app that shows Stream Chat itself hands its own `StreamChat` (stream-chat 9 or 10) to `client.use({ chat })`, so there is one socket rather than two.

## Quickstart

### 1. Define an agent on your server

Create the client with your Stream API key and secret. Without options, it reads `STREAM_API_KEY` and `STREAM_API_SECRET` from the environment. Keep the secret on the server.

```ts
import { Agent, StreamAgents } from '@stream-io/stream-agents';

const api = new StreamAgents();

const agent = new Agent({
  client: api,
  name: 'support',
  instructions: 'You are a friendly assistant. Keep replies short.',
  pipeline: { llm: 'llm-fast', stt: 'en-low-latency', tts: 'sonic_36' },
});

agent.tools.register<{ city: string }>({
  name: 'get_weather',
  description: 'Get the current weather for a city',
  parameters: {
    type: 'object',
    properties: { city: { type: 'string' } },
    required: ['city'],
  },
  run: async ({ city }) => `It is sunny in ${city}.`,
});

await agent.sync(); // stores the agent's config with Stream
const session = await agent.join(); // a session with voice on; agent.chat() for text only

for await (const event of session.events()) {
  console.log(event.kind, event.text);
}
```

The tool runs in this process: the agent asks for it, this package runs it and hands back what it returns.

### 2. Talk to it from a browser

Sign in before opening a conversation. Use the ID of the signed-in user, here `jlahey`. Your backend authenticates that user and returns a plain-text token for the same ID from `/api/token`. Keep the secret on the server. The SDK calls the token provider again on refresh.

```ts
import { StreamAgents } from '@stream-io/stream-agents';
import { AgentSessionState } from '@stream-io/stream-agents/chat';

const api = new StreamAgents({ apiKey: 'your_api_key' });
await api.setUser('jlahey', async () => {
  const response = await fetch('/api/token');
  if (!response.ok)
    throw new Error(`Token request failed (${response.status})`);
  const token = (await response.text()).trim();
  if (!token) throw new Error('Empty user token');
  return token;
});

const conversation = AgentSessionState.create(api.agent('support'));
const output = document.createElement('pre');
document.body.append(output);
const unsubscribe = conversation.state.subscribe(
  ({ messages, connection, status }) => {
    const failed = connection.kind === 'failed' || status.kind === 'error';
    output.textContent = failed
      ? 'Could not send your message. Please try again.'
      : messages.map((message) => message.text).join('\n');
  },
);
conversation.createResponse('Where is my order?');

// Call when this screen closes.
async function dispose() {
  unsubscribe();
  output.remove();
  await conversation.close();
}
```

Call `conversation.retry()` from your retry button. When the user signs out, call `api.clearUser()` to disconnect the Chat and Video clients the SDK opened for them.

### 3. Add real-time voice

`VoiceSession` from `@stream-io/stream-agents/video` puts the agent and the page on the same call:

```ts
import { VoiceSession } from '@stream-io/stream-agents/video';

const voice = await VoiceSession.start(api.agent('support'));
await voice.join(); // turns the microphone on; start it from a click
```

#### Voice without Stream Video

`@stream-io/stream-agents/voice` is voice for React Native. Its `VoiceSession` and `VoiceState` are `/video`'s, with the same methods and the same states, less the camera: the call is this package's own audio-only client rather than Stream Video's `Call`, and it never loads `@stream-io/video-client`.

```ts
import { VoiceSession } from '@stream-io/stream-agents/voice';

const voice = await VoiceSession.start(api.agent('support'));
await voice.join();
```

Importing it plugs the call client in. What the call runs on, WebRTC, the microphone, the network and the audio session, comes from `@stream-io/stream-agents-react-native/voice`, which hands it over with `registerMediaPlatform` as it loads; without it a join fails with a `ConfigurationError`. The call is audio only, and a fast reconnect is done as a rejoin. Setup, errors and moving from `/video` are in the [React Native SDK's README](https://github.com/GetStream/stream-agents-js/blob/main/packages/react-native-sdk/README.md#voice). Web apps stay on `/video`.

### Client vs. backend responsibilities

With your API secret, this package defines agents, syncs them and runs their tools on your server. A browser or a phone holds only the API key and a user token: configuring agents, switching models, minting user tokens and moving a guest's history onto an account belong on your backend.

## Logging

The SDK logs through `@stream-io/logger` at `info` and above to the console. Set the level for every scope, or for one:

```ts
new StreamAgents({
  logOptions: {
    default: { level: 'warn' },
    'agents:dispatch': { level: 'info' },
  },
});
```

## Sample apps

| App                      | Folder                                                                                                                                                       | Shows                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| `travel-support-js`      | [`sample-apps/node/travel-support-js`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/node/travel-support-js)                           | A text agent from Node.js, with this package  |
| `react-assistant`        | [`sample-apps/react/react-assistant`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/react/react-assistant)                             | The web assistant, with the React SDK         |
| `react-native-assistant` | [`sample-apps/react-native/react-native-assistant`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/react-native/react-native-assistant) | The same assistant, with the React Native SDK |
| `crew-assistant`         | [`sample-apps/react-native/crew-assistant`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps/react-native/crew-assistant)                 | A shift assistant for restaurant crews        |

## Development

From the repository root:

```bash
yarn install && yarn build:libs
cd packages/core && yarn test
```

Building, testing and releasing this package are in [DEVELOPMENT.md](https://github.com/GetStream/stream-agents-js/blob/main/packages/core/DEVELOPMENT.md), and the repository's workflow in [CONTRIBUTING.md](https://github.com/GetStream/stream-agents-js/blob/main/CONTRIBUTING.md).

## License

[Apache-2.0](./LICENSE)
