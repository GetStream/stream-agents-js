# React Native assistant

The React Native app of [assistant](https://github.com/GetStream/Agents/tree/main/examples/voice_agents/assistant): Juno, a
personal assistant, talked to from an Expo app on iOS and Android, in writing or by voice. The
agent, its instructions, and the two Go programs that store it and sign the phone's Stream token
are in GetStream/Agents. Only the app is here. The same agent is talked to from
[Android](https://github.com/GetStream/stream-agents-android/tree/develop/stream-agents-android-sample),
[Flutter](https://github.com/GetStream/stream-agents-flutter/tree/main/examples/flutter_assistant), and, in a browser,
[react-assistant](../../react/react-assistant).

```
app/          the screens, with expo-router
agent/        the router: sessions, the conversation over AgentSessionState, the phone's tools, photos
contexts/     AppContext: the open conversation, made when it is picked and left for another
screens/      the chat and the drawer of conversations
components/   voice mode, and the generated UI's own components
tests/        Jest tests of agent/
```

## Run it

In a [GetStream/Agents](https://github.com/GetStream/Agents) checkout, start the router with
Docker Compose from the repository root, with these two lines in its `.env`, for a router on
your own machine only: the router then takes the user id in the phone's token without checking
its signature.

```dotenv
ROUTER_AUTH_MODE=noauth
DEVELOPMENT=true
```

```bash
docker compose up --build
```

Then store the agent and leave its backend running, as
[assistant's README](https://github.com/GetStream/Agents/blob/main/examples/voice_agents/assistant/README.md#run-it)
says. The backend listens on `:8098`. The router's `.env` also needs the keys that README lists for
the agent's model and for a call.

```bash
cd examples/voice_agents/assistant
STREAM_ACCELERATION_URL=http://localhost:8080 \
STREAM_ACCELERATION_CUSTOMER_ID=examples \
go run ./configure

STREAM_API_SECRET=<the router's STREAM_API_SECRET> \
STREAM_ACCELERATION_URL=http://localhost:8080 \
STREAM_ACCELERATION_CUSTOMER_ID=examples \
go run ./backend
```

Copy `.env.example` to `.env.local`, which git ignores, and set `EXPO_PUBLIC_STREAM_API_KEY` to
the router's `STREAM_API_KEY`. The app reaches the router on `http://localhost:8080` and the
backend on `http://localhost:8098`. On Android, `adb reverse` hands the phone's localhost on to
the Mac's:

```bash
adb reverse tcp:8080 tcp:8080
adb reverse tcp:8098 tcp:8098
```

The router takes a sign-in's return URL from a phone only when the app policy lists it, and refuses
every new conversation with a 400 `validation_failed` otherwise. List the app's once, from this
folder, after `yarn install` and `yarn build:libs`. An update replaces the whole policy, so this
reads it first and adds to it:

```bash
STREAM_ACCELERATION_URL=http://localhost:8080 \
STREAM_ACCELERATION_CUSTOMER_ID=examples \
node --input-type=module -e '
import { StreamAgents } from "@stream-io/stream-agents";
const api = new StreamAgents();
const policy = await api.get("/v1/policies/app");
const allowed = new Set(policy.allowed_return_urls).add("io.getstream.expochatgptsample://sign-in");
await api.put("/v1/policies/app", { body: { ...policy, allowed_return_urls: [...allowed] } });
'
```

### On a physical iPhone

An iPhone has no `adb reverse`, so it reaches the Mac over the network. The simulator reaches the
Mac's `localhost` and needs none of this, but it has no camera.

1. In `.env.local`, use the Mac's address on the network (`ipconfig getifaddr en0`) in place of
   `localhost`, for example `http://192.168.1.20:8080` and `http://192.168.1.20:8098`. Expo
   inlines `.env.local` when it bundles the app, so a Release build needs building again after a
   change.
2. The router's Docker Compose publishes it on `127.0.0.1` only. A `noauth` router also accepts a
   session's socket only from a page on the Mac itself, and the iPhone's socket names the Mac's
   network address as its origin, so the router answers it with a 403. Either run the router with
   authentication, which takes a socket from any origin, or keep it on `127.0.0.1` and put a
   reverse proxy on the Mac's network address that forwards to it without the `Origin` header.
   Both let anyone on the network use the router, which with `noauth` spends your provider keys:
   do this on a network you trust, and stop it when you are done.
3. Set `ios.appleTeamId` in `app.json` to your own team, so Xcode can sign the app, and build for
   the phone, unlocked and connected:

```bash
yarn expo run:ios --device
```

Then build and run the app. `expo run` generates the native `ios` and `android` folders, which
git ignores:

```bash
cd sample-apps/react-native/react-native-assistant
yarn install
yarn build:libs
yarn expo run:ios      # or: yarn expo run:android
```

It is a workspace of the repository's Yarn workspace, so `yarn install` (anywhere in the
repository; Yarn runs the copy committed under `.yarn/releases`) links it to the SDK in
`packages/core` and its views in `packages/react-native-sdk` rather than releases, and `dist/` has to be built
first: `yarn build:libs`, or `yarn workspace @stream-io/stream-agents dev` beside `yarn start` to rebuild on every SDK change.
Metro reads the views from their TypeScript source; `yarn build:libs` builds the types
`yarn typecheck` reads. Copied out of the repository, replace `workspace:*` with published
versions of `@stream-io/stream-agents` and `@stream-io/stream-agents-react-native`. The app's own packages are not hoisted to the
repository root (`installConfig` in `package.json`), so it keeps its own `node_modules` as a
standalone Expo app would, and `metro.config.js` and `tsconfig.json` resolve what the SDK
imports to the app's copies.

`yarn test` runs the tests and `yarn typecheck` checks the types.

The chat runs on the agent's own model, as a call does: which model a session runs on is the
backend's to choose, and the router refuses a device that names one. The chat's views come from
`@stream-io/stream-agents-react-native`, whose native code (dictation) and Expo config plugin
(`app.json`) come with it. The app uses no Stream Chat UI SDK: the SDK connects the chat client
itself once `agents.setUser` has run.

### The WebRTC package

Voice runs on `@stream-io/react-native-webrtc-audio-only`, Stream's WebRTC build without video,
so the app has no Stream Video SDK. To try the full build instead, as an app that also uses the
Stream Video SDK has, replace it in `package.json` with `@stream-io/react-native-webrtc` at the
same version, run `yarn install` and build again. Nothing in the app's code changes: the SDK uses
whichever WebRTC package is installed. Keep only one of the two: their native builds refuse an
app that has both.

On iOS, if the app crashes at launch in `dyld` with a missing symbol, reinstall the pods without
Expo's precompiled modules: `cd ios && EXPO_USE_PRECOMPILED_MODULES=0 pod install`, then build
again.

## How it works

The app talks to the router through
[`@stream-io/stream-agents`](../../../packages/core) (`agent/`).

- Each conversation is a router session, kept in an `agent` channel. The drawer lists the user's
  `agent` channels with `AgentHistoryView`. New chat starts a new session, and one that is never asked anything is deleted
  when you leave it.
- The chat is `MessageList` and `MessageComposer` from `@stream-io/stream-agents-react-native`,
  over the SDK's `AgentSessionState` (`@stream-io/stream-agents/chat`), which `agent/conversation.ts`
  makes for each conversation and `contexts/AppContext.tsx` makes and closes as another is picked.
  It watches the channel, loads older pages, keeps each reply's full reasoning from its live
  updates, and follows what the agent is doing on the session's socket. Any reply can be
  regenerated and any question edited: the router keeps the earlier versions, and a ‹ i/n ›
  switcher under each shows them.
- Asking goes through the session, not the chat composer. The router writes the question and the
  streamed reply into the channel, the reply's steps as `ai_reasoning` and `ai_tool_call`
  attachments, and titles the conversation itself. Photos go as data URIs, and "Think harder" as
  a high reasoning effort. The phone's tool, `get_local_context` (`agent/deviceTools.ts`), is
  declared on the session, which runs it.
- The keyboard is handled by the SDK's views through `react-native-keyboard-controller`; the
  app only wraps itself in `KeyboardProvider`. The starters and the voice button sit in the
  composer's `header`, so they ride the keyboard.
- Voice mode (`components/VoiceMode`) is a call with the agent on the conversation's own session,
  as in the Swift, Android and Flutter samples: `VoiceState.forSession` puts the agent on the
  session's call with everything said so far, and what is said on the call is written into the
  same channel. The call runs on
  `@stream-io/stream-agents/voice`, the SDK's audio-only call client, on
  `@stream-io/react-native-webrtc-audio-only`; the app has no Stream Video SDK. The microphone is
  asked for over the chat before the first call (`useVoicePermission`). The SDK's `VoiceView` plays
  the call on the speaker, and shows the glow, the captions, the tools the agent calls, a tool's
  question and what waits in the chat. Its chat button closes it with the call still up: the SDK's
  `VoiceCallBar` then shows under the header, and opens it again. Hanging up, or the agent leaving,
  goes back to the chat, which says how long the call lasted. A call that could not be joined stays,
  with the reason and a Retry button. Dictation is off while a call is live.

### Android composer smoke test

Open a fresh debug build, type a draft and leave the software keyboard open.
Run `node --test tests/android-composer.mjs` from this app with `adb` on the path.
Set `ANDROID_SERIAL` if multiple devices are connected. The test reads the accessibility
tree, startup logs and registered links without sending the draft.
