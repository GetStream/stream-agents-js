import type {
  BrowserCamera,
  BrowserCameraPreview,
} from '@stream-io/stream-agents';
import { useStateStore } from '@stream-io/stream-agents/react';
import { type CSSProperties, useEffect, useRef } from 'react';

import { cx } from '../internal/utils.js';

const previewOf = ({ mirrored, stream }: BrowserCameraPreview) => ({
  mirrored,
  stream,
});

/**
 * The page's camera in a `<video>`, while it has a stream: muted, inline, filling its bounds and
 * mirrored for a camera facing the person. Hidden from assistive technology: the button that
 * turned the camera on says it is on.
 */
export const CameraVideo = ({
  camera,
  className,
  style,
}: {
  readonly camera: BrowserCamera;
  readonly className?: string | undefined;
  readonly style?: CSSProperties | undefined;
}) => {
  const { mirrored, stream } = useStateStore(camera.preview, previewOf);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = video.current;
    if (!element) {
      return;
    }
    element.srcObject = stream ?? null;
    return () => {
      element.srcObject = null;
    };
  }, [stream]);

  if (!stream) {
    return null;
  }
  return (
    <video
      aria-hidden
      autoPlay
      className={cx(
        'str-agents__camera-preview',
        mirrored && 'str-agents__camera-preview--mirrored',
        className,
      )}
      muted
      playsInline
      ref={video}
      style={style}
    />
  );
};
