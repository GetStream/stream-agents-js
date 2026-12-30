import { useAIIcons } from '../icons';
import { useAgentTranslation } from '../i18n';
import { HistoryButton } from './HistoryButton';

export type AgentHistoryToggleProps = {
  /** Opens the drawer the `AgentHistoryView` is in. */
  readonly onPress: () => void;
};

/** The button that opens the history, for the header of your conversation. */
export const AgentHistoryToggle = ({ onPress }: AgentHistoryToggleProps) => {
  const { t } = useAgentTranslation();
  const { Menu } = useAIIcons();
  return (
    <HistoryButton
      floating
      Icon={Menu}
      label={t('history.open.label', 'Open sidebar')}
      onPress={onPress}
    />
  );
};
