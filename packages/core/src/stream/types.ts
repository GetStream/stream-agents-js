/**
 * The parts of a chat client this package touches: its own, or the app's `StreamChat`
 * (stream-chat 9 or 10). Structural, so either major fits without this package's types naming
 * one; tests/stream-chat-types.ts checks that both do.
 */
export interface ChatClient {
  /** Who it is connected as, in stream-chat 10 and on this package's own client. */
  readonly userId?: string | undefined;
  /** Who it is connected as, in stream-chat 9 (a deprecated alias of `userId` in 10). */
  readonly userID?: string | undefined;
  channel(type: string, id: string): unknown;
  connectUser(
    user: { id: string },
    tokenProvider: () => Promise<string>,
  ): Promise<unknown>;
  disconnectUser(): Promise<unknown>;
}

/** Stream clients the app already holds, handed over with `client.use`. */
export interface StreamClients {
  /** The app's `StreamChat`, stream-chat 9 or 10. */
  chat?: ChatClient;
}
