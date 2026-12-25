import {
  CallEndedReason,
  ErrorCode,
  type Participant,
  TrackType,
  TrackUnpublishReason,
  WebsocketReconnectStrategy,
} from '../generated/sfu/video/sfu/models/models.js';
import {
  CallingState,
  type CallParticipant,
  type CallParticipantPatch,
  type CallParticipantPatches,
  type CallState,
} from './call-state.js';
import type { Dispatcher } from './dispatcher.js';
import { callLogger, type ScopedLogger } from './internal/logger.js';
import { pushToIfMissing, removeFromIfPresent } from './internal/utils.js';

/** What the SFU event handlers need from the call. */
export type EventsCall = {
  readonly state: CallState;
  readonly logger: ScopedLogger;
  hasPermission(capability: string): boolean;
  leave(options: { message: string }): Promise<void>;
  disableMicrophone(): Promise<void>;
};

const JOIN_BACKSTAGE = 'join-backstage';

// Ported from stream-video-js@87866c1d9 packages/client/src/events/callEventHandlers.ts (registerEventHandlers)
/**
 * Registers the SFU event handlers that keep the call state current. Deviation (audio-only):
 * no coordinator events (`call.ended`, `all`), pins or ringing; no `watchLiveEnded`
 * (livestream-only, left out by the user's decision).
 */
export const registerEventHandlers = (
  call: EventsCall,
  dispatcher: Dispatcher,
) => {
  const { state } = call;
  const on = dispatcher.on;
  const eventHandlers = [
    watchSfuCallEnded(call, dispatcher),
    watchSfuErrorReports(dispatcher),
    watchConnectionQualityChanged(dispatcher, state),
    watchParticipantCountChanged(dispatcher, state),

    on('participantJoined', '*', watchParticipantJoined(state)),
    on('participantLeft', '*', watchParticipantLeft(state)),
    on('participantUpdated', '*', watchParticipantUpdated(state)),

    on('trackPublished', '*', watchTrackPublished(state)),
    on('trackUnpublished', '*', watchTrackUnpublished(state)),

    watchAudioLevelChanged(dispatcher, state),
    watchDominantSpeakerChanged(dispatcher, state),

    on('callGrantsUpdated', '*', (event) => {
      const { currentGrants } = event;
      if (!currentGrants) return;
      state.setCallGrants(currentGrants);
    }),
    on('inboundStateNotification', '*', (event) => {
      const { inboundVideoStates } = event;
      const current = state.getParticipantLookupBySessionId();
      const patches: CallParticipantPatches = {};
      for (const { sessionId, trackType, paused } of inboundVideoStates) {
        const pausedTracks = [...(current[sessionId]?.pausedTracks ?? [])];
        if (paused) {
          pushToIfMissing(pausedTracks, trackType);
        } else {
          removeFromIfPresent(pausedTracks, trackType);
        }
        patches[sessionId] = { pausedTracks };
      }
      state.updateParticipants(patches);
    }),

    handleRemoteSoftMute(call, dispatcher),
  ];

  return () => {
    eventHandlers.forEach((unsubscribe) => unsubscribe());
  };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/call.ts (watchSfuCallEnded)
const watchSfuCallEnded = (call: EventsCall, dispatcher: Dispatcher) => {
  return dispatcher.on('callEnded', '*', (e) => {
    void (async () => {
      if (call.state.callingState === CallingState.LEFT) return;
      try {
        if (e.reason === CallEndedReason.LIVE_ENDED) {
          call.state.setBackstage(true);

          // don't leave the call if the user has permission to join backstage
          if (call.hasPermission(JOIN_BACKSTAGE)) return;
        }
        const reason = CallEndedReason[e.reason];
        await call.leave({ message: `callEnded received: ${reason}` });
      } catch (err) {
        call.logger.error(
          'Failed to leave call after being ended by the SFU',
          err,
        );
      }
    })();
  });
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/internal.ts (watchSfuErrorReports)
const watchSfuErrorReports = (dispatcher: Dispatcher) => {
  return dispatcher.on('error', '*', (e) => {
    if (!e.error) return;
    const logger = callLogger('SfuClient');
    const { error, reconnectStrategy } = e;
    logger.error('SFU reported error', {
      code: ErrorCode[error.code],
      reconnectStrategy: WebsocketReconnectStrategy[reconnectStrategy],
      message: error.message,
      shouldRetry: error.shouldRetry,
    });
  });
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/internal.ts (watchConnectionQualityChanged)
const watchConnectionQualityChanged = (
  dispatcher: Dispatcher,
  state: CallState,
) => {
  return dispatcher.on('connectionQualityChanged', '*', (e) => {
    const { connectionQualityUpdates } = e;
    state.updateParticipants(
      connectionQualityUpdates.reduce<CallParticipantPatches>(
        (patches, update) => {
          const { sessionId, connectionQuality } = update;
          patches[sessionId] = { connectionQuality };
          return patches;
        },
        {},
      ),
    );
  });
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/internal.ts (watchParticipantCountChanged)
const watchParticipantCountChanged = (
  dispatcher: Dispatcher,
  state: CallState,
) => {
  return dispatcher.on('healthCheckResponse', '*', (e) => {
    const { participantCount } = e;
    if (participantCount) {
      state.setParticipantCount(participantCount.total);
      state.setAnonymousParticipantCount(participantCount.anonymous);
    }
  });
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/participant.ts (watchParticipantJoined)
const watchParticipantJoined = (state: CallState) => {
  return function onParticipantJoined(e: {
    participant?: Participant | undefined;
  }) {
    const { participant } = e;
    if (!participant) return;
    const orphanedTracks = reconcileOrphanedTracks(state, participant);
    state.updateOrAddParticipant(
      participant.sessionId,
      Object.assign<CallParticipant, CallParticipantPatch | undefined>(
        participant,
        orphanedTracks,
      ),
    );
  };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/participant.ts (watchParticipantLeft)
const watchParticipantLeft = (state: CallState) => {
  return function onParticipantLeft(e: {
    participant?: Participant | undefined;
  }) {
    const { participant } = e;
    if (!participant) return;

    state.setParticipants((participants) =>
      participants.filter((p) => p.sessionId !== participant.sessionId),
    );
  };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/participant.ts (watchParticipantUpdated)
const watchParticipantUpdated = (state: CallState) => {
  return function onParticipantUpdated(e: {
    participant?: Participant | undefined;
  }) {
    const { participant } = e;
    if (!participant) return;
    state.updateParticipant(participant.sessionId, participant);
  };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/participant.ts (watchTrackPublished)
const watchTrackPublished = (state: CallState) => {
  return function onTrackPublished(e: {
    type: TrackType;
    sessionId: string;
    participant?: Participant | undefined;
  }) {
    const { type, sessionId } = e;
    if (e.participant) {
      const orphanedTracks = reconcileOrphanedTracks(state, e.participant);
      const participant = Object.assign(e.participant, orphanedTracks);
      state.updateOrAddParticipant(sessionId, participant);
    } else {
      state.updateParticipant(sessionId, (p) => ({
        publishedTracks: pushToIfMissing([...p.publishedTracks], type),
      }));
    }
  };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/participant.ts (watchTrackUnpublished)
const watchTrackUnpublished = (state: CallState) => {
  return function onTrackUnpublished(e: {
    type: TrackType;
    sessionId: string;
    participant?: Participant | undefined;
  }) {
    const { type, sessionId } = e;
    if (e.participant) {
      const orphanedTracks = reconcileOrphanedTracks(state, e.participant);
      const participant = Object.assign(e.participant, orphanedTracks);
      state.updateOrAddParticipant(sessionId, participant, (p) => ({
        pausedTracks: p.pausedTracks?.filter((t) => t !== type),
      }));
    } else {
      state.updateParticipant(sessionId, (p) => ({
        publishedTracks: p.publishedTracks.filter((t) => t !== type),
        pausedTracks: p.pausedTracks?.filter((t) => t !== type),
      }));
    }
  };
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/participant.ts (reconcileOrphanedTracks)
/** Audio-only: an orphaned audio track becomes the participant's `audioStream`. */
const reconcileOrphanedTracks = (
  state: CallState,
  participant: Participant,
): CallParticipantPatch | undefined => {
  const orphanTracks = state.takeOrphanedTracks(participant.trackLookupPrefix);
  if (!orphanTracks.length) return;
  const reconciledTracks: CallParticipantPatch = {};
  for (const orphan of orphanTracks) {
    if (orphan.trackType !== TrackType.AUDIO) continue;
    reconciledTracks.audioStream = orphan.track;
  }
  return reconciledTracks;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/speaker.ts (watchDominantSpeakerChanged)
const watchDominantSpeakerChanged = (
  dispatcher: Dispatcher,
  state: CallState,
) => {
  return dispatcher.on('dominantSpeakerChanged', '*', (e) => {
    const { sessionId } = e;
    if (sessionId === state.dominantSpeaker?.sessionId) return;
    state.setParticipants((participants) =>
      participants.map((participant) => {
        if (participant.sessionId === sessionId) {
          return { ...participant, isDominantSpeaker: true };
        }
        if (participant.isDominantSpeaker) {
          return { ...participant, isDominantSpeaker: false };
        }
        return participant; // no change
      }),
    );
  });
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/speaker.ts (watchAudioLevelChanged)
const watchAudioLevelChanged = (dispatcher: Dispatcher, state: CallState) => {
  return dispatcher.on('audioLevelChanged', '*', (e) => {
    const { audioLevels } = e;
    state.updateParticipants(
      audioLevels.reduce<CallParticipantPatches>((patches, current) => {
        patches[current.sessionId] = {
          audioLevel: current.level,
          isSpeaking: current.isSpeaking,
        };
        return patches;
      }, {}),
    );
  });
};

// Ported from stream-video-js@87866c1d9 packages/client/src/events/mutes.ts (handleRemoteSoftMute)
const handleRemoteSoftMute = (call: EventsCall, dispatcher: Dispatcher) => {
  return dispatcher.on('trackUnpublished', '*', (event) => {
    void (async () => {
      const { cause, type, sessionId } = event;
      const { localParticipant } = call.state;
      if (
        cause === TrackUnpublishReason.MODERATION &&
        sessionId === localParticipant?.sessionId
      ) {
        const logger = call.logger;
        logger.info(
          `Local participant's ${TrackType[type]} track is muted remotely`,
        );
        try {
          if (type === TrackType.AUDIO) {
            await call.disableMicrophone();
          } else {
            logger.warn('Unsupported track type to soft mute', TrackType[type]);
          }
        } catch (error) {
          logger.error('Failed to stop publishing', error);
        }
      }
    })();
  });
};
