---
'@stream-io/stream-agents-react-native': patch
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
---

The composer's picked photos follow the Agent design's recovery states:

- **Loading.** A picked photo shows in the composer at once, as a placeholder with a spinner, while its bytes are read. A notice says "Sending is paused until photos finish loading." and send waits for them.
- **Failed.** A photo that couldn't be read shows a retry badge, with "One photo could not be added." and a Retry action above the composer. Send stays blocked until it's retried or removed.
- **Access expired.** A photo that can no longer be opened shows "Photo access expired." with "Choose again", which takes it out and opens the picker.
- **Full.** `MessageComposer` takes `maxAttachments` (10 by default). The picker only offers the room left, and once full the menu leaves out Camera and Photos and the composer says "Remove an attachment to add another."
- **No photo library permission.** Photos open the system picker, which needs none, so the library permission isn't asked for on iOS.
- **Types.** `ComposerAttachment` takes a `status` (`'loading' | 'failed' | 'expired'`), and `ComposerAttachmentStatus` is exported.
- **Core.** `MessageComposerState.addAttachments` returns the attachments it added, and `updateAttachment(id, change)` changes one in place.
