import {
  JoinRequest,
  type JoinResponse,
  SfuRequest,
} from '../generated/sfu/video/sfu/event/events.js';
import {
  ErrorCode,
  type ICETrickle,
} from '../generated/sfu/video/sfu/models/models.js';
import type {
  ICERestartRequest,
  SendAnswerRequest,
  SendStatsRequest,
  SetPublisherRequest,
  TrackMuteState,
  TrackSubscriptionDetails,
} from '../generated/sfu/video/sfu/signal_rpc/signal.js';
import type { SignalServerClient } from '../generated/sfu/video/sfu/signal_rpc/signal.client.js';
import { getSdkInfo, getStreamClientId } from './client-details.js';
import type { Credentials } from './coordinator.js';
import type { Dispatcher, SfuEventKinds } from './dispatcher.js';
import { SfuJoinError, SfuTimeoutError } from './errors.js';
import { IceTrickleBuffer } from './ice-trickle-buffer.js';
import { withoutConcurrency } from './internal/concurrency.js';
import { callLogger, type ScopedLogger } from './internal/logger.js';
import {
  makeSafePromise,
  type PromiseWithResolvers,
  promiseWithResolvers,
  type SafePromise,
} from './internal/promise.js';
import { generateUUIDv4, sleep } from './internal/utils.js';
import {
  createSignalClient,
  retryable,
  withHeaders,
  withRequestLogger,
  withRequestTracer,
  withTimeout,
} from './rpc.js';
import { createWebSocketSignalChannel } from './signal.js';
import { Tracer } from './stats/tracer.js';
import type { TraceSlice } from './stats/types.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/errors/FastReconnectRejectedError.ts (FastReconnectRejectedError)
/** The SFU didn't resume the session after a fast reconnect; the call must rejoin. */
export class FastReconnectRejectedError extends Error {}

// Ported from stream-video-js@87866c1d9 packages/client/src/StreamSfuClient.ts (StreamSfuClientConstructor)
export type StreamSfuClientConstructor = {
  dispatcher: Dispatcher;
  credentials: Credentials;
  cid: string;
  sessionId?: string | undefined;
  tag: string;
  /** Defaults to 5000 ms. */
  joinResponseTimeout?: number | undefined;
  /** Defaults to 5000 ms. */
  rpcRequestTimeout?: number | undefined;
  onSignalClose?: (reason: string) => void;
  /** `streamClient.user.id` and `streamClient.key` in stream-video-js. */
  userId: string;
  apiKey: string;
  enableTracing: boolean;
};

type SfuWebSocketParams = {
  attempt: string;
  user_id: string;
  api_key: string;
  user_session_id: string;
  cid: string;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/StreamSfuClient.ts (makeJoinResponseTask)
const makeJoinResponseTask = (): PromiseWithResolvers<JoinResponse> => {
  const task = promiseWithResolvers<JoinResponse>();
  task.promise.catch(() => {}); // a teardown-time reject must not surface as unhandled
  return task;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/StreamSfuClient.ts (StreamSfuClient)
/** The client that talks to one SFU: its signal socket and its Twirp API. */
export class StreamSfuClient {
  /** ICE candidates received before the peer connections can take them. */
  readonly iceTrickleBuffer = new IceTrickleBuffer();
  readonly sessionId: string;
  readonly edgeName: string;

  private signalWs!: WebSocket;
  private signalReady!: SafePromise<WebSocket>;

  /** Set once the user initiates leaving. */
  isLeaving = false;
  /** Set by a close that must not reconnect. */
  isClosingClean = false;

  /** One-shot latch guarding `onSignalClose`. */
  private signalClosed = false;

  private readonly rpc: SignalServerClient;
  private keepAliveInterval?: ReturnType<typeof setInterval>;
  private connectionCheckInterval?: ReturnType<typeof setInterval>;
  private migrateAwayTimeout?: ReturnType<typeof setTimeout>;
  private readonly pingIntervalInMs = 5 * 1000;
  private readonly unhealthyTimeoutInMs = this.pingIntervalInMs * 2 + 2 * 1000;
  private readonly connectionCheckIntervalInMs = Math.round(
    this.unhealthyTimeoutInMs / 3,
  );
  private lastMessageTimestamp?: number;
  private readonly tracer: Tracer | undefined;
  private readonly unsubscribeIceTrickle: () => void;
  private readonly onSignalClose: ((reason: string) => void) | undefined;
  private readonly logger: ScopedLogger;
  readonly tag: string;
  private readonly credentials: Credentials;
  private readonly dispatcher: Dispatcher;
  private readonly joinResponseTimeout: number;
  private readonly subscriptionsConcurrencyTag = Symbol(
    'subscriptionsConcurrencyTag',
  );
  private joinResponseTask = makeJoinResponseTask();
  private migrationTask?: PromiseWithResolvers<void>;
  private readonly abortController = new AbortController();

  /** For controlled shutdowns. */
  static NORMAL_CLOSURE = 1000;
  /** No message from the SFU for `unhealthyTimeoutInMs`. */
  static ERROR_CONNECTION_UNHEALTHY = 4001;
  /** A new connection replaces this one; not 1000, so the SFU keeps the participant. */
  static DISPOSE_OLD_SOCKET = 4100;
  /** The join failed on the SFU. */
  static JOIN_FAILED = 4101;
  /** How long `leaveAndClose` waits for an in-flight join before closing without notice. */
  static LEAVE_NOTIFY_GRACE_MS = 1000;

  constructor({
    dispatcher,
    credentials,
    sessionId,
    cid,
    tag,
    joinResponseTimeout = 5000,
    rpcRequestTimeout = 5000,
    onSignalClose,
    userId,
    apiKey,
    enableTracing,
  }: StreamSfuClientConstructor) {
    this.dispatcher = dispatcher;
    this.sessionId = sessionId || generateUUIDv4();
    this.onSignalClose = onSignalClose;
    this.credentials = credentials;
    const { server, token } = credentials;
    this.edgeName = server.edge_name;
    this.joinResponseTimeout = joinResponseTimeout;
    this.tag = tag;
    this.logger = callLogger('SfuClient', [tag]);
    this.tracer = enableTracing
      ? new Tracer(`${tag}-${this.edgeName}`)
      : undefined;
    this.rpc = createSignalClient({
      baseUrl: server.url,
      interceptors: [
        withHeaders({
          Authorization: `Bearer ${token}`,
          'X-Stream-Client': getStreamClientId(getSdkInfo()),
        }),
        this.tracer && withRequestTracer(this.tracer.trace),
        this.logger.getLogLevel() === 'trace' && withRequestLogger(this.logger),
        withTimeout(rpcRequestTimeout, this.tracer?.trace),
      ].filter((v) => !!v),
    });

    // The SFU may trickle candidates before the peer connections are ready: buffer them.
    this.unsubscribeIceTrickle = dispatcher.on('iceTrickle', tag, (t) => {
      this.iceTrickleBuffer.push(t);
    });

    this.createWebSocket({
      attempt: tag,
      user_id: userId,
      api_key: apiKey,
      user_session_id: this.sessionId,
      cid,
    });
  }

  private createWebSocket = (params: SfuWebSocketParams) => {
    const eventsToTrace: Partial<Record<SfuEventKinds, boolean>> = {
      callEnded: true,
      changePublishQuality: true,
      changePublishOptions: true,
      connectionQualityChanged: true,
      error: true,
      goAway: true,
      inboundStateNotification: true,
    };
    this.signalWs = createWebSocketSignalChannel({
      tag: this.tag,
      endpoint: `${this.credentials.server.ws_endpoint}?${new URLSearchParams(params).toString()}`,
      tracer: this.tracer,
      onMessage: (message) => {
        this.lastMessageTimestamp = Date.now();
        this.scheduleConnectionCheck();
        const eventKind = message.eventPayload.oneofKind;
        if (eventsToTrace[eventKind]) {
          this.tracer?.trace(eventKind, message);
        }
        this.dispatcher.dispatch(message, this.tag);
      },
    });

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    this.signalReady = makeSafePromise(
      Promise.race<WebSocket>([
        new Promise<WebSocket>((resolve, reject) => {
          let didOpen = false;
          const onOpen = () => {
            didOpen = true;
            clearTimeout(timeoutId);
            this.signalWs.removeEventListener('open', onOpen);
            resolve(this.signalWs);
          };

          this.signalWs.addEventListener('open', onOpen);

          this.signalWs.addEventListener('close', (e) => {
            this.notifySignalClose(`${e.code} ${e.reason ?? ''}`);
            const message = didOpen
              ? `SFU WS closed: ${e.code} ${e.reason}`
              : `SFU WS connection can't be established: ${e.code} ${e.reason}`;
            this.tracer?.trace('signal.close', message);
            clearTimeout(timeoutId);
            reject(new Error(message));
          });
        }),

        new Promise<WebSocket>((_resolve, reject) => {
          timeoutId = setTimeout(() => {
            const message = `SFU WS connection failed to open after ${this.joinResponseTimeout}ms`;
            this.tracer?.trace('signal.timeout', message);
            reject(new SfuTimeoutError(message));
          }, this.joinResponseTimeout);
        }),
      ]),
    );
  };

  get isHealthy(): boolean {
    return (
      this.signalWs.readyState === WebSocket.OPEN &&
      this.joinResponseTask.isResolved()
    );
  }

  get joinTask(): Promise<JoinResponse> {
    return this.joinResponseTask.promise;
  }

  private notifySignalClose = (reason: string) => {
    if (this.signalClosed) return;
    this.signalClosed = true;
    clearInterval(this.keepAliveInterval);
    clearInterval(this.connectionCheckInterval);
    this.onSignalClose?.(reason.trim());
  };

  close = (code: number = StreamSfuClient.NORMAL_CLOSURE, reason?: string) => {
    this.isClosingClean = code !== StreamSfuClient.ERROR_CONNECTION_UNHEALTHY;
    // close a socket still mid-handshake too, so it can't dispatch into a call that moved on
    const ws = this.signalWs;
    if (
      ws.readyState === WebSocket.OPEN ||
      ws.readyState === WebSocket.CONNECTING
    ) {
      this.logger.debug(`Closing SFU WS connection: ${code} - ${reason}`);
      ws.close(code, toCloseReason(`js-client: ${reason}`));
    }
    if (!this.isClosingClean) {
      this.notifySignalClose(`${code} ${reason ?? ''}`);
    }
    this.dispose(reason);
  };

  private dispose = (reason?: string) => {
    this.logger.debug('Disposing SFU client');
    this.unsubscribeIceTrickle();
    clearInterval(this.keepAliveInterval);
    clearInterval(this.connectionCheckInterval);
    clearTimeout(this.migrateAwayTimeout);
    this.abortController.abort();
    this.migrationTask?.resolve();
    // settle a pending join so its awaiters don't hang
    if (
      !this.joinResponseTask.isResolved() &&
      !this.joinResponseTask.isRejected()
    ) {
      this.joinResponseTask.reject(
        new Error(
          `SFU client disposed before join completed${reason ? `: ${reason}` : ''}`,
        ),
      );
    }
    this.iceTrickleBuffer.dispose();
  };

  getTrace = (): TraceSlice | undefined => this.tracer?.take();

  leaveAndClose = async (reason: string) => {
    try {
      this.isLeaving = true;
      // give an in-flight join a short grace period, so the leave can be announced
      if (
        !this.joinResponseTask.isResolved() &&
        !this.joinResponseTask.isRejected()
      ) {
        await Promise.race([
          this.joinResponseTask.promise.catch(() => {}),
          sleep(StreamSfuClient.LEAVE_NOTIFY_GRACE_MS),
        ]);
      }
      if (this.joinResponseTask.isResolved()) {
        await this.notifyLeave(reason);
      } else {
        this.logger.debug(
          '[leaveAndClose] join not completed within grace period, skipping notifyLeave',
        );
      }
    } catch (err) {
      this.logger.debug('Error notifying SFU about leaving call', err);
    }

    this.close(StreamSfuClient.NORMAL_CLOSURE, reason.substring(0, 115));
  };

  updateSubscriptions = async (tracks: TrackSubscriptionDetails[]) => {
    return withoutConcurrency(this.subscriptionsConcurrencyTag, async () => {
      await this.joinTask;
      return retryable(
        (invocationMeta) =>
          this.rpc.updateSubscriptions(
            { sessionId: this.sessionId, tracks },
            { invocationMeta },
          ),
        this.abortController.signal,
      );
    });
  };

  setPublisher = async (data: Omit<SetPublisherRequest, 'sessionId'>) => {
    await this.joinTask;
    return retryable(
      (invocationMeta) =>
        this.rpc.setPublisher(
          { ...data, sessionId: this.sessionId },
          { invocationMeta },
        ),
      this.abortController.signal,
      3, // max attempts
    );
  };

  sendAnswer = async (data: Omit<SendAnswerRequest, 'sessionId'>) => {
    await this.joinTask;
    return retryable(
      (invocationMeta) =>
        this.rpc.sendAnswer(
          { ...data, sessionId: this.sessionId },
          { invocationMeta },
        ),
      this.abortController.signal,
    );
  };

  iceTrickle = async (data: Omit<ICETrickle, 'sessionId'>) => {
    await this.joinTask;
    return retryable(
      (invocationMeta) =>
        this.rpc.iceTrickle(
          { ...data, sessionId: this.sessionId },
          { invocationMeta },
        ),
      this.abortController.signal,
    );
  };

  iceRestart = async (data: Omit<ICERestartRequest, 'sessionId'>) => {
    await this.joinTask;
    return retryable(
      (invocationMeta) =>
        this.rpc.iceRestart(
          { ...data, sessionId: this.sessionId },
          { invocationMeta },
        ),
      this.abortController.signal,
    );
  };

  updateMuteStates = async (muteStates: TrackMuteState[]) => {
    await this.joinTask;
    return retryable(
      (invocationMeta) =>
        this.rpc.updateMuteStates(
          { muteStates, sessionId: this.sessionId },
          { invocationMeta },
        ),
      this.abortController.signal,
    );
  };

  sendStats = async (stats: Omit<SendStatsRequest, 'sessionId'>) => {
    await this.joinTask;
    // NOTE: stats are not retried
    return this.rpc.sendStats({ ...stats, sessionId: this.sessionId });
  };

  enterMigration = async (opts: { timeout?: number } = {}) => {
    this.isLeaving = true;
    const { timeout = 7 * 1000 } = opts;

    this.migrationTask?.reject(new Error('Cancelled previous migration'));
    const task = (this.migrationTask = promiseWithResolvers());
    const unsubscribe = this.dispatcher.on(
      'participantMigrationComplete',
      this.tag,
      () => {
        unsubscribe();
        clearTimeout(this.migrateAwayTimeout);
        task.resolve();
      },
    );
    this.migrateAwayTimeout = setTimeout(() => {
      unsubscribe();
      task.reject(
        new Error(`Migration (${this.tag}) failed to complete in ${timeout}ms`),
      );
    }, timeout);

    return task.promise;
  };

  join = async (
    data: Omit<JoinRequest, 'sessionId' | 'token'>,
  ): Promise<JoinResponse> => {
    // wait for the signal socket to be ready before sending "joinRequest"
    await this.signalReady();
    if (
      this.joinResponseTask.isResolved() ||
      this.joinResponseTask.isRejected()
    ) {
      // RPCs wait on the join response: a new join gets a new task
      this.joinResponseTask = makeJoinResponseTask();
    }

    const current = this.joinResponseTask;

    let timeoutId: ReturnType<typeof setTimeout> | undefined = undefined;
    let unsubscribeJoinResponse: (() => void) | undefined = undefined;
    let unsubscribeJoinErrorEvents: (() => void) | undefined = undefined;

    const cleanupJoinSubscriptions = () => {
      clearTimeout(timeoutId);
      timeoutId = undefined;
      unsubscribeJoinErrorEvents?.();
      unsubscribeJoinErrorEvents = undefined;
      unsubscribeJoinResponse?.();
      unsubscribeJoinResponse = undefined;
    };

    unsubscribeJoinErrorEvents = this.dispatcher.on(
      'error',
      this.tag,
      (event) => {
        if (SfuJoinError.isJoinErrorCode(event)) {
          cleanupJoinSubscriptions();
          current.reject(new SfuJoinError(event));
        } else if (
          data.fastReconnect &&
          event.error?.code === ErrorCode.PARTICIPANT_NOT_FOUND
        ) {
          // the SFU dropped the session: it can't be resumed
          cleanupJoinSubscriptions();
          current.reject(
            new FastReconnectRejectedError(
              event.error.message || 'SFU did not find the participant',
            ),
          );
        }
      },
    );
    unsubscribeJoinResponse = this.dispatcher.on(
      'joinResponse',
      this.tag,
      (joinResponse) => {
        cleanupJoinSubscriptions();
        this.keepAlive();
        current.resolve(joinResponse);
      },
    );

    timeoutId = setTimeout(() => {
      cleanupJoinSubscriptions();
      const message = `Waiting for "joinResponse" has timed out after ${this.joinResponseTimeout}ms`;
      this.tracer?.trace('joinRequestTimeout', message);
      current.reject(new SfuTimeoutError(message));
    }, this.joinResponseTimeout);

    const joinRequest = SfuRequest.create({
      requestPayload: {
        oneofKind: 'joinRequest',
        joinRequest: JoinRequest.create({
          ...data,
          sessionId: this.sessionId,
          token: this.credentials.token,
        }),
      },
    });

    this.tracer?.trace('joinRequest', joinRequest);
    await this.send(joinRequest);

    return current.promise;
  };

  private ping = async () => {
    return this.send(
      SfuRequest.create({
        requestPayload: {
          oneofKind: 'healthCheckRequest',
          healthCheckRequest: {},
        },
      }),
    );
  };

  /**
   * Whether the signal connection still reaches the SFU: `roundTrips` health checks in a row,
   * each sent after the previous answer, within `timeoutMs`.
   */
  probe = async (roundTrips: number, timeoutMs: number): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs;
    for (let i = 0; i < roundTrips; i++) {
      if (!this.isHealthy) return false;
      const responded = await this.pingAndWait(deadline - Date.now());
      if (!responded) return false;
    }
    return true;
  };

  private pingAndWait = (timeoutMs: number) => {
    return new Promise<boolean>((resolve) => {
      const { signal } = this.abortController;
      if (timeoutMs <= 0 || signal.aborted) return resolve(false);
      const done = (responded: boolean) => {
        clearTimeout(timeoutId);
        unsubscribe();
        signal.removeEventListener('abort', onAbort);
        resolve(responded);
      };
      const timeoutId = setTimeout(() => done(false), timeoutMs);
      const unsubscribe = this.dispatcher.on(
        'healthCheckResponse',
        this.tag,
        () => done(true),
      );
      const onAbort = () => done(false);
      signal.addEventListener('abort', onAbort);
      this.ping().catch((err) => {
        this.logger.warn('Failed to send a probing healthCheckRequest', err);
        done(false);
      });
    });
  };

  private notifyLeave = async (reason: string) => {
    return this.send(
      SfuRequest.create({
        requestPayload: {
          oneofKind: 'leaveCallRequest',
          leaveCallRequest: { sessionId: this.sessionId, reason },
        },
      }),
    );
  };

  private send = async (message: SfuRequest) => {
    await this.signalReady(); // wait for the signal socket to be open
    const msgJson = SfuRequest.toJson(message);
    if (this.signalWs.readyState !== WebSocket.OPEN) {
      this.logger.debug('Signal WS is not open. Skipping message', msgJson);
      return;
    }
    this.logger.debug(`Sending message to: ${this.edgeName}`, msgJson);
    this.signalWs.send(SfuRequest.toBinary(message) as Uint8Array<ArrayBuffer>);
  };

  private keepAlive = () => {
    clearInterval(this.keepAliveInterval);
    this.keepAliveInterval = setInterval(() => {
      this.ping().catch((e) => {
        this.logger.error('Error sending healthCheckRequest to SFU', e);
      });
    }, this.pingIntervalInMs);
  };

  private scheduleConnectionCheck = () => {
    clearInterval(this.connectionCheckInterval);
    this.connectionCheckInterval = setInterval(() => {
      if (this.lastMessageTimestamp) {
        const timeSinceLastMessage = Date.now() - this.lastMessageTimestamp;
        if (timeSinceLastMessage > this.unhealthyTimeoutInMs) {
          this.close(
            StreamSfuClient.ERROR_CONNECTION_UNHEALTHY,
            `SFU connection unhealthy. Didn't receive any message for ${this.unhealthyTimeoutInMs}ms`,
          );
        }
      }
    }, this.connectionCheckIntervalInMs);
  };
}

/** The most a WebSocket close reason may have, in UTF-8 bytes (RFC 6455 5.5: 125 less the code). */
const MAX_CLOSE_REASON_BYTES = 123;

/**
 * Cuts `reason` so the close frame fits: `ws.close` throws on a longer one. Deviation
 * (approved, README decision 9 of the call scenarios): stream-video-js cuts the reason to 115
 * characters before the `js-client: ` prefix (`StreamSfuClient.ts:402, 466`), up to 126 bytes.
 * `leaveCallRequest` still carries the reason whole.
 */
export const toCloseReason = (reason: string): string => {
  const encoder = new TextEncoder();
  if (encoder.encode(reason).length <= MAX_CLOSE_REASON_BYTES) return reason;
  let cut = '';
  let bytes = 0;
  for (const char of reason) {
    const size = encoder.encode(char).length;
    if (bytes + size > MAX_CLOSE_REASON_BYTES) break;
    cut += char;
    bytes += size;
  }
  return cut;
};
