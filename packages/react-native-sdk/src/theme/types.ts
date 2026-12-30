import type { ImageStyle, TextStyle, ViewStyle } from 'react-native';

import type { AIIcons } from '../icons';
import type { MarkdownStyle } from '../markdown/types';
import type { lightColors } from '../tokens/StreamTokens';
import type { shapes } from './create';

/**
 * The design system's colors that the views are drawn in, by their names there, from
 * `tokens/StreamTokens`. Every part's color is one of these unless a style sets the part's own.
 * `shadowColor` is for Android alone, whose shadows are as strong as it is opaque.
 */
export type AgentColors = typeof lightColors;

export type AgentShapes = typeof shapes;

export type AgentTheme = {
  colors: AgentColors;
  /**
   * The corners a brand changes, in points: set one to square its parts or round them more.
   */
  shapes: AgentShapes;
  markdown: MarkdownStyle;
  /**
   * `MessageComposer`: a floating pill with the text, the attach menu above it, and dictation.
   * The colors are the design's; the styles go over the parts' own.
   */
  composer: {
    background?: string;
    border?: string;
    text?: string;
    placeholder?: string;
    /** The text cursor, and the selection's handles and highlight. */
    caret?: string;
    /** The plus, the microphone and the other plain buttons' icons. */
    icon?: string;
    /** The close button while the attach menu is open, and dictation's cancel and stop. */
    secondaryButtonBackground?: string;
    /** The main button: send, stop or voice mode. */
    primaryButtonBackground?: string;
    primaryButtonIcon?: string;
    disabledButtonBackground?: string;
    disabledButtonIcon?: string;
    /** The control on a picked photo's corner that removes it. */
    removeControlBackground?: string;
    removeControlBorder?: string;
    removeControlIcon?: string;
    /** The bars of the microphone's level while the person dictates. */
    waveform?: string;
    /** What the content behind the composer fades into, from its top edge to halfway down. */
    backdrop?: string;
    /** The room around the pill. */
    container: ViewStyle;
    /** The pill and the `TrailingComposerView` after it. */
    containerRow: ViewStyle;
    /** The pill. */
    inputPillContainer: ViewStyle;
    /** The row of buttons, with the text beside them while there is one line to show. */
    inputPill: ViewStyle;
    textInput: TextStyle;
    /** What the composer's `TrailingComposerView` sits in, after the pill. */
    trailing: ViewStyle;
    /** The round buttons' visible circle. */
    roundButton: ViewStyle;
    /** The photos and files picked, in a row that scrolls sideways. */
    attachments: ViewStyle;
    attachmentImage: ImageStyle;
    /** A picked file's card, with its name and its size, or why it can't be sent. */
    attachmentFile: ViewStyle;
    attachmentFileName: TextStyle;
    attachmentFileDetails: TextStyle;
    attachmentRemoveButton: ViewStyle;
    /** The attach menu over the plus. */
    menu: ViewStyle;
    menuItem: ViewStyle;
    menuItemLabel: TextStyle;
    menuDivider: ViewStyle;
    /** The composer while the person dictates. */
    dictation: ViewStyle;
    transcribing: TextStyle;
    /** A word above the composer, such as that dictation isn't allowed. */
    notice: ViewStyle;
    noticeText: TextStyle;
  };
  aiTypingIndicatorView: {
    text: TextStyle;
  };
  /**
   * `VoiceGlow` and `VoiceWave`. Optional, so a hand-built `AgentTheme` without it keeps type-checking;
   * the visualizations fall back to the default accent then.
   */
  voiceVisualization?: {
    /** One to five colors, used when a visualization is given no `colors` of its own. */
    colors: string[];
    /**
     * The color the visualizations sit on, which tells them to draw for a light or a dark
     * background. Defaults to the system's color scheme.
     */
    backdropColor?: string;
  };
  /**
   * The steps of an agent's reply: reasoning, tool calls and their questions. Optional, so a
   * hand-built `AgentTheme` without it keeps type-checking.
   */
  messageParts?: {
    /** The colour of a completed tool call's check. */
    successColor?: string;
    /** The arc of a running tool call's spinner. The accent colour when left out. */
    spinnerColor?: string;
    container?: ViewStyle;
    reasoning?: {
      container?: ViewStyle;
      rule?: ViewStyle;
      header?: ViewStyle;
      title?: TextStyle;
      summary?: TextStyle;
      panel?: ViewStyle;
    };
    toolCall?: {
      container?: ViewStyle;
      title?: TextStyle;
      detail?: TextStyle;
      duration?: TextStyle;
      /** What a call the person declined shows in place of its row. */
      declined?: ViewStyle;
      declinedText?: TextStyle;
    };
    approvalCard?: {
      container?: ViewStyle;
      title?: TextStyle;
      message?: TextStyle;
      allowButton?: ViewStyle;
      allowButtonText?: TextStyle;
      declineButton?: ViewStyle;
      declineButtonText?: TextStyle;
      failure?: TextStyle;
      argumentsToggle?: ViewStyle;
      argumentsLabel?: TextStyle;
      argumentsPanel?: ViewStyle;
      argumentsText?: TextStyle;
    };
    authorizationCard?: {
      container?: ViewStyle;
      title?: TextStyle;
      message?: TextStyle;
      outcome?: TextStyle;
      connectButton?: ViewStyle;
      connectButtonText?: TextStyle;
      declineButton?: ViewStyle;
      declineButtonText?: TextStyle;
      failure?: TextStyle;
    };
    unsupported?: {
      container?: ViewStyle;
      text?: TextStyle;
    };
  };
  /**
   * `MessageList`: the list of turns, the spinner while older messages load, and the button back
   * to the latest message. Optional, so a hand-built `AgentTheme` without it keeps type-checking.
   */
  conversation?: {
    /** The spinner while older messages load. */
    loadingIndicator?: string;
    /** The button back to the latest message. */
    scrollButtonBackground?: string;
    scrollButtonBorder?: string;
    scrollButtonIcon?: string;
    container?: ViewStyle;
    /** The list's content: the turns, with the room around them. */
    content?: ViewStyle;
    /** What shows while there are no messages. */
    empty?: ViewStyle;
    loadingOlder?: ViewStyle;
    scrollButton?: ViewStyle;
    /** The view around each message, and around what ends the latest turn. */
    row?: ViewStyle;
  };
  /**
   * Icons of your own for the agent replies' views, by name, over `defaultAIIcons`. Kept as they
   * are when themes merge.
   */
  icons?: Partial<AIIcons>;
  /**
   * The person's and the agent's messages, what they carry, and the actions under a reply.
   * Optional, so a hand-built `AgentTheme` without it keeps type-checking.
   */
  message?: {
    /** The person's bubble. */
    userMessageBackground?: string;
    userMessageText?: string;
    /** The icons of the actions under a reply. */
    messageAction?: string;
    /** A file's card, and the tile with its type's icon. */
    attachmentBackground?: string;
    attachmentBorder?: string;
    attachmentIcon?: string;
    attachmentIconBackground?: string;
    attachmentName?: string;
    attachmentDetails?: string;
    /** What an image shows while it loads, or when it can't. */
    attachmentImagePlaceholder?: string;
    userMessage?: {
      container?: ViewStyle;
      attachments?: ViewStyle;
      bubble?: ViewStyle;
      text?: TextStyle;
      editButton?: ViewStyle;
    };
    assistantMessage?: {
      container?: ViewStyle;
      attachments?: ViewStyle;
    };
    attachment?: {
      image?: ImageStyle;
      file?: ViewStyle;
      fileIcon?: ViewStyle;
      fileName?: TextStyle;
      fileDetails?: TextStyle;
    };
    /** The photos and videos the person sent, above their message's text. */
    media?: {
      container?: ViewStyle;
      image?: ImageStyle;
      /** What counts them under a stack of them. */
      count?: TextStyle;
      /** The round button over a video that plays and pauses it. */
      playButton?: ViewStyle;
      /** A video's length, on its corner. */
      badge?: ViewStyle;
      badgeText?: TextStyle;
    };
    /** The photos and videos over the whole screen. */
    mediaViewer?: {
      container?: ViewStyle;
      image?: ImageStyle;
      button?: ViewStyle;
      title?: ViewStyle;
      name?: TextStyle;
      position?: TextStyle;
    };
    replyActions?: {
      container?: ViewStyle;
      button?: ViewStyle;
    };
    /** The ‹ i/n › switcher between a message's versions, on a reply or the person's message. */
    branchSwitcher?: {
      container?: ViewStyle;
      button?: ViewStyle;
      position?: TextStyle;
    };
    /** The pages a reply cites, as chips in a row. */
    sources?: {
      container?: ViewStyle;
      item?: ViewStyle;
      title?: TextStyle;
      host?: TextStyle;
    };
  };
  /**
   * The composer's chat options: the agent actions in its attach menu, and the chip of the one picked. Optional,
   * so a hand-built `AgentTheme` without it keeps type-checking.
   */
  chatOptions?: {
    /** The picked option's chip. */
    chipBackground?: string;
    chipText?: string;
    /** An option's description in the menu. */
    descriptionText?: string;
    /** An option's title in the menu. */
    titleText?: string;
    list?: ViewStyle;
    item?: ViewStyle;
    itemIcon?: ViewStyle;
    itemTitle?: TextStyle;
    itemDescription?: TextStyle;
    chip?: ViewStyle;
    chipIcon?: ViewStyle;
    chipTitle?: TextStyle;
    chipRemoveButton?: ViewStyle;
  };
  /**
   * `SuggestionCardDeck`: the starters of an empty conversation, as cards. The colors are the
   * design's; the styles go over the parts' own. Optional, as above.
   */
  suggestions?: {
    background?: string;
    border?: string;
    title?: string;
    description?: string;
    iconBackground?: string;
    /** The border of a card's button, for its `actionTitle`. */
    actionBorder?: string;
    /** The title of a card's button. */
    actionTitle?: string;
    stack?: ViewStyle;
    list?: ViewStyle;
    card?: ViewStyle;
    iconTile?: ViewStyle;
    titleText?: TextStyle;
    descriptionText?: TextStyle;
    /** A card's button. */
    action?: ViewStyle;
    actionTitleText?: TextStyle;
  };
  /**
   * A voice call: `VoiceView`, `VoiceCallBar`, `useVoicePermission`'s dialog, and the line a call
   * leaves in the conversation. Optional, as above.
   */
  voice?: {
    /** Over the call: its title and how long it has lasted. */
    header?: ViewStyle;
    title?: TextStyle;
    status?: TextStyle;
    caption?: ViewStyle;
    captionText?: TextStyle;
    /** What says that something waits in the chat. */
    chatPrompt?: ViewStyle;
    chatPromptText?: TextStyle;
    controls?: ViewStyle;
    /** The round buttons under the call. */
    button?: ViewStyle;
    /** How much waits in the chat, on the chat button. */
    badge?: ViewStyle;
    badgeText?: TextStyle;
    /** The call over the chat. */
    bar?: ViewStyle;
    barTitle?: TextStyle;
    barStatus?: TextStyle;
    barButton?: ViewStyle;
    /** The line a call leaves in the conversation once it is over. */
    callStatus?: ViewStyle;
    callStatusText?: TextStyle;
    dialog?: ViewStyle;
    dialogTitle?: TextStyle;
    dialogDescription?: TextStyle;
    dialogButton?: ViewStyle;
    dialogButtonText?: TextStyle;
  };
  /**
   * `AgentHistoryView`: the past conversations, and `AgentHistoryMenuButton`'s menu and dialogs.
   * Optional, as above.
   */
  history?: {
    container?: ViewStyle;
    header?: ViewStyle;
    title?: TextStyle;
    /** The round buttons: New chat, and the two for the conversation's header. */
    button?: ViewStyle;
    search?: ViewStyle;
    searchInput?: TextStyle;
    groupTitle?: TextStyle;
    row?: ViewStyle;
    /** The row of the conversation on screen, over `row`. */
    selectedRow?: ViewStyle;
    rowTitle?: TextStyle;
    /** What shows without any conversations to list. */
    note?: ViewStyle;
    noteTitle?: TextStyle;
    noteDescription?: TextStyle;
    footer?: ViewStyle;
    menu?: ViewStyle;
    menuItem?: ViewStyle;
    menuItemLabel?: TextStyle;
    dialog?: ViewStyle;
    dialogTitle?: TextStyle;
    dialogDescription?: TextStyle;
    dialogInput?: TextStyle;
    dialogButton?: ViewStyle;
    dialogButtonText?: TextStyle;
  };
  /** The UI the agent generates for a reply, in place of its text. Optional, as above. */
  generatedUI?: {
    /** What a reply's generated UI sits in, as wide as the reply. */
    container?: ViewStyle;
  };
  /**
   * A2UI's basic catalog, from the `./a2ui` entry point: its colors, over ones from the theme's own,
   * and the look of its parts. Optional, as above.
   */
  a2ui?: {
    colors?: {
      /** Primary buttons, chosen chips and tabs, links and the slider. */
      accent?: string;
      /** Text on the accent. */
      onAccent?: string;
      text?: string;
      secondaryText?: string;
      /** Inputs and chips. */
      surface?: string;
      /** Cards, default buttons and placeholders. */
      subtleSurface?: string;
      border?: string;
      /** What a check found, and the border of the input it found it in. */
      error?: string;
    };
    /** What a reply's surfaces sit in, one under another. */
    surfaces?: ViewStyle;
    card?: ViewStyle;
    button?: ViewStyle;
    buttonText?: TextStyle;
    input?: TextStyle;
    label?: TextStyle;
    chip?: ViewStyle;
    chipText?: TextStyle;
    tab?: ViewStyle;
    tabText?: TextStyle;
    divider?: ViewStyle;
    caption?: TextStyle;
    image?: ImageStyle;
  };
};
