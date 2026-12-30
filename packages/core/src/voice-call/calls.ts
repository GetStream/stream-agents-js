import { ConfigurationError } from '../errors/index.js';
import { browserMediaPlatform, isBrowser } from '../call/browser-platform.js';
import type { MediaPlatform } from '../call/media-platform.js';
import type {
  VoiceCall,
  VoiceCallCredentials,
  VoiceCallOptions,
} from '../call/types.js';
import type { Session } from '../session/session.js';
import { streamTokens } from '../stream/credentials.js';

/** @internal Makes the call a `VoiceSession` joins: one instance per join. */
export type VoiceCallFactory = (options: VoiceCallOptions) => VoiceCall;

/**
 * @internal What `@stream-io/stream-agents/voice` dials a call with: the call client, the
 * platform it runs on, and who it joins as. The integration step plugs the real call client and
 * the platform in; the tests plug in fakes of all three.
 */
export type VoiceCalls = {
  readonly factory: VoiceCallFactory | undefined;
  readonly platform: MediaPlatform | undefined;
  readonly credentials: (session: Session) => Promise<VoiceCallCredentials>;
};

const plugged: { current: VoiceCalls } = {
  current: {
    factory: undefined,
    platform: undefined,
    credentials: sessionCredentials,
  },
};

/**
 * @internal Dials with `calls` in place of what is plugged in now, until the returned function
 * puts that back.
 */
export function plugVoiceCalls(calls: Partial<VoiceCalls>): () => void {
  const before = plugged.current;
  plugged.current = { ...before, ...calls };
  return () => {
    plugged.current = before;
  };
}

/** @internal What is plugged in now. */
export function pluggedVoiceCalls(): VoiceCalls {
  return plugged.current;
}

/** @internal A call dialled for a session, and the platform it runs on. */
export type Dialled = {
  readonly call: VoiceCall;
  readonly platform: MediaPlatform;
};

/**
 * @internal A fresh call for `session`'s own call, `agent:<session id>`, ready to be joined as
 * the person the session was opened as. Rejects when no call client or platform is plugged in,
 * or when there is nobody to join as.
 */
export async function dial(session: Session): Promise<Dialled> {
  const { factory, credentials } = plugged.current;
  // A browser brings its own platform; React Native's SDK registers one as it loads.
  const platform =
    plugged.current.platform ??
    (isBrowser() ? browserMediaPlatform() : undefined);
  if (!factory) {
    throw new ConfigurationError(
      'voice needs the audio-only call client, which this build of ' +
        '@stream-io/stream-agents/voice does not have yet',
    );
  }
  if (!platform) {
    throw new ConfigurationError(
      'voice calls run in a browser with WebRTC, and on React Native with ' +
        '@stream-io/stream-agents-react-native, which provides the platform',
    );
  }
  const joinAs = await credentials(session);
  // The person signed in now is not who the session belongs to: their call is not theirs to join.
  if (session.openedAs !== '' && joinAs.userId !== session.openedAs) {
    throw new ConfigurationError(
      `this session was opened as ${session.openedAs}, who has since signed out: carry the ` +
        'conversation on with sessions.attach(id) as whoever is signed in now',
    );
  }
  const call = factory({
    type: 'agent',
    id: session.id,
    credentials: joinAs,
    platform,
  });
  return { call, platform };
}

/**
 * @internal Who the call is joined as: the Stream key and the user `setUser` named on the
 * session's client, with a token that is asked for again whenever it expires, as the chat and
 * video connections have theirs.
 */
export async function sessionCredentials(
  session: Session,
): Promise<VoiceCallCredentials> {
  // Joined on the backend of the client the session was opened on, as `session.chat()` is,
  // rather than on whichever one the app holds.
  const { backend } = session.openedOn;
  const credentials = await backend.streamCredentials();
  if (!credentials) {
    throw new ConfigurationError(
      'voice connects to Stream rather than to this router, so it needs a Stream key and a ' +
        'user: pass apiKey and call setUser, or pass apiKey with apiSecret and userId',
    );
  }
  return {
    apiKey: credentials.apiKey,
    userId: credentials.user.id,
    token: streamTokens(backend, credentials, 'voice'),
  };
}
