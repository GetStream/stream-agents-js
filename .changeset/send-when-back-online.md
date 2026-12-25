---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

A question asked while the device was offline is now sent once the network is back, as the offline banner says, and a session that could not open for want of the network opens again. Before, both waited for Retry, and the banner stayed up although the device was online. A question the person dismissed is not sent, and one the router refused still waits for Retry. On React Native this needs `@react-native-community/netinfo`, or an app that reports its network with `network.setStatus`.
