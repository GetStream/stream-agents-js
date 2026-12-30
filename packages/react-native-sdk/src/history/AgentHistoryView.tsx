import type {
  AgentHistoryItem,
  AgentHistoryList,
  AgentHistoryState,
} from '@stream-io/stream-agents';
import {
  type HistoryGroupKey,
  historyGroups,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import {
  type ComponentRef,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { TextInput } from 'react-native';
import {
  FlatList,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useAIIcons } from '../icons';
import { useAgentTranslation } from '../i18n';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';
import { HistoryButton } from './HistoryButton';
import { HistoryFade } from './HistoryFade';
import {
  HistoryNote,
  HistoryPlaceholder,
  HistoryPlaceholders,
  HistoryRetry,
  HistoryRoom,
} from './HistoryNotes';
import { HistoryRow } from './HistoryRow';
import { HistorySearchField } from './HistorySearchField';
import { bodyOf, useLoadMore, useShownHistory } from './useShownHistory';

export type AgentHistoryViewProps = {
  /** The conversations it lists, such as `useAgentHistoryState`'s. */
  readonly state: AgentHistoryState;
  /**
   * A list of `state` to show in place of every conversation, such as `useAgentHistoryList`'s for
   * the tab picked. The search then stays within its filter. A list with a query is a search
   * itself, so there is no other one beside it. While it is `idle`, or undefined, every
   * conversation shows.
   */
  readonly list?: AgentHistoryList | undefined;
  /** The id of the conversation on screen, whose row is marked. */
  readonly selectedId?: string | undefined;
  /** Called for a pick, of the conversation on screen too: close the drawer it is in. */
  readonly onOpen: (item: AgentHistoryItem) => void;
  readonly onNewChat: () => void;
  /** Shown under the list, such as who is signed in. */
  readonly footer?: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
};

type Line =
  | { readonly kind: 'group'; readonly key: HistoryGroupKey }
  | {
      readonly kind: 'row';
      readonly key: string;
      readonly item: AgentHistoryItem;
    };

const NO_LINES: readonly Line[] = [];

const linesOf = (items: readonly AgentHistoryItem[]): readonly Line[] =>
  historyGroups(items).flatMap(({ items: rows, key }) => [
    { key, kind: 'group' as const },
    ...rows.map((item) => ({ item, key: item.id, kind: 'row' as const })),
  ]);

const keyOf = ({ key, kind }: Line) => `${kind}:${key}`;

const GroupTitle = ({ group }: { readonly group: HistoryGroupKey }) => {
  const { t } = useAgentTranslation();
  const { colors, history } = useAgentTheme();
  const titles: Record<HistoryGroupKey, string> = {
    earlier: t('history.group.earlier', 'Earlier'),
    pinned: t('history.group.pinned', 'Pinned'),
    previous7Days: t('history.group.previous7Days', 'Previous 7 Days'),
    today: t('history.group.today', 'Today'),
  };
  return (
    <Text
      accessibilityRole="header"
      style={[
        styles.group,
        { color: colors.textTertiary },
        history?.groupTitle,
      ]}
    >
      {titles[group]}
    </Text>
  );
};

/**
 * An agent's past conversations, for a drawer beside the conversation: a new chat, a search, and
 * the conversations by day, with `footer` under them. The drawer is the app's own, such as
 * `expo-router/drawer`'s. `AgentHistoryToggle` opens it from the conversation's header, and
 * `AgentHistoryMenuButton` there pins, renames and deletes the conversation on screen. The search
 * is the view's own: what it finds never shows in `state`.
 *
 * ```tsx
 * const history = useAgentHistoryState(agent, { conversation });
 * history && (
 *   <AgentHistoryView
 *     onNewChat={() => open(undefined)}
 *     onOpen={(item) => open(item.id)}
 *     selectedId={sessionId}
 *     state={history}
 *   />
 * );
 * ```
 */
export const AgentHistoryView = ({
  footer,
  list,
  onNewChat,
  onOpen,
  selectedId,
  state,
  style,
}: AgentHistoryViewProps) => {
  const { t } = useAgentTranslation();
  const { colors, history } = useAgentTheme();
  const { Conversations, Edit, Failed, Search } = useAIIcons();
  const insets = useContext(SafeAreaInsetsContext);
  const { canSearch, search, setSearch, source, value } = useShownHistory(
    state,
    list,
  );
  const body = bodyOf(value);
  const { hasFailed, load, onEndReached } = useLoadMore(source, value);
  const { items } = value;
  const lines = useMemo(
    () => (body === 'list' ? linesOf(items) : NO_LINES),
    [body, items],
  );

  const [footerHeight, setFooterHeight] = useState(0);
  const scroller = useRef<FlatList<Line>>(null);
  const searchInput = useRef<ComponentRef<typeof TextInput>>(null);
  // Another list starts at its top, not where the one before was.
  useEffect(() => {
    scroller.current?.scrollToOffset({ animated: false, offset: 0 });
  }, [source]);

  const open = useStableCallback(onOpen);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.backgroundCoreElevation1,
          paddingBottom: insets?.bottom ?? 0,
          paddingTop: insets?.top ?? 0,
        },
        history?.container,
        style,
      ]}
    >
      <View style={[styles.header, history?.header]}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[styles.title, { color: colors.textPrimary }, history?.title]}
        >
          {t('history.header.title', 'Chats')}
        </Text>
        <HistoryButton
          Icon={Edit}
          label={t('history.newChat.label', 'New chat')}
          onPress={onNewChat}
        />
      </View>
      {canSearch ? (
        <HistorySearchField
          // A search under way goes on, whatever it finds.
          disabled={body === 'empty' && !search}
          inputRef={searchInput}
          onClear={() => {
            setSearch('');
            searchInput.current?.focus();
          }}
          onSearch={setSearch}
          search={search}
        />
      ) : null}
      <View style={styles.list}>
        <FlatList
          contentContainerStyle={styles.content}
          data={lines}
          extraData={selectedId}
          initialNumToRender={20}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          keyExtractor={keyOf}
          ListFooterComponent={
            body !== 'list' ? undefined : value.isLoadingMore ? (
              <HistoryPlaceholder />
            ) : hasFailed ? (
              <View accessibilityRole="alert" style={styles.pageFailed}>
                <Text
                  style={[styles.failedText, { color: colors.textSecondary }]}
                >
                  {t('history.failed.title', "Couldn't load conversations")}
                </Text>
                <HistoryRetry onPress={() => void load()} />
              </View>
            ) : undefined
          }
          onEndReached={onEndReached}
          onEndReachedThreshold={1}
          ref={scroller}
          renderItem={({ item: line }) =>
            line.kind === 'group' ? (
              <GroupTitle group={line.key} />
            ) : (
              <HistoryRow
                isSelected={line.item.id === selectedId}
                item={line.item}
                onOpen={open}
              />
            )
          }
          style={styles.list}
        />
        {body === 'list' || body === 'searching' ? null : (
          <HistoryRoom bottomOffset={footerHeight + (insets?.bottom ?? 0)}>
            {body === 'loading' ? (
              <HistoryPlaceholders />
            ) : body === 'failed' ? (
              <HistoryNote
                accessibilityRole="alert"
                Icon={Failed}
                title={t('history.failed.title', "Couldn't load conversations")}
              >
                <HistoryRetry onPress={() => void source.reload()} />
              </HistoryNote>
            ) : body === 'empty' ? (
              <HistoryNote
                description={t(
                  'history.empty.description',
                  'Start a chat and it will show up here',
                )}
                Icon={Conversations}
                title={t('history.empty.title', 'No conversations yet')}
              />
            ) : (
              <HistoryNote
                accessibilityLiveRegion="polite"
                description={t(
                  'history.noResults.description',
                  'Try another word or check the spelling',
                )}
                Icon={Search}
                title={t('history.noResults.title', 'No conversations found')}
              />
            )}
          </HistoryRoom>
        )}
        <HistoryFade color={colors.backgroundCoreElevation1} />
      </View>
      {footer ? (
        <View
          onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
          style={[
            styles.footer,
            { borderTopColor: colors.borderCoreSubtle },
            history?.footer,
          ]}
        >
          {footer}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flexGrow: 1, paddingBottom: primitives.spacingMd },
  failedText: {
    flex: 1,
    fontSize: primitives.typographyFontSizeSm,
    lineHeight: primitives.typographyLineHeightNormal,
  },
  footer: {
    borderTopWidth: 1,
    minHeight: 64,
    paddingVertical: primitives.spacingXs,
  },
  group: {
    fontSize: primitives.typographyFontSizeXs,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightTight,
    paddingBottom: primitives.spacingXs,
    paddingHorizontal: primitives.spacingMd,
    paddingTop: primitives.spacingMd,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXs,
    minHeight: 64,
    paddingEnd: primitives.spacingSm,
    paddingStart: primitives.spacingMd,
  },
  list: { flex: 1 },
  pageFailed: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXs,
    padding: primitives.spacingMd,
  },
  title: {
    flex: 1,
    fontSize: primitives.typographyFontSizeLg,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightRelaxed,
  },
});
