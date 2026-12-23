import type { KeyboardEvent } from 'react';

/**
 * Whether a key is an input method's own, such as one choosing a word. Safari sends the last one
 * once the choice is made, with code 229.
 */
export const isInputMethodKey = ({ keyCode, nativeEvent }: KeyboardEvent) =>
  nativeEvent.isComposing || keyCode === 229;
