import { useRef } from 'react';

import { IconSearch, IconXmarkSmall } from '../icons.js';
import { useAgentTranslation } from '../i18n/index.js';

export type SearchFieldProps = {
  readonly search: string;
  readonly takesFocus: boolean;
  readonly onSearch: (text: string) => void;
  readonly onCancel: () => void;
  /** Goes to the first result. */
  readonly onDown: () => void;
};

/** The search of the history, in the place of its button: a field, and a way out of it. */
export const SearchField = ({
  onCancel,
  onDown,
  onSearch,
  search,
  takesFocus,
}: SearchFieldProps) => {
  const { t } = useAgentTranslation();
  const input = useRef<HTMLInputElement>(null);
  const label = t('history.search.label', 'Search');
  return (
    <div className="str-agents__history__search" role="search">
      <div className="str-agents__history__search-field">
        <IconSearch />
        <input
          aria-label={label}
          autoComplete="off"
          autoFocus={takesFocus}
          className="str-agents__history__search-input"
          onChange={(event) => onSearch(event.target.value)}
          onKeyDown={(event) => {
            // The keys of an input method choosing a word are its own.
            if (event.key === 'ArrowDown' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onDown();
            }
          }}
          placeholder={label}
          ref={input}
          type="search"
          value={search}
        />
        {search && (
          <button
            aria-label={t(
              'history.search.clear.accessibilityLabel',
              'Clear search',
            )}
            className="str-agents__history__search-clear"
            onClick={() => {
              onSearch('');
              input.current?.focus();
            }}
            type="button"
          >
            <IconXmarkSmall />
          </button>
        )}
      </div>
      <button
        className="str-agents__history__search-cancel"
        onClick={onCancel}
        type="button"
      >
        {t('history.search.cancel.label', 'Cancel')}
      </button>
    </div>
  );
};
