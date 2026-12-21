import { coordinatorUserAgent } from './client-details.js';
import { ErrorFromResponse } from './errors.js';
import { callLogger } from './internal/logger.js';
import { generateUUIDv4, retryInterval, sleep } from './internal/utils.js';

/** Stream's coordinator, unless the credentials name another. */
export const DEFAULT_COORDINATOR_URL = 'https://video.stream-io-api.com';

// Ported from stream-video-js@87866c1d9 packages/client/src/gen/coordinator/models/index.ts (JoinCallRequest)
/** The part of the coordinator's `JoinCallRequest` an audio-only agent call sends. */
export type JoinCallRequest = {
  location: string;
  create?: boolean;
  e2ee?: boolean;
  migrating_from?: string;
  migrating_from_list?: string[];
};

/** `JoinCallRequest` less what the join request adds itself (`JoinCallData` in stream-video-js). */
export type JoinCallData = Omit<JoinCallRequest, 'location'>;

// Ported from stream-video-js@87866c1d9 packages/client/src/gen/coordinator/models/index.ts (ICEServerResponse)
export type ICEServerResponse = {
  password: string;
  username: string;
  urls: string[];
};

// Ported from stream-video-js@87866c1d9 packages/client/src/gen/coordinator/models/index.ts (Credentials, SFUResponse)
export type Credentials = {
  token: string;
  ice_servers: ICEServerResponse[];
  server: { edge_name: string; url: string; ws_endpoint: string };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/gen/coordinator/models/index.ts (StatsOptions)
export type StatsOptions = {
  enable_rtc_stats: boolean;
  reporting_interval_ms: number;
};

/** The call's audio settings the publisher reads: `CallSettingsResponse.audio`, in part. */
export type AudioSettings = {
  hifi_audio_enabled?: boolean;
  opus_dtx_enabled?: boolean;
  redundant_coding_enabled?: boolean;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/gen/coordinator/models/index.ts (JoinCallResponse)
/** The part of the coordinator's `JoinCallResponse` the call client reads. */
export type JoinCallResponse = {
  credentials: Credentials;
  stats_options: StatsOptions;
  own_capabilities: string[];
  call: { settings?: { audio?: AudioSettings; extra_opts?: unknown } };
};

/** What a coordinator error answers with. */
type APIErrorResponse = {
  code?: number;
  message?: string;
  unrecoverable?: boolean;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/utils.ts (KnownCodes)
const TOKEN_EXPIRED = 40;

/** How many times one request loads a new token after the coordinator said it expired. */
const MAX_TOKEN_REFRESHES = 3;

/**
 * The coordinator's HTTP API, as far as a call joins through it: stream-video-js's
 * `StreamClient.doAxiosRequest` and `TokenManager`, over `fetch`, for the one request the call
 * client sends.
 */
export class CoordinatorClient {
  private readonly logger = callLogger('coordinator');
  private readonly baseURL: string;
  private readonly apiKey: string;
  private readonly userId: string;
  private readonly tokenProvider: () => Promise<string>;
  private readonly timeout: number;
  private tokenTask: Promise<string> | undefined;
  private consecutiveFailures = 0;

  constructor(options: {
    baseURL?: string | undefined;
    apiKey: string;
    userId: string;
    token: () => Promise<string>;
    timeout?: number;
  }) {
    this.baseURL = options.baseURL || DEFAULT_COORDINATOR_URL;
    this.apiKey = options.apiKey;
    this.userId = options.userId;
    this.tokenProvider = options.token;
    // Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/client.ts (options.timeout)
    this.timeout = options.timeout ?? 5000;
  }

  // Ported from stream-video-js@87866c1d9 packages/client/src/gen/coordinator/video/VideoApi.ts (joinCall)
  joinCall = (
    type: string,
    id: string,
    request: JoinCallRequest,
  ): Promise<JoinCallResponse> =>
    this.doRequest<JoinCallResponse>(
      'POST',
      `/api/v2/video/call/${encodeURIComponent(type)}/${encodeURIComponent(id)}/join`,
      request,
    );

  // Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/token_manager.ts (loadToken)
  private loadToken = (): Promise<string> => {
    const task = this.tokenProvider();
    this.tokenTask = task;
    // a failed load is asked again by the next request
    task.catch(() => {
      if (this.tokenTask === task) this.tokenTask = undefined;
    });
    return task;
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/client.ts (doAxiosRequest, _enrichAxiosOptions)
  private doRequest = async <T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    tokenRefreshes = 0,
  ): Promise<T> => {
    const token = await (this.tokenTask ?? this.loadToken());
    const clientRequestId = generateUUIDv4();
    const url = new URL(this.baseURL + path);
    url.searchParams.set('user_id', this.userId);
    url.searchParams.set('api_key', this.apiKey);

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), this.timeout);
    let response: Response;
    try {
      this.logger.trace(`client: ${method} - Request - ${path}`, { body });
      response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'x-client-request-id': clientRequestId,
          Authorization: token,
          'stream-auth-type': 'jwt',
          'X-Stream-Client': coordinatorUserAgent(),
        },
        body: body === undefined ? null : JSON.stringify(body),
        signal: abortController.signal,
      });
    } catch (e) {
      this.consecutiveFailures += 1;
      this.logger.error(`client:${method} url: ${path}`, e);
      throw e;
    } finally {
      clearTimeout(timeoutId);
    }

    const data = (await response.json().catch(() => undefined)) as unknown;
    if (response.ok) {
      this.logger.trace(`client:${method} - Response - url: ${path}`, data);
      this.consecutiveFailures = 0;
      return data as T;
    }

    this.consecutiveFailures += 1;
    const responseData = (data ?? {}) as APIErrorResponse;
    // Deviation: stream-video-js refreshes without limit unless the token is static. Tokens here
    // always come from a provider, which may hand back the same expired one: bounded, and
    // given up on as soon as the provider does.
    if (
      responseData.code === TOKEN_EXPIRED &&
      tokenRefreshes < MAX_TOKEN_REFRESHES
    ) {
      this.logger.warn(`client:${method}: url: ${path}`, responseData);
      if (this.consecutiveFailures > 1) {
        await sleep(retryInterval(this.consecutiveFailures));
      }
      // refresh and retry the request
      const refreshed = await this.loadToken();
      if (refreshed !== token) {
        return this.doRequest<T>(method, path, body, tokenRefreshes + 1);
      }
      this.logger.warn(
        `client:${method}: the token provider returned the expired token again`,
      );
    }
    this.logger.error(`client:${method} url: ${path}`, responseData);
    throw new ErrorFromResponse({
      message: `Stream error code ${responseData.code}: ${responseData.message}`,
      code: responseData.code ?? null,
      unrecoverable: responseData.unrecoverable ?? null,
      status: response.status,
      clientRequestId,
    });
  };
}
