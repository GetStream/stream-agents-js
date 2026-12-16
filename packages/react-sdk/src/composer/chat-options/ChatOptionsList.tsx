import {
  type ChatOptionsListProps,
  chatOptionWords,
} from '@stream-io/stream-agents/react';
import { useAgentTranslation } from '../../i18n/index.js';

/** The ways to ask, one menu item each: the counterpart of iOS's `ChatOptionsList`. */
export const ChatOptionsList = ({
  onSelect,
  options,
  selectedId,
}: ChatOptionsListProps) => {
  const { t } = useAgentTranslation();
  return (
    <>
      {options.map((option) => {
        const { description, title } = chatOptionWords(option, t);
        return (
          <button
            aria-checked={option.id === selectedId}
            className="str-agents__chat-options__item"
            key={option.id}
            onClick={() => onSelect(option)}
            role="menuitemradio"
            type="button"
          >
            {option.icon && (
              <span className="str-agents__chat-options__item-icon">
                {option.icon}
              </span>
            )}
            <span className="str-agents__chat-options__item-text">
              <span className="str-agents__chat-options__item-title">
                {title}
              </span>
              {description && (
                <span className="str-agents__chat-options__item-description">
                  {description}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </>
  );
};
