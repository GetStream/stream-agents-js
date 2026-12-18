# Call client scenarios

Scenarios for the audio-only call client (`VoiceCall`, `src/call/types.ts`), run against a fake
Stream backend. Every expectation comes from **stream-video-js at
`87866c1d906731e1f6b74b5191ecf34403b5589b`**, cited per scenario as `path:lines` under
`packages/client/src/` (`gen/...` is under `src/gen/`). Where this client deviates on purpose,
the scenario says so (see [Deviations](#deviations)).

## Files

| File                     | What it is                                                                                                                                                                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `../helpers/fake-sfu.ts` | The fake backend: coordinator (`POST [/api/v2]/video/call/{type}/{id}/join`), location hint (`X-Amz-Cf-Pop`), SFU WebSocket (binary `SfuRequest`/`SfuEvent`) and SFU Twirp (JSON and protobuf). Records every request in one ordered log, and takes scripted failures. |
| `platform.ts`            | A `MediaPlatform` stub with a fake `RTCPeerConnection` that makes SDP and ICE candidates and logs each operation.                                                                                                                                                      |
| `harness.ts`             | `scenario()`: starts the fake and the platform, makes the call through the adapter, records its states, and cleans up. Also `useFakeClock()` and `joinAndPublish()`.                                                                                                   |
| `adapter.ts`             | The one place the call client is plugged in: `createVoiceCall`.                                                                                                                                                                                                        |
| `fake-sfu.test.ts`       | The fake's own behaviour (real, passing tests).                                                                                                                                                                                                                        |
| `protocol.test.ts`       | Protobuf round-trips of every message the fake speaks, against `@stream-io/video-client`'s own encoders, to the byte (real, passing tests).                                                                                                                            |
| `*.test.ts` (the rest)   | The scenarios below.                                                                                                                                                                                                                                                   |

## Running them

`adapter.ts` builds the client under test, `VoiceCallClient` (`src/call/voice-call.ts`), with
the location hint pointed at the fake. Every scenario runs against it in
`yarn workspace @stream-io/stream-agents run test`. Set `createVoiceCall` to `undefined` and
every scenario is listed as `todo` instead.

Some things stream-video-js does that the scenarios account for:

- **The publish's own mute state.** Publishing the microphone ends with
  `UpdateMuteStates(muted: false)` (`Call.ts:3039, 3118-3135`), the join's first publish
  included. Mute scenarios count from it.
- **Fire-and-forget leave.** The `leaveCallRequest` (`StreamSfuClient.ts:774-783`) and the last
  stats report (`stats/SfuStatsReporter.ts:273-284`) are not awaited by `leave()`. Scenarios
  wait for the socket to close before counting.
- **A join waits for the microphone** (`Call.ts:1817-1826`, `rtc/Publisher.ts:208`). A scenario
  that moves the fake clock while the publish retries starts the join without awaiting it.
- **Protobuf floats.** Audio levels are `float`: scenarios use values exact in float32.
- **One message per task.** Browsers and React Native dispatch each WebSocket message as a task
  of its own; Node's WebSocket dispatches frames that arrive in one read in one task, which a
  busy CI runner makes likely. The fake sends each follow-up message only once the client has
  answered a ping sent after the one before it, so each lands in a later read.

## Deviations

Agreed for this client, and written into the scenarios that touch them:

- **FAST is handled as REJOIN**: an error asking for FAST, a lost socket and going back online all
  rejoin.
- **No ClientEventReporter calls.**
- **Offline comes from `MediaPlatform.onNetworkChange`**: the platform's word is taken, with no
  reachability probe and no periodic rechecks (`helpers/networkReachability.ts`).
- **Audio only**: no video transceiver in the generic SDPs, no video publish options, no video
  subscriptions.
- **No `ClientCapability` in `joinRequest`** (stream-video-js sends `SUBSCRIBER_VIDEO_PAUSE`,
  `Call.ts:387-389`): `capabilities` is empty.
- **No `call.get()` after a failed reconnect.** No scenario expects one.
- **`watchLiveEnded` is not ported** (livestream only).
- **The inbound audio stall detector is not ported** (a follow-up). No scenario expects it.

## Decisions

Places where stream-video-js and the brief disagreed, or where stream-video-js looked wrong for
this client, and what was decided (all by the user, 2026-12-17).

1. **Health check timeout: 12 s, as stream-video-js.** The brief said 15 s. The socket closes
   with 4001 once 12 s pass without a health check response, checked every 4 s, so the close
   lands 12 to 16 s after the last answer (`StreamSfuClient.ts:183-187, 795-809`).
   `health.test.ts` asserts "more than 12 s, at most 16 s".
2. **Location fallback: `'ERR'`, as stream-video-js.** The brief said `auto`. The hint is tried
   3 times, 2 s each, then `'ERR'` is sent (`coordinator/connection/location.ts:3-32`), and it
   is asked again on the next join while it is `'ERR'` (`coordinator/connection/client.ts:177-190`).
   `location.test.ts` keeps it in one constant, `LOCATION_FALLBACK`.
3. **Coordinator path: `/api/v2/video/call/{type}/{id}/join`, as stream-video-js**
   (`gen/coordinator/video/VideoApi.ts:296`). The brief said `/video/call/...`. The fake serves
   both; `join.test.ts` asserts the `/api/v2` one.
4. **SFU RPCs are JSON, as stream-video-js** (`rpc/createClient.ts:18-25`, `sendJson: true`). The
   plan said protobuf. The fake takes both and records which; `negotiation.test.ts` asserts
   every RPC is `application/json`.
5. **Stats cadence: the stream-video-js ramp.** Reports at 1.5, 4.5, 7.5 and 12.5 s, then every
   `reporting_interval_ms` (`stats/SfuStatsReporter.ts:228-242`). `stats.test.ts` asserts it.
6. **No `ClientCapability`.** stream-video-js sends `SUBSCRIBER_VIDEO_PAUSE` by default
   (`Call.ts:387-389`); this client sends none (see [Deviations](#deviations)). `join.test.ts`
   asserts an empty list.
7. **Leaving twice: as stream-video-js.** A leave asked for while another is under way waits
   for it; one asked for once the call is left rejects with "Cannot leave call that has already
   been left." (`Call.ts:828-850`). The `VoiceCall.leave` contract in `src/call/types.ts` says
   the same. `leave.test.ts` asserts both.
8. **Publish options on a rejoin: echo the SFU's, as stream-video-js.** A rejoin sends the
   publish options the SFU gave last (`Call.ts:1657-1662`), its video option included.
   `reconnect.test.ts` asserts audio and video.
9. **Close frame length: cut so it fits.** stream-video-js cuts the reason to 115 characters
   (`StreamSfuClient.ts:466`) and then prefixes `js-client: ` (`StreamSfuClient.ts:402`): up to
   126 bytes, over the 123 a WebSocket close reason may have, so a long reason makes `ws.close`
   throw. This client cuts the reason to 112 characters after the prefix; `leaveCallRequest`
   still carries it whole. `leave.test.ts` asserts both.
10. **No coordinator connection** (note only). stream-video-js's coordinator requests wait for a
    coordinator WebSocket and send its `connection_id` (`coordinator/connection/client.ts:665-683`);
    this client has none. Nothing asserts `connection_id`.

## Scenarios

### `join.test.ts`

- asks the coordinator for credentials, then opens the SFU socket and sends joinRequest first  
  Call.ts:1544-1573 (coordinator join before the SFU client); Call.ts:2247-2275 (doJoinRequest: location hint, then POST); gen/coordinator/video/VideoApi.ts:296 (/api/v2/video/call/{type}/{id}/join); StreamSfuClient.ts:614-702 (joinRequest once the socket is open)
- sends the coordinator create, the location and e2ee, with the user token  
  Call.ts:2265-2274 (JoinCallRequest: ...data, location, e2ee); coordinator/connection/client.ts:648-650, 665-683 (Authorization, stream-auth-type, api_key, user_id)
- opens the SFU socket on ws_endpoint with attempt, user_id, api_key, user_session_id and cid  
  StreamSfuClient.ts:103-109, 296-302, 317 (socket URL parameters); Call.ts:1604-1606 (the first SFU client's tag is 0)
- fills joinRequest as stream-video-js does for a first join, audio only  
  Call.ts:1628-1685 (generic SDPs, preferred options, capabilities, source); StreamSfuClient.ts:687-696 (sessionId and the SFU token); Call.ts:1625, 1664 (unifiedSessionId is the first session id); Call.ts:387-389 (default capabilities: SUBSCRIBER_VIDEO_PAUSE); deviation: no ClientCapability is sent; helpers/client-details.ts:133-141 (os, device, webrtcVersion); deviation: audio only, no video m-section in the generic SDPs
- makes the generic SDPs on two throwaway peer connections with one audio transceiver each  
  rtc/codecs.ts:12-32 (getGenericSdp: transceivers, createOffer, stop, close); Call.ts:1641-1644 (recvonly for the subscriber, sendonly for the publisher); deviation: no video transceiver
- goes idle → joining → joined, and lists the local participant from the call state  
  Call.ts:1535, 1734-1736 (JOINING, then JOINED); Call.ts:1704-1710, store/CallState.ts:1255-1283 (participants from callState)
- gives a join asked for while joining the one under way, and refuses one once joined  
  Call.ts:1334 (join = singleFlight(...)); helpers/concurrency.ts:55-69 (singleFlight returns the pending promise); Call.ts:1356-1358 (Illegal State: call.join() shall be called only once)
- gives up on an SFU that never answers joinRequest after 5 s, closing the socket with 4101, and retries  
  StreamSfuClient.ts:255, 680-685 (joinResponseTimeout 5000 ms); Call.ts:1711-1723 (close with JOIN_FAILED, restore the state); StreamSfuClient.ts:238 (JOIN_FAILED = 4101); Call.ts:1440-1492 (retry, sleeping retryInterval(attempt)); Call.ts:1544-1551 (the retry reuses the credentials: no second coordinator join)
- retries a failing join 3 times, asking the coordinator to avoid an SFU that failed twice  
  Call.ts:1337, 1435 (maxJoinRetries defaults to 3); Call.ts:1466-1490 (two failures on one SFU set migrating_from and migrating_from_list); Call.ts:1544-1551 (only a join with migrating_from asks the coordinator again)
- moves to another SFU right away when the SFU refuses the join as full  
  StreamSfuClient.ts:647-653 (a join error code rejects the join); errors/SfuJoinError.ts:18-25 (SFU_FULL, SFU_SHUTTING_DOWN, CALL_PARTICIPANT_LIMIT_REACHED); Call.ts:1466-1478 (switchSfu sets migrating_from on the first failure)
- fails at once, without retrying, on an unrecoverable coordinator error  
  Call.ts:1458-1464 (ErrorFromResponse.unrecoverable is thrown); coordinator/connection/client.ts:570-577 (unrecoverable from the response body)
- retries a coordinator join that failed for a recoverable reason  
  Call.ts:1440-1492 (any other error is retried, up to maxJoinRetries)
- asks for a new user token and repeats the join when the coordinator says it expired  
  coordinator/connection/client.ts:552-564 (TOKEN_EXPIRED: load the token again, repeat); coordinator/connection/utils.ts:36 (TOKEN_EXPIRED = 40); src/call/types.ts VoiceCallCredentials.token (asked again whenever the coordinator says it expired)

### `location.test.ts`

- sends the first three letters of X-Amz-Cf-Pop as the location  
  coordinator/connection/location.ts:16-22 (HEAD, x-amz-cf-pop, substring(0, 3))
- asks three times when the header is missing, then sends the fallback  
  coordinator/connection/location.ts:6, 10-29 (maxAttempts 3, retried while 'ERR')
- gives each attempt 2 s before aborting it and trying again  
  coordinator/connection/location.ts:5, 13-14, 26-28 (timeout 2000 ms per attempt)
- uses an answer that came after a failed attempt  
  coordinator/connection/location.ts:29 (stops once an attempt is not 'ERR')

### `health.test.ts`

- sends healthCheckRequest every 5 s, starting 5 s after joinResponse  
  StreamSfuClient.ts:183 (pingIntervalInMs = 5000); StreamSfuClient.ts:670-676 (keepAlive starts on joinResponse); StreamSfuClient.ts:704-713, 785-793 (healthCheckRequest on an interval)
- keeps a socket whose SFU answers open  
  StreamSfuClient.ts:319-321, 795-809 (any message resets the watchdog)
- closes a silent socket with 4001 after more than 12 s, within the next 4 s check  
  StreamSfuClient.ts:183-187 (unhealthyTimeoutInMs 12000, checked every 4000 ms); StreamSfuClient.ts:795-809 (close with ERROR_CONNECTION_UNHEALTHY); StreamSfuClient.ts:227 (ERROR_CONNECTION_UNHEALTHY = 4001); **tests**/StreamSfuClient.test.ts:153 (detected shortly after the threshold)
- rejoins after closing an unhealthy socket (FAST is handled as REJOIN)  
  StreamSfuClient.ts:389-408 (an unhealthy close notifies onSignalClose); Call.ts:2379-2422 (handleSfuSignalClose picks FAST or REJOIN); deviation D12: FAST is handled as REJOIN
- stops the health checks once the call is left  
  StreamSfuClient.ts:410-417 (dispose clears the keep-alive interval); Call.ts:930 (leave closes the SFU client)

### `negotiation.test.ts`

- publishes the microphone with one sendonly audio transceiver and SetPublisher, then applies the answer  
  Call.ts:2992-3042 (publish the microphone's track); rtc/Publisher.ts:158-209 (addTransceiver sendonly, then negotiate); rtc/Publisher.ts:606-674 (createOffer, setLocalDescription, SetPublisher, setRemoteDescription)
- announces the audio track with the SFU publish option and the call audio settings  
  rtc/Publisher.ts:721-753 (toTrackInfo: mid, stereo, dtx, red, muted, codec, publishOptionId); rtc/Publisher.ts:120-122 (a clone of the track is published)
- never adds a video transceiver, though the SFU offers a video publish option  
  rtc/Publisher.ts:106-117 (publish options are per track type); deviation: audio only, no video publish options are used
- starts the audio session before opening the microphone  
  src/call/media-platform.ts MediaPlatform.audioSession (started before the microphone is opened)
- gives both peer connections the coordinator ICE servers, bundled  
  rtc/helpers/rtcConfiguration.ts:3-14 (max-bundle; password becomes credential); Call.ts:1770-1779 (one configuration for the publisher and the subscriber)
- answers a subscriber offer: remote offer, answer, local answer, then SendAnswer with its negotiationId  
  rtc/Subscriber.ts:40-61 (subscriberOffer handler); rtc/Subscriber.ts:262-306 (setRemoteDescription, createAnswer, setLocalDescription, sendAnswer)
- answers an offer the SFU sends right behind joinResponse  
  Call.ts:2065-2075 (the subscriber listens for offers before anything is awaited)
- keeps stereo in the answer for an offer with stereo=1  
  rtc/Subscriber.ts:274-276 (enableStereo on the answer); rtc/helpers/sdp.ts:96-130 (stereo=1 added to opus fmtp of the offered mids)
- gives SetPublisher at most 3 attempts  
  StreamSfuClient.ts:484-495 (setPublisher: retryable with 3 max attempts); rpc/retryable.ts:35-66 (retry with retryInterval between attempts); Call.ts:1817-1826, rtc/Publisher.ts:208 (the join waits for the publish: not awaited here, as the clock must move)
- retries SendAnswer until the SFU takes it  
  StreamSfuClient.ts:497-507 (sendAnswer: retryable, no attempt limit); rpc/retryable.ts:41, 45-63
- repeats a call whose response error says shouldRetry  
  rpc/retryable.ts:63 (loop while response.error?.shouldRetry)
- rolls the offer back when SetPublisher answers with an error  
  rtc/Publisher.ts:653-654 (response.error throws a NegotiationError); rtc/Publisher.ts:662-667 (rollback from have-local-offer); joined muted and then unmuted: a failed publish at join fails the join, which closes the publisher (src/call/types.ts)
- restarts the publisher’s ICE when the SFU asks: an iceRestart offer through SetPublisher  
  rtc/Publisher.ts:60-63 (iceRestart event for the publisher); rtc/Publisher.ts:591-599 (negotiate with iceRestart: true)
- ignores an iceRestart event for the subscriber on the publisher  
  rtc/Publisher.ts:60-63 (only PUBLISHER_UNSPECIFIED)
- asks the SFU for an IceRestart when the connected subscriber fails  
  rtc/BasePeerConnection.ts:507-512 (failed: restart ICE at once); rtc/Subscriber.ts:101-123 (IceRestart RPC for the SUBSCRIBER)
- never subscribes to video  
  StreamSfuClient.ts:470-482 (UpdateSubscriptions); deviation: audio only, no video or screen-share subscriptions
- sends every SFU RPC as JSON  
  rpc/createClient.ts:18-25 (TwirpFetchTransport with sendJson: true); decision: JSON, as in stream-video-js (README, decision 4)

### `ice.test.ts`

- trickles each local candidate through IceTrickle, as JSON, with its peer type  
  rtc/BasePeerConnection.ts:349-368 (onIceCandidate → sfuClient.iceTrickle); rtc/helpers/iceCandiates.ts:4-11 (toJSON); StreamSfuClient.ts:509-519 (the session id is added)
- does not trickle the end-of-candidates null  
  rtc/BasePeerConnection.ts:350-354 (null candidate: nothing sent)
- holds the SFU’s candidates until the remote description is set, then adds them  
  StreamSfuClient.ts:286-294 (iceTrickle events go to the buffer); rtc/Subscriber.ts:267-272 (added right after setRemoteDescription); rtc/BasePeerConnection.ts:249-272 (addTrickledIceCandidates); rtc/**tests**/IceTrickleBuffer.test.ts:30 (buffered candidates replayed)
- adds the SFU’s live candidates to the peer connection they are for  
  rtc/IceTrickleBuffer.ts:24-39 (by peer type); rtc/**tests**/IceTrickleBuffer.test.ts:42, 103 (live candidates; independent generations)
- drops candidates of a superseded ICE generation after the SFU restarts ICE  
  rtc/IceTrickleBuffer.ts:93-124 (generations by ufrag; superseded ones evicted); rtc/**tests**/IceTrickleBuffer.test.ts:53, 67 (superseded dropped, future held)

### `mute.test.ts`

- tells the SFU the microphone is unmuted once it is published at join  
  Call.ts:3039 (publish ends with updateLocalStreamState); Call.ts:3118-3135 (notifyTrackMuteState(!mediaStream, AUDIO)); helpers/MuteStateSync.ts:45-63 (sent at once while joined)
- tells the SFU when the microphone is muted  
  Call.ts:3080-3084, 3123-3135 (stopPublish → notifyTrackMuteState(true, AUDIO)); helpers/MuteStateSync.ts:45-63, 116-128 (sent at once while joined); StreamSfuClient.ts:533-543 (UpdateMuteStates with the session id)
- tells the SFU when the microphone is unmuted, after publishing again  
  Call.ts:2992-3042 (publish, then updateLocalStreamState); Call.ts:3123-3135 (notifyTrackMuteState(false, AUDIO))
- joins muted without opening the microphone or publishing, and publishes on unmute  
  Call.ts:1817-1826 (device settings decide what is published at join); rtc/Publisher.ts:158-209 (a transceiver only once a track is published)
- sends mute states one at a time, in the order they were set  
  helpers/MuteStateSync.ts:116-145 (one request at a time, under one lock); helpers/**tests**/MuteStateSync.test.ts:133 (overlapping states sent in order)
- retries UpdateMuteStates until the SFU takes it  
  StreamSfuClient.ts:533-543 (retryable, no attempt limit); rpc/retryable.ts:45-63
- keeps a mute set while reconnecting and sends it in the new session once joined  
  helpers/MuteStateSync.ts:45-63 (kept while not joined); Call.ts:1733-1741 (flushed once JOINED); helpers/**tests**/MuteStateSync.test.ts:52 (kept, then sent on flush)

### `stats.test.ts`

- reports at 1.5, 4.5, 7.5 and 12.5 s after joining, then every reporting_interval_ms  
  stats/SfuStatsReporter.ts:228-253 (intervals 1500, 3000, 3000, 5000, then reporting_interval_ms); Call.ts:2143-2153 (started with the join response's stats_options)
- reports the connection time once, right after the first join  
  Call.ts:1786-1791 (sendConnectionTime, not on reconnects); stats/SfuStatsReporter.ts:90-97, 111-117 (telemetry connectionTimeSeconds)
- fills SendStats with the SDK, the WebRTC version, the unified session and the device state  
  stats/SfuStatsReporter.ts:65-75, 179-189 (sendStats fields); StreamSfuClient.ts:545-549 (sessionId added, not retried); src/call/media-platform.ts (webrtcVersion and deviceState come from the platform)
- carries RTC traces: the joinRequest and the SFU calls, never SendStats itself  
  StreamSfuClient.ts:270-272, 698 (the SFU client traces joinRequest); rpc/createClient.ts:106-143 (RPCs traced, SendStats excluded, SetPublisher's response too); stats/SfuStatsReporter.ts:161-176 (all tracers drained into rtcStats); plan D7: stats include RTC traces
- sends no traces when enable_rtc_stats is off  
  Call.ts:1610, 2142 (tracing follows stats_options.enable_rtc_stats); StreamSfuClient.ts:270-272 (no SFU tracer)
- sends no stats when reporting_interval_ms is 0  
  Call.ts:2143 (a reporter only when reporting_interval_ms > 0); stats/SfuStatsReporter.ts:245
- flushes one last report on leave, carrying the leave reason  
  Call.ts:903-909 (trace call.leaveReason, then flush from the live peer connections); stats/SfuStatsReporter.ts:264-275 (flush samples now and sends best-effort, unawaited); stats/**tests**/SfuStatsReporter.test.ts:116 (flush resolves without awaiting the send)

### `reconnect.test.ts`

- rejoins when the SFU sends an error with REJOIN: a new session, through the coordinator  
  Call.ts:2852-2891 (the error event's reconnectStrategy drives reconnect); Call.ts:2739-2761 (reconnectRejoin: RECONNECTING, doJoin, restore tracks); Call.ts:1544-1551, 1602-1619 (coordinator join; a new SFU client without a session id); Call.ts:1893-1910 (reconnectDetails); rtc/**tests**/Call.reconnect.test.ts:2464 (new SFU session on rejoin)
- rejoins with the publish options the SFU gave, rather than preferred ones  
  Call.ts:1657-1662 (reconnecting: currentPublishOptions, no preferred subscribe options)
- leaves the old session after a rejoin: leaveCallRequest on the old socket, then a clean close  
  Call.ts:1793-1797 (a healthy previous socket: leaveAndClose); StreamSfuClient.ts:439-468, 760-772 (leaveCallRequest, then close 1000)
- publishes the microphone again in the new session, and reports the reconnection time  
  Call.ts:2754-2760 (restorePublishedTracks, then sendReconnectionTime(REJOIN)); Call.ts:2939-2973 (the audio track is published again); stats/SfuStatsReporter.ts:99-109 (telemetry reconnection)
- handles an error asking for FAST as a REJOIN  
  Call.ts:2577-2579, 2706-2733 (reconnectFast); deviation D12: FAST is handled as REJOIN
- rejoins when the SFU socket is lost while joined (FAST is handled as REJOIN)  
  StreamSfuClient.ts:344-355, 380-387 (a server close notifies onSignalClose); Call.ts:2379-2422 (handleSfuSignalClose: FAST if both peer connections are healthy); **tests**/StreamSfuClient.test.ts:326 (server-initiated close); deviation D12: FAST is handled as REJOIN
- rejoins when the SFU closes the socket with an error code  
  Call.ts:2379-2422; deviation D12: FAST is handled as REJOIN
- migrates on goAway: the same session on another SFU, the old one closed once migration completes  
  Call.ts:2840-2850 (goAway → reconnect(MIGRATE)); Call.ts:2767-2828 (reconnectMigrate: MIGRATING, migrating_from, wait, JOINED, close the old); Call.ts:1617-1619 (the previous session id is kept); StreamSfuClient.ts:589-612 (enterMigration waits for participantMigrationComplete)
- rejoins when the migration does not complete within 7 s  
  StreamSfuClient.ts:589-612 (enterMigration times out after 7000 ms); Call.ts:2663-2685 (a failed migration is followed by REJOIN)
- migrates when the SFU sends an error with MIGRATE  
  Call.ts:2877-2891 (any other strategy is passed to reconnect)
- leaves when the SFU sends an error with DISCONNECT  
  Call.ts:2872-2876 (DISCONNECT: leave the call); StreamSfuClient.ts:774-783 (the leaveCallRequest is a fire-and-forget ws.send)
- ignores errors with no strategy, and join errors once joined  
  Call.ts:2867-2871 (join error codes and UNSPECIFIED are not reconnected); errors/SfuJoinError.ts:18-25
- leaves when the SFU ends the call  
  events/call.ts:37-65 (callEnded → leave)
- asks the coordinator to avoid an SFU after two failed rejoins on it  
  Call.ts:2580-2597, 2614-2626 (sfuRejoinFailures; migrating_from once an SFU failed twice); rtc/**tests**/Call.reconnect.test.ts:513-538
- does not reconnect when the socket closes while the call is being left  
  Call.ts:2455-2461 (no reconnect while a leave is in progress); rtc/**tests**/Call.reconnect.test.ts:1431

### `offline.test.ts`

- goes offline when the platform says so, and stops reporting stats  
  Call.ts:2894-2906 (network.changed → offlineState); helpers/networkReachability.ts:184-201 (goOffline: OFFLINE, stats paused); Call.ts:450-451 (setStatsPaused stops the reporter)
- ignores going offline before the first join  
  Call.ts:2901-2904 (offline is ignored until the call has joined once)
- rejoins when back online: the old socket closed with 4100, reason network_back_online  
  helpers/networkReachability.ts:232-243 (goOnline: discard the SFU socket, then reconnect); Call.ts:444-449, StreamSfuClient.ts:402 (close 4100, 'js-client: Closing WS to reconnect after going online'); Call.ts:2918-2933 (FAST within the deadline, else REJOIN; reason network_back_online); rtc/types.ts:25-40 (ReconnectReason.NETWORK_BACK_ONLINE); deviation D12: FAST is handled as REJOIN
- waits for the network when the socket drops while offline  
  Call.ts:2404-2413 (a lost socket while offline waits for the network); Call.ts:2558-2562 (reconnect awaits offlineState.networkAvailable); rtc/**tests**/Call.reconnect.test.ts:2192, 2170 (offline instead of reconnecting; reconnect on online)
- leaves cleanly while offline  
  Call.ts:901 (leave releases the offline state); helpers/networkReachability.ts:186, 207-210 (no offline handling while leaving)

### `leave.test.ts`

- tells the SFU with leaveCallRequest, then closes the socket with 1000 and the reason  
  Call.ts:903, 930 (default reason 'user is leaving the call', then leaveAndClose); StreamSfuClient.ts:439-468 (leaveCallRequest, then close NORMAL_CLOSURE); StreamSfuClient.ts:760-772 (notifyLeave: sessionId and reason); **tests**/StreamSfuClient.test.ts:356 (notifies the SFU when the join had completed)
- passes the given reason to leaveCallRequest  
  Call.ts:903 (message ?? reason ?? the default); StreamSfuClient.ts:760-772 (notifyLeave sends it whole); StreamSfuClient.ts:402 (the close frame: 'js-client: ' + the reason)
- closes the peer connections before telling the SFU, and lets the device go  
  Call.ts:915-930 (subscriber and publisher disposed, then leaveAndClose); src/call/media-platform.ts (audioSession stopped once the call is left; microphone released)
- stops pinging and reporting once left  
  StreamSfuClient.ts:405-418 (dispose clears the keep-alive and the connection check); Call.ts:909-911 (the stats reporter is stopped); stats/SfuStatsReporter.ts:273-284 (the last report is not awaited); StreamSfuClient.ts:774-783 (the leave's leaveCallRequest is a fire-and-forget ws.send)
- a leave asked for while another is under way waits for it; one asked for once left rejects  
  Call.ts:828-850 (a leave once LEFT throws; leaves run one at a time, one that finds LEFT returns); src/call/types.ts (VoiceCall.leave); decision 7 in tests/call/README.md
- cuts a long reason so the close frame fits in 123 bytes, and sends it whole in leaveCallRequest  
  StreamSfuClient.ts:466 (reason.substring(0, 115)); StreamSfuClient.ts:402 ('js-client: ' prefix); RFC 6455 5.5 (a control frame payload is at most 125 bytes: a 2-byte code and 123 of reason); decision: cut to fit, not to 115 (README, decision 9)
- leaving during the join waits up to 1 s for the join response before telling the SFU  
  StreamSfuClient.ts:244 (LEAVE_NOTIFY_GRACE_MS = 1000); StreamSfuClient.ts:446-462 (notify only if the join completed in the grace period); **tests**/StreamSfuClient.test.ts:224, 401 (bounded by the grace period; no notify without a join)
- leaving during the join tells the SFU when the join response lands in the grace period  
  StreamSfuClient.ts:446-458; **tests**/StreamSfuClient.test.ts:375; StreamSfuClient.ts:774-783 (the leave's leaveCallRequest is a fire-and-forget ws.send)

### `events.test.ts`

- adds a participant on participantJoined, once, and removes them on participantLeft  
  events/participant.ts:26-57 (updateOrAddParticipant: duplicates are merged); events/participant.ts:62-73 (participantLeft removes by session id)
- lists the participants the join response names  
  Call.ts:1735-1738 (state.updateFromSfuCallState); store/CallState.ts:1255-1290
- updates audio levels and who is speaking on audioLevelChanged  
  events/speaker.ts:38-56 (audioLevel and isSpeaking patched by session id)
- marks one dominant speaker at a time on dominantSpeakerChanged  
  events/speaker.ts:5-33 (the new one marked, the old one unmarked)
- ignores changePublishQuality for audio: no new negotiation  
  rtc/Publisher.ts:65-78 (only videoSenders are acted on); deviation D12: audio only
- plays a remote participant’s audio once its track arrives, and stops when they leave  
  rtc/Subscriber.ts:125-170 (handleOnTrack: the stream goes to the participant by track lookup prefix); src/call/media-platform.ts (attachRemoteAudio; its returned function detaches)
