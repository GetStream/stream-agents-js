---
'@stream-io/stream-agents-react-native': patch
---

Android camera: the frames the agent is shown now come from the camera's stream instead of a still capture every half second, so the preview no longer hitches twice a second and the agent gets the two frames a second it asks for. Frames wait for the exposure to settle, so the first ones are not dark.
