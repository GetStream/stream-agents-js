import type {
  ClientDetails,
  PerformanceStats,
  WebsocketReconnectStrategy,
} from '../../generated/sfu/video/sfu/models/models.js';
import type { Telemetry } from '../../generated/sfu/video/sfu/signal_rpc/signal.js';
import {
  getSdkName,
  getSdkVersion,
  toSfuDeviceState,
} from '../client-details.js';
import type { StatsOptions } from '../coordinator.js';
import { hasPending, withoutConcurrency } from '../internal/concurrency.js';
import { callLogger } from '../internal/logger.js';
import { timeboxed } from '../internal/utils.js';
import type { MediaPlatform } from '../media-platform.js';
import type { Publisher } from '../rtc/publisher.js';
import type { Subscriber } from '../rtc/subscriber.js';
import type { StreamSfuClient } from '../sfu-client.js';
import type { Tracer } from './tracer.js';
import type { PendingDelta, TraceRecord } from './types.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/SfuStatsReporter.ts (SfuStatsReporterOptions)
export type SfuStatsReporterOptions = {
  options: StatsOptions;
  clientDetails: ClientDetails;
  subscriber: Subscriber;
  publisher?: Publisher | undefined;
  tracer: Tracer;
  unifiedSessionId: string;
  /** Reads the device state at each report (stream-video-js's `getDeviceState()`). */
  platform: MediaPlatform;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/SfuStatsReporter.ts (SfuStatsReporter)
/** Sends the peer connections' stats and the RTC traces to the SFU. */
export class SfuStatsReporter {
  private readonly logger = callLogger('SfuStatsReporter');

  readonly options: StatsOptions;

  private sfuClient: StreamSfuClient;
  private retiredSfuClients: StreamSfuClient[] = [];
  private readonly subscriber: Subscriber;
  private readonly publisher: Publisher | undefined;
  private readonly tracer: Tracer;
  private readonly unifiedSessionId: string;
  private readonly platform: MediaPlatform;
  private readonly osName: string | undefined;

  private intervalId: ReturnType<typeof setInterval> | undefined;
  private timeoutId: ReturnType<typeof setTimeout> | undefined;
  private reportCount: number = 0;
  private readonly sdkName: string;
  private readonly sdkVersion: string;
  private readonly webRTCVersion: string;
  private readonly statsConcurrencyTag = Symbol('sfuStatsReporter');
  private isStopped = false;

  constructor(
    sfuClient: StreamSfuClient,
    {
      options,
      clientDetails,
      subscriber,
      publisher,
      tracer,
      unifiedSessionId,
      platform,
    }: SfuStatsReporterOptions,
  ) {
    this.sfuClient = sfuClient;
    this.options = options;
    this.subscriber = subscriber;
    this.publisher = publisher;
    this.tracer = tracer;
    this.unifiedSessionId = unifiedSessionId;
    this.platform = platform;
    this.osName = clientDetails.os?.name;

    const { sdk, browser } = clientDetails;
    this.sdkName = getSdkName(sdk);
    this.sdkVersion = getSdkVersion(sdk);

    // the WebRTC version the platform reports (React Native), else the browser's
    this.webRTCVersion =
      clientDetails.webrtcVersion ||
      `${browser?.name || ''}-${browser?.version || ''}` ||
      'N/A';
  }

  /** Moves reporting to another SFU client; the delta chain and the schedule are kept. */
  setSfuClient = (sfuClient: StreamSfuClient) => {
    if (sfuClient === this.sfuClient) return;
    this.retiredSfuClients.push(this.sfuClient);
    this.sfuClient = sfuClient;
  };

  sendConnectionTime = (connectionTimeSeconds: number) => {
    this.sendTelemetryData({
      data: {
        oneofKind: 'connectionTimeSeconds',
        connectionTimeSeconds,
      },
    });
  };

  sendReconnectionTime = (
    strategy: WebsocketReconnectStrategy,
    timeSeconds: number,
  ) => {
    this.sendTelemetryData({
      data: {
        oneofKind: 'reconnection',
        reconnection: { strategy, timeSeconds },
      },
    });
  };

  private sendTelemetryData = (telemetryData: Telemetry) => {
    // intentionally not awaited, so it can't impede the ongoing actions
    this.run(telemetryData).catch((err: unknown) => {
      this.logger.warn('Failed to send telemetry data', err);
    });
  };

  /** Samples both peer connections. */
  private sample = (): Promise<
    [PerformanceStats[], PerformanceStats[] | undefined]
  > =>
    Promise.all([
      this.subscriber.stats.takeSample(),
      this.publisher?.stats.takeSample(),
    ]);

  private send = (
    subscriberPerfStats: PerformanceStats[],
    publisherPerfStats: PerformanceStats[] | undefined,
    telemetry?: Telemetry,
  ) => {
    // serialize sends, so overlapping ones can't race on the trace buffers
    return withoutConcurrency(this.statsConcurrencyTag, async () => {
      // the delta chain is delivered only when delta tracing is enabled
      const subTracer = this.subscriber.tracer;
      const pubTracer = this.publisher?.tracer;
      let subPending: PendingDelta[] = [];
      if (subTracer) {
        subPending = this.subscriber.stats.getPendingDeltas();
      } else {
        this.subscriber.stats.clearPendingDeltas();
      }
      let pubPending: PendingDelta[] = [];
      if (pubTracer && this.publisher) {
        pubPending = this.publisher.stats.getPendingDeltas();
      } else {
        this.publisher?.stats.clearPendingDeltas();
      }

      const subscriberTrace = subTracer?.take();
      const publisherTrace = pubTracer?.take();
      const tracer = this.tracer.take();
      const sfuClient = this.sfuClient;
      const retiredSfuClients = this.retiredSfuClients;
      const retiredSfuTraces = retiredSfuClients.map((c) => c.getTrace());
      const sfuTrace = sfuClient.getTrace();
      const traces: TraceRecord[] = [
        ...tracer.snapshot,
        ...retiredSfuTraces.flatMap((t) => t?.snapshot ?? []),
        ...(sfuTrace?.snapshot ?? []),
        ...(publisherTrace?.snapshot ?? []),
        ...(subscriberTrace?.snapshot ?? []),
        ...toGetStatsRecords(subPending, subTracer?.id),
        ...toGetStatsRecords(pubPending, pubTracer?.id),
      ];

      try {
        const { response } = await sfuClient.sendStats({
          sdk: this.sdkName,
          sdkVersion: this.sdkVersion,
          webrtcVersion: this.webRTCVersion,
          rtcStats: JSON.stringify(traces),
          encodeStats: publisherPerfStats ?? [],
          decodeStats: subscriberPerfStats,
          unifiedSessionId: this.unifiedSessionId,
          deviceState: toSfuDeviceState(
            this.osName,
            this.platform.deviceState?.(),
          ),
          ...(telemetry && { telemetry }),
        });
        // an SFU application-layer error means the stats were not accepted
        if (response.error) {
          throw new Error(`SFU rejected stats: ${response.error.message}`);
        }
        // delivery confirmed: advance the delivery baseline for each chain
        this.retiredSfuClients = this.retiredSfuClients.filter(
          (c) => !retiredSfuClients.includes(c),
        );
        if (subTracer) this.subscriber.stats.commitDeltas(subPending);
        if (pubTracer && this.publisher) {
          this.publisher.stats.commitDeltas(pubPending);
        }
      } catch (err) {
        // keep the delta chains; roll back the append-only RTC event traces
        publisherTrace?.rollback();
        subscriberTrace?.rollback();
        tracer.rollback();
        sfuTrace?.rollback();
        retiredSfuTraces.forEach((t) => t?.rollback());
        throw err;
      }
    });
  };

  /** Samples and sends one report, unless the reporter was stopped. */
  private run = async (telemetry?: Telemetry) => {
    if (this.isStopped) return;
    const [subscriberPerfStats, publisherPerfStats] = await this.sample();
    await this.send(subscriberPerfStats, publisherPerfStats, telemetry);
  };

  private scheduleNextReport = () => {
    const intervals = [1500, 3000, 3000, 5000];
    if (this.reportCount < intervals.length) {
      this.timeoutId = setTimeout(() => {
        this.scheduledFlush();
        this.reportCount++;
        this.scheduleNextReport();
      }, intervals[this.reportCount]);
    } else {
      clearInterval(this.intervalId);
      this.intervalId = setInterval(() => {
        this.scheduledFlush();
      }, this.options.reporting_interval_ms);
    }
  };

  start = () => {
    if (this.options.reporting_interval_ms <= 0) return;

    this.isStopped = false;
    this.reportCount = 0;
    clearInterval(this.intervalId);
    clearTimeout(this.timeoutId);

    this.scheduleNextReport();
  };

  stop = () => {
    this.isStopped = true;
    clearInterval(this.intervalId);
    this.intervalId = undefined;
    clearTimeout(this.timeoutId);
    this.timeoutId = undefined;
    this.reportCount = 0;
  };

  /**
   * Explicit/final flush (leave, migration, re-init). Time-boxes the sampling and swallows its
   * failures; the send is best-effort. Resolves once the sample is taken. No-op once stopped.
   */
  flush = async (): Promise<void> => {
    if (this.isStopped) return;
    try {
      const [sample] = await timeboxed([this.sample()], 2000);
      const [subscriberPerfStats, publisherPerfStats] = sample;
      this.send(subscriberPerfStats, publisherPerfStats).catch(
        (err: unknown) => {
          this.logger.warn('Failed to flush report stats', err);
        },
      );
    } catch (err) {
      this.logger.warn('Failed to sample stats for the final flush', err);
    }
  };

  /** The scheduler's flush: skipped when stopped or while a send is in flight. */
  private scheduledFlush = () => {
    if (this.isStopped || hasPending(this.statsConcurrencyTag)) return;
    this.run().catch((err: unknown) => {
      this.logger.warn('Failed to flush report stats', err);
    });
  };
}

// Ported from stream-video-js@87866c1d9 packages/client/src/stats/SfuStatsReporter.ts (toGetStatsRecords)
/** Wraps un-acked delta samples into the `getstats` trace record shape. */
const toGetStatsRecords = (
  pending: PendingDelta[],
  id: string | null = null,
): TraceRecord[] => pending.map(({ delta, ts }) => ['getstats', id, delta, ts]);
