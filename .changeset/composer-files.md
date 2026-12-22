---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
---

People can send the agent a PDF or Word file. In the React `MessageComposer`, the plus takes one beside photos, as pasting or dropping it does, and its menu has a "Files" item. One file goes with a question, up to 8 MB, and the composer says why it left something out: a second file, one too large, or a kind the agent can't read. The router reads the file once, and the agent can use it for the rest of the conversation.

Files are on by default. Set `enableFiles={false}` where the router takes none, such as for guests, whose tokens may not send files. `maxAttachments` counts photos and files together, and its notice now says "attachments" rather than "photos" (`composer.attachments.leftOut.error`). A `ComposerPickerView` of your own gets `onPickFiles`, undefined where no file can be added.

Without the composer, pass `files` to `createResponse`, `responses.create` or `AgentChat.send`, or `custom.files` through `agentChatTransport`: one `FileSource`, a web URL or a data URI with its `name`. `useComposerSend`'s reader may return `{ images, files }` in place of a list of images.
