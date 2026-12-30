import type {
  AgentHistoryItem,
  AgentHistoryState,
} from '@stream-io/stream-agents';
import { useStableCallback } from '@stream-io/stream-agents/react';
import { type ComponentRef, useRef, useState } from 'react';
import type { View } from 'react-native';
import { Alert, Dimensions, Modal } from 'react-native';

import { useAIIcons } from '../icons';
import { useAgentTranslation } from '../i18n';
import { dismissKeyboard } from '../internal/keyboard';
import { useReduceMotion } from '../internal/hooks/useReduceMotion';
import { DeleteDialog, RenameDialog } from './ConversationDialogs';
import { ConversationMenu, type MenuAnchor } from './ConversationMenu';
import { HistoryButton } from './HistoryButton';

export type AgentHistoryMenuButtonProps = {
  /** The history the conversation is in. */
  readonly state: AgentHistoryState;
  /** The conversation on screen, or undefined for a new one, which has no menu. */
  readonly item: AgentHistoryItem | undefined;
  /** Called once the conversation on screen has been deleted. */
  readonly onNewChat: () => void;
};

type Action = {
  readonly kind: 'delete' | 'menu' | 'rename';
  readonly anchor: MenuAnchor;
  /** The conversation it began with: with another one on screen it is over. */
  readonly id: string;
};

/** How far the round button is from the edges of what can be pressed. */
const INSET = 4;

/**
 * The button for the header of your conversation that opens its menu, to pin, rename and delete
 * it. A change shows at once in every list of `state`, and is undone, with an alert, if refused.
 */
export const AgentHistoryMenuButton = ({
  item,
  onNewChat,
  state,
}: AgentHistoryMenuButtonProps) => {
  const { t } = useAgentTranslation();
  const { More } = useAIIcons();
  const reduceMotion = useReduceMotion();
  const button = useRef<ComponentRef<typeof View>>(null);
  const [begun, setBegun] = useState<Action>();
  const action = item && begun?.id === item.id ? begun : undefined;
  const close = () => setBegun(undefined);

  const follow = async (change: Promise<boolean>) => {
    const isMade = await change;
    if (!isMade) {
      Alert.alert(t('history.changeFailed.text', "Couldn't save that change"));
    }
    return isMade;
  };
  // Reads what is open once the server has answered, not when the delete was asked for.
  const leaveDeleted = useStableCallback((id: string) => {
    if (item === undefined || item.id === id) {
      onNewChat();
    }
  });

  if (!item) {
    return null;
  }
  const { id, isPinned, title } = item;

  const openMenu = () => {
    void dismissKeyboard();
    button.current?.measureInWindow((x, y, width, height) => {
      setBegun({
        anchor: {
          bottom: y + height,
          left: x + INSET,
          right: Dimensions.get('window').width - x - width + INSET,
        },
        id,
        kind: 'menu',
      });
    });
  };
  const go = (kind: Action['kind']) =>
    setBegun((now) => now && { ...now, kind });

  return (
    <>
      <HistoryButton
        expanded={action?.kind === 'menu'}
        floating
        Icon={More}
        label={t('history.row.more.label', 'More options')}
        onPress={openMenu}
        ref={button}
      />
      <Modal
        animationType={reduceMotion ? 'none' : 'fade'}
        navigationBarTranslucent
        onRequestClose={close}
        statusBarTranslucent
        supportedOrientations={['portrait', 'landscape']}
        transparent
        visible={action !== undefined}
      >
        {action?.kind === 'menu' ? (
          <ConversationMenu
            anchor={action.anchor}
            isPinned={isPinned}
            onClose={close}
            onDelete={() => go('delete')}
            onPin={() => {
              close();
              void follow(state.setPinned(id, !isPinned));
            }}
            onRename={() => go('rename')}
          />
        ) : action?.kind === 'rename' ? (
          <RenameDialog
            onDone={(to) => {
              close();
              if (to !== undefined) {
                void follow(state.rename(id, to));
              }
            }}
            title={title}
          />
        ) : action?.kind === 'delete' ? (
          <DeleteDialog
            onCancel={close}
            onDelete={async () => {
              close();
              if (await follow(state.delete(id))) {
                leaveDeleted(id);
              }
            }}
            title={title}
          />
        ) : null}
      </Modal>
    </>
  );
};
