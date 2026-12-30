import { Platform } from 'react-native';

import type { AgentColors } from '../theme/types';

/**
 * The color of a raised view's shadow. Android draws it from the view's elevation and this color
 * alone, so it takes the theme's, whose opacity is the shadow's strength. iOS multiplies the color
 * by the view's `shadowOpacity`, which already is the design's, so there it is black.
 */
export const shadowColorOf = (colors: AgentColors): string =>
  Platform.OS === 'android' ? colors.shadowColor : '#000000';
