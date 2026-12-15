import type { Suggestion } from '@stream-io/stream-agents/react';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  I18nManager,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  type TextLayoutEvent,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme';

/** What the `SuggestionContent` slot renders: the inside of one starter card. */
export type SuggestionContentProps = {
  /** The starter the card shows. */
  readonly card: Suggestion;
  /** Its place among the starters, from the front of the stack. */
  readonly index: number;
  /**
   * Asks the card's prompt at once, without the composer: for the button titled by the card's
   * `actionTitle`. Not given when nothing sends it.
   */
  readonly onSend?: (() => void) | undefined;
  /**
   * Picks the card, as a tap on it does: for the part of the card around its button, which a
   * screen reader reaches on its own while the card has a button. Not given once a card is picked.
   */
  readonly onPick?: (() => void) | undefined;
};

/**
 * Where a starter card is, for what it shows inside to follow it. The card mounts what's inside
 * once and keeps it as it moves between the stack and the list, so it changes its look itself, on
 * the UI thread, from `progress`.
 */
export type SuggestionCardState = {
  /**
   * 0 as the card rests in the stack, 1 in the list, and between as it moves, through the open, a
   * pick and the close. Read it in a worklet, such as in `useAnimatedStyle`.
   */
  readonly progress: SharedValue<number>;
  /** How tall the inside of the card is in the stack. */
  readonly stackHeight: number;
  /** How wide the inside of the card is in the stack, once the stack has been laid out. */
  readonly stackWidth: number | undefined;
  /** How wide the inside of the card is in the list. */
  readonly listWidth: number;
};

export const SuggestionCardContext = createContext<
  SuggestionCardState | undefined
>(undefined);

/**
 * Where the starter card around it is: for what the `SuggestionContent` slot renders. Lay it out at
 * its size in the list, which the card measures for its place there, and change its look from
 * `progress` with transforms and opacity; the card clips it to `stackHeight` in the stack.
 */
export const useSuggestionCard = (): SuggestionCardState => {
  const state = useContext(SuggestionCardContext);
  if (!state) {
    throw new Error(
      'useSuggestionCard is for what the SuggestionContent slot renders, inside a starter card.',
    );
  }
  return state;
};

const COMPACT_GAP = primitives.spacingMd;
const COMPACT_PADDING = primitives.spacingMd - 1;
const LIST_GAP = primitives.spacingSm;
const LIST_PADDING = 20;

type Box = {
  readonly height: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
};
type Spot = { readonly x: number; readonly y: number };
type Places = {
  readonly iconList: Spot;
  readonly iconStack: Spot;
  readonly titleList: Spot;
  readonly titleStack: Spot;
};
type Part =
  | 'listAbout'
  | 'stackColumn'
  | 'stackIcon'
  | 'stackTitle'
  | 'listHeader'
  | 'listIcon'
  | 'listTitle';
type Title = {
  readonly lines: number;
  readonly listWidth: number;
  readonly stackWidth: number;
};

const NOWHERE: Spot = { x: 0, y: 0 };
const PLACES: Places = {
  iconList: NOWHERE,
  iconStack: NOWHERE,
  titleList: NOWHERE,
  titleStack: NOWHERE,
};

const mix = (t: number, from: number, to: number) => {
  'worklet';
  return from + (to - from) * t;
};

/** What a screen reader says for a starter card: its title, and the line that says more. */
export const cardLabel = (card: Suggestion) =>
  card.description ? `${card.title}, ${card.description}` : card.title;

const fromStart = (box: Box, within: number) =>
  I18nManager.isRTL ? within - box.x - box.width : box.x;

const IconTile = ({ icon }: { readonly icon: Suggestion['icon'] }) => {
  const { suggestions: theme } = useAgentTheme();
  return (
    <View
      style={[
        styles.iconTile,
        { backgroundColor: theme?.iconBackground },
        theme?.iconTile,
      ]}
    >
      {icon}
    </View>
  );
};

/**
 * What a starter card shows by default: its icon and title, and the line that says more. In the
 * stack it is one row, cut short; in the list the title heads the card and the line runs under it.
 * The icon and title move from one place to the other, and the line fades from one to the other.
 */
export const SuggestionCardContent = ({
  card,
  index,
  onPick,
  onSend,
}: SuggestionContentProps) => {
  const { suggestions: theme } = useAgentTheme();
  const { listWidth, progress, stackHeight, stackWidth } = useSuggestionCard();
  const boxes = useRef<Partial<Record<Part, Box>>>({});
  const lines = useRef<number>(undefined);
  const places = useSharedValue<Places>(PLACES);
  const [title, setTitle] = useState<Title>();
  const hasIcon = card.icon !== undefined && card.icon !== null;
  const hasAction = Boolean(card.actionTitle) && onSend !== undefined;

  const place = useCallback(() => {
    const {
      listAbout,
      listHeader,
      listIcon,
      listTitle,
      stackColumn,
      stackIcon,
      stackTitle,
    } = boxes.current;
    if (
      stackWidth === undefined ||
      lines.current === undefined ||
      !listAbout ||
      !listHeader ||
      !listTitle ||
      !stackColumn ||
      !stackTitle ||
      (hasIcon && (!listIcon || !stackIcon))
    ) {
      return;
    }
    const header =
      fromStart(listAbout, listWidth) + fromStart(listHeader, listAbout.width);
    const headerY = listAbout.y + listHeader.y;
    const column = fromStart(stackColumn, stackWidth);
    places.value = {
      iconList: listIcon
        ? {
            x: header + fromStart(listIcon, listHeader.width),
            y: headerY + listIcon.y,
          }
        : NOWHERE,
      iconStack: stackIcon
        ? { x: fromStart(stackIcon, stackWidth), y: stackIcon.y }
        : NOWHERE,
      titleList: {
        x: header + fromStart(listTitle, listHeader.width),
        y: headerY + listTitle.y,
      },
      titleStack: {
        x: column + fromStart(stackTitle, stackColumn.width),
        y: stackColumn.y + stackTitle.y,
      },
    };
    const next = {
      lines: lines.current,
      listWidth: listTitle.width,
      stackWidth: stackTitle.width,
    };
    setTitle((current) =>
      current?.lines === next.lines &&
      current.listWidth === next.listWidth &&
      current.stackWidth === next.stackWidth
        ? current
        : next,
    );
  }, [hasIcon, listWidth, places, stackWidth]);

  const layOut = useCallback(
    (part: Part) => (event: LayoutChangeEvent) => {
      boxes.current[part] = event.nativeEvent.layout;
      place();
    },
    [place],
  );
  const onLines = useCallback(
    (event: TextLayoutEvent) => {
      lines.current = event.nativeEvent.lines.length;
      place();
    },
    [place],
  );
  const handlers = useMemo(
    () => ({
      listAbout: layOut('listAbout'),
      listHeader: layOut('listHeader'),
      listIcon: layOut('listIcon'),
      listTitle: layOut('listTitle'),
      stackColumn: layOut('stackColumn'),
      stackIcon: layOut('stackIcon'),
      stackTitle: layOut('stackTitle'),
    }),
    [layOut],
  );

  const stackFade = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.4], [1, 0], Extrapolation.CLAMP),
  }));
  const listFade = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.3, 1], [0, 1], Extrapolation.CLAMP),
  }));
  const direction = I18nManager.isRTL ? -1 : 1;
  const iconMove = useAnimatedStyle(() => {
    const { iconList, iconStack } = places.value;
    return {
      transform: [
        {
          translateX: direction * mix(progress.value, iconStack.x, iconList.x),
        },
        { translateY: mix(progress.value, iconStack.y, iconList.y) },
      ],
    };
  });
  const titleMove = useAnimatedStyle(() => {
    const { titleList, titleStack } = places.value;
    return {
      transform: [
        {
          translateX:
            direction * mix(progress.value, titleStack.x, titleList.x),
        },
        { translateY: mix(progress.value, titleStack.y, titleList.y) },
      ],
    };
  });

  const moving = title !== undefined;
  const oneLine =
    moving && title.lines === 1 && title.listWidth <= title.stackWidth + 0.5;
  const titleText = [styles.title, { color: theme?.title }, theme?.titleText];
  const hide = moving && styles.hidden;
  const row = useMemo(
    () => ({ height: stackHeight, width: stackWidth ?? listWidth }),
    [listWidth, stackHeight, stackWidth],
  );

  return (
    <View>
      <Animated.View style={[styles.list, listFade]}>
        <Pressable
          accessibilityLabel={hasAction ? cardLabel(card) : undefined}
          accessibilityRole={hasAction ? 'button' : undefined}
          accessible={hasAction}
          disabled={!hasAction || onPick === undefined}
          onLayout={handlers.listAbout}
          onPress={onPick}
          style={styles.about}
        >
          <View onLayout={handlers.listHeader} style={styles.header}>
            {hasIcon ? (
              <View onLayout={handlers.listIcon} style={hide}>
                <IconTile icon={card.icon} />
              </View>
            ) : null}
            <Text
              numberOfLines={2}
              onLayout={handlers.listTitle}
              onTextLayout={onLines}
              style={[titleText, hide]}
            >
              {card.title}
            </Text>
          </View>
          {card.description ? (
            <Text
              style={[
                styles.descriptionList,
                { color: theme?.description },
                theme?.descriptionText,
              ]}
            >
              {card.description}
            </Text>
          ) : null}
        </Pressable>
        {hasAction ? (
          <Pressable
            accessibilityRole="button"
            onPress={onSend}
            style={styles.actionArea}
            testID={`ai-suggestion-action-${card.id ?? index}`}
          >
            {({ pressed }) => (
              <View
                style={[
                  styles.action,
                  { borderColor: theme?.actionBorder },
                  pressed && styles.pressed,
                  theme?.action,
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.actionTitle,
                    { color: theme?.actionTitle },
                    theme?.actionTitleText,
                  ]}
                >
                  {card.actionTitle}
                </Text>
              </View>
            )}
          </Pressable>
        ) : null}
      </Animated.View>
      <Animated.View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.stack, row, stackFade]}
      >
        {hasIcon ? (
          <View onLayout={handlers.stackIcon} style={hide}>
            <IconTile icon={card.icon} />
          </View>
        ) : null}
        <View onLayout={handlers.stackColumn} style={styles.column}>
          <Text
            numberOfLines={1}
            onLayout={handlers.stackTitle}
            style={[titleText, hide]}
          >
            {card.title}
          </Text>
          {card.description ? (
            <Text
              numberOfLines={1}
              style={[
                styles.descriptionStack,
                { color: theme?.description },
                theme?.descriptionText,
              ]}
            >
              {card.description}
            </Text>
          ) : null}
        </View>
      </Animated.View>
      {moving ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        >
          {hasIcon ? (
            <Animated.View style={[styles.moving, iconMove]}>
              <IconTile icon={card.icon} />
            </Animated.View>
          ) : null}
          <Animated.View style={[styles.moving, titleMove]}>
            {oneLine ? null : (
              <Animated.Text
                numberOfLines={1}
                style={[
                  titleText,
                  styles.moving,
                  styles.unmargined,
                  { width: title.stackWidth },
                  stackFade,
                ]}
              >
                {card.title}
              </Animated.Text>
            )}
            <Animated.Text
              numberOfLines={2}
              style={[
                titleText,
                styles.moving,
                styles.unmargined,
                { width: title.listWidth },
                oneLine ? undefined : listFade,
              ]}
            >
              {card.title}
            </Animated.Text>
          </Animated.View>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  about: { gap: primitives.spacingMd },
  action: {
    alignItems: 'center',
    alignSelf: 'stretch',
    borderRadius: 9999,
    borderWidth: 1,
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: primitives.spacingMd,
  },
  actionArea: {
    justifyContent: 'center',
    marginVertical: -4,
    minHeight: 48,
  },
  actionTitle: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  column: { flex: 1 },
  descriptionList: {
    fontSize: primitives.typographyFontSizeMd,
    lineHeight: primitives.typographyLineHeightNormal,
  },
  descriptionStack: {
    fontSize: primitives.typographyFontSizeXs,
    lineHeight: primitives.typographyLineHeightTight,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: LIST_GAP,
  },
  hidden: { opacity: 0 },
  iconTile: {
    alignItems: 'center',
    borderRadius: primitives.radiusXl,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  list: {
    gap: primitives.spacingMd,
    padding: LIST_PADDING,
  },
  moving: { position: 'absolute', start: 0, top: 0 },
  pressed: { opacity: 0.6 },
  stack: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: COMPACT_GAP,
    paddingHorizontal: COMPACT_PADDING,
    position: 'absolute',
    start: 0,
    top: 0,
  },
  title: {
    flexShrink: 1,
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  unmargined: {
    margin: 0,
    marginBottom: 0,
    marginEnd: 0,
    marginHorizontal: 0,
    marginLeft: 0,
    marginRight: 0,
    marginStart: 0,
    marginTop: 0,
    marginVertical: 0,
  },
});
