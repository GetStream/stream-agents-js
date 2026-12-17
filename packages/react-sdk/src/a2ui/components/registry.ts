// The basic catalog's components a person sees most, in Stream's look: the ones Stream has a
// component for are Stream's, rather than the A2UI elements themed. The rest of the catalog,
// its layouts and media, stays A2UI's own.
import type { ReactNode } from 'react';
import type { ReactA2uiComponentProps } from '@a2ui/react';

import { A2UIButton } from './Button.js';
import { A2UICard } from './Card.js';
import { A2UIChoicePicker } from './ChoicePicker.js';
import { A2UIIcon } from './Icon.js';
import { A2UIAudioPlayer, A2UIImage, A2UIVideo } from './media.js';
import { A2UIModal } from './Modal.js';
import { A2UIText } from './Text.js';
import { A2UITextField } from './TextField.js';

export const STREAM_BASIC_COMPONENTS: Record<
  string,
  (props: ReactA2uiComponentProps<never>) => ReactNode
> = {
  AudioPlayer: A2UIAudioPlayer,
  Button: A2UIButton,
  Card: A2UICard,
  ChoicePicker: A2UIChoicePicker,
  Icon: A2UIIcon,
  Image: A2UIImage,
  Modal: A2UIModal,
  Text: A2UIText,
  TextField: A2UITextField,
  Video: A2UIVideo,
};
