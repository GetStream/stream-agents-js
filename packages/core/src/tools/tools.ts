import { ConfigurationError, clipped } from '../errors/index.js';
import type { Schemas } from '../client/client.js';
import { anySignal } from '../internal/abort.js';
import { ToolCallContext } from './context.js';
import { errorText, render, type ToolOutputPart } from './output.js';
import {
  approvalOf,
  describeIssues,
  isStandard,
  parametersOf,
} from './schema.js';
import { Slots } from './slots.js';
import type {
  ParameterSchema,
  StandardToolSchema,
  Tool,
  ToolApproval,
  ToolsOptions,
} from './types.js';

/** A {name} in an approval title, filled in from the call's arguments. */
const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/**
 * The functions a session offers, in the order they were registered.
 *
 * The functions stay here while the conversation runs in the backend, because the
 * functions are here: the model asks over the session socket and the answer goes back the
 * same way.
 */
export class Tools {
  private readonly registered = new Map<string, Registered>();
  private readonly slots = new Slots(DEFAULT_CONCURRENCY);
  private onError: ToolsOptions['onError'];

  constructor(options: ToolsOptions = {}) {
    this.onError = options.onError;
  }

  /** Adds a function. Registering one name twice is refused rather than silently winning. */
  register<In>(tool: Tool<In>): this {
    if (!tool.name) {
      throw new ConfigurationError('a tool needs a name');
    }
    if (!tool.description) {
      throw new ConfigurationError(
        `${tool.name} needs a description, since it is all the model has to choose by`,
      );
    }
    if (this.registered.has(tool.name)) {
      throw new ConfigurationError(`${tool.name} is registered twice`);
    }
    if (
      tool.timeoutMs !== undefined &&
      !(Number.isFinite(tool.timeoutMs) && tool.timeoutMs >= 0)
    ) {
      throw new ConfigurationError(
        `${tool.name} has a timeout that is not a duration: ${tool.timeoutMs}`,
      );
    }
    if (
      tool.concurrency !== undefined &&
      !(Number.isInteger(tool.concurrency) && tool.concurrency >= 1)
    ) {
      throw new ConfigurationError(
        `${tool.name} has a concurrency that is not a number of calls: ${tool.concurrency}`,
      );
    }
    const parameters = parametersOf(tool.name, tool.parameters);
    if (tool.approval) {
      const properties = (parameters?.['properties'] ?? {}) as Record<
        string,
        unknown
      >;
      for (const [, argument] of tool.approval.title.matchAll(PLACEHOLDER)) {
        if (!(argument! in properties)) {
          throw new ConfigurationError(
            `${tool.name}'s approval names {${argument}}, which is not one of its parameters`,
          );
        }
      }
    }
    this.registered.set(tool.name, {
      tool: tool as unknown as Tool<never>,
      parameters,
      parse: isStandard(tool.parameters)
        ? tool.parameters['~standard'].validate
        : undefined,
      slots: tool.concurrency ? new Slots(tool.concurrency) : undefined,
      shared: this.slots,
      owner: this,
    });
    return this;
  }

  /**
   * @internal The functions named, each as the `Tools` beside it registered it, in a `Tools` of
   * their own that holds nothing else. Their calls still count against the cap of the one they
   * were registered in.
   */
  static of(functions: Iterable<readonly [string, Tools]>): Tools {
    const own = new Tools();
    for (const [name, from] of functions) {
      const registered = from.registered.get(name);
      if (!registered) {
        throw new ConfigurationError(`nothing is registered as ${name}`);
      }
      own.registered.set(name, registered);
    }
    return own;
  }

  /**
   * Says what the model is told when one of its functions throws: see `ToolsOptions.onError`. For
   * a `Tools` built for you, such as `client.tools`, which the app's tools are registered on.
   */
  setOnError(onError: NonNullable<ToolsOptions['onError']>): this {
    this.onError = onError;
    return this;
  }

  /**
   * Caps how many calls to all its functions run at once, in place of 16. A `Dispatch` hosting
   * an agent shares its `tools` across every session it hosts, so this caps the worker's calls.
   * Calls already waiting take a place as soon as the cap allows.
   */
  setConcurrency(calls: number): this {
    if (!(Number.isInteger(calls) && calls >= 1)) {
      throw new ConfigurationError(
        `a concurrency that is not a number of calls: ${calls}`,
      );
    }
    this.slots.resize(calls);
    return this;
  }

  /** How many functions are registered. */
  get size(): number {
    return this.registered.size;
  }

  /** The functions as the session spec declares them. */
  declared(): Schemas['SessionTool'][] {
    return [...this.registered.values()].map(({ tool, parameters }) => ({
      name: tool.name,
      description: tool.description,
      ...(parameters ? { parameters } : {}),
      ...(tool.executor ? { executor: tool.executor } : {}),
      ...(tool.displayTitle ? { display_title: tool.displayTitle } : {}),
      ...(tool.approval ? { approval: approvalOf(tool.approval) } : {}),
      ...(tool.interruptible ? { interruptible: true } : {}),
      ...(tool.timeoutMs
        ? { timeout_ms: Math.max(1, Math.round(tool.timeoutMs)) }
        : {}),
    }));
  }

  /** Whether a function is registered under this name. */
  has(name: string): boolean {
    return this.registered.has(name);
  }

  /** The question the function named asks before it runs, if it asks one. */
  approval(name: string): ToolApproval | undefined {
    return this.registered.get(name)?.tool.approval;
  }

  /**
   * @internal What the model is told of a call of `name` that failed with `cause`: what the
   * `onError` of the `Tools` it was registered in says, else the error's message, cut to 1,024 characters
   * either way. A hook that throws is answered with no more than that the function failed, since
   * the message it was there to keep back is all there would be to say otherwise.
   */
  failure(name: string, id: string, cause: unknown): string {
    const hook = this.registered.get(name)?.owner.onError;
    if (!hook) {
      return clipped(errorText(cause));
    }
    try {
      return clipped(hook(cause, { name, id }));
    } catch {
      return `${name} failed`;
    }
  }

  /**
   * Runs one function and renders what it returned in words the model can use.
   *
   * Arguments are the JSON object the model wrote. Empty is treated as no arguments, since
   * a model calling a function that takes none often sends nothing at all. A function with
   * a timeout that takes longer is aborted and fails, its wait for a place to run included.
   */
  async call(
    name: string,
    args: string,
    signal: AbortSignal,
    toolCallContext: ToolCallContext = new ToolCallContext(),
  ): Promise<string | ToolOutputPart[]> {
    const registered = this.registered.get(name);
    if (!registered) {
      throw new ConfigurationError(`nothing is registered as ${name}`);
    }
    const { tool, parse, slots, shared } = registered;

    // The function stops only if it reads its context's signal, so a cancelled call stops being
    // waited on either way.
    let stop = (): void => undefined;
    const cancelled = new Promise<never>((_, reject) => {
      stop = () => reject(new Error(`${name} was cancelled`));
    });
    cancelled.catch(() => undefined);
    if (signal.aborted) throw new Error(`${name} was cancelled`);
    signal.addEventListener('abort', stop, { once: true });

    const timeout = tool.timeoutMs;
    const late = new AbortController();
    const timer = timeout
      ? setTimeout(
          () => late.abort(new Error(`${name} took longer than ${timeout} ms`)),
          timeout,
        )
      : undefined;
    const timedOut = new Promise<never>((_, reject) => {
      late.signal.addEventListener(
        'abort',
        () => reject(late.signal.reason as Error),
        { once: true },
      );
    });
    timedOut.catch(() => undefined);
    const stopped = Promise.race([timedOut, cancelled]);
    stopped.catch(() => undefined);
    const held: Slots[] = [];
    let running: Promise<unknown> | undefined;
    try {
      let input: unknown = {};
      if (args.trim()) {
        try {
          input = JSON.parse(args);
        } catch (cause) {
          throw new ConfigurationError(
            `${name} was asked for with arguments it cannot take: ${String(cause)}`,
          );
        }
      }
      if (parse) {
        const parsed = await Promise.race([parse(input), stopped]);
        if (signal.aborted || late.signal.aborted) return await stopped;
        if (parsed.issues) {
          throw new ConfigurationError(
            `${name} was asked for with arguments it cannot take: ${describeIssues(parsed.issues)}`,
          );
        }
        input = parsed.value;
      }
      // The function's own place first, so its calls waiting their turn hold none of the
      // places every other function needs.
      for (const places of [slots, shared]) {
        if (places) {
          await places.take(stopped);
          held.unshift(places);
          // A free slot may have been granted in the same turn as a cancellation.
          if (signal.aborted || late.signal.aborted) return await stopped;
        }
      }
      const call = (
        timeout ? toolCallContext.lastingUntil(late.signal) : toolCallContext
      ).stoppedBy(anySignal([signal, late.signal]));
      running = Promise.resolve(tool.run(input as never, call));
      return render(await Promise.race([running, timedOut, cancelled]));
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      // A call no longer waited on may still be running, and keeps its places until it returns.
      const release = (): void => held.forEach((places) => places.give());
      if (running) {
        running.then(release, release);
      } else {
        release();
      }
    }
  }
}

/** How many calls a `Tools` runs at once unless told otherwise. */
const DEFAULT_CONCURRENCY = 16;

interface Registered {
  tool: Tool<never>;
  /** What the model is told the tool takes. */
  parameters: ParameterSchema | undefined;
  /** What a call's arguments are parsed by first, for a tool described by a schema library. */
  parse: StandardToolSchema['~standard']['validate'] | undefined;
  /** The places its calls run in, for a tool that caps them. */
  slots: Slots | undefined;
  /** The places every call of the `Tools` it was registered in runs in. */
  shared: Slots;
  /** The `Tools` it was registered in, whose `onError` says what the model is told of a failure. */
  owner: Tools;
}
