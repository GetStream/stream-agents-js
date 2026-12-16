import React, {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
} from 'react';
import type { ImageStyle, TextStyle, ViewStyle } from 'react-native';
import { isRecord } from '@stream-io/stream-agents/react';

import type { AIIcons } from './icons';
import type { MarkdownStyle } from './markdown/types';
import { darkColors, lightColors } from './tokens/StreamTokens';

/**
 * The design system's colors that the views are drawn in, by their names there, from
 * `tokens/StreamTokens`. Every part's color is one of these unless a style sets the part's own.
 */
export type AgentColors = typeof lightColors;

const shapes = {
  /** The composer's pill. */
  composer: 24,
  /** The person's message. */
  userBubble: 20,
  /** A tool call's card, such as its approval. */
  card: 16,
  /** The banner across the conversation, such as while it is offline. */
  banner: 0,
  /** A caption under the voice visualization. */
  captionBand: 8,
  /** The attach menu over the composer's plus. */
  menu: 24,
};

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
    /** The photos picked, in a row that scrolls sideways. */
    attachments: ViewStyle;
    attachmentImage: ImageStyle;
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

/**
 * The colors of the conversation's parts that the design sets, each with the palette color it is
 * drawn as. A style that changes that palette color, such as for dark mode, changes the part too,
 * unless it sets the part's own.
 */
const PALETTE_COLORED_PARTS = [
  ['conversation', 'loadingIndicator', 'textSecondary'],
  ['conversation', 'scrollButtonBackground', 'backgroundCoreElevation1'],
  ['conversation', 'scrollButtonBorder', 'borderCoreDefault'],
  ['conversation', 'scrollButtonIcon', 'textPrimary'],
  ['message', 'userMessageBackground', 'backgroundCoreSurfaceDefault'],
  ['message', 'userMessageText', 'textPrimary'],
  ['message', 'messageAction', 'textSecondary'],
  ['message', 'attachmentBackground', 'backgroundCoreElevation1'],
  ['message', 'attachmentBorder', 'borderCoreDefault'],
  ['message', 'attachmentIcon', 'textOnAccent'],
  ['message', 'attachmentIconBackground', 'accentPrimary'],
  ['message', 'attachmentName', 'textPrimary'],
  ['message', 'attachmentDetails', 'textSecondary'],
  ['message', 'attachmentImagePlaceholder', 'backgroundCoreSurfaceSubtle'],
  ['composer', 'background', 'backgroundCoreElevation1'],
  ['composer', 'border', 'borderCoreDefault'],
  ['composer', 'text', 'textPrimary'],
  ['composer', 'placeholder', 'textTertiary'],
  ['composer', 'icon', 'textPrimary'],
  ['composer', 'caret', 'systemCaret'],
  ['composer', 'secondaryButtonBackground', 'backgroundCoreSurfaceDefault'],
  ['composer', 'primaryButtonBackground', 'accentPrimary'],
  ['composer', 'primaryButtonIcon', 'textOnAccent'],
  ['composer', 'disabledButtonBackground', 'backgroundCoreSurfaceDefault'],
  ['composer', 'disabledButtonIcon', 'textDisabled'],
  ['composer', 'removeControlBackground', 'controlRemoveControlBg'],
  ['composer', 'removeControlBorder', 'controlRemoveControlBorder'],
  ['composer', 'removeControlIcon', 'controlRemoveControlIcon'],
  ['composer', 'waveform', 'textTertiary'],
  ['composer', 'backdrop', 'backgroundCoreApp'],
  ['chatOptions', 'chipBackground', 'backgroundCoreElevation1'],
  ['chatOptions', 'chipText', 'accentPrimary'],
  ['chatOptions', 'descriptionText', 'textSecondary'],
  ['chatOptions', 'titleText', 'textPrimary'],
  ['suggestions', 'background', 'backgroundCoreElevation1'],
  ['suggestions', 'border', 'borderCoreDefault'],
  ['suggestions', 'title', 'textPrimary'],
  ['suggestions', 'description', 'textSecondary'],
  ['suggestions', 'iconBackground', 'accentPrimarySubtle'],
  ['suggestions', 'actionBorder', 'buttonSecondaryBorder'],
  ['suggestions', 'actionTitle', 'buttonSecondaryText'],
] as const satisfies readonly (readonly [
  keyof AgentTheme,
  string,
  keyof AgentColors,
])[];

const createAgentTheme = (colors: AgentColors): AgentTheme => {
  const theme: AgentTheme = {
    colors,
    shapes,
    markdown: {
      autolink: {},
      blockQuoteSection: {},
      blockQuoteSectionBar: {},
      blockQuoteText: {},
      strong: {},
      codeBlock: {},
      codeBlockWrapper: {},
      codeBlockContainer: {},
      codeBlockHeaderContainer: {},
      codeBlockHeaderTitle: {},
      em: {},
      heading: {},
      heading1: {},
      heading2: {},
      heading3: {},
      heading4: {},
      heading5: {},
      heading6: {},
      hr: {},
      inlineCode: {},
      br: {},
      list: {},
      listItem: {},
      listItemBullet: {},
      listItemNumber: {},
      listItemText: {},
      listRow: {},
      sublist: {},
      url: {},
      noMargin: {},
      paragraph: {},
      paragraphCenter: {},
      del: {},
      text: {},
      table: {},
      tableRow: {},
      tableRowCell: {},
      tableHeader: {},
      tableHeaderCell: {},
    },
    composer: {
      container: {},
      containerRow: {},
      inputPillContainer: {},
      inputPill: {},
      textInput: {},
      trailing: {},
      roundButton: {},
      attachments: {},
      attachmentImage: { borderColor: colors.borderCoreOpacitySubtle },
      attachmentRemoveButton: {},
      menu: {},
      menuItem: {},
      menuItemLabel: {},
      menuDivider: {},
      dictation: {},
      transcribing: {},
      notice: {},
      noticeText: {},
    },
    aiTypingIndicatorView: {
      text: {},
    },
    voiceVisualization: {
      colors: [colors.accentPrimary],
    },
    messageParts: {
      successColor: '#20E070',
      container: {},
      reasoning: {
        container: {},
        rule: {},
        header: {},
        title: {},
        summary: {},
        panel: {},
      },
      toolCall: { container: {}, title: {}, detail: {}, duration: {} },
      approvalCard: {
        container: {},
        title: {},
        message: {},
        allowButton: {},
        allowButtonText: {},
        declineButton: {},
        declineButtonText: {},
        failure: {},
        argumentsToggle: {},
        argumentsLabel: {},
        argumentsPanel: {},
        argumentsText: {},
      },
      authorizationCard: {
        container: {},
        title: {},
        message: {},
        outcome: {},
        connectButton: {},
        connectButtonText: {},
        declineButton: {},
        declineButtonText: {},
        failure: {},
      },
      unsupported: { container: {}, text: {} },
    },
    conversation: {
      container: {},
      content: {},
      empty: {},
      loadingOlder: {},
      scrollButton: {},
      row: {},
    },
    message: {
      userMessage: {
        container: {},
        attachments: {},
        bubble: {},
        text: {},
        editButton: {},
      },
      assistantMessage: { container: {}, attachments: {} },
      attachment: {
        image: {},
        file: {},
        fileIcon: {},
        fileName: {},
        fileDetails: {},
      },
      replyActions: { container: {}, button: {} },
      branchSwitcher: { container: {}, button: {}, position: {} },
      sources: { container: {}, item: {}, title: {}, host: {} },
    },
    chatOptions: {
      list: {},
      item: {},
      itemIcon: {},
      itemTitle: {},
      itemDescription: {},
      chip: {},
      chipIcon: {},
      chipTitle: {},
      chipRemoveButton: {},
    },
    suggestions: {
      stack: {},
      list: {},
      card: {},
      iconTile: {},
      titleText: {},
      descriptionText: {},
      action: {},
      actionTitleText: {},
    },
    generatedUI: {
      container: {},
    },
    a2ui: {
      colors: {},
      surfaces: {},
      card: {},
      button: {},
      buttonText: {},
      input: {},
      label: {},
      chip: {},
      chipText: {},
      tab: {},
      tabText: {},
      divider: {},
      caption: {},
      image: {},
    },
  };
  const sections = theme as unknown as Record<
    (typeof PALETTE_COLORED_PARTS)[number][0],
    Record<string, unknown>
  >;
  for (const [section, part, color] of PALETTE_COLORED_PARTS) {
    sections[section][part] = colors[color];
  }
  return theme;
};

/** The views' look in the light, which they use without an `AgentThemeProvider`. */
export const defaultAgentTheme = createAgentTheme(lightColors);

/**
 * The views' look in the dark. The views don't switch on their own: give it to an
 * `AgentThemeProvider` when the app is dark.
 *
 * ```tsx
 * const scheme = useColorScheme();
 * <AgentThemeProvider theme={scheme === 'dark' ? darkAgentTheme : defaultAgentTheme}>
 * ```
 */
export const darkAgentTheme = createAgentTheme(darkColors);

export type DeepPartial<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

const mergeInto = (
  target: Record<string, unknown>,
  source: Record<string, unknown>,
) => {
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const current = target[key];
    target[key] =
      isRecord(value) && isRecord(current)
        ? mergeInto({ ...current }, value)
        : value;
  }
  return target;
};

/**
 * `theme`, else `defaultAgentTheme`, with `style` over it. The parts drawn in a palette color
 * follow it when `style` changes it, as for dark mode, unless `style` sets the part's own. Icons
 * are components, so they are carried over as they are rather than merged.
 */
export const mergeAgentTheme = (
  style: DeepPartial<AgentTheme> | undefined,
  theme: AgentTheme = defaultAgentTheme,
): AgentTheme => {
  const { icons: themeIcons, ...themeRest } = theme;
  const { icons: styleIcons, ...styleRest } = style ?? {};
  const merged = mergeInto(
    { ...themeRest },
    styleRest as Record<string, unknown>,
  ) as unknown as AgentTheme;
  const parts = styleRest as Record<
    string,
    Record<string, unknown> | undefined
  >;
  const sections = merged as unknown as Record<string, Record<string, unknown>>;
  for (const [section, part, color] of PALETTE_COLORED_PARTS) {
    if (
      styleRest.colors?.[color] === undefined ||
      parts[section]?.[part] !== undefined
    )
      continue;
    sections[section] = { ...sections[section], [part]: merged.colors[color] };
  }
  if (themeIcons || styleIcons) {
    merged.icons = { ...themeIcons, ...styleIcons } as Partial<AIIcons>;
  }
  return merged;
};

const AgentThemeContext = createContext<AgentTheme>(defaultAgentTheme);

export type AgentThemeProviderProps = {
  /** The parts of the theme to change, over the nearest provider's theme, else the default. */
  style?: DeepPartial<AgentTheme>;
  /** A whole theme to start from instead of the nearest provider's. */
  theme?: AgentTheme;
  children?: ReactNode;
};

/**
 * Changes how the views inside it look: the counterpart of `AIAppearance` in iOS's
 * `StreamAgentsCore`. Without one, the views use `defaultAgentTheme`.
 *
 * ```tsx
 * <AgentThemeProvider style={{ colors: { accentPrimary: '#7c3aed' } }}>
 *   <AgentSessionView state={state} />
 * </AgentThemeProvider>
 * ```
 */
export const AgentThemeProvider = ({
  children,
  style,
  theme,
}: AgentThemeProviderProps) => {
  const outer = useContext(AgentThemeContext);
  const merged = useMemo(
    () => mergeAgentTheme(style, theme ?? outer),
    [outer, style, theme],
  );
  return (
    <AgentThemeContext.Provider value={merged}>
      {children}
    </AgentThemeContext.Provider>
  );
};

/** The theme the views here use, for a view of the app's own beside them. */
export const useAgentTheme = (): AgentTheme => useContext(AgentThemeContext);
