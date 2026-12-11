import { primitives } from './tokens';

/** The size code is drawn at. */
export const CODE_FONT_SIZE = primitives.typographyFontSizeXs;

/** The line height Android's native code view draws code of `fontSize` with. */
export const androidCodeLineHeight = (fontSize: number) => fontSize + 4;
