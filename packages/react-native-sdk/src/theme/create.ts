import { darkColors, lightColors } from '../tokens/StreamTokens';
import type { AgentColors, AgentTheme } from './types';

export const shapes = {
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

/**
 * The colors of the conversation's parts that the design sets, each with the palette color it is
 * drawn as. A style that changes that palette color, such as for dark mode, changes the part too,
 * unless it sets the part's own.
 */
export const PALETTE_COLORED_PARTS = [
  ['conversation', 'loadingIndicator', 'textSecondary'],
  ['conversation', 'scrollButtonBackground', 'backgroundCoreElevation1'],
  ['conversation', 'scrollButtonBorder', 'borderCoreDefault'],
  ['conversation', 'scrollButtonIcon', 'textPrimary'],
  ['message', 'userMessageBackground', 'messageBubbleBgOutgoing'],
  ['message', 'userMessageText', 'messageBubbleTextOutgoing'],
  ['message', 'messageAction', 'textSecondary'],
  ['messageParts', 'successColor', 'accentSuccess'],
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

const createAgentTheme = (
  colors: AgentColors,
  { spinnerColor }: { spinnerColor?: string } = {},
): AgentTheme => {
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
      attachmentFile: {},
      attachmentFileName: {},
      attachmentFileDetails: {},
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
      ...(spinnerColor ? { spinnerColor } : {}),
      container: {},
      reasoning: {
        container: {},
        rule: {},
        header: {},
        title: {},
        summary: {},
        panel: {},
      },
      toolCall: {
        container: {},
        title: {},
        detail: {},
        duration: {},
        declined: {},
        declinedText: {},
      },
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
      media: { container: {}, image: {}, count: {} },
      mediaViewer: {
        container: {},
        image: {},
        button: {},
        title: {},
        name: {},
        position: {},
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
    history: {
      container: {},
      header: {},
      title: {},
      button: {},
      search: {},
      searchInput: {},
      groupTitle: {},
      row: {},
      selectedRow: {},
      rowTitle: {},
      note: {},
      noteTitle: {},
      noteDescription: {},
      footer: {},
      menu: {},
      menuItem: {},
      menuItemLabel: {},
      dialog: {},
      dialogTitle: {},
      dialogDescription: {},
      dialogInput: {},
      dialogButton: {},
      dialogButtonText: {},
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
export const darkAgentTheme = createAgentTheme(darkColors, {
  spinnerColor: darkColors.textPrimary,
});
