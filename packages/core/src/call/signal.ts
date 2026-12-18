import { SfuEvent } from '../generated/sfu/video/sfu/event/events.js';
import type { DispatchableMessage, SfuEventKinds } from './dispatcher.js';
import { callLogger } from './internal/logger.js';
import type { Tracer } from './stats/tracer.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/signal.ts (createWebSocketSignalChannel)
/** Opens the SFU's signal socket, decoding each binary `SfuEvent` for `onMessage`. */
export const createWebSocketSignalChannel = (opts: {
  endpoint: string;
  onMessage: <K extends SfuEventKinds>(message: DispatchableMessage<K>) => void;
  tag: string;
  tracer: Tracer | undefined;
}): WebSocket => {
  const { endpoint, onMessage, tag, tracer } = opts;
  const logger = callLogger('SfuClientWS', [tag]);
  logger.debug('Creating signaling WS channel:', endpoint);
  const ws = new WebSocket(endpoint);
  ws.binaryType = 'arraybuffer';

  ws.addEventListener('error', (e) => {
    logger.error('Signaling WS channel error', e);
    tracer?.trace('signal.ws.error', e);
  });

  ws.addEventListener('close', (e) => {
    logger.info('Signaling WS channel is closed', e);
    tracer?.trace('signal.ws.close', e);
  });

  ws.addEventListener('open', (e) => {
    logger.info('Signaling WS channel is open', e);
    tracer?.trace('signal.ws.open', e);
  });

  ws.addEventListener('message', (e: MessageEvent) => {
    try {
      const data: unknown = e.data;
      const message =
        data instanceof ArrayBuffer
          ? SfuEvent.fromBinary(new Uint8Array(data))
          : SfuEvent.fromJsonString(String(data));

      onMessage(message as DispatchableMessage<SfuEventKinds>);
    } catch (err) {
      const message =
        'Failed to decode a message. Check whether the Proto models match.';
      logger.error(message, { event: e, error: err });
      tracer?.trace('signal.ws.message.error', message);
    }
  });
  return ws;
};
