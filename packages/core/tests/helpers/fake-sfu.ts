import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type { IMessageType, PartialMessage } from '@protobuf-ts/runtime';
import { type WebSocket, WebSocketServer } from 'ws';

import {
  type JoinRequest,
  type JoinResponse,
  SfuEvent,
  SfuRequest,
} from '../../src/generated/sfu/video/sfu/event/events.js';
import {
  CallEndedReason,
  ErrorCode,
  GoAwayReason,
  type Participant,
  PeerType,
  type PublishOption,
  TrackType,
  WebsocketReconnectStrategy,
} from '../../src/generated/sfu/video/sfu/models/models.js';
import {
  type ICERestartRequest,
  type ICERestartResponse,
  type ICETrickleResponse,
  type SendAnswerRequest,
  type SendAnswerResponse,
  type SendStatsRequest,
  type SendStatsResponse,
  type SetPublisherRequest,
  type SetPublisherResponse,
  SignalServer,
  type UpdateMuteStatesRequest,
  type UpdateMuteStatesResponse,
  type UpdateSubscriptionsRequest,
  type UpdateSubscriptionsResponse,
} from '../../src/generated/sfu/video/sfu/signal_rpc/signal.js';
import type { ICETrickle } from '../../src/generated/sfu/video/sfu/models/models.js';

import { activeClock } from '../clock.js';

/*
 * A fake Stream backend for the audio-only call client: the coordinator's join, the location
 * hint, and any number of SFUs (each its own WebSocket and Twirp endpoint). Everything it is
 * sent is recorded, in one numbered order across all of them, so a test can assert on fields
 * and on what came before what.
 *
 * The wire formats follow stream-video-js@87866c1d9 (packages/client/src/...):
 * - the coordinator join, `POST /api/v2/video/call/{type}/{id}/join`
 *   (gen/coordinator/video/VideoApi.ts:296); `/video/call/{type}/{id}/join` is served too.
 * - the location hint, a HEAD whose `X-Amz-Cf-Pop` header is the hint
 *   (coordinator/connection/location.ts:16-22).
 * - the SFU socket, binary `SfuRequest` up and `SfuEvent` down
 *   (StreamSfuClient.ts:774-783, rtc/signal.ts:33-39), its URL carrying `attempt`, `user_id`,
 *   `api_key`, `user_session_id` and `cid` (StreamSfuClient.ts:103-109, 296-302, 317).
 * - Twirp, `POST {server.url}/stream.video.sfu.signal.SignalServer/{Method}`, JSON
 *   (rpc/createClient.ts:18-25) or protobuf; both are decoded, and answered in kind.
 *
 * Its timers are the real ones, captured before a test can mock them: a scripted delay is in
 * wall time, while what it records is stamped with `Date.now()`, the clock the client sees. On a
 * clock that moves on its own (`useRunningClock`), a scripted delay is on that clock instead, so
 * it keeps its place among the client's own timeouts.
 */

const realSetTimeout = globalThis.setTimeout.bind(globalThis);
const realClearTimeout = globalThis.clearTimeout.bind(globalThis);

/** A scripted delay: unref'd, so a long one left running after `close()` holds nothing open. */
const sleep = (ms: number) =>
  activeClock()?.auto
    ? new Promise<void>((resolve) => setTimeout(resolve, ms))
    : new Promise<void>((resolve) => realSetTimeout(resolve, ms).unref());

/**
 * Resolves once the client has read everything sent on `ws` so far: a ping it answers with a
 * pong. A message sent after that reaches the client in a later read, so in a later task, even
 * on Node's WebSocket, which dispatches frames that arrive in one read in one task.
 */
const clientHasRead = (ws: WebSocket) =>
  new Promise<void>((resolve) => {
    const done = () => {
      ws.off('pong', done);
      ws.off('close', done);
      resolve();
    };
    ws.on('pong', done);
    ws.on('close', done);
    ws.ping();
  });

/** The Twirp methods of `SignalServer`, and what each takes and gives. */
export interface RpcTypes {
  SetPublisher: [SetPublisherRequest, SetPublisherResponse];
  SendAnswer: [SendAnswerRequest, SendAnswerResponse];
  IceTrickle: [ICETrickle, ICETrickleResponse];
  UpdateSubscriptions: [
    UpdateSubscriptionsRequest,
    UpdateSubscriptionsResponse,
  ];
  UpdateMuteStates: [UpdateMuteStatesRequest, UpdateMuteStatesResponse];
  IceRestart: [ICERestartRequest, ICERestartResponse];
  SendStats: [SendStatsRequest, SendStatsResponse];
}
export type RpcMethod = keyof RpcTypes;

/** Everything the fake was sent, in one order. */
export type Recorded =
  | ({ kind: 'hint' } & HintRequest)
  | ({ kind: 'join' } & CoordinatorJoin)
  | ({ kind: 'open' } & SocketOpen)
  | ({ kind: 'request' } & SocketRequest)
  | ({ kind: 'close' } & SocketClose)
  | ({ kind: 'rpc' } & RpcCall);

interface Stamp {
  /** Its place among everything the fake recorded, from 1. */
  readonly seq: number;
  /** `Date.now()` when it arrived: the client's clock, mocked or not. */
  readonly at: number;
}

export interface HintRequest extends Stamp {
  readonly method: string;
}

export interface CoordinatorJoin extends Stamp {
  readonly path: string;
  readonly type: string;
  readonly id: string;
  readonly query: URLSearchParams;
  /** By lowercase name. */
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
  /** The edge this join was answered with, when it was answered with credentials. */
  edge?: string;
}

export interface SocketOpen extends Stamp {
  readonly socket: FakeSfuSocket;
}

export interface SocketRequest extends Stamp {
  readonly socket: FakeSfuSocket;
  readonly request: SfuRequest;
  readonly payload: SfuRequest['requestPayload'];
}

export interface SocketClose extends Stamp {
  readonly socket: FakeSfuSocket;
  readonly code: number;
  readonly reason: string;
  /** Whether the fake closed it rather than the client. */
  readonly byServer: boolean;
}

export interface RpcCall<K extends RpcMethod = RpcMethod> extends Stamp {
  readonly edge: string;
  readonly method: K;
  readonly contentType: string;
  /** By lowercase name. */
  readonly headers: Record<string, string>;
  readonly request: RpcTypes[K][0];
}

/** What a coordinator join is answered with, in place of the default. */
export interface CoordinatorReply {
  readonly status?: number;
  /** JSON; the default join response when left out and `status` is 2xx. */
  readonly body?: unknown;
  /** Waits this long first, in wall time. */
  readonly delayMs?: number;
  /** Hangs up without answering. */
  readonly drop?: boolean;
}

/** What a Twirp call is answered with, in place of the default. */
export interface RpcReply<K extends RpcMethod> {
  /** Merged over the default response; set `error` here for an SFU application error. */
  readonly response?: PartialMessage<RpcTypes[K][1]>;
  /** A Twirp error instead: an HTTP status with `{ code, msg }`. */
  readonly twirpError?: { status: number; code: string; msg: string };
  readonly delayMs?: number;
  readonly drop?: boolean;
}

export type RpcHandler<K extends RpcMethod> = (
  call: RpcCall<K>,
  calls: number,
) => RpcReply<K> | undefined | Promise<RpcReply<K> | undefined>;

/** How an SFU answers a `joinRequest`. */
export type JoinBehaviour =
  /**
   * A `joinResponse`, built by `sfuJoinResponse`, and then `followUp` right behind it, as an
   * SFU sends the subscriber offer. Each message goes out once the client has read the one
   * before it: browsers and React Native dispatch each WebSocket message as a task of its own,
   * while Node's WebSocket dispatches frames that arrive in one read in one task.
   */
  | {
      readonly kind: 'accept';
      readonly delayMs?: number;
      readonly followUp?: readonly EventPayload[];
    }
  /** An `error` event, as an SFU that refuses the join sends it. */
  | {
      readonly kind: 'refuse';
      readonly code: ErrorCode;
      readonly message?: string;
      readonly strategy?: WebsocketReconnectStrategy;
    }
  /** Nothing at all, so the client's join times out. */
  | { readonly kind: 'ignore' };

export interface FakeOptions {
  readonly apiKey?: string;
  /**
   * The SFUs the coordinator hands out, by edge name. A join gets the first one its
   * `migrating_from_list` doesn't exclude, else the last, as the coordinator would.
   */
  readonly edges?: readonly string[];
  readonly reportingIntervalMs?: number;
  readonly enableRtcStats?: boolean;
  readonly fastReconnectDeadlineSeconds?: number;
  /** The SFU's publish options; audio (opus) and video (VP8) unless told otherwise. */
  readonly publishOptions?: readonly PartialMessage<PublishOption>[];
  /** `call.settings.audio` in the join response; read for a track's `dtx`/`red`/`stereo`. */
  readonly audioSettings?: Record<string, unknown>;
  /** The join response's `own_capabilities`; `send-audio` and `join-call` unless told otherwise. */
  readonly ownCapabilities?: string[];
}

export const DEFAULT_PUBLISH_OPTIONS: readonly PartialMessage<PublishOption>[] =
  [
    {
      id: 1,
      trackType: TrackType.AUDIO,
      codec: {
        name: 'opus',
        encodingParameters: '2',
        clockRate: 48000,
        fmtp: 'minptime=10;useinbandfec=1',
        payloadType: 111,
      },
      bitrate: 64000,
    },
    {
      id: 2,
      trackType: TrackType.VIDEO,
      codec: { name: 'vp8', clockRate: 90000, payloadType: 96 },
      bitrate: 1200000,
      fps: 30,
      maxSpatialLayers: 3,
      maxTemporalLayers: 1,
      videoDimension: { width: 1280, height: 720 },
    },
  ];

const RPC_PREFIX = '/stream.video.sfu.signal.SignalServer/';
const JOIN_PATH = /^(?:\/api\/v2)?\/video\/call\/([^/]+)\/([^/]+)\/join$/;
const SFU_PATH = /^\/sfu\/([^/]+)\/(ws|twirp)(\/.*)?$/;

/**
 * The fake backend. `start()` it, point the client at `coordinatorUrl` and `hintUrl`, and
 * `close()` it after; the coordinator's credentials point the client at its SFUs.
 */
export class FakeStreamBackend {
  /** Everything, in the order it arrived. */
  readonly recorded: Recorded[] = [];
  readonly hints: HintRequest[] = [];
  readonly joins: CoordinatorJoin[] = [];
  readonly sockets: FakeSfuSocket[] = [];
  readonly rpcs: RpcCall[] = [];

  /** The `X-Amz-Cf-Pop` header, or none when undefined. */
  hintPop: string | undefined = 'AMS1-P2';
  /** Picks the header per request (from 1), over `hintPop`. */
  hintPopFor: ((request: number) => string | undefined) | undefined;
  hintDelayMs = 0;
  hintStatus = 200;
  /** Answers a coordinator join; undefined, or `undefined` back, for the default. */
  onJoin:
    | ((
        join: CoordinatorJoin,
        calls: number,
      ) => CoordinatorReply | undefined | Promise<CoordinatorReply | undefined>)
    | undefined;
  /** How the next SFU socket answers `joinRequest`, per socket from 1; `accept` by default. */
  joinBehaviour: (socket: FakeSfuSocket, attempt: number) => JoinBehaviour =
    () => ({ kind: 'accept' });
  /** Whether new sockets answer health checks. */
  answerHealthChecks = true;
  /** Who else is on the call, for new sockets' `joinResponse`. */
  remoteParticipants: Participant[] = [];

  readonly apiKey: string;
  readonly edges: readonly string[];
  options: FakeOptions;

  private readonly server: Server;
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly rpcHandlers = new Map<RpcMethod, RpcHandler<RpcMethod>>();
  private readonly rpcCounts = new Map<RpcMethod, number>();
  private readonly listeners = new Set<() => void>();
  private origin = '';
  private seq = 0;
  private sfuTokens = 0;

  private constructor(options: FakeOptions) {
    this.options = options;
    this.apiKey = options.apiKey ?? 'fake-api-key';
    this.edges = options.edges ?? ['sfu-1', 'sfu-2', 'sfu-3'];
    this.server = createServer((request, response) => {
      this.route(request, response).catch((error: unknown) => {
        response.statusCode = 500;
        response.end(String(error));
      });
    });
    this.server.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url ?? '/', 'http://fake');
      const match = SFU_PATH.exec(url.pathname);
      if (!match || match[2] !== 'ws') {
        socket.destroy();
        return;
      }
      const edge = match[1] ?? '';
      this.wss.handleUpgrade(request, socket, head, (ws) => {
        this.accept(ws, edge, url.searchParams, request);
      });
    });
  }

  static async start(options: FakeOptions = {}): Promise<FakeStreamBackend> {
    const fake = new FakeStreamBackend(options);
    await new Promise<void>((resolve) =>
      fake.server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = fake.server.address() as AddressInfo;
    fake.origin = `http://127.0.0.1:${port}`;
    return fake;
  }

  /** The coordinator's base URL; the join is under `/api/v2/video/call/...`. */
  get coordinatorUrl(): string {
    return this.origin;
  }

  get hintUrl(): string {
    return `${this.origin}/hint`;
  }

  /** `credentials.server.url` for an edge: the Twirp base URL. */
  sfuUrl(edge: string): string {
    return `${this.origin}/sfu/${edge}/twirp`;
  }

  /** `credentials.server.ws_endpoint` for an edge. */
  wsEndpoint(edge: string): string {
    return `${this.origin.replace('http', 'ws')}/sfu/${edge}/ws`;
  }

  /** Answers one Twirp method, until called again; `undefined` restores the default. */
  handle<K extends RpcMethod>(
    method: K,
    handler: RpcHandler<K> | undefined,
  ): void {
    if (handler)
      this.rpcHandlers.set(method, handler as unknown as RpcHandler<RpcMethod>);
    else this.rpcHandlers.delete(method);
  }

  /** The calls of one Twirp method so far. */
  calls<K extends RpcMethod>(method: K): RpcCall<K>[] {
    return this.rpcs.filter((c): c is RpcCall<K> => c.method === method);
  }

  /** The socket's requests of one kind so far, across sockets unless one is given. */
  requests<K extends RequestKind>(
    kind: K,
    socket?: FakeSfuSocket,
  ): RequestOf<K>[] {
    const all = socket
      ? socket.received
      : this.sockets.flatMap((s) => s.received);
    return all.flatMap(({ payload }) =>
      payload.oneofKind === kind
        ? [(payload as unknown as Record<K, RequestOf<K>>)[kind]]
        : [],
    );
  }

  /** The socket opened latest. */
  get socket(): FakeSfuSocket {
    const socket = this.sockets.at(-1);
    if (!socket) throw new Error('No SFU socket was opened');
    return socket;
  }

  /** Resolves once `predicate` holds, checked after each thing the fake records. */
  async waitFor<T>(
    predicate: () => T | undefined | false,
    what: string,
    timeoutMs = 5000,
  ): Promise<T> {
    const now = predicate();
    if (now) return now;
    return new Promise<T>((resolve, reject) => {
      const check = () => {
        const value = predicate();
        if (!value) return;
        done();
        resolve(value);
      };
      const timer = realSetTimeout(() => {
        done();
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for ${what}`));
      }, timeoutMs);
      const done = () => {
        realClearTimeout(timer);
        this.listeners.delete(check);
      };
      this.listeners.add(check);
    });
  }

  /** Resolves with the `n`th call (from 1) of a Twirp method. */
  waitForRpc<K extends RpcMethod>(
    method: K,
    n = 1,
    timeoutMs?: number,
  ): Promise<RpcCall<K>> {
    return this.waitFor(
      () => this.calls(method)[n - 1],
      `${method} #${n}`,
      timeoutMs,
    );
  }

  /** Resolves with the `n`th socket (from 1). */
  waitForSocket(n = 1, timeoutMs?: number): Promise<FakeSfuSocket> {
    return this.waitFor(
      () => this.sockets[n - 1],
      `SFU socket #${n}`,
      timeoutMs,
    );
  }

  /** Resolves with the `n`th coordinator join (from 1). */
  waitForJoin(n = 1, timeoutMs?: number): Promise<CoordinatorJoin> {
    return this.waitFor(
      () => this.joins[n - 1],
      `coordinator join #${n}`,
      timeoutMs,
    );
  }

  /** The default coordinator join response for a join on `edge`. */
  joinResponse(join: CoordinatorJoin, edge: string): Record<string, unknown> {
    const { type, id } = join;
    return {
      call: {
        cid: `${type}:${id}`,
        type,
        id,
        settings: {
          audio: {
            opus_dtx_enabled: true,
            redundant_coding_enabled: true,
            hifi_audio_enabled: false,
            default_device: 'speaker',
            ...this.options.audioSettings,
          },
        },
      },
      members: [],
      own_capabilities: this.options.ownCapabilities ?? [
        'send-audio',
        'join-call',
      ],
      credentials: {
        server: {
          url: this.sfuUrl(edge),
          ws_endpoint: this.wsEndpoint(edge),
          edge_name: edge,
        },
        token: `sfu-token-${++this.sfuTokens}`,
        ice_servers: [
          {
            urls: ['turn:turn.fake:3478'],
            username: 'turn-user',
            password: 'turn-pass',
          },
        ],
      },
      stats_options: {
        reporting_interval_ms: this.options.reportingIntervalMs ?? 10000,
        enable_rtc_stats: this.options.enableRtcStats ?? true,
      },
      duration: '1.00ms',
    };
  }

  /** The default `joinResponse` an SFU sends for `request` on `socket`. */
  sfuJoinResponse(
    socket: FakeSfuSocket,
    request: JoinRequest,
  ): PartialMessage<JoinResponse> {
    return {
      callState: {
        participants: [
          participant({
            userId: socket.query.get('user_id') ?? '',
            sessionId: request.sessionId,
          }),
          ...socket.remoteParticipants,
        ],
        participantCount: {
          total: 1 + socket.remoteParticipants.length,
          anonymous: 0,
        },
        pins: [],
      },
      reconnected: request.fastReconnect,
      fastReconnectDeadlineSeconds:
        this.options.fastReconnectDeadlineSeconds ?? 30,
      publishOptions: [
        ...(this.options.publishOptions ?? DEFAULT_PUBLISH_OPTIONS),
      ] as PublishOption[],
    };
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.ws.terminate();
    this.wss.close();
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  /** @internal Stamps and keeps one record, then wakes the waiters. */
  record<T extends Recorded>(entry: Omit<T, 'seq' | 'at'>): T {
    const stamped = { ...entry, seq: ++this.seq, at: Date.now() } as T;
    this.recorded.push(stamped);
    switch (stamped.kind) {
      case 'hint':
        this.hints.push(stamped);
        break;
      case 'join':
        this.joins.push(stamped);
        break;
      case 'rpc':
        this.rpcs.push(stamped);
        break;
      default:
        break;
    }
    this.notify();
    return stamped;
  }

  /** @internal */
  notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private async route(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://fake');
    const body = await readBody(request);

    if (url.pathname === '/hint') {
      this.record<Recorded & { kind: 'hint' }>({
        kind: 'hint',
        method: request.method ?? '',
      });
      if (this.hintDelayMs > 0) await sleep(this.hintDelayMs);
      const pop = this.hintPopFor
        ? this.hintPopFor(this.hints.length)
        : this.hintPop;
      if (pop !== undefined) response.setHeader('X-Amz-Cf-Pop', pop);
      response.statusCode = this.hintStatus;
      response.end();
      return;
    }

    const join = JOIN_PATH.exec(url.pathname);
    if (join && request.method === 'POST') {
      await this.answerJoin(
        request,
        response,
        url,
        join[1] ?? '',
        join[2] ?? '',
        body,
      );
      return;
    }

    const sfu = SFU_PATH.exec(url.pathname);
    if (sfu && sfu[2] === 'twirp' && sfu[3]?.startsWith(RPC_PREFIX)) {
      const method = sfu[3].slice(RPC_PREFIX.length);
      await this.answerRpc(request, response, sfu[1] ?? '', method, body);
      return;
    }

    response.statusCode = 404;
    response.end();
  }

  private async answerJoin(
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
    type: string,
    id: string,
    raw: Buffer,
  ) {
    const join = this.record<Recorded & { kind: 'join' }>({
      kind: 'join',
      path: url.pathname,
      type: decodeURIComponent(type),
      id: decodeURIComponent(id),
      query: url.searchParams,
      headers: lowercase(request.headers),
      body: raw.length
        ? (JSON.parse(raw.toString()) as Record<string, unknown>)
        : {},
    });
    const reply = (await this.onJoin?.(join, this.joins.length)) ?? {};
    if (reply.delayMs) await sleep(reply.delayMs);
    if (reply.drop) {
      request.socket.destroy();
      return;
    }
    const status = reply.status ?? 201;
    let payload = reply.body;
    if (payload === undefined && status < 300) {
      const excluded = new Set(
        Array.isArray(join.body.migrating_from_list)
          ? (join.body.migrating_from_list as string[])
          : [],
      );
      const edge =
        this.edges.find((e) => !excluded.has(e)) ??
        this.edges.at(-1) ??
        'sfu-1';
      join.edge = edge;
      payload = this.joinResponse(join, edge);
    }
    response.statusCode = status;
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(payload ?? {}));
  }

  private async answerRpc(
    request: IncomingMessage,
    response: ServerResponse,
    edge: string,
    name: string,
    raw: Buffer,
  ) {
    const info = SignalServer.methods.find((m) => m.name === name);
    if (!info) {
      twirpError(response, 404, 'bad_route', `no such method ${name}`);
      return;
    }
    const method = name as RpcMethod;
    const contentType =
      (request.headers['content-type'] ?? '').split(';')[0] ?? '';
    const json = contentType === 'application/json';
    const I = info.I as IMessageType<object>;
    const O = info.O as IMessageType<object>;
    const input = json
      ? I.fromJsonString(raw.toString(), { ignoreUnknownFields: true })
      : I.fromBinary(raw);
    const call = this.record<Recorded & { kind: 'rpc' }>({
      kind: 'rpc',
      edge,
      method,
      contentType,
      headers: lowercase(request.headers),
      request: input as RpcTypes[RpcMethod][0],
    });
    const calls = (this.rpcCounts.get(method) ?? 0) + 1;
    this.rpcCounts.set(method, calls);

    const handler = this.rpcHandlers.get(method);
    const reply = (await handler?.(call, calls)) ?? {};
    if (reply.delayMs) await sleep(reply.delayMs);
    if (reply.drop) {
      request.socket.destroy();
      return;
    }
    if (reply.twirpError) {
      const { status, code, msg } = reply.twirpError;
      twirpError(response, status, code, msg);
      return;
    }
    const output = O.create({
      ...defaultRpcResponse(method, input),
      ...(reply.response as object | undefined),
    });
    response.statusCode = 200;
    if (json) {
      response.setHeader('Content-Type', 'application/json');
      response.end(O.toJsonString(output));
    } else {
      response.setHeader('Content-Type', 'application/protobuf');
      response.end(Buffer.from(O.toBinary(output)));
    }
  }

  private accept(
    ws: WebSocket,
    edge: string,
    query: URLSearchParams,
    request: IncomingMessage,
  ) {
    const socket = new FakeSfuSocket(
      this,
      ws,
      edge,
      query,
      lowercase(request.headers),
      this.sockets.length + 1,
    );
    socket.answerHealthChecks = this.answerHealthChecks;
    socket.remoteParticipants = [...this.remoteParticipants];
    this.sockets.push(socket);
    this.record<Recorded & { kind: 'open' }>({ kind: 'open', socket });
  }
}

/** The kinds of `SfuRequest`. */
export type RequestKind = Exclude<
  SfuRequest['requestPayload']['oneofKind'],
  undefined
>;
export type RequestOf<K extends RequestKind> =
  Extract<SfuRequest['requestPayload'], { oneofKind: K }> extends infer P
    ? P extends Record<K, infer V>
      ? V
      : never
    : never;

/** The kinds of `SfuEvent`. */
export type EventPayload = SfuEvent['eventPayload'];

/** One client connection to one fake SFU. */
export class FakeSfuSocket {
  readonly received: SocketRequest[] = [];
  /** Whether health checks are answered; false is an SFU gone quiet. */
  answerHealthChecks = true;
  /** Who else is on the call, for this SFU's `joinResponse`. */
  remoteParticipants: Participant[] = [];
  /** The `sessionId` of its `joinRequest`, once one came. */
  sessionId: string | undefined;
  /** Resolves when the socket closes, either way. */
  readonly closed: Promise<SocketClose>;

  private closedByServer = false;
  private resolveClosed!: (close: SocketClose) => void;

  constructor(
    private readonly fake: FakeStreamBackend,
    /** @internal */ readonly ws: WebSocket,
    readonly edge: string,
    /** `attempt`, `user_id`, `api_key`, `user_session_id`, `cid`. */
    readonly query: URLSearchParams,
    readonly headers: Record<string, string>,
    /** From 1, across the fake's sockets. */
    readonly index: number,
  ) {
    this.closed = new Promise((resolve) => (this.resolveClosed = resolve));
    ws.on('message', (data, isBinary) => {
      const request = isBinary
        ? SfuRequest.fromBinary(toBytes(data))
        : SfuRequest.fromJsonString(toBytes(data).toString(), {
            ignoreUnknownFields: true,
          });
      const entry = fake.record<Recorded & { kind: 'request' }>({
        kind: 'request',
        socket: this,
        request,
        payload: request.requestPayload,
      });
      this.received.push(entry);
      fake.notify();
      void this.react(request);
    });
    ws.on('close', (code, reason) => {
      const entry = fake.record<Recorded & { kind: 'close' }>({
        kind: 'close',
        socket: this,
        code,
        reason: reason.toString(),
        byServer: this.closedByServer,
      });
      this.resolveClosed(entry);
    });
  }

  get isOpen(): boolean {
    return this.ws.readyState === this.ws.OPEN;
  }

  /** The requests of one kind this socket received. */
  requests<K extends RequestKind>(kind: K): RequestOf<K>[] {
    return this.fake.requests(kind, this);
  }

  /** Resolves with the `n`th request of a kind (from 1) on this socket. */
  waitForRequest<K extends RequestKind>(
    kind: K,
    n = 1,
    timeoutMs?: number,
  ): Promise<RequestOf<K>> {
    return this.fake.waitFor(
      () => this.requests(kind)[n - 1],
      `${kind} #${n} on socket ${this.index}`,
      timeoutMs,
    );
  }

  /** Pushes one event to the client. */
  send(payload: EventPayload): void {
    this.ws.send(SfuEvent.toBinary(SfuEvent.create({ eventPayload: payload })));
  }

  /** Closes the socket with a close frame. */
  close(code = 1000, reason = ''): void {
    this.closedByServer = true;
    this.ws.close(code, reason);
  }

  /** Drops the connection without a close frame, as a lost network does. */
  drop(): void {
    this.closedByServer = true;
    this.ws.terminate();
  }

  private async react(request: SfuRequest) {
    const payload = request.requestPayload;
    switch (payload.oneofKind) {
      case 'joinRequest': {
        this.sessionId = payload.joinRequest.sessionId;
        const attempt = this.requests('joinRequest').length;
        const behaviour = this.fake.joinBehaviour(this, attempt);
        if (behaviour.kind === 'ignore') return;
        if (behaviour.kind === 'refuse') {
          this.send(
            sfuEvents.error(
              behaviour.code,
              behaviour.message ?? ErrorCode[behaviour.code],
              behaviour.strategy ?? WebsocketReconnectStrategy.REJOIN,
            ),
          );
          return;
        }
        if (behaviour.delayMs) await sleep(behaviour.delayMs);
        if (!this.isOpen) return;
        this.send({
          oneofKind: 'joinResponse',
          joinResponse: this.fake.sfuJoinResponse(
            this,
            payload.joinRequest,
          ) as JoinResponse,
        });
        for (const event of behaviour.followUp ?? []) {
          if (!this.isOpen) return;
          await clientHasRead(this.ws);
          if (!this.isOpen) return;
          this.send(event);
        }
        return;
      }
      case 'healthCheckRequest':
        if (!this.answerHealthChecks) return;
        this.send({
          oneofKind: 'healthCheckResponse',
          healthCheckResponse: {
            participantCount: {
              total: 1 + this.remoteParticipants.length,
              anonymous: 0,
            },
          },
        });
        return;
      default:
        return;
    }
  }
}

/** A participant as the SFU describes one. */
export const participant = (
  p: Partial<Participant> & Pick<Participant, 'userId' | 'sessionId'>,
): Participant => ({
  publishedTracks: [],
  trackLookupPrefix: `${p.sessionId}-prefix`,
  connectionQuality: 0,
  isSpeaking: false,
  isDominantSpeaker: false,
  audioLevel: 0,
  name: p.userId,
  image: '',
  roles: ['user'],
  source: 0,
  ...p,
});

/** Builders for the events the fake pushes. */
export const sfuEvents = {
  participantJoined: (cid: string, p: Participant): EventPayload => ({
    oneofKind: 'participantJoined',
    participantJoined: { callCid: cid, participant: p, isPinned: false },
  }),
  participantLeft: (cid: string, p: Participant): EventPayload => ({
    oneofKind: 'participantLeft',
    participantLeft: { callCid: cid, participant: p },
  }),
  subscriberOffer: (
    sdp: string,
    negotiationId = 1,
    iceRestart = false,
  ): EventPayload => ({
    oneofKind: 'subscriberOffer',
    subscriberOffer: { sdp, negotiationId, iceRestart },
  }),
  iceTrickle: (
    peerType: PeerType,
    candidate: RTCIceCandidateInit,
    sessionId = '',
  ): EventPayload => ({
    oneofKind: 'iceTrickle',
    iceTrickle: {
      peerType,
      iceCandidate: JSON.stringify(candidate),
      sessionId,
    },
  }),
  iceRestart: (peerType: PeerType): EventPayload => ({
    oneofKind: 'iceRestart',
    iceRestart: { peerType },
  }),
  error: (
    code: ErrorCode,
    message: string,
    reconnectStrategy: WebsocketReconnectStrategy,
    shouldRetry = false,
  ): EventPayload => ({
    oneofKind: 'error',
    error: { error: { code, message, shouldRetry }, reconnectStrategy },
  }),
  goAway: (reason = GoAwayReason.SHUTTING_DOWN): EventPayload => ({
    oneofKind: 'goAway',
    goAway: { reason },
  }),
  callEnded: (reason = CallEndedReason.ENDED): EventPayload => ({
    oneofKind: 'callEnded',
    callEnded: { reason },
  }),
  participantMigrationComplete: (): EventPayload => ({
    oneofKind: 'participantMigrationComplete',
    participantMigrationComplete: {},
  }),
  changePublishQuality: (publishOptionId = 1): EventPayload => ({
    oneofKind: 'changePublishQuality',
    changePublishQuality: {
      audioSenders: [{ trackType: TrackType.AUDIO, publishOptionId }],
      videoSenders: [],
    },
  }),
  audioLevelChanged: (
    levels: {
      userId: string;
      sessionId: string;
      level: number;
      isSpeaking: boolean;
    }[],
  ): EventPayload => ({
    oneofKind: 'audioLevelChanged',
    audioLevelChanged: { audioLevels: levels },
  }),
  dominantSpeakerChanged: (
    userId: string,
    sessionId: string,
  ): EventPayload => ({
    oneofKind: 'dominantSpeakerChanged',
    dominantSpeakerChanged: { userId, sessionId },
  }),
};

/**
 * A plausible SFU answer to an offer: the same m-sections, each direction turned around,
 * under the SFU's own ICE credentials.
 */
export const answerSdp = (offer: string, ufrag = 'sfuufrag'): string =>
  offer
    .split('\r\n')
    .map((line) => {
      if (line === 'a=sendonly') return 'a=recvonly';
      if (line === 'a=recvonly') return 'a=sendonly';
      if (line === 'a=setup:actpass') return 'a=setup:passive';
      if (line.startsWith('a=ice-ufrag:')) return `a=ice-ufrag:${ufrag}`;
      if (line.startsWith('a=ice-pwd:'))
        return 'a=ice-pwd:sfupasswordsfupassword';
      if (line.startsWith('a=msid:')) return undefined;
      return line;
    })
    .filter((line): line is string => line !== undefined)
    .join('\r\n');

/** An SFU's subscriber offer with one audio m-section per remote participant. */
export const subscriberOfferSdp = (
  trackIds: readonly string[],
  {
    stereo = false,
    ufrag = 'sfusub1',
  }: { stereo?: boolean; ufrag?: string } = {},
): string => {
  const lines = [
    'v=0',
    'o=- 4242 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    `a=group:BUNDLE ${trackIds.map((_, i) => i).join(' ')}`,
  ];
  trackIds.forEach((trackId, mid) => {
    lines.push(
      'm=audio 9 UDP/TLS/RTP/SAVPF 111 63',
      'c=IN IP4 0.0.0.0',
      `a=ice-ufrag:${ufrag}`,
      'a=ice-pwd:sfupasswordsfupassword',
      'a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF',
      'a=setup:actpass',
      `a=mid:${mid}`,
      'a=sendonly',
      `a=msid:${trackId} ${trackId}`,
      'a=rtcp-mux',
      'a=rtpmap:111 opus/48000/2',
      `a=fmtp:111 minptime=10;useinbandfec=1${stereo ? ';stereo=1' : ''}`,
      'a=rtpmap:63 red/48000/2',
    );
  });
  return `${lines.join('\r\n')}\r\n`;
};

const defaultRpcResponse = (method: RpcMethod, input: object): object => {
  switch (method) {
    case 'SetPublisher': {
      const { sdp, sessionId } = input as SetPublisherRequest;
      return { sdp: answerSdp(sdp), sessionId };
    }
    default:
      return {};
  }
};

const twirpError = (
  response: ServerResponse,
  status: number,
  code: string,
  msg: string,
) => {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({ code, msg, meta: {} }));
};

const readBody = (request: IncomingMessage) =>
  new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });

const lowercase = (
  headers: IncomingMessage['headers'],
): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined)
      out[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return out;
};

const toBytes = (data: unknown): Buffer => {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data as Buffer[]);
  return Buffer.from(data as ArrayBuffer);
};

export {
  ErrorCode,
  PeerType,
  TrackType,
  WebsocketReconnectStrategy,
  CallEndedReason,
  GoAwayReason,
};
