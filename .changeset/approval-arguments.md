---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

A tool's approval card shows what the call will send, so nothing is allowed blind. `AIToolApproval.arguments` carries the call's arguments as the router shows them on the agent's reply (valid JSON up to 512 bytes), and a voice call's question carries its request's. `ToolApprovalCard` and `VoiceToolApprovalCard` show them as indented JSON, in full when short and folded under "What it sends" (`whatItSends`) when long. `toolArgumentsText` and `isLongToolArguments`, from `@stream-io/stream-agents/react`, format them for a card of your own. React Native's `ToolApprovalCard` and `VoiceToolApprovalCard` show them the same way, with the folded arguments opening on a press of "What it sends", and `approvalCard` gains the `argumentsToggle`, `argumentsLabel`, `argumentsPanel` and `argumentsText` theme slots.
