import type { ImageSource } from '@stream-io/stream-agents';
import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  type ChatOption,
  type ComposerSources,
  isAnswering,
  statusShown,
  useComposerSend,
  useDictationFlow,
  useMessageComposerState,
  useStateStore,
} from '@stream-io/stream-agents/react';
import {
  type ReactNode,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { LayoutAnimationConfig } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useDictationAudioLevel } from '../dictation/useDictationAudioLevel';
import { useBottomSafeArea } from '../internal/hooks/useBottomSafeArea';
import { XmarkIcon } from '../internal/icons/ComposerIcons';
import { KeyboardStickyView } from '../internal/keyboard';
import {
  FADE_IN,
  FADE_OUT,
  SETTLE,
  SETTLE_FROM_BOTTOM,
} from '../internal/motion';
import { primitives } from '../internal/tokens';
import { voiceActivity } from '../internal/voiceActivity';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import { ComposerButton } from './ComposerButton';
import { ComposerNotice } from './ComposerNotice';
import { DictationView } from './DictationView';
import { filePicker } from './filePicker';
import { attachmentSources, isPhoto } from './files';
import { mediaPicker, type PickedAttachment } from './mediaPicker';
import {
  type ComposerAttachment,
  MessageComposerState,
} from './MessageComposerState';
import { loadAttachments } from './photoLoading';
import { DICTATION_DENIED, useComposerDictation } from './useComposerDictation';
import { MAX_ATTACHMENTS } from './attachments';
import { DefaultMessageComposerFactory } from './composer-factory/defaults';
import type { MessageComposerFactory } from './composer-factory/types';

const voiceLiveOf = ({ isLive }: { readonly isLive: boolean }) => ({
  isLive,
});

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
  /**
   * Whether they can add a file for the agent to read beside photos, where the app has
   * `@react-native-documents/picker` or `expo-document-picker`: one PDF or Word document per
   * question, up to 8 MB. Turn it off where the router takes none, such as for a guest, whose
   * token may not send files, or a speech-to-speech agent. True by default, and off with
   * `enableAttachments`.
   */
  readonly enableFiles?: boolean | undefined;
  /** The most photos and files a question is asked with. 10 by default. */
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
   * The pictures a question is asked with, from the photos picked, or `{ images, files }` where
   * files were picked too. By default each is sent inline, as a data URI: a photo as a JPEG of at
   * most 1280 pixels a side at a quality of 0.7, a file as it is, made once it was picked. Pass
   * your own to shrink or upload them, returning one image or file per attachment. If conversion
   * fails or returns fewer, the entire draft stays for retry.
   */
  readonly images?:
    | ((
        attachments: readonly ComposerAttachment[],
      ) => Promise<ImageSource[] | ComposerSources>)
    | undefined;
};

/**
 * Where the person writes to the agent: the counterpart of iOS's `MessageComposer`, a pill that
 * floats over the conversation. It asks what they write, trimmed, with the photos and files they
 * picked and the reasoning effort of the way to ask they chose, and while the agent answers its
 * main button stops it. While the person edits a question, sending saves the edit. The plus opens a
 * menu of the camera, photos, files and agent actions; the microphone turns the pill to dictation,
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
  enableFiles = true,
  enableVoiceDictation = true,
  header,
  images = attachmentSources,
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
    conversionFailureCount,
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
  // A voice call holds the microphone while it lasts: dictation is off meanwhile.
  const { isLive: voiceLive } = useStateStore(voiceActivity, voiceLiveOf);
  const denied = dictation.error === DICTATION_DENIED;

  const offersPhotos = enableAttachments && mediaPicker !== undefined;
  const offersFiles =
    enableAttachments && enableFiles && filePicker !== undefined;
  const full = attachments.length >= maxAttachments;
  const canPickPhotos = offersPhotos && !full;
  // The router reads one per question.
  const canPickFile = offersFiles && !full && attachments.every(isPhoto);
  const hasPicker = offersPhotos || offersFiles || offered.length > 0;

  const load = (added: readonly ComposerAttachment[]) =>
    loadAttachments(composer, added, () =>
      AccessibilityInfo.announceForAccessibility(
        t('composer.attachments.failed.error', {
          count: 1,
          defaultValue_one: 'One attachment could not be added.',
          defaultValue_other: '{{ count }} attachments could not be added.',
        }),
      ),
    );
  const attach = (picked: readonly PickedAttachment[]) => {
    const room = maxAttachments - composer.getSnapshot().attachments.length;
    const added = composer.addAttachments(picked.slice(0, Math.max(room, 0)));
    if (!added.length) return;
    const isFile = !added.every(isPhoto);
    const count = composer
      .getSnapshot()
      .attachments.filter((each) => isPhoto(each) !== isFile).length;
    AccessibilityInfo.announceForAccessibility(
      isFile
        ? t('composer.files.attached.accessibilityLabel', {
            count,
            defaultValue_one: '{{ count }} file attached',
            defaultValue_other: '{{ count }} files attached',
          })
        : t('composer.photos.attached.accessibilityLabel', {
            count,
            defaultValue_one: '{{ count }} photo attached',
            defaultValue_other: '{{ count }} photos attached',
          }),
    );
    load(added);
  };
  const pickPhotos = async () => {
    const room = maxAttachments - composer.getSnapshot().attachments.length;
    if (room > 0) {
      attach((await mediaPicker?.pickPhotos(room)) ?? []);
    }
  };
  const pickFile = async () => {
    attach((await filePicker?.()) ?? []);
  };
  const retryAttachment = (id: string) => {
    const draft = composer.getSnapshot().attachments;
    const attachment = draft.find((each) => each.id === id);
    if (attachment?.status === 'failed') {
      load([attachment]);
    } else if (attachment?.status === 'expired') {
      draft
        .filter(({ status: each }) => each === 'expired')
        .forEach((expired) => composer.removeAttachment(expired.id));
      void pickPhotos();
    }
  };
  // The app's own `images` failed on what was picked. A queued retry must never submit an edit.
  const retryUpload =
    !editing &&
    attachments.every((attachment) => !attachment.status) &&
    conversionFailureCount;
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
    // Android clips accessibility bounds to the parent. Move the layout wrapper
    // with the keyboard so Send stays reachable when the keyboard is open.
    <KeyboardStickyView
      offset={offset}
      pointerEvents="box-none"
      testID="ai-composer-sticky"
    >
      <Animated.View layout={SETTLE_FROM_BOTTOM} pointerEvents="box-none">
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
            {retryUpload ? (
              <ComposerNotice
                action={{
                  label: t('common.retry.label', 'Retry'),
                  onPress: send,
                }}
                testID="ai-composer-photos-failed"
                text={t('composer.attachments.failed.error', {
                  count: retryUpload,
                  defaultValue_one: 'One attachment could not be added.',
                  defaultValue_other:
                    '{{ count }} attachments could not be added.',
                })}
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
                                !(
                                  canPickPhotos ||
                                  canPickFile ||
                                  offered.length > 0
                                )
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
                        onRetryAttachment={retryAttachment}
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
                              disabled={disabled || voiceLive}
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
                      onPickFiles={canPickFile ? pickFile : undefined}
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
      </Animated.View>
    </KeyboardStickyView>
  );
};

const styles = StyleSheet.create({
  backdropBelow: { end: 0, position: 'absolute', start: 0 },
  backdrop: {
    bottom: -10000,
    end: -10000,
    position: 'absolute',
    start: -10000,
    top: -10000,
  },
  container: { padding: primitives.spacingMd },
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
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.11), 0 2px 6px rgba(0, 0, 0, 0.07)',
  },
  pillAnchor: { flex: 1 },
  row: { alignItems: 'flex-end', flexDirection: 'row' },
  spacer: { flex: 1 },
  trailing: {
    justifyContent: 'center',
    marginStart: primitives.spacingXs,
    minHeight: 48,
  },
});
