import { CallingState, type CallState } from './call-state.js';
import {
  type PromiseWithResolvers,
  promiseWithResolvers,
} from './internal/promise.js';
import type { ScopedLogger } from './internal/logger.js';

export type CallOfflineStateOptions = {
  state: CallState;
  logger: ScopedLogger;
  isLeaving: () => boolean;
  hasPendingReconnect: () => boolean;
  discardSfuConnection: () => void;
  reconnect: (offlineMs: number) => void;
  setStatsPaused: (paused: boolean) => void;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/helpers/networkReachability.ts (CallOfflineState)
/**
 * The call's offline state: goes OFFLINE when the platform reports the network down, and
 * reconnects once it is back.
 *
 * Deviation (approved): the platform's `onNetworkChange` is the only signal. There's no
 * `NetworkReachabilityChecker` verifying an offline event, and no `scheduleOfflineRechecks`
 * resuming a call whose connections stayed intact: coming back online always reconnects
 * (REJOIN, see `VoiceCallClient.reconnectAfterOffline`). `isOnline` replaces
 * `isBrowserOffline()`: the last state the platform reported.
 */
export class CallOfflineState {
  private readonly state: CallState;
  private readonly logger: ScopedLogger;
  private readonly isLeaving: () => boolean;
  private readonly hasPendingReconnect: () => boolean;
  private readonly discardSfuConnection: () => void;
  private readonly reconnect: (offlineMs: number) => void;
  private readonly setStatsPaused: (paused: boolean) => void;

  private networkAvailableTask: PromiseWithResolvers<boolean> | undefined;
  private offlineSince = 0;

  /** The last network state the platform reported; online until it says otherwise. */
  isOnline = true;

  constructor(options: CallOfflineStateOptions) {
    this.state = options.state;
    this.logger = options.logger;
    this.isLeaving = options.isLeaving;
    this.hasPendingReconnect = options.hasPendingReconnect;
    this.discardSfuConnection = options.discardSfuConnection;
    this.reconnect = options.reconnect;
    this.setStatsPaused = options.setStatsPaused;
  }

  /** Settles once the network is back (or the call is left); `undefined` while online. */
  get networkAvailable(): Promise<boolean> | undefined {
    return this.networkAvailableTask?.promise;
  }

  handleNetworkChanged = (online: boolean) => {
    this.isOnline = online;
    if (online) {
      this.goOnline();
    } else {
      this.goOffline();
    }
  };

  goOffline = () => {
    // `leave()` releases the OFFLINE state early and then tears the call down
    if (this.networkAvailableTask || this.isLeaving()) return;
    this.offlineSince = Date.now();
    const networkAvailableTask = promiseWithResolvers<boolean>();
    void networkAvailableTask.promise.then((shouldReconnect) => {
      if (shouldReconnect) this.reconnect(Date.now() - this.offlineSince);
    });
    this.networkAvailableTask = networkAvailableTask;
    this.setStatsPaused(true);
    this.state.setCallingState(CallingState.OFFLINE);
  };

  dispose = () => {
    this.end(false);
  };

  private goOnline = () => {
    if (!this.networkAvailableTask) return;
    this.logger.debug('[Reconnect] Going online');
    // only discard the socket when no reconnect is in flight: a running reconnect owns the
    // SFU client's lifecycle
    if (!this.hasPendingReconnect()) this.discardSfuConnection();
    this.end(true);
    this.setStatsPaused(false);
  };

  private end = (shouldReconnect: boolean) => {
    this.networkAvailableTask?.resolve(shouldReconnect);
    this.networkAvailableTask = undefined;
  };
}
