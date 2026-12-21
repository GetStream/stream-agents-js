# Stream Agents for JavaScript

`@stream-io/stream-agents` is the JavaScript SDK for [Stream Agents](https://getstream.io/agents/docs/?client=react&server=javascript):
text and voice AI agents that Stream runs for you. One package covers both ends: a Node process
that defines agents and runs their tools, and a browser that holds a conversation with one.

Stream does the inference and the media. It joins the call, hears the caller, answers and
speaks. This package configures the agent, opens sessions, follows what happens in them and runs
the tools you register, because those run in your process.

```bash
npm install @stream-io/stream-agents
```

It runs on Node 22 or newer and in any browser. `session.chat()` reads Stream Chat through a
small client of this package's own, so an app needs no `stream-chat` for it. An app that shows
Stream Chat itself hands its own `StreamChat` (stream-chat 9 or 10) to `client.use({ chat })`, so
there is one socket rather than two.

## Quick start

### On your server

Create the client with your Stream API key and secret. Without options, it reads
`STREAM_API_KEY` and `STREAM_API_SECRET` from the environment. Keep the secret on the server.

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

### In a browser

Sign in before opening a conversation. Use the ID of the signed-in user, here `jlahey`.
Your backend authenticates that user and returns a plain-text token for the same ID from
`/api/token`. Keep the secret on the server. The SDK calls the token provider again on
refresh.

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

Call `conversation.retry()` from your retry button. When the user signs out, call
`api.clearUser()` to disconnect the Chat and Video clients the SDK opened for them.

For voice, `VoiceSession` from `@stream-io/stream-agents/video` puts the agent and the page on
the same call:

```ts
import { VoiceSession } from '@stream-io/stream-agents/video';

const voice = await VoiceSession.start(api.agent('support'));
await voice.join(); // turns the microphone on; start it from a click
```

For React and React Native, use the UI SDKs built on this package:
[`@stream-io/stream-agents-react`](https://github.com/GetStream/stream-agents-js/tree/main/packages/react-sdk)
and
[`@stream-io/stream-agents-react-native`](https://github.com/GetStream/stream-agents-js/tree/main/packages/react-native-sdk).

## Entry points

| Import                                       | What it is for                                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `@stream-io/stream-agents`                   | The client (`StreamAgents`), agents, sessions, tools and the REST resources. Works in Node and browsers. |
| `@stream-io/stream-agents/node`              | Node-only helpers that need a filesystem, such as `loadFolder` for an agent kept as a directory.         |
| `@stream-io/stream-agents/chat`              | `AgentChat`, and `AgentSessionState` for a conversation as a screen shows it.                            |
| `@stream-io/stream-agents/video`             | Stream Video for `session.video()`, and `VoiceSession` for a page on the agent's call.                   |
| `@stream-io/stream-agents/voice`             | `VoiceSession` and `VoiceState` on an audio-only call of this package's own, without Stream Video.       |
| `@stream-io/stream-agents/react`             | React hooks over a session: `useStateStore`, `useTool`, `useToolCall`.                                   |
| `@stream-io/stream-agents/react/a2ui`        | The A2UI runtime the React views share. Needs `@a2ui/web_core`.                                          |
| `@stream-io/stream-agents/react/a2ui-engine` | The A2UI engine without `@a2ui/web_core`, for loading the A2UI core later.                               |

`/video` loads `@stream-io/video-client`, so import it only where you use it.

### Voice without Stream Video

`@stream-io/stream-agents/voice` is voice for React Native. Its `VoiceSession` and `VoiceState`
are `/video`'s, with the same methods and the same states, less the camera: the call is this
package's own audio-only client rather than Stream Video's `Call`, and it never loads
`@stream-io/video-client`.

```ts
import { VoiceSession } from '@stream-io/stream-agents/voice';

const voice = await VoiceSession.start(api.agent('support'));
await voice.join();
```

Importing it plugs the call client in. What the call runs on, WebRTC, the microphone, the network
and the audio session, comes from `@stream-io/stream-agents-react-native/voice`, which hands it
over with `registerMediaPlatform` as it loads; without it a join fails with a `ConfigurationError`.
The call is audio only, and a fast reconnect is done as a rejoin. Setup, errors and moving from
`/video` are in the
[React Native SDK's README](https://github.com/GetStream/stream-agents-js/blob/main/packages/react-native-sdk/README.md#voice).
Web apps stay on `/video`.

`Message`, `User`, `Call` and `RequestOptions` share their names with types in `stream-chat` and
`@stream-io/video-client`. If you import both, rename ours:
`import { type Message as AgentMessage } from '@stream-io/stream-agents'`.

## Logging

The SDK logs through `@stream-io/logger` at `info` and above to the console. Set the level for
every scope, or for one:

```ts
new StreamAgents({
  logOptions: {
    default: { level: 'warn' },
    'agents:dispatch': { level: 'info' },
  },
});
```

## Documentation

The full guides are in the [Stream Agents docs](https://getstream.io/agents/docs/?client=react&server=javascript):

- [Quickstart](https://getstream.io/agents/docs/quickstart/?client=react&server=javascript)
- [Auth](https://getstream.io/agents/docs/auth/?client=react&server=javascript): API keys, user tokens, guests and self-hosted routers
- [Creating an agent](https://getstream.io/agents/docs/creating-an-agent/?client=react&server=javascript) and [knowledge and skills](https://getstream.io/agents/docs/knowledge-and-skills/?client=react&server=javascript)
- [Tool calling and dispatch](https://getstream.io/agents/docs/tool-calling-and-dispatch/?client=react&server=javascript)
- [Sessions API](https://getstream.io/agents/docs/sessions/?client=react&server=javascript), [state](https://getstream.io/agents/docs/state/?client=react&server=javascript) and [UI](https://getstream.io/agents/docs/ui/?client=react&server=javascript)
- [Memory and persistence](https://getstream.io/agents/docs/memory-and-persistence/?client=react&server=javascript)
- [User connections](https://getstream.io/agents/docs/connectors/each-user-account/?client=react&server=javascript)
- [Simulations and evals](https://getstream.io/agents/docs/simulations-and-evals/?client=react&server=javascript)
- [Spend limits](https://getstream.io/agents/docs/spend-limits/?client=react&server=javascript)

Sample apps that use this package are in
[`sample-apps/`](https://github.com/GetStream/stream-agents-js/tree/main/sample-apps).

## Contributing

See [DEVELOPMENT.md](https://github.com/GetStream/stream-agents-js/blob/main/packages/core/DEVELOPMENT.md)
for building, testing and releasing this package, and
[CONTRIBUTING.md](https://github.com/GetStream/stream-agents-js/blob/main/CONTRIBUTING.md) for the
repository.

## License

[Apache-2.0](./LICENSE)
