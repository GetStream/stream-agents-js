import { type ComponentType, useMemo } from 'react';

import {
  ArchiveIcon,
  ArrowDownIcon,
  AudioIcon,
  CancelledIcon,
  CheckIcon,
  ChevronIcon,
  ClearIcon,
  ConversationsIcon,
  CopiedIcon,
  CopyIcon,
  DeclinedIcon,
  DeleteIcon,
  DeviceIcon,
  DownloadIcon,
  EditIcon,
  FailedIcon,
  FileIcon,
  HandRaisedIcon,
  ImageIcon,
  InfoIcon,
  KeyIcon,
  LockIcon,
  MenuIcon,
  MoreIcon,
  PdfIcon,
  PinIcon,
  RegenerateIcon,
  SearchIcon,
  ShareIcon,
  SparkleIcon,
  ThinkHarderIcon,
  ThumbsDownFilledIcon,
  ThumbsDownIcon,
  ThumbsUpFilledIcon,
  ThumbsUpIcon,
  UnpinIcon,
  VideoIcon,
} from './internal/icons/AgentIcons';
import { useAgentTheme } from './theme/context';

/**
 * What an icon of the agent replies' views is drawn with. An icon is decorative (the text or
 * label beside it says what it means), so one of your own hides itself from screen readers, and
 * one that points somewhere, such as `Chevron`, mirrors itself in a right-to-left layout.
 */
export type AIIconProps = { color: string; size?: number };

export type AIIcon = ComponentType<AIIconProps>;

/** The icons of the agent replies' views, by what they stand for. */
export const defaultAIIcons = {
  /** A file of an archive type, such as ZIP, on its attachment. */
  Archive: ArchiveIcon,
  /** The button back to the latest message of a conversation. */
  ArrowDown: ArrowDownIcon,
  /** An audio file, on its attachment. */
  Audio: AudioIcon,
  /** A tool call that was cancelled. */
  Cancelled: CancelledIcon,
  /** A tool call that completed. */
  Check: CheckIcon,
  /** A reasoning step's fold. */
  Chevron: ChevronIcon,
  /** The button that empties the history's search. */
  Clear: ClearIcon,
  /** A history without any conversations. */
  Conversations: ConversationsIcon,
  /** The copy action, for a moment after it copied. */
  Copied: CopiedIcon,
  /** The copy action. */
  Copy: CopyIcon,
  /** A tool call the person declined. */
  Declined: DeclinedIcon,
  /** The action that deletes a conversation. */
  Delete: DeleteIcon,
  /** A tool call that waits for the person's device. */
  Device: DeviceIcon,
  /** The action that saves a photo to the device. */
  Download: DownloadIcon,
  /** The edit action on the person's message, a new chat, and a conversation's rename. */
  Edit: EditIcon,
  /** A tool call that didn't complete. */
  Failed: FailedIcon,
  /** A file of a type without an icon of its own, on its attachment. */
  File: FileIcon,
  /** A tool call that waits for the person's approval. */
  HandRaised: HandRaisedIcon,
  /** An image shown as a file, such as one without a URL, on its attachment. */
  Image: ImageIcon,
  /** A step this version can't show. */
  Info: InfoIcon,
  /** A tool call that waits for the person to sign in. */
  Key: KeyIcon,
  /** The sign-in card. */
  Lock: LockIcon,
  /** The button that opens the history. */
  Menu: MenuIcon,
  /** The button that opens a conversation's menu. */
  More: MoreIcon,
  /** A PDF, on its attachment. */
  Pdf: PdfIcon,
  /** The action that pins a conversation. */
  Pin: PinIcon,
  /** A reasoning step. */
  Reasoning: SparkleIcon,
  /** The regenerate action. */
  Regenerate: RegenerateIcon,
  /** The history's search, and one that found nothing. */
  Search: SearchIcon,
  /** The share action. */
  Share: ShareIcon,
  /** The "Think harder" chat option. */
  ThinkHarder: ThinkHarderIcon,
  /** The bad response rating, and the same once chosen. */
  ThumbsDown: ThumbsDownIcon,
  ThumbsDownFilled: ThumbsDownFilledIcon,
  /** The good response rating, and the same once chosen. */
  ThumbsUp: ThumbsUpIcon,
  ThumbsUpFilled: ThumbsUpFilledIcon,
  /** The action that unpins a conversation. */
  Unpin: UnpinIcon,
  /** A video, on its attachment. */
  Video: VideoIcon,
} satisfies Record<string, AIIcon>;

export type AIIcons = Record<keyof typeof defaultAIIcons, AIIcon>;

/** The icons to draw with: the theme's `icons`, over the defaults. */
export const useAIIcons = (): AIIcons => {
  const { icons } = useAgentTheme();
  return useMemo(() => ({ ...defaultAIIcons, ...icons }), [icons]);
};
