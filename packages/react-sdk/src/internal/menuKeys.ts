import type { KeyboardEvent } from 'react';

/** The keys of a menu, for its `onKeyDown`: Up and Down, Home and End move between its items. */
export const moveInMenu = (event: KeyboardEvent<HTMLElement>): void => {
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"], [role="menuitemradio"]',
    ),
  ];
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  const to = (
    {
      ArrowDown: (at + 1) % items.length,
      // From no item, up goes to the last.
      ArrowUp:
        at < 0 ? items.length - 1 : (at - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    } as Record<string, number>
  )[event.key];
  if (to !== undefined && items.length) {
    event.preventDefault();
    items[to]?.focus();
  }
};
