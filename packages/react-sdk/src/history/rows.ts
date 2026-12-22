/** The buttons that open the conversations of `list`, in order. */
export const rowsIn = (list: HTMLElement | null) => [
  ...(list?.querySelectorAll<HTMLButtonElement>('.str-agents__history__open') ??
    []),
];

/** The button of `list` that opens the conversation `id`. */
export const rowIn = (list: HTMLElement | null, id: string | undefined) =>
  rowsIn(list).find((row) => row.dataset.id === id);

/** The button of `list` for the menu of the conversation `id`. */
export const moreButtonIn = (
  list: HTMLElement | null,
  id: string | undefined,
) =>
  rowIn(list, id)?.parentElement?.querySelector<HTMLButtonElement>(
    '.str-agents__history__more',
  ) ?? undefined;
