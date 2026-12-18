import type { SfuEvent } from '../generated/sfu/video/sfu/event/events.js';
import { callLogger } from './internal/logger.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/Dispatcher.ts (SfuEventKinds, AllSfuEvents, DispatchableMessage)
export type SfuEventKinds = NonNullable<SfuEvent['eventPayload']['oneofKind']>;
export type AllSfuEvents = {
  [K in SfuEventKinds]: K extends keyof Extract<
    SfuEvent['eventPayload'],
    { oneofKind: K }
  >
    ? Extract<SfuEvent['eventPayload'], { oneofKind: K }>[K]
    : never;
};

export type DispatchableMessage<K extends SfuEventKinds> = {
  eventPayload: { oneofKind: K } & { [Key in K]: AllSfuEvents[Key] };
};

export type SfuEventListener<E extends SfuEventKinds> = (
  event: AllSfuEvents[E],
) => void;

export type ListenerTag = string | (() => string);
type AnyListener = (event: unknown) => void;

type DynamicHandler = {
  tagSelector: () => string;
  listener: AnyListener;
};

type EventHandlers = {
  byTag: Map<string, AnyListener[]>;
  dynamic: DynamicHandler[];
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/Dispatcher.ts (Dispatcher)
/**
 * Hands the SFU's events to their listeners, scoped by the tag of the SFU client they came from:
 * `*` listens to every client.
 */
export class Dispatcher {
  private readonly logger = callLogger('Dispatcher');
  private subscribers = new Map<SfuEventKinds, EventHandlers>();

  dispatch = <K extends SfuEventKinds>(
    message: DispatchableMessage<K>,
    tag: string = '*',
  ) => {
    const eventKind = message.eventPayload.oneofKind;
    if (!eventKind) return;
    const payload = message.eventPayload[eventKind];
    this.logger.debug(`Dispatching ${eventKind}, tag=${tag}`, payload);
    const handlers = this.subscribers.get(eventKind);
    if (!handlers) return;

    const { byTag, dynamic } = handlers;
    this.emit(payload, byTag.get(tag));
    if (tag !== '*') this.emit(payload, byTag.get('*'));
    this.emitDynamic(payload, tag, dynamic);
  };

  emit = (payload: unknown, listeners: AnyListener[] = []) => {
    for (const listener of listeners) {
      this.emitOne(payload, listener);
    }
  };

  emitDynamic = (payload: unknown, tag: string, dynamic: DynamicHandler[]) => {
    for (const { tagSelector, listener } of dynamic) {
      const dynamicTag = tagSelector();
      if (dynamicTag === tag || (tag !== '*' && dynamicTag === '*')) {
        this.emitOne(payload, listener);
      }
    }
  };

  private emitOne = (payload: unknown, listener: AnyListener) => {
    try {
      listener(payload);
    } catch (e) {
      this.logger.warn('Listener failed with error', e);
    }
  };

  on = <E extends SfuEventKinds>(
    eventName: E,
    tag: ListenerTag,
    fn: SfuEventListener<E>,
  ): (() => void) => {
    const { byTag, dynamic } = this.getHandlers(eventName);
    const listener = fn as AnyListener;
    if (typeof tag === 'string') {
      const listeners = byTag.get(tag) ?? [];
      listeners.push(listener);
      byTag.set(tag, listeners);
    } else {
      dynamic.push({ tagSelector: tag, listener });
    }
    return () => {
      this.off(eventName, tag, fn);
    };
  };

  off = <E extends SfuEventKinds>(
    eventName: E,
    tag: ListenerTag,
    fn: SfuEventListener<E>,
  ) => {
    const bucket = this.subscribers.get(eventName);
    if (!bucket) return;

    const { byTag, dynamic } = bucket;
    if (typeof tag === 'string') {
      const listeners = byTag.get(tag) || [];
      const idx = listeners.indexOf(fn as AnyListener);
      if (idx >= 0) listeners.splice(idx, 1);
    } else {
      const idx = dynamic.findIndex(
        ({ tagSelector, listener }) => tagSelector === tag && listener === fn,
      );
      if (idx >= 0) dynamic.splice(idx, 1);
    }
  };

  private getHandlers = (eventName: SfuEventKinds): EventHandlers => {
    const existing = this.subscribers.get(eventName);
    if (existing) return existing;
    const next: EventHandlers = { byTag: new Map(), dynamic: [] };
    this.subscribers.set(eventName, next);
    return next;
  };
}
