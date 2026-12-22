---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
---

Photos and videos the person sends now show in their own row above the message, never inside its bubble: one at its own aspect ratio (up to 400 by 400), several as up to three square tiles, the last with "+N" when there are more. A video plays in place, never on its own, with its length on a badge that counts up as it plays, and stops as it scrolls out of view or something else plays. A click opens a viewer over the whole page, to page through them, with the arrow keys or a swipe, and download them, and so does a click on any other picture of a message. Replace the row with the new `MessageMedia` slot, or use `MessageMediaView` and `MediaViewer` yourself. `MessageAttachment` gains `width`, `height`, `duration` and `thumbnailUrl`, read from the Stream Chat attachment.

Breaking: `AttachmentLightbox` is gone, with its `str-agents__lightbox` styles and its `message.attachment.openOriginal.label` translation; use `MediaViewer` with `items={[attachment]}` instead. A message's pictures are no longer in its bubble, and the stylesheet drops `str-agents__user-message__bubble--with-media`, `__media` and `__text`; style `str-agents__message-media` instead.
