import { Dimensions, Platform, StyleSheet } from 'react-native';

import { primitives } from '../internal/tokens';
import type { AgentTheme } from '../theme/types';

// The answer's text, from the design tokens: 17 on iOS and 16 on Android.
const BODY_SIZE = primitives.typographyFontSizeMd;

const LIST_MARKER_WIDTH = 24;

const HEADING_LARGE = {
  fontSize: primitives.typographyFontSizeLg,
  fontWeight: '600',
  lineHeight: primitives.typographyLineHeightRelaxed,
} as const;

const HEADING_MEDIUM = {
  fontSize: BODY_SIZE,
  fontWeight: '600',
  lineHeight: primitives.typographyLineHeightNormal,
} as const;

const HEADING_SMALL = {
  fontSize: primitives.typographyFontSizeSm,
  fontWeight: '600',
  lineHeight: primitives.typographyLineHeightNormal,
} as const;

export const getLocalStyles = (theme: AgentTheme) => {
  const colors = theme.colors;

  return StyleSheet.create({
    autolink: {
      color: colors.accentPrimary,
    },
    bgImage: {
      bottom: 0,
      flex: 1,
      left: 0,
      position: 'absolute',
      right: 0,
      top: 0,
    },
    bgImageView: {
      flex: 1,
      overflow: 'hidden',
    },
    blockQuoteSection: {
      flexDirection: 'row',
      padding: 8,
    },
    blockQuoteSectionBar: {
      backgroundColor: colors.borderCoreDefault,
      height: null,
      marginRight: 8,
      width: 2,
    },
    blockQuoteText: {
      color: colors.textSecondary,
    },
    codeBlock: {
      backgroundColor: colors.backgroundCoreSurfaceDefault,
      fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
      fontWeight: '500',
      color: colors.textPrimary,
      paddingLeft: 8,
      fontSize: primitives.typographyFontSizeXs,
      lineHeight: primitives.typographyLineHeightTight,
    },
    codeBlockWrapper: {
      backgroundColor: colors.backgroundCoreSurfaceDefault,
      borderRadius: 8,
      padding: 12,
    },
    codeBlockContainer: {
      flexDirection: 'row',
    },
    codeBlockLineNumberGutter: {
      flexDirection: 'column',
      color: colors.textPrimary,
    },
    codeBlockLineNumberCell: {
      fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
      color: colors.textTertiary,
      fontSize: primitives.typographyFontSizeXs,
      lineHeight: primitives.typographyLineHeightTight,
    },
    codeBlockHeaderContainer: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    codeBlockHeaderTitle: {
      fontSize: primitives.typographyFontSizeXs,
      color: colors.textTertiary,
      fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    },
    del: {
      textDecorationLine: 'line-through',
      textDecorationStyle: 'solid',
    },
    em: {
      fontStyle: 'italic',
    },
    heading: HEADING_SMALL,
    heading1: HEADING_LARGE,
    heading2: HEADING_MEDIUM,
    heading3: HEADING_SMALL,
    heading4: HEADING_SMALL,
    heading5: HEADING_SMALL,
    heading6: HEADING_SMALL,
    hr: {
      backgroundColor: colors.borderCoreDefault,
      height: 1,
    },
    image: {
      alignSelf: 'center',
      height: 200,
      resizeMode: 'contain',
      width: Dimensions.get('window').width - 30,
    },
    imageBox: {
      flex: 1,
      resizeMode: 'cover',
    },
    inlineCode: {
      backgroundColor: colors.backgroundCoreSurfaceSubtle,
      borderColor: colors.borderCoreDefault,
      borderRadius: 3,
      borderWidth: 1,
      color: colors.accentError,
      fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
      fontWeight: '500',
      fontSize: primitives.typographyFontSizeSm,
      padding: 3,
      paddingHorizontal: 5,
    },
    list: {},
    listItem: {
      flexDirection: 'row',
    },
    listItemBullet: {
      color: colors.textPrimary,
      fontSize: BODY_SIZE,
      lineHeight: primitives.typographyLineHeightNormal,
      minWidth: LIST_MARKER_WIDTH,
      textAlign: 'center',
    },
    listItemNumber: {
      color: colors.textPrimary,
      fontSize: BODY_SIZE,
      lineHeight: primitives.typographyLineHeightNormal,
      minWidth: LIST_MARKER_WIDTH,
    },
    listItemText: {
      flexShrink: 1,
    },
    listRow: {
      flexDirection: 'row',
    },
    mentions: {
      color: colors.accentPrimary,
      fontWeight: '700',
    },
    noMargin: {
      marginBottom: 0,
      marginTop: 0,
    },
    paragraph: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'flex-start',
    },
    paragraphWithImage: {
      alignItems: 'flex-start',
      flex: 1,
      justifyContent: 'flex-start',
    },
    strong: {
      fontWeight: 'bold',
    },
    sublist: {
      paddingLeft: 10,
      width: Dimensions.get('window').width - 60,
    },
    table: {
      borderColor: colors.borderCoreDefault,
      borderRadius: 3,
      borderWidth: 1,
      flex: 1,
      flexDirection: 'row',
    },
    tableHeader: {
      backgroundColor: colors.backgroundCoreSurfaceDefault,
      flexDirection: 'row',
      justifyContent: 'space-around',
    },
    tableHeaderCell: {
      color: colors.textPrimary,
      fontWeight: '500',
      padding: 5,
    },
    tableRow: {
      alignItems: 'center',
      borderColor: colors.borderCoreDefault,
      flexDirection: 'row',
      justifyContent: 'space-around',
    },
    tableRowCell: {
      borderColor: colors.borderCoreDefault,
      flex: 1,
      padding: 5,
    },
    tableRowLast: {
      borderColor: 'transparent',
    },
    text: {
      color: colors.textPrimary,
      fontSize: BODY_SIZE,
      lineHeight: primitives.typographyLineHeightNormal,
    },
    textRow: {
      flexDirection: 'row',
    },
    u: {
      borderBottomWidth: 1,
      borderColor: colors.textSecondary,
    },
    url: {
      color: colors.accentPrimary,
    },
    view: {
      alignSelf: 'stretch',
      gap: primitives.spacingSm,
    },
  });
};
