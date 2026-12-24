import { useMessageComposerState } from '@stream-io/stream-agents/react';
import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { FADE_IN, FADE_OUT, SETTLE } from '../internal/motion';
import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n/index';
import { useAgentTheme } from '../theme/context';
import { SelectedChatOptionChip } from './chat-options/SelectedChatOptionChip';
import { EditingMessageChip } from './EditingMessageChip';
import { SelectedAttachmentsRow } from './SelectedAttachmentsRow';
import type { ComposerInputParams } from './composer-factory/types';
import { ComposerPrimaryButton } from './ComposerButtons';

/** How tall the photos and text grow before they scroll inside the pill. */
const SCROLL_AREA_MAX_HEIGHT = Platform.select({
  // Eight lines, and the room above them.
  ios: 8 * primitives.typographyLineHeightNormal + primitives.spacingSm,
  // Six.
  default: 6 * primitives.typographyLineHeightNormal + primitives.spacingSm,
});

/**
 * Where the person writes, inside the composer's pill: on one line while it is empty and not
 * focused, else the photos and files they picked, that they are editing a question and the way to
 * ask they chose above the text, growing with it until it scrolls, and the buttons in a row under
 * them. The main button sends, stops the agent while it answers, or starts voice mode while there
 * is nothing to send.
 */
export const MessageComposerInputView = ({
  composer,
  disabled,
  isAnswering: answering,
  leading,
  onRetryAttachment,
  onSend,
  onStartVoice,
  onStop,
  placeholder,
  trailing,
}: ComposerInputParams) => {
  const { t } = useAgentTranslation();
  const {
    composer: {
      caret,
      inputPill,
      placeholder: placeholderColor,
      text: textColor,
      textInput,
    },
  } = useAgentTheme();
  const { attachments, editing, selectedChatOption, text } =
    useMessageComposerState(composer);
  const inputRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const contentHeight = useRef(0);
  const [focused, setFocused] = useState(false);
  // On iOS, keyboard-controller applies its keyboard values once when the keyboard starts moving,
  // and Reanimated holds them back while a React commit is in flight, so they land late and the
  // list and composer jump. The focus and blur re-renders wait for the keyboard and land a frame
  // later. See
  // https://kirillzyusko.github.io/react-native-keyboard-controller/docs/api/components/keyboard-chat-scroll-view#missing-animations-on-ios-new-arch-only
  const keyboardShown = useRef(Keyboard.isVisible());
  const growOnKeyboard = useRef(false);
  const collapseOnKeyboard = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const show = Keyboard.addListener('keyboardWillShow', () => {
      keyboardShown.current = true;
      if (!growOnKeyboard.current) return;
      growOnKeyboard.current = false;
      requestAnimationFrame(() => setFocused(true));
    });
    const hide = Keyboard.addListener('keyboardWillHide', () => {
      keyboardShown.current = false;
      if (!collapseOnKeyboard.current) return;
      collapseOnKeyboard.current = false;
      requestAnimationFrame(() => setFocused(false));
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const pending = attachments.some(({ status }) => status !== undefined);
  const canSend =
    !disabled &&
    !pending &&
    (text.trim() !== '' || (!editing && attachments.length > 0));
  const hasTray = attachments.length > 0 || !!editing || !!selectedChatOption;
  const stacked = focused || text !== '' || hasTray;

  const isEditing = !!editing;
  useEffect(() => {
    if (!isEditing) return;
    if (Platform.OS === 'ios') {
      inputRef.current?.setNativeProps({ text: composer.getSnapshot().text });
    }
    inputRef.current?.focus();
  }, [composer, isEditing]);

  useEffect(
    () =>
      composer.onFocus(() => {
        if (Platform.OS === 'ios') {
          inputRef.current?.setNativeProps({
            text: composer.getSnapshot().text,
          });
        }
        inputRef.current?.focus();
      }),
    [composer],
  );

  useEffect(() => {
    if (Platform.OS === 'ios' && text === '') {
      inputRef.current?.setNativeProps({ text: '' });
    }
  }, [text]);

  // Inline, the text sits between the plus and the buttons, so it makes room for what they take.
  const [leadingWidth, setLeadingWidth] = useState<number>();
  const [actionsWidth, setActionsWidth] = useState<number>();
  const measured = leadingWidth !== undefined && actionsWidth !== undefined;
  // From the frame after they are measured, so the text doesn't move into place as it shows.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!measured || settled) return;
    const frame = requestAnimationFrame(() => setSettled(true));
    return () => cancelAnimationFrame(frame);
  }, [measured, settled]);

  // The plus and the buttons keep their corners in both layouts, and the text keeps its place in
  // the tree, so nothing remounts as the composer goes from one line to two rows: the text keeps
  // the focus and the keyboard, and each part moves to where it goes.
  return (
    <View style={inputPill}>
      <Animated.ScrollView
        keyboardShouldPersistTaps="handled"
        layout={SETTLE}
        onContentSizeChange={(_, height) => {
          const grew = height > contentHeight.current;
          contentHeight.current = height;
          if (focused && grew)
            scrollRef.current?.scrollToEnd({ animated: false });
        }}
        ref={scrollRef}
        scrollEnabled={stacked}
        style={[styles.scrollArea, hasTray && styles.scrollAreaWithTray]}
      >
        {stacked && hasTray ? (
          <Animated.View
            entering={FADE_IN}
            exiting={FADE_OUT}
            layout={SETTLE}
            style={styles.tray}
          >
            <SelectedAttachmentsRow
              attachments={attachments}
              onRemove={(id) => composer.removeAttachment(id)}
              onRetry={onRetryAttachment}
            />
            {editing ? (
              <Animated.View
                entering={FADE_IN}
                exiting={FADE_OUT}
                layout={SETTLE}
              >
                <EditingMessageChip onCancel={() => composer.cancelEditing()} />
              </Animated.View>
            ) : null}
            {selectedChatOption ? (
              <Animated.View
                entering={FADE_IN}
                exiting={FADE_OUT}
                layout={SETTLE}
              >
                <SelectedChatOptionChip
                  onRemove={() => composer.selectChatOption(undefined)}
                  option={selectedChatOption}
                />
              </Animated.View>
            ) : null}
          </Animated.View>
        ) : null}
        <Animated.View
          {...(settled ? { layout: SETTLE } : {})}
          style={
            stacked
              ? styles.textArea
              : [
                  styles.textInline,
                  {
                    marginEnd: actionsWidth ?? 0,
                    marginStart: leadingWidth ?? 0,
                  },
                ]
          }
        >
          <TextInput
            accessibilityLabel={t(
              'composer.input.accessibilityLabel',
              'Message',
            )}
            editable={!disabled}
            multiline
            onBlur={() => {
              growOnKeyboard.current = false;
              if (Platform.OS !== 'ios') {
                setFocused(false);
              } else if (keyboardShown.current) {
                collapseOnKeyboard.current = true;
              } else {
                requestAnimationFrame(() => setFocused(false));
              }
            }}
            onChangeText={(next) => composer.setText(next)}
            onFocus={() => {
              collapseOnKeyboard.current = false;
              if (Platform.OS !== 'ios') {
                setFocused(true);
              } else if (keyboardShown.current) {
                requestAnimationFrame(() => setFocused(true));
              } else {
                growOnKeyboard.current = true;
              }
            }}
            placeholder={placeholder}
            placeholderTextColor={placeholderColor}
            ref={inputRef}
            scrollEnabled={false}
            selectionColor={caret}
            style={[styles.textInput, { color: textColor }, textInput]}
            testID="ai-composer-input"
            underlineColorAndroid="transparent"
            value={text}
          />
        </Animated.View>
      </Animated.ScrollView>
      {stacked ? <View style={styles.actionsRow} /> : null}
      <Animated.View
        layout={SETTLE}
        onLayout={({ nativeEvent }) =>
          setLeadingWidth(nativeEvent.layout.width)
        }
        style={styles.leadingCorner}
      >
        {leading}
      </Animated.View>
      <Animated.View
        layout={SETTLE}
        onLayout={({ nativeEvent }) =>
          setActionsWidth(nativeEvent.layout.width)
        }
        style={styles.actionsCorner}
      >
        {trailing}
        <ComposerPrimaryButton
          canSend={canSend}
          disabled={disabled || pending}
          isAnswering={answering}
          onSend={onSend}
          onStartVoice={onStartVoice}
          onStop={onStop}
        />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  actionsCorner: {
    alignItems: 'center',
    bottom: 0,
    end: 0,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    paddingEnd: primitives.spacingXs,
    position: 'absolute',
  },
  actionsRow: { height: 48 },
  leadingCorner: { bottom: 0, position: 'absolute', start: 0 },
  scrollArea: { flexGrow: 0, maxHeight: SCROLL_AREA_MAX_HEIGHT },
  // The tray's own padding on top, or a line of text is cut off under a file with a Retry.
  scrollAreaWithTray: {
    maxHeight: SCROLL_AREA_MAX_HEIGHT + primitives.spacingXs,
  },
  textArea: {
    marginHorizontal: primitives.spacingMd,
    marginTop: primitives.spacingSm,
  },
  textInline: { marginVertical: primitives.spacingSm },
  textInput: {
    fontSize: primitives.typographyFontSizeMd,
    lineHeight: primitives.typographyLineHeightNormal,
    paddingHorizontal: 0,
    paddingVertical: 2,
  },
  tray: {
    gap: primitives.spacingXxs,
    paddingHorizontal: primitives.spacingXs,
    paddingTop: primitives.spacingXs,
  },
});
