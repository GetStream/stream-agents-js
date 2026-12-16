import type { StreamAgents, StreamAgentsOptions } from '../../client/client.js';
import type { InboundCall, InboundMessage } from '../inbound.js';

export interface DispatchOptions {
  /** The router to wait on. */
  client?: StreamAgents | StreamAgentsOptions;
  /**
   * How many calls and messages to hold at once.
   *
   * The router passes over a worker that is full rather than queueing behind it, so this is
   * a promise about what this process can actually answer.
   */
  capacity?: number;
  /** How often to report load. */
  reportEveryMs?: number;
  /**
   * How many times in a row the router is dialled again after the connection dropped, waiting
   * longer before each, before `run` gives up with the error that dropped it. A connection the
   * router says it is ready on starts the count again. Defaults to 10; 0 ends `run` with the
   * error the first time.
   */
  maxReconnects?: number;
  /**
   * How often the client's log sums up the hosted tool calls handled so far, when any arrived
   * since it last did. Defaults to a minute.
   */
  logEveryMs?: number;
}

/** What to do with an arriving call. */
export type CallHandler = (call: InboundCall) => void | Promise<void>;

/**
 * What to do with a message written to an agent that is not running, or to a running session
 * whose agent leaves text to dispatch.
 */
export type MessageHandler = (message: InboundMessage) => void | Promise<void>;

export interface HostOptions {
  /**
   * How long the router waits for one tool call to be answered before telling the model it
   * failed. Not how long the worker runs. Left out, the router's default of 30 seconds.
   */
  toolTimeoutMs?: number;
}
