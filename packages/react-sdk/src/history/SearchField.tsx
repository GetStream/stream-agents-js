import type { RefObject } from 'react';

import { IconSearch, IconXmarkSmall } from '../icons.js';
import { useAgentTranslation } from '../i18n/index.js';
import { isInputMethodKey } from '../internal/isInputMethodKey.js';

export type SearchFieldProps = {
  readonly search: string;
  /** Without any conversations there is nothing to search. */
  readonly disabled: boolean;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onSearch: (text: string) => void;
  readonly onClear: () => void;
  /** Goes to the first result. */
  readonly onDown: () => void;
};

/** The search of the history: a field, with a button that empties it. */
export const SearchField = ({
  disabled,
  inputRef,
  onClear,
  onDown,
  onSearch,
  search,
}: SearchFieldProps) => {
  const { t } = useAgentTranslation();
  const label = t('history.search.label', 'Search');
  return (
    <div className="str-agents__history__search" role="search">
      <IconSearch />
      <input
        aria-label={label}
        autoComplete="off"
        className="str-agents__history__search-input"
        disabled={disabled}
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !isInputMethodKey(event)) {
            event.preventDefault();
            onDown();
          }
        }}
        placeholder={label}
        ref={inputRef}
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
          onClick={onClear}
          type="button"
        >
          <IconXmarkSmall />
        </button>
      )}
    </div>
  );
};
