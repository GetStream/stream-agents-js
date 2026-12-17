---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react-native': patch
---

The chat socket now runs on the coordinator socket of `@stream-io/ws`, the connection Stream's JS SDKs share. It goes quiet for 35 s before it is dialled again, where it took 62 s. It waits at most 5 s between dials, where it waited up to 15 s. It counts as connected only once Stream Chat says `connection.ok`. It stops dialling after a token was refused three times in a row.

Breaking changes:

| Before                                                                   | Now                                                                     |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `setNetworkSource(source)`, `NetworkSource`                              | `network.setStatusReporter(reporter)`, `network.setStatus(isOnline)`    |
| `NetworkSource.subscribeForeground`                                      | `network.setForegroundReporter(reporter)`, `network.notifyForeground()` |
| `setNetworkSource(undefined)` in React Native                            | `network.setStatusReporter(undefined)`                                  |
| `connection.kind === 'disconnected'`                                     | `connection.kind === 'closed'`                                          |
| `{ kind: 'disconnected', reason: 'closed' }`                             | `{ kind: 'closed', reason: 'user' }`                                    |
| `reconnect: { windowMs }`                                                | `reconnect: { giveUpAfterMs }`                                          |
| `reconnect: { dialTimeoutMs }`                                           | `reconnect: { connectTimeoutMs }`                                       |
| `reconnect: { baseDelayMs, maxDelayMs, steadyMs }`, `RECONNECT_DEFAULTS` | Removed. Waits double from a quarter of a second up to 30 s.            |
| A chat client's `connectUser(user, token)` with a token as a string      | A token provider: `connectUser(user, async () => token)`                |

`network` is one object for the device's network, read by every session and conversation. Its state is in `network.state`.

The `webSocket` option now applies to the sockets to the router only. The socket to Stream Chat is always opened with the global `WebSocket`, which Node has from version 22.
