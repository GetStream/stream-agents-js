import type { LogLevel } from '@stream-io/logger';
import {
  type FinishedUnaryCall,
  type MethodInfo,
  type NextUnaryFn,
  RpcError,
  type RpcInterceptor,
  type RpcOptions,
  type UnaryCall,
} from '@protobuf-ts/runtime-rpc';
import {
  TwirpErrorCode,
  TwirpFetchTransport,
  type TwirpOptions,
} from '@protobuf-ts/twirp-transport';
import type { Error as SfuError } from '../generated/sfu/video/sfu/models/models.js';
import { SignalServerClient } from '../generated/sfu/video/sfu/signal_rpc/signal.client.js';
import { callLogger, type ScopedLogger } from './internal/logger.js';
import { retryInterval, sleep } from './internal/utils.js';
import type { Trace } from './stats/types.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/types.ts (RpcInvocationMeta)
/**
 * Which attempt of `retryable` an RPC is, passed to the interceptors as the `invocationMeta`
 * RPC option. stream-video-js declares the option on `RpcOptions` by module augmentation; here
 * it rides on `RpcOptions`' own `[extra: string]: unknown`, so no augmentation leaks out.
 */
export type RpcInvocationMeta = { attempt: number };

const invocationMetaOf = (
  options: RpcOptions,
): RpcInvocationMeta | undefined => {
  const meta = options['invocationMeta'];
  return meta && typeof meta === 'object'
    ? (meta as RpcInvocationMeta)
    : undefined;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/createClient.ts (defaultOptions)
const defaultOptions: TwirpOptions = {
  baseUrl: '',
  sendJson: true,
  timeout: 5 * 1000, // ms.
  jsonOptions: {
    ignoreUnknownFields: true,
  },
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/createClient.ts (withHeaders)
export const withHeaders = (
  headers: Record<string, string>,
): RpcInterceptor => ({
  interceptUnary(
    next: NextUnaryFn,
    method: MethodInfo,
    input: object,
    options: RpcOptions,
  ): UnaryCall {
    options.meta = { ...options.meta, ...headers };
    return next(method, input, options);
  },
});

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/createClient.ts (TIMEOUT_SYMBOL)
export const TIMEOUT_SYMBOL = '@@stream-io/timeout';

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/createClient.ts (withTimeout)
export const withTimeout = (
  timeoutMs: number,
  trace?: Trace,
): RpcInterceptor => {
  const scheduleTimeout = (methodName: string) => {
    const controller = new AbortController();
    // aborts with an error that @protobuf-ts/twirp-transport and `retryable` recognize
    const timeoutId = setTimeout(() => {
      trace?.(`${methodName}Timeout`, [timeoutMs]);
      const error = new Error(TIMEOUT_SYMBOL);
      error.name = 'AbortError';
      controller.abort(error);
    }, timeoutMs);
    return [controller.signal, () => clearTimeout(timeoutId)] as const;
  };

  return {
    interceptUnary(
      next: NextUnaryFn,
      method: MethodInfo,
      input: object,
      options: RpcOptions,
    ): UnaryCall {
      // respect external abort signals if provided
      if (options.abort) return next(method, input, options);

      const [signal, cancel] = scheduleTimeout(method.name);
      const invocation = next(method, input, { ...options, abort: signal });
      invocation.then(cancel, cancel);
      return invocation;
    },
  };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/createClient.ts (withRequestLogger)
export const withRequestLogger = (
  logger: ScopedLogger,
  level: LogLevel = 'trace',
): RpcInterceptor => ({
  interceptUnary: (
    next: NextUnaryFn,
    method: MethodInfo,
    input: object,
    options: RpcOptions,
  ): UnaryCall => {
    const invocation = next(method, input, options);
    logger[level](`Invoked SFU RPC method ${method.name}`, {
      request: invocation.request,
      headers: invocation.requestHeaders,
      response: invocation.response,
    });
    return invocation;
  },
});

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/createClient.ts (withRequestTracer)
export const withRequestTracer = (trace: Trace): RpcInterceptor => {
  const exclusions = new Set<string>(['SendStats']);
  const responseInclusions = new Set<string>(['SetPublisher']);

  const traceError = (name: string, input: object, err: unknown) =>
    trace(`${name}OnFailure`, [err, input]);

  return {
    interceptUnary(
      next: NextUnaryFn,
      method: MethodInfo,
      input: object,
      options: RpcOptions,
    ): UnaryCall {
      const methodName = method.name;
      if (exclusions.has(methodName)) return next(method, input, options);

      const { attempt = 0 } = invocationMetaOf(options) ?? {};
      const traceName =
        attempt === 0 ? methodName : `${methodName}(${attempt})`;
      trace(traceName, input);

      const unaryCall = next(method, input, options);
      unaryCall.then(
        (invocation) => {
          const response = invocation.response as SfuResponseWithError;
          if (response.error) traceError(traceName, input, response.error);
          if (responseInclusions.has(methodName)) {
            trace(`${traceName}Response`, response);
          }
        },
        (error: unknown) => traceError(methodName, input, error),
      );
      return unaryCall;
    },
  };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/createClient.ts (createSignalClient)
export const createSignalClient = (
  options?: TwirpOptions,
): SignalServerClient => {
  const transport = new TwirpFetchTransport({ ...defaultOptions, ...options });
  return new SignalServerClient(transport);
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/retryable.ts (SfuResponseWithError)
/** Every SFU response that `retryable` retries carries an optional `error`. */
export interface SfuResponseWithError {
  error?: SfuError | undefined;
}

// Ported from stream-video-js@87866c1d9 packages/client/src/rpc/retryable.ts (retryable)
/**
 * Calls `rpc` until it succeeds with no retryable SFU error, or `maxRetries` attempts failed,
 * waiting `retryInterval(attempt)` between them. A cancelled request or an aborted `signal` ends
 * it at once.
 */
export const retryable = async <
  I extends object,
  O extends SfuResponseWithError,
>(
  rpc: (invocationMeta: RpcInvocationMeta) => UnaryCall<I, O>,
  signal?: AbortSignal,
  maxRetries = Number.POSITIVE_INFINITY,
): Promise<FinishedUnaryCall<I, O>> => {
  let attempt = 0;
  let result: FinishedUnaryCall<I, O> | undefined = undefined;
  do {
    if (attempt > 0) await sleep(retryInterval(attempt));

    try {
      result = await rpc({ attempt });
    } catch (err) {
      const isRequestCancelled =
        err instanceof RpcError &&
        err.message !== TIMEOUT_SYMBOL &&
        err.code === TwirpErrorCode[TwirpErrorCode.cancelled];
      const isAborted = signal?.aborted ?? false;
      if (isRequestCancelled || isAborted) throw err;
      if (attempt + 1 >= maxRetries) throw err;
      callLogger('sfu-client', ['rpc']).debug(`rpc failed (${attempt})`, err);
      attempt++;
    }
  } while (!result || result.response.error?.shouldRetry);

  return result;
};
