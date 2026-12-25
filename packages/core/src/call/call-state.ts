import { StateStore } from '@stream-io/state-store';

import { Timestamp } from '../generated/sfu/google/protobuf/timestamp.js';
import type {
  CallGrants,
  CallState as SfuCallState,
  Participant,
  TrackType,
} from '../generated/sfu/video/sfu/models/models.js';
import type { ReconnectDetails } from '../generated/sfu/video/sfu/event/events.js';
import type { AudioSettings } from './coordinator.js';
import { callLogger } from './internal/logger.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/store/CallingState.ts (CallingState)
/** The state of the current call. */
export enum CallingState {
  UNKNOWN = 'unknown',
  IDLE = 'idle',
  JOINING = 'joining',
  JOINED = 'joined',
  LEFT = 'left',
  RECONNECTING = 'reconnecting',
  MIGRATING = 'migrating',
  RECONNECTING_FAILED = 'reconnecting-failed',
  OFFLINE = 'offline',
}

// Ported from stream-video-js@87866c1d9 packages/client/src/types.ts (StreamVideoParticipant)
/**
 * A participant as the SFU describes it, plus the local state the client keeps for it. The
 * audio-only subset of stream-video-js's `StreamVideoParticipant`: no video, screen share,
 * pins or viewport state.
 */
export type CallParticipant = Participant & {
  isLocalParticipant?: boolean | undefined;
  audioStream?: MediaStream | undefined;
  /** Remote tracks whose media stopped flowing (`mute` on the receiver track). */
  interruptedTracks?: TrackType[] | undefined;
  /** Tracks the SFU paused for this subscriber. */
  pausedTracks?: TrackType[] | undefined;
};

export type CallParticipantPatch = {
  [K in keyof CallParticipant]?: CallParticipant[K] | undefined;
};

export type CallParticipantPatches = Record<string, CallParticipantPatch>;

// Ported from stream-video-js@87866c1d9 packages/client/src/types.ts (OrphanedTrack)
/** A remote track that arrived before its participant was known. */
export type OrphanedTrack = {
  id: string;
  trackLookupPrefix: string;
  trackType: TrackType;
  track: MediaStream;
};

/** The internal state of the call client; `VoiceCall.state` is projected from it. */
export type InternalCallState = {
  callingState: CallingState;
  participants: CallParticipant[];
  participantCount: number;
  anonymousParticipantCount: number;
  startedAt: Date | undefined;
  ownCapabilities: string[];
  callGrants: CallGrants | undefined;
  /** The call's settings, as the coordinator's join answered: the audio part, and `extra_opts`. */
  settings: { audio?: AudioSettings; extra_opts?: unknown } | undefined;
  backstage: boolean;
};

type Patch<T> = T | ((current: T) => T);

// Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (CallState)
/**
 * The call's state: calling state, participants and what the coordinator said about the call.
 * The audio-only subset of stream-video-js's `CallState`, on a `StateStore` instead of RxJS
 * subjects.
 */
export class CallState {
  readonly store = new StateStore<InternalCallState>({
    callingState: CallingState.UNKNOWN,
    participants: [],
    participantCount: 0,
    anonymousParticipantCount: 0,
    startedAt: undefined,
    ownCapabilities: [],
    callGrants: undefined,
    settings: undefined,
    backstage: false,
  });

  private readonly logger = callLogger('CallState');
  private orphanedTracks: OrphanedTrack[] = [];

  get callingState(): CallingState {
    return this.store.getLatestValue().callingState;
  }

  setCallingState = (callingState: Patch<CallingState>) => {
    const next =
      typeof callingState === 'function'
        ? callingState(this.callingState)
        : callingState;
    this.store.partialNext({ callingState: next });
  };

  get participants(): CallParticipant[] {
    return this.store.getLatestValue().participants;
  }

  get localParticipant(): CallParticipant | undefined {
    return this.participants.find((p) => p.isLocalParticipant);
  }

  get remoteParticipants(): CallParticipant[] {
    return this.participants.filter((p) => !p.isLocalParticipant);
  }

  get dominantSpeaker(): CallParticipant | undefined {
    return this.participants.find((p) => p.isDominantSpeaker);
  }

  get settings(): InternalCallState['settings'] {
    return this.store.getLatestValue().settings;
  }

  // Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (ownCapabilities$)
  /** The coordinator's capabilities, with the SFU's call grants taking precedence. */
  get ownCapabilities(): string[] {
    return applyCallGrants(this.store.getLatestValue());
  }

  setParticipants = (participants: Patch<CallParticipant[]>) => {
    const next =
      typeof participants === 'function'
        ? participants(this.participants)
        : participants;
    this.store.partialNext({ participants: next });
    return next;
  };

  setParticipantCount = (participantCount: number) => {
    this.store.partialNext({ participantCount });
  };

  setAnonymousParticipantCount = (anonymousParticipantCount: number) => {
    this.store.partialNext({ anonymousParticipantCount });
  };

  setStartedAt = (startedAt: Date | undefined) => {
    this.store.partialNext({ startedAt });
  };

  setBackstage = (backstage: boolean) => {
    this.store.partialNext({ backstage });
  };

  setOwnCapabilities = (ownCapabilities: string[]) => {
    this.store.partialNext({ ownCapabilities });
  };

  setCallGrants = (callGrants: CallGrants) => {
    this.store.partialNext({ callGrants });
  };

  setSettings = (settings: InternalCallState['settings']) => {
    this.store.partialNext({ settings });
  };

  getParticipantLookupBySessionId = (): Record<
    string,
    CallParticipant | undefined
  > => {
    const lookup: Record<string, CallParticipant | undefined> = {};
    for (const p of this.participants) lookup[p.sessionId] = p;
    return lookup;
  };

  findParticipantBySessionId = (
    sessionId: string,
  ): CallParticipant | undefined =>
    this.participants.find((p) => p.sessionId === sessionId);

  // Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (updateParticipant)
  updateParticipant = (
    sessionId: string,
    patch:
      CallParticipantPatch | ((p: CallParticipant) => CallParticipantPatch),
  ) => {
    const participant = this.findParticipantBySessionId(sessionId);
    if (!participant) {
      this.logger.debug(`Participant with sessionId ${sessionId} not found`);
      return;
    }

    const thePatch = typeof patch === 'function' ? patch(participant) : patch;
    const updatedParticipant = {
      ...participant,
      ...thePatch,
    } as CallParticipant;
    return this.setParticipants((participants) =>
      participants.map((p) =>
        p.sessionId === sessionId ? updatedParticipant : p,
      ),
    );
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (updateOrAddParticipant)
  updateOrAddParticipant = (
    sessionId: string,
    participant: CallParticipant,
    patch?:
      CallParticipantPatch | ((p: CallParticipant) => CallParticipantPatch),
  ) => {
    return this.setParticipants((participants) => {
      let add = true;
      const nextParticipants = participants.map((p) => {
        if (p.sessionId === sessionId) {
          add = false;
          const updated: CallParticipant = { ...p, ...participant };
          const thePatch = typeof patch === 'function' ? patch(updated) : patch;
          return Object.assign(updated, thePatch);
        }
        return p;
      });
      if (add) nextParticipants.push(participant);
      return nextParticipants;
    });
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (updateParticipants)
  updateParticipants = (patch: CallParticipantPatches) => {
    if (Object.keys(patch).length === 0) return this.participants;
    return this.setParticipants((participants) =>
      participants.map((p) => {
        const thePatch = patch[p.sessionId];
        if (thePatch) {
          return { ...p, ...thePatch } as CallParticipant;
        }
        return p;
      }),
    );
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (registerOrphanedTrack)
  registerOrphanedTrack = (orphanedTrack: OrphanedTrack) => {
    this.orphanedTracks.push(orphanedTrack);
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (removeOrphanedTrack)
  removeOrphanedTrack = (id: string) => {
    this.orphanedTracks = this.orphanedTracks.filter((o) => o.id !== id);
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (removeAllOrphanedTracks)
  removeAllOrphanedTracks = () => {
    this.orphanedTracks = [];
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (takeOrphanedTracks)
  takeOrphanedTracks = (trackLookupPrefix: string): OrphanedTrack[] => {
    const orphans = this.orphanedTracks.filter(
      (orphan) => orphan.trackLookupPrefix === trackLookupPrefix,
    );
    if (orphans.length > 0) {
      this.orphanedTracks = this.orphanedTracks.filter(
        (orphan) => orphan.trackLookupPrefix !== trackLookupPrefix,
      );
    }
    return orphans;
  };

  // Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (updateFromSfuCallState)
  updateFromSfuCallState = (
    callState: SfuCallState,
    currentSessionId: string,
    reconnectDetails?: ReconnectDetails,
  ) => {
    const { participants, participantCount, startedAt } = callState;
    const localPublishedTracks =
      reconnectDetails?.announcedTracks.map((t) => t.trackType) ?? [];
    this.setParticipants(() => {
      const participantLookup = this.getParticipantLookupBySessionId();
      return participants.map<CallParticipant>((p) => {
        // preserve the local state of the participant, as it doesn't exist on the server
        const existingParticipant = participantLookup[p.sessionId];
        const isLocalParticipant = p.sessionId === currentSessionId;
        return Object.assign({}, existingParticipant, p, {
          isLocalParticipant,
          publishedTracks: isLocalParticipant
            ? localPublishedTracks
            : p.publishedTracks,
        } satisfies Partial<CallParticipant>);
      });
    });

    this.setParticipantCount(participantCount?.total || 0);
    this.setAnonymousParticipantCount(participantCount?.anonymous || 0);
    this.setStartedAt(startedAt ? Timestamp.toDate(startedAt) : new Date());
  };
}

// Ported from stream-video-js@87866c1d9 packages/client/src/store/CallState.ts (ownCapabilities$)
export const applyCallGrants = ({
  ownCapabilities: capabilities,
  callGrants: grants,
}: Pick<InternalCallState, 'ownCapabilities' | 'callGrants'>): string[] => {
  if (!grants) return capabilities;

  const { canPublishAudio, canPublishVideo, canScreenshare } = grants;
  const update = {
    'send-audio': canPublishAudio,
    'send-video': canPublishVideo,
    screenshare: canScreenshare,
  } as const;

  const nextCapabilities = [...capabilities];
  for (const _capability in update) {
    const capability = _capability as keyof typeof update;
    const allowed = update[capability];
    // grants take precedence over capabilities, reconstruct the capabilities
    if (allowed && !nextCapabilities.includes(capability)) {
      nextCapabilities.push(capability);
    } else if (!allowed && nextCapabilities.includes(capability)) {
      const index = nextCapabilities.indexOf(capability);
      nextCapabilities.splice(index, 1);
    }
  }
  return nextCapabilities;
};
