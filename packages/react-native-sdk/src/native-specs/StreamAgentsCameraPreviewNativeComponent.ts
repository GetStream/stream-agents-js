import {
  codegenNativeComponent,
  type HostComponent,
  type ViewProps,
} from 'react-native';

/**
 * What the camera the agent looks through shows, drawn by the same capture session its frames
 * come from: the native view behind `VoiceCameraPreview`. It draws nothing while the camera is
 * off, fills its bounds cropping the picture's edges, and shows a front lens mirrored.
 */
export interface NativeProps extends ViewProps {}

export default codegenNativeComponent<NativeProps>(
  'StreamAgentsCameraPreview',
) as HostComponent<NativeProps>;
