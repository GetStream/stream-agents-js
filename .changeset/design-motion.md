---
'@stream-io/stream-agents-react': patch
---

More of the reviewed designs' behavior and motion on the web:

- On a touch device, the keyboard's return key starts a new line in the composer, and only the send button sends. With a mouse or trackpad, Enter still sends.
- Photos can be dropped anywhere on the page, not only on the composer. Another composer, a drop area of your own that handles the event, and an open dialog keep what is dropped on them.
- The photo viewer grows open and fades away as it closes, and the next photo slides in beside the one shown. It follows a finger, a mouse drag or a sideways scroll on a trackpad.
- On a touch device, the back gesture closes the viewer rather than leave the page: the viewer adds a history entry while it is open, and takes it back as it closes.
- The "Scroll to bottom" button fades and scales in and out, and the composer grows smoothly to another line. All of it is toned down where the person asked for less motion.

`MediaViewer` now calls `onClose` once it has faded away, 200ms after the person closes it. The "Scroll to bottom" button stays in the DOM while it is hidden; its `data-shown` attribute says when it shows.
