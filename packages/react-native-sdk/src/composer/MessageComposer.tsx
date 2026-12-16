import type { ImageSource } from '@stream-io/stream-agents';
import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  type ChatOption,
  type ComposerInputParams as CoreComposerInputParams,
  type ComposerInputTrailingParams as CoreComposerInputTrailingParams,
  isAnswering,
  statusShown,
  type TrailingComposerParams as CoreTrailingComposerParams,
  useComposerSend,
  useDictationFlow,
  useMessageComposerState,
  useStateStore,
} from '@stream-io/stream-agents/react';
import {
  type ComponentType,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import Animated, {
  LayoutAnimationConfig,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useDictationAudioLevel } from '../dictation/useDictationAudioLevel';
import { useBottomSafeArea } from '../internal/hooks/useBottomSafeArea';
import {
  ArrowUpIcon,
  type ComposerIconProps,
  MicrophoneIcon,
  PlusIcon,
  RecordingStopIcon,
  WaveformIcon,
  XmarkIcon,
} from '../internal/icons/ComposerIcons';
import { KeyboardStickyView } from '../internal/keyboard';
import {
  FADE_IN,
  FADE_OUT,
  FOLD_SPRING,
  POP_IN,
  POP_OUT,
  SETTLE,
} from '../internal/motion';
import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme';
import {
  type ComposerPickerParams,
  MessageComposerPickerView,
  SelectedChatOptionChip,
} from './ChatOptions';
import { ComposerButton } from './ComposerButton';
import { ComposerNotice } from './ComposerNotice';
import { DictationView } from './DictationView';
import { EditingMessageChip } from './EditingMessageChip';
import { mediaPicker, type PickedPhoto } from './mediaPicker';
import {
  type ComposerAttachment,
  MessageComposerState,
} from './MessageComposerState';
import { loadPhotos } from './photoLoading';
import { photoSources } from './photos';
import { SelectedAttachmentsRow } from './SelectedAttachmentsRow';
import { DICTATION_DENIED, useComposerDictation } from './useComposerDictation';

/** What the `LeadingComposerView` slot renders: the plus, which opens the attach menu. */
export type LeadingComposerParams = {
  /** Opens the attach menu, or closes it while it is open. */
  readonly onTap: () => void;
  /** Whether the attach menu is open: the button then closes it, and shows so. */
  readonly expanded: boolean;
  /** Whether tapping opens a menu. */
  readonly opensMenu: boolean;
  readonly disabled: boolean;
};

/**
 * What the `ComposerInputView` slot renders: what goes in the pill while the person isn't
 * dictating. One line while it is empty and not focused, with `leading` before the text and the
 * buttons after it; else the photos and the text, with the buttons in a row under them.
 */
export type ComposerInputParams =
  CoreComposerInputParams<MessageComposerState> & {
    /** What `LeadingComposerView` renders: the plus. */
    readonly leading: ReactNode;
    /**
     * Starts voice mode, offered on the main button while there is nothing to send. Without it,
     * that button is a send button, which can't be pressed until there is something to send.
     */
    readonly onStartVoice?: (() => void) | undefined;
  };

/** What the `ComposerInputTrailingView` slot renders: the controls before the main button, such as dictation. */
export type ComposerInputTrailingParams =
  CoreComposerInputTrailingParams<MessageComposerState> & {
    /** Starts dictation, where the app has the native dictation module: undefined where it hasn't. */
    readonly onStartDictation?: (() => void) | undefined;
  };

/** What the `TrailingComposerView` slot renders: anything after the pill. */
export type TrailingComposerParams =
  CoreTrailingComposerParams<MessageComposerState>;

/**
 * The views of a `MessageComposer`, one per slot: the counterpart of iOS's
 * `MessageComposerFactory`. Pass the slots to change as `composerFactory`; the rest are
 * `DefaultMessageComposerFactory`'s.
 */
export type MessageComposerFactory = {
  readonly LeadingComposerView: ComponentType<LeadingComposerParams>;
  readonly ComposerInputView: ComponentType<ComposerInputParams>;
  readonly ComposerInputTrailingView: ComponentType<ComposerInputTrailingParams>;
  readonly TrailingComposerView: ComponentType<TrailingComposerParams>;
  readonly ComposerPickerView: ComponentType<ComposerPickerParams>;
};

/** How tall the photos and text grow before they scroll inside the pill. */
const SCROLL_AREA_MAX_HEIGHT = Platform.select({
  // Eight lines, and the room above them.
  ios: 8 * primitives.typographyLineHeightNormal + primitives.spacingSm,
  // Six.
  default: 6 * primitives.typographyLineHeightNormal + primitives.spacingSm,
});

// The plus turns into the X as the circle behind it fills in, on the fold's spring.
const PlusOrClose = ({
  color,
  progress,
}: ComposerIconProps & { readonly progress: SharedValue<number> }) => {
  const {
    composer: { secondaryButtonBackground },
  } = useAgentTheme();
  const circle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(progress.value, 0), 1),
  }));
  const plus = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(1 - progress.value, 0), 1),
    transform: [{ rotate: `${45 * progress.value}deg` }],
  }));
  const close = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(progress.value, 0), 1),
    transform: [{ rotate: `${45 * (progress.value - 1)}deg` }],
  }));
  return (
    <>
      <Animated.View
        style={[
          styles.closeCircle,
          { backgroundColor: secondaryButtonBackground },
          circle,
        ]}
      />
      <Animated.View style={plus}>
        <PlusIcon color={color} />
      </Animated.View>
      <Animated.View style={[styles.closeGlyph, close]}>
        <XmarkIcon color={color} />
      </Animated.View>
    </>
  );
};

/** The plus: it opens the attach menu, and closes it as an X while it is open. */
export const AddAttachmentsButton = ({
  disabled,
  expanded,
  onTap,
}: LeadingComposerParams) => {
  const { t } = useAgentTranslation();
  const progress = useSharedValue(expanded ? 1 : 0);
  useEffect(() => {
    progress.value = withSpring(expanded ? 1 : 0, FOLD_SPRING);
  }, [expanded, progress]);
  const Icon = useMemo(
    () =>
      function AddIcon(props: ComposerIconProps) {
        return <PlusOrClose {...props} progress={progress} />;
      },
    [progress],
  );
  return (
    <ComposerButton
      accessibilityLabel={
        expanded
          ? t('common.close.label', 'Close')
          : t('composer.addAttachments.accessibilityLabel', 'Add attachments')
      }
      accessibilityState={{ expanded }}
      disabled={disabled}
      Icon={Icon}
      leading
      onPress={onTap}
      testID="ai-composer-add"
    />
  );
};

export type ComposerPrimaryButtonProps = {
  /** Whether the agent is answering: the button then stops it. */
  readonly isAnswering: boolean;
  /** Whether there is something to send. */
  readonly canSend: boolean;
  readonly onSend: () => void;
  readonly onStop: () => void;
  /** Starts voice mode, offered while there is nothing to send. */
  readonly onStartVoice?: (() => void) | undefined;
  readonly disabled?: boolean | undefined;
};

/**
 * The composer's main button: stop while the agent answers, send while there is something to
 * send, and otherwise voice mode where it is offered, else a send button that can't be pressed.
 */
export const ComposerPrimaryButton = ({
  canSend,
  disabled = false,
  isAnswering: answering,
  onSend,
  onStartVoice,
  onStop,
}: ComposerPrimaryButtonProps) => {
  const { t } = useAgentTranslation();
  const button = answering ? (
    <ComposerButton
      accessibilityLabel={t('composer.stop.accessibilityLabel', 'Stop')}
      Icon={RecordingStopIcon}
      kind="primary"
      onPress={onStop}
      testID="stop-generating"
    />
  ) : !canSend && onStartVoice && !disabled ? (
    <ComposerButton
      accessibilityLabel={t(
        'composer.startVoice.accessibilityLabel',
        'Start voice mode',
      )}
      Icon={WaveformIcon}
      kind="primary"
      onPress={onStartVoice}
      testID="ai-composer-voice"
    />
  ) : (
    <ComposerButton
      accessibilityLabel={t('composer.send.accessibilityLabel', 'Send')}
      disabled={!canSend}
      Icon={ArrowUpIcon}
      kind="primary"
      onPress={onSend}
      testID="ai-composer-send"
    />
  );
  const shown = answering
    ? 'stop'
    : !canSend && onStartVoice && !disabled
      ? 'voice'
      : 'send';
  return (
    <Animated.View entering={POP_IN} exiting={POP_OUT} key={shown}>
      {button}
    </Animated.View>
  );
};

/**
 * Where the person writes, inside the composer's pill: on one line while it is empty and not
 * focused, else the photos they picked, that they are editing a question and the way to ask
 * they chose above the text, growing with it until it scrolls, and the buttons in a row under
 * them. The main button sends, stops the agent while it answers, or starts voice mode while
 * there is nothing to send.
 */
export const MessageComposerInputView = ({
  composer,
  disabled,
  isAnswering: answering,
  leading,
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
        style={styles.scrollArea}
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
            onBlur={() => setFocused(false)}
            onChangeText={(next) => composer.setText(next)}
            onFocus={() => setFocused(true)}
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

/**
 * The content behind the composer fading into `color`, from its top edge to halfway down, and
 * hidden for `below` more under it: what the keyboard leaves between itself and the composer.
 */
const Backdrop = ({
  below,
  color,
}: {
  readonly below: number;
  readonly color: string;
}) => {
  const id = `composer-backdrop-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={[
          styles.backdropBelow,
          { backgroundColor: color, bottom: -below, height: below },
        ]}
      />
      <Svg
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
        viewBox="0 0 1 1"
      >
        <Defs>
          <LinearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="0.5" stopColor={color} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect fill={`url(#${id})`} height={1} width={1} />
      </Svg>
    </View>
  );
};

/** The microphone before the main button, where the app can dictate. */
export const ComposerDictationButton = ({
  disabled,
  onStartDictation,
}: ComposerInputTrailingParams) => {
  const { t } = useAgentTranslation();
  return onStartDictation ? (
    <Animated.View entering={POP_IN} exiting={POP_OUT}>
      <ComposerButton
        accessibilityLabel={t(
          'composer.dictation.start.accessibilityLabel',
          'Start dictation',
        )}
        disabled={disabled}
        Icon={MicrophoneIcon}
        onPress={onStartDictation}
        testID="ai-composer-dictate"
      />
    </Animated.View>
  ) : null;
};

const Nothing = () => null;

// Defaults that name their views when they render: see DefaultAgentSessionComponentFactory.
/** The views a `MessageComposer` shows unless told otherwise. */
export const DefaultMessageComposerFactory: MessageComposerFactory =
  Object.freeze({
    LeadingComposerView: (props: LeadingComposerParams) => (
      <AddAttachmentsButton {...props} />
    ),
    ComposerInputView: (props: ComposerInputParams) => (
      <MessageComposerInputView {...props} />
    ),
    ComposerInputTrailingView: (props: ComposerInputTrailingParams) => (
      <ComposerDictationButton {...props} />
    ),
    TrailingComposerView: Nothing,
    ComposerPickerView: (props: ComposerPickerParams) => (
      <MessageComposerPickerView {...props} />
    ),
  });

const MAX_ATTACHMENTS = 10;

const attachmentNotice = (
  attachments: readonly ComposerAttachment[],
  full: boolean,
): 'expired' | 'failed' | 'loading' | 'full' | undefined => {
  const has = (status: ComposerAttachment['status']) =>
    attachments.some((attachment) => attachment.status === status);
  return has('expired')
    ? 'expired'
    : has('failed')
      ? 'failed'
      : has('loading')
        ? 'loading'
        : full
          ? 'full'
          : undefined;
};

export type MessageComposerProps = {
  /** The conversation the person writes in. */
  readonly state: AgentSessionState;
  /**
   * What the person is writing, such as to fill it from outside or keep a draft across screens.
   * The composer keeps its own by default.
   */
  readonly composerState?: MessageComposerState | undefined;
  /** The composer's views to change. The rest are `DefaultMessageComposerFactory`'s. */
  readonly composerFactory?: Partial<MessageComposerFactory> | undefined;
  /** The hint in the empty text. `t('composer.input.placeholder', 'Ask anything')` by default. */
  readonly placeholder?: string | undefined;
  /**
   * Whether the person can add photos, with the camera or from the library, where the app has
   * `react-native-image-picker` or `expo-image-picker`. True by default.
   */
  readonly enableAttachments?: boolean | undefined;
  /** The most photos a question is asked with. 10 by default. */
  readonly maxAttachments?: number | undefined;
  /** Whether the person can dictate, where the app has the native dictation module. True by default. */
  readonly enableVoiceDictation?: boolean | undefined;
  /** The language dictation listens for, such as `es-ES`. The device's by default. */
  readonly dictationLanguage?: string | undefined;
  /**
   * Starts voice mode, offered on the main button while there is nothing to send. Without it,
   * that button is a send button, which can't be pressed until there is something to send.
   */
  readonly onStartVoice?: (() => void) | undefined;
  /**
   * The ways to ask the attach menu offers as agent actions, such as
   * `thinkHarderChatOption(t)`. Unless given, those of `composerState`, which has none of
   * its own.
   */
  readonly chatOptions?: readonly ChatOption[] | undefined;
  readonly disabled?: boolean | undefined;
  /** Shown above the composer, riding the keyboard with it, such as suggestions to start with. */
  readonly header?: ReactNode | undefined;
  /**
   * How far above the bottom of the screen the composer sits, such as above a tab bar: it rides
   * the keyboard up by as much as the keyboard rises past that. Defaults to the bottom safe area,
   * the same as `MessageList`'s. Needs the `KeyboardProvider` of react-native-keyboard-controller
   * above it.
   */
  readonly keyboardOffset?: number | undefined;
  /**
   * The pictures a question is asked with, from the photos picked. By default each is sent
   * inline, as a data URI of a JPEG of at most 1280 pixels a side at a quality of 0.7, made once
   * it was picked; pass your own to shrink them further or to upload them. The draft
   * stays until it settles.
   */
  readonly images?:
    | ((attachments: readonly ComposerAttachment[]) => Promise<ImageSource[]>)
    | undefined;
};

/**
 * Where the person writes to the agent: the counterpart of iOS's `MessageComposer`, a pill that
 * floats over the conversation. It asks what they write, trimmed, with the photos they picked and
 * the reasoning effort of the way to ask they chose, and while the agent answers its main button
 * stops it. While the person edits a question, sending saves the edit. The plus opens a menu of
 * the camera, photos and agent actions above it; the microphone turns the pill to dictation,
 * which puts what they said in the text once they stop. It rides the keyboard: it needs the
 * `KeyboardProvider` of react-native-keyboard-controller above it.
 */
export const MessageComposer = ({
  chatOptions,
  composerFactory,
  composerState,
  dictationLanguage,
  disabled = false,
  enableAttachments = true,
  enableVoiceDictation = true,
  header,
  images = photoSources,
  keyboardOffset,
  maxAttachments = MAX_ATTACHMENTS,
  onStartVoice,
  placeholder,
  state,
}: MessageComposerProps) => {
  const { t } = useAgentTranslation();
  const {
    composer: {
      backdrop,
      background,
      border,
      container,
      containerRow,
      inputPillContainer,
      notice,
      noticeText,
      placeholder: placeholderColor,
      trailing: trailingStyle,
    },
    shapes,
  } = useAgentTheme();
  const [own] = useState(() => new MessageComposerState());
  const composer = composerState ?? own;
  const factory = useMemo(
    () =>
      composerFactory
        ? { ...DefaultMessageComposerFactory, ...composerFactory }
        : DefaultMessageComposerFactory,
    [composerFactory],
  );
  const { status } = useStateStore(state.state, statusShown);
  const answering = isAnswering(status);
  const {
    attachments,
    chatOptions: offered,
    editing,
    pickerShown,
  } = useMessageComposerState(composer);
  const bottomSafeArea = useBottomSafeArea();
  const offset = useMemo(
    () => ({ closed: 0, opened: keyboardOffset ?? bottomSafeArea }),
    [bottomSafeArea, keyboardOffset],
  );

  useLayoutEffect(() => {
    if (chatOptions) {
      composer.setChatOptions(chatOptions);
    }
  }, [chatOptions, composer]);

  // Photos are read before they are sent. The main button stops the agent while it answers, and
  // saves the edit while the person edits a question.
  const send = useComposerSend(state, composer, images, disabled);
  const { flow, value: dictation } = useDictationFlow(composer, send);
  const speech = useComposerDictation(flow, {
    enabled: enableVoiceDictation,
    lang: dictationLanguage,
  });
  const level = useDictationAudioLevel();
  const denied = dictation.error === DICTATION_DENIED;

  const offersPhotos = enableAttachments && mediaPicker !== undefined;
  const full = offersPhotos && attachments.length >= maxAttachments;
  const canPickPhotos = offersPhotos && !full;
  const hasPicker = offersPhotos || offered.length > 0;
  const photosNotice = attachmentNotice(attachments, full);

  const attach = (picked: readonly PickedPhoto[]) => {
    const room = maxAttachments - composer.getSnapshot().attachments.length;
    const added = composer.addAttachments(picked.slice(0, Math.max(room, 0)));
    if (added.length) {
      AccessibilityInfo.announceForAccessibility(
        t('composer.photos.attached.accessibilityLabel', {
          count: composer.getSnapshot().attachments.length,
          defaultValue_one: '{{ count }} photo attached',
          defaultValue_other: '{{ count }} photos attached',
        }),
      );
      loadPhotos(composer, added);
    }
  };
  const pickPhotos = async () => {
    const room = maxAttachments - composer.getSnapshot().attachments.length;
    if (room > 0) {
      attach((await mediaPicker?.pickPhotos(room)) ?? []);
    }
  };
  const retry = () =>
    loadPhotos(
      composer,
      composer
        .getSnapshot()
        .attachments.filter((attachment) => attachment.status === 'failed'),
    );
  const chooseAgain = () => {
    composer
      .getSnapshot()
      .attachments.filter((attachment) => attachment.status === 'expired')
      .forEach(({ id }) => composer.removeAttachment(id));
    void pickPhotos();
  };
  const {
    ComposerInputTrailingView,
    ComposerInputView,
    ComposerPickerView,
    LeadingComposerView,
    TrailingComposerView,
  } = factory;
  const hasTrailing =
    TrailingComposerView !== DefaultMessageComposerFactory.TrailingComposerView;

  return (
    <Animated.View layout={SETTLE} pointerEvents="box-none">
      <KeyboardStickyView
        offset={offset}
        pointerEvents="box-none"
        testID="ai-composer-sticky"
      >
        <LayoutAnimationConfig skipEntering>
          {/* Edge to edge, as the room around the composer is its own. */}
          {header ? (
            <Animated.View layout={SETTLE}>{header}</Animated.View>
          ) : null}
          <Animated.View
            layout={SETTLE}
            pointerEvents="box-none"
            style={[styles.container, container]}
          >
            {backdrop ? (
              <Backdrop below={offset.opened} color={backdrop} />
            ) : null}
            {photosNotice === 'expired' ? (
              <ComposerNotice
                action={{
                  label: t('composer.photos.chooseAgain.label', 'Choose again'),
                  onPress: chooseAgain,
                }}
                kind="warning"
                testID="ai-composer-photos-expired"
                text={t(
                  'composer.photos.accessExpired.error',
                  'Photo access expired.',
                )}
              />
            ) : photosNotice === 'failed' ? (
              <ComposerNotice
                action={{
                  label: t('common.retry.label', 'Retry'),
                  onPress: retry,
                }}
                kind="error"
                testID="ai-composer-photos-failed"
                text={t('composer.photos.failed.error', {
                  count: attachments.filter(
                    (attachment) => attachment.status === 'failed',
                  ).length,
                  defaultValue_one: 'One photo could not be added.',
                  defaultValue_other: '{{ count }} photos could not be added.',
                })}
              />
            ) : photosNotice === 'loading' ? (
              <ComposerNotice
                kind="info"
                testID="ai-composer-photos-loading"
                text={t(
                  'composer.photos.loading.error',
                  'Sending is paused until photos finish loading.',
                )}
              />
            ) : photosNotice === 'full' ? (
              <ComposerNotice
                kind="info"
                testID="ai-composer-attachments-full"
                text={t(
                  'composer.attachments.limitReached.error',
                  'Remove an attachment to add another.',
                )}
              />
            ) : null}
            {denied ? (
              <Animated.View
                accessibilityLiveRegion="polite"
                entering={FADE_IN}
                exiting={FADE_OUT}
                style={[styles.notice, notice]}
                testID="ai-composer-dictation-denied"
              >
                <Text
                  style={[
                    styles.noticeText,
                    { color: placeholderColor },
                    noticeText,
                  ]}
                >
                  {t(
                    'composer.dictation.deniedSettings.error',
                    "Dictation isn't allowed. Allow the microphone and speech recognition in Settings.",
                  )}
                </Text>
                <ComposerButton
                  accessibilityLabel={t('common.dismiss.label', 'Dismiss')}
                  Icon={XmarkIcon}
                  onPress={() => flow.dismissError()}
                />
              </Animated.View>
            ) : null}
            <Animated.View
              layout={SETTLE}
              pointerEvents="box-none"
              style={[styles.row, containerRow]}
            >
              <View pointerEvents="box-none" style={styles.pillAnchor}>
                {pickerShown ? (
                  // A tap anywhere outside the menu closes it, the plus's X included.
                  <Pressable
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    onPress={() => composer.setPickerShown(false)}
                    style={styles.backdrop}
                    testID="ai-composer-attach-menu-backdrop"
                  />
                ) : null}
                <Animated.View
                  layout={SETTLE}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: background,
                      borderColor: border,
                      borderRadius: shapes.composer,
                    },
                    inputPillContainer,
                  ]}
                >
                  {dictation.phase !== 'idle' ? (
                    <Animated.View
                      entering={FADE_IN}
                      exiting={FADE_OUT}
                      key="dictation"
                    >
                      <DictationView
                        level={level}
                        onCancel={() => {
                          flow.cancel();
                          speech?.cancel();
                        }}
                        onSend={() => {
                          flow.send();
                          speech?.stop();
                        }}
                        onStop={() => {
                          flow.stop();
                          speech?.stop();
                        }}
                        phase={dictation.phase}
                      />
                    </Animated.View>
                  ) : (
                    <Animated.View
                      entering={FADE_IN}
                      exiting={FADE_OUT}
                      key="input"
                    >
                      <ComposerInputView
                        composer={composer}
                        disabled={disabled}
                        isAnswering={answering}
                        leading={
                          hasPicker ? (
                            <LeadingComposerView
                              disabled={
                                disabled ||
                                !!editing ||
                                (full && offered.length === 0)
                              }
                              expanded={pickerShown}
                              onTap={() =>
                                composer.setPickerShown(!pickerShown)
                              }
                              opensMenu
                            />
                          ) : (
                            <View style={styles.leadingInset} />
                          )
                        }
                        onSend={send}
                        onStartVoice={onStartVoice}
                        onStop={() => state.interrupt()}
                        placeholder={
                          placeholder ??
                          t('composer.input.placeholder', 'Ask anything')
                        }
                        trailing={
                          enableVoiceDictation ? (
                            <ComposerInputTrailingView
                              composer={composer}
                              disabled={disabled}
                              onStartDictation={speech?.start}
                            />
                          ) : null
                        }
                      />
                    </Animated.View>
                  )}
                </Animated.View>
                {hasPicker ? (
                  // Above the plus's row: over the photos and the text while there are two rows.
                  <View pointerEvents="box-none" style={styles.menuAnchor}>
                    <ComposerPickerView
                      composer={composer}
                      enableAttachments={canPickPhotos}
                      onPickPhotos={pickPhotos}
                      onTakePhoto={async () => {
                        attach((await mediaPicker?.takePhoto()) ?? []);
                      }}
                    />
                  </View>
                ) : null}
              </View>
              {hasTrailing ? (
                <Animated.View
                  layout={SETTLE}
                  style={[styles.trailing, trailingStyle]}
                >
                  <TrailingComposerView composer={composer} />
                </Animated.View>
              ) : null}
            </Animated.View>
          </Animated.View>
        </LayoutAnimationConfig>
      </KeyboardStickyView>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  backdropBelow: { end: 0, position: 'absolute', start: 0 },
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
  backdrop: {
    bottom: -10000,
    end: -10000,
    position: 'absolute',
    start: -10000,
    top: -10000,
  },
  container: { padding: primitives.spacingMd },
  closeCircle: {
    bottom: 0,
    end: 0,
    position: 'absolute',
    start: 0,
    top: 0,
    borderRadius: 16,
  },
  closeGlyph: {
    bottom: 0,
    end: 0,
    position: 'absolute',
    start: 0,
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leadingCorner: { bottom: 0, position: 'absolute', start: 0 },
  leadingInset: { width: primitives.spacingMd },
  menuAnchor: {
    bottom: 48,
    end: 0,
    position: 'absolute',
    start: 0,
  },
  notice: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXs,
    paddingBottom: primitives.spacingXs,
    paddingStart: primitives.spacingMd,
  },
  noticeText: {
    flex: 1,
    fontSize: primitives.typographyFontSizeSm,
    lineHeight: primitives.typographyLineHeightNormal,
  },
  pill: {
    borderWidth: 1,
    elevation: 6,
    shadowColor: 'hsla(0, 0%, 0%, 0.24)',
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
  },
  pillAnchor: { flex: 1 },
  row: { alignItems: 'flex-end', flexDirection: 'row' },
  scrollArea: { flexGrow: 0, maxHeight: SCROLL_AREA_MAX_HEIGHT },
  spacer: { flex: 1 },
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
  trailing: {
    justifyContent: 'center',
    marginStart: primitives.spacingXs,
    minHeight: 48,
  },
  tray: {
    gap: primitives.spacingXxs,
    paddingHorizontal: primitives.spacingXs,
    paddingTop: primitives.spacingXs,
  },
});
