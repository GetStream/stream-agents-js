import { throwIfAborted } from '../internal/abort.js';
import type { Schemas, StreamAgents } from '../client/client.js';
import { ConfigurationError } from '../errors/index.js';
import {
  followRewinds,
  heldIds,
  pruneRewound,
} from '../chat/branches/rewinds.js';
import { interruptsOnStop } from './stop-hooks.js';
import type { SessionChat, SessionVideo } from './types.js';

/** What a session's channel and call read of the session they belong to. */
export interface SessionPeersHost {
  readonly client: StreamAgents;
  /** The session's id, which names its call. */
  id(): string;
  /** The conversation replies are written into, as `type:id`. Empty for an incognito session. */
  conversationId(): string;
  /** Whether the session was closed: its channel then follows no rewinds and stops nothing. */
  closed(): boolean;
  /** Whether the session's socket has ended, which leaves its stop button nothing to interrupt. */
  ended(): boolean;
  /** Whether the agent is on the session's call. */
  onCall(): boolean;
  /** Interrupts the reply being written, as the channel's stop button asks. */
  interrupt(): Promise<void>;
}

/**
 * The Stream Chat channel and the video call of one session, each opened on first use, and
 * what the channel is kept in step with while the session holds it: the rewinds a regenerate,
 * an edit or an activation makes, and Stream Chat's stop button.
 */
export class SessionPeers {
  private readonly host: SessionPeersHost;
  /**
   * The Stream Chat channel and the video call, each opened on first use, and the peers'
   * generation each was opened in: once the client lets its Stream clients go, they open again.
   */
  private chatPeer: Promise<SessionChat> | undefined;
  private chatPeerAt = 0;
  private videoPeerAt = 0;
  /** The channel once it has opened, which a regenerate, an edit or an activation prunes. */
  private chatOpened: SessionChat | undefined;
  /** Channels shown from elsewhere, such as one an `AgentChat` was handed, pruned as the session's own is. */
  private readonly alsoPruned = new Set<unknown>();
  /** Stops following the channel's rewinds. */
  private unfollowRewinds: (() => void) | undefined;
  /** Gives the channel back the `stopAIResponse` Stream Chat gave it. */
  private detachStop: (() => void) | undefined;
  private videoPeer: Promise<SessionVideo> | undefined;

  constructor(host: SessionPeersHost) {
    this.host = host;
  }

  /** The session's channel, opened on first use, and again once the client's peers changed. */
  chat(): Promise<SessionChat> {
    const { generation } = this.host.client.peers;
    if (!this.chatPeer || this.chatPeerAt !== generation) {
      const opening = this.openChat();
      this.chatPeer = opening;
      this.chatPeerAt = generation;
      // A failure is not kept: the next call tries again, since what failed may have been the
      // network, or a `setUser` that had not happened yet.
      opening.catch(() => {
        if (this.chatPeer === opening) {
          this.chatPeer = undefined;
        }
      });
    }
    return this.chatPeer;
  }

  /** The session's call, opened on first use, and again once the client's peers changed. */
  video(): Promise<SessionVideo> {
    const { generation } = this.host.client.peers;
    if (!this.videoPeer || this.videoPeerAt !== generation) {
      const opening = this.openVideo();
      this.videoPeer = opening;
      this.videoPeerAt = generation;
      // Not kept when it fails, for the same reason as chat's, and so a failed join can be tried again.
      opening.catch(() => {
        if (this.videoPeer === opening) {
          this.videoPeer = undefined;
        }
      });
    }
    return this.videoPeer;
  }

  /** Stops following the channel's rewinds, and gives it back its stop button. */
  letGo(): void {
    this.unfollowRewinds?.();
    this.unfollowRewinds = undefined;
    this.releaseStop();
  }

  /** Gives the channel back the `stopAIResponse` Stream Chat gave it. */
  releaseStop(): void {
    this.detachStop?.();
    this.detachStop = undefined;
  }

  /**
   * What a regenerate, an edit or an activation does to the open channel: notes what it holds
   * before the request goes, and drops what the answer's `rewound_to` hid of that once it
   * comes back. A channel not opened yet holds nothing, and is not opened for this.
   */
  branching(): (rewoundTo: Schemas['RewoundTo'] | undefined) => void {
    const channels = new Set(this.alsoPruned);
    if (this.chatOpened) {
      channels.add(this.chatOpened.channel);
    }
    const held = [...channels].map(
      (channel) => [channel, heldIds(channel)] as const,
    );
    return (rewoundTo) => {
      if (rewoundTo) {
        for (const [channel, before] of held) {
          pruneRewound(channel, rewoundTo, before);
        }
      }
    };
  }

  /**
   * Has a regenerate, an edit or an activation of this session drop what it hid from
   * `channel` too, until the returned function is called: a channel the conversation is shown
   * from that this session did not open, which the same object as its own costs nothing.
   */
  prunes(channel: unknown): () => void {
    this.alsoPruned.add(channel);
    return () => {
      this.alsoPruned.delete(channel);
    };
  }

  private async openChat(): Promise<SessionChat> {
    const channel = this.host.conversationId();
    if (!channel) {
      throw new ConfigurationError(
        'this session keeps no transcript, so there is no channel to read: an incognito ' +
          'session never has one',
      );
    }
    // The wire writes the channel as type:id, which is what the backend calls a
    // conversation. Splitting it here keeps that spelling out of the caller's way.
    const [type, ...rest] = channel.split(':');

    const connected = await this.host.client.peers.chat();
    throwIfAborted(this.host.client.userSignal);
    const opened: SessionChat = {
      client: connected,
      channel: connected.channel(type ?? 'agent', rest.join(':')),
    };
    // A rewind another device made, or this one, hides messages this client already holds.
    // Not followed for a session closed while the channel opened: nothing would stop it.
    // Nor is its stop button attached, which would interrupt a session that has ended.
    if (!this.host.closed()) {
      this.unfollowRewinds?.();
      this.unfollowRewinds = followRewinds(connected, opened.channel, channel);
      this.detachStop?.();
      // Nor for a session whose socket has already ended, which has nothing left to interrupt.
      this.detachStop = this.host.ended()
        ? undefined
        : interruptsOnStop(opened.channel, () => this.host.interrupt());
    }
    this.chatOpened = opened;
    return opened;
  }

  private async openVideo(): Promise<SessionVideo> {
    if (!this.host.onCall()) {
      throw new ConfigurationError(
        'this conversation is held in writing, so there is no call to join',
      );
    }

    const connected = await this.host.client.peers.video();
    throwIfAborted(this.host.client.userSignal);
    return { client: connected, call: connected.call('agent', this.host.id()) };
  }
}
