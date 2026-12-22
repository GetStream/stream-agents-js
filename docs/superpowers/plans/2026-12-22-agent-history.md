# Agent history implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the React SDK a conversation history sidebar, over a history state in the core.

**Architecture:** `AgentHistoryState` in the core reads and changes an agent's sessions and publishes one value through a `StateStore`. A hook ties it to a component and to the open conversation. Three React parts draw it: the view, a layout that opens and closes it, and a toggle.

**Tech stack:** TypeScript, `@stream-io/state-store`, React, plain CSS; `node:test` in the core, vitest with happy-dom in react-sdk.

**Spec:** `docs/superpowers/specs/2026-12-22-agent-history-design.md`

## Global constraints

- Work on `feat/agent-history`, branched from `main`. Never force push or amend. One commit per task, as the user approved; no AI attribution in them.
- Changesets are `patch`. `keys.ts` and `catalog.fixture.json` are generated: run `build-translations`.
- No keyboard shortcut and no storage in the SDK for the sidebar: the app does both.
- CSS classes start `str-agents__history`; existing tokens; light, dark and right to left.
- New translation keys start `history.` and go in `REACT_ONLY` in `scripts/i18n/parity.test.mts`.
- Overlay below **1024px** of the layout's own width. Opening and closing **240ms**, ease-out; at once under reduced motion. Placeholders after **300ms**. Search waits **300ms**.
- Sizes and colors: read from Figma (file `Q93CWBmruPM5zn6Jj7p2tK`, node `837-55331`) in Chrome as each part is styled.
- A task is done when `yarn lint:ci:all`, `yarn build:all`, `yarn typecheck:all` and its package's tests pass.

## Review focus

1. A slow answer for an old search arrives after a newer one: it never shows. (Task 1)
2. A row is deleted or renamed while a refresh is under way: the refresh doesn't bring the old row back. (Task 2)
3. Enter ends an input method's composition while renaming: it doesn't save. (Task 5)
4. Escape in a menu, a rename, the search or the delete dialog closes only that, not the overlay around it. (Task 6)
5. A whole page holds only sessions that can't be reopened: the next one is read, rather than "No conversations yet". (Task 1)

## Files

| File                                                          | Holds                                                 |
| ------------------------------------------------------------- | ----------------------------------------------------- |
| `packages/core/src/agent-history/types.ts`                    | `AgentHistoryItem`, `AgentHistoryStateValue`, options |
| `packages/core/src/agent-history/state.ts`                    | `AgentHistoryState`                                   |
| `packages/core/src/react/history/groups.ts`                   | `historyGroups`                                       |
| `packages/core/src/react/history/useAgentHistoryState.ts`     | the hook                                              |
| `packages/react-sdk/src/internal/menuKeys.ts`                 | arrow keys of a menu, shared with the composer's      |
| `packages/react-sdk/src/history/AgentHistoryView.tsx`         | header, search, list, states                          |
| `packages/react-sdk/src/history/HistoryRow.tsx`               | a row, its menu and its rename                        |
| `packages/react-sdk/src/history/DeleteConversationDialog.tsx` | the confirmation                                      |
| `packages/react-sdk/src/history/AgentHistoryLayout.tsx`       | layout, context, `useAgentHistoryLayout`, toggle      |
| `packages/react-sdk/src/styles/50-history.css`                | all of its styles                                     |

---

### Task 1: The core reads the history

**Files:** create `agent-history/types.ts`, `agent-history/state.ts`; export both from `packages/core/src/index.ts`; test `packages/core/tests/agent-history.test.ts`.

**Interfaces, produced:**

```ts
type AgentHistoryItem = {
  readonly id: string;
  readonly title: string | undefined;
  readonly isPinned: boolean;
  readonly lastActiveAt: Date;
};
type AgentHistoryStateValue = {
  readonly items: readonly AgentHistoryItem[];
  readonly status: 'loading' | 'ready' | 'failed';
  readonly error: unknown;
  readonly search: string;
  readonly searched: string;
  readonly hasMore: boolean;
  readonly isLoadingMore: boolean;
};
type AgentHistoryStateOptions = { readonly pageSize?: number | undefined }; // 50
class AgentHistoryState {
  readonly state: StateStore<AgentHistoryStateValue>;
  static create(
    agent: AgentHandle,
    options?: AgentHistoryStateOptions,
  ): AgentHistoryState; // reads at once
  static preview(value?: Partial<AgentHistoryStateValue>): AgentHistoryState; // no agent; changes apply locally
  reload(): Promise<void>;
  loadMore(): Promise<void>;
  setSearch(text: string): void;
  close(): void;
}
```

- [ ] **Step 1: Write failing tests**, with the fake `router` of `resource.test.ts` and fake timers of `clock.ts`:
  - `reads pinned first, then newest`: the body is `{ filter: { agent: 'docs' }, sort: [{ field: 'pinned' }, { field: 'last_message_at' }], limit: 50 }`; status goes `loading` to `ready`.
  - `dates a conversation by its last response, else by when it began`.
  - `leaves out sessions without a conversation, and reads on past a page of only those`: first page has none and `next_cursor: 'c2'`; two requests are made and `items.length` is 1.
  - `loads more once at a time, without a conversation twice`: two `loadMore()` calls send one request with `cursor`; an id on both pages shows once.
  - `searches once typing pauses`: `setSearch('a')`, then `setSearch('ab')` within 300ms sends one request with `text: { $q: 'ab' }`; `searched` is `'ab'` only once answered; items are newest first.
  - `restores the list at once as the search is cleared`: no timer has to pass.
  - `shows only the latest read`: the answer to `'a'` held back until after `'ab'`'s leaves `'ab'`'s items.
  - `keeps what is shown while refreshing, and rereads as many`: with 80 loaded, `reload()` sends `limit: 80`, status stays `ready`.
  - `says why a first read failed, and recovers`: status `failed`, then `ready` with `error` undefined after `reload()`.
  - `keeps the list when a refresh fails`: status stays `ready`, `error` is set.
  - `ignores answers once closed`.
- [ ] **Step 2: Run** `yarn workspace @stream-io/stream-agents test`. Expected: it doesn't compile, `AgentHistoryState` is missing.
- [ ] **Step 3: Implement.** One read counter shared by `reload`, search and `loadMore`; an answer whose number isn't the latest is dropped. A refresh asks for `min(200, max(pageSize, loaded))` and replaces the list and its cursor, so past 200 the rest loads again on scroll.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): read an agent's conversation history`.

### Task 2: The core changes the history

**Files:** modify `agent-history/state.ts`; test `agent-history.test.ts`.

**Interfaces, produced:** on `AgentHistoryState`, each `true` once done and `false` when it failed, never throwing:

```ts
rename(id: string, title: string): Promise<boolean>;
setPinned(id: string, pinned: boolean): Promise<boolean>;
delete(id: string): Promise<boolean>;
```

- [ ] **Step 1: Write failing tests:**
  - `renames at once, and puts the title back when refused`: the item reads the new title before the answer; after a 500 it reads the old one, the result is `false` and `error` is set.
  - `trims a title, and sends no blank one`: `rename(id, '  ')` is `false` with no request.
  - `moves a pinned conversation to the top, and back when refused`.
  - `deletes at once, and puts it back in its place when refused`.
  - `keeps a change over a refresh that began before it`: start `reload()`, `delete(id)`, then answer the reload with the row still in it; the row doesn't show. The same for `rename`.
  - `changes a preview with nothing behind it`.
- [ ] **Step 2: Run.** Expected: FAIL, the methods are missing.
- [ ] **Step 3: Implement** with `sessions.update(id, { title })`, `pin`, `unpin`, `delete`. A change under way is kept in a map by id and laid over every read until the first read that began after it was answered.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): rename, pin and delete conversations of the history`.

### Task 3: The hook and the groups

**Files:** create `react/history/{index,groups,useAgentHistoryState}.ts`; export from `packages/core/src/react.ts`; test `packages/core/tests/react-history.test.tsx`.

**Interfaces.** Consumes `AgentHistoryState` and `AgentSessionState`. Produces:

```ts
type HistoryGroupKey = 'pinned' | 'today' | 'previous7Days' | 'earlier';
function historyGroups(
  items: readonly AgentHistoryItem[],
  now?: Date,
): readonly {
  readonly key: HistoryGroupKey;
  readonly items: readonly AgentHistoryItem[];
}[];
function useAgentHistoryState(
  agent: AgentHandle | undefined,
  options?: AgentHistoryStateOptions & {
    readonly conversation?: AgentSessionState | undefined;
  },
): AgentHistoryState | undefined;
```

- [ ] **Step 1: Write failing tests:**
  - `groups by calendar day`: with `now` 2026-12-22 00:30, 00:10 that day is `today`; 23:50 the day before and 2026-12-15 are `previous7Days`; 2026-12-14 is `earlier`; pinned ones are only in `pinned`; empty groups are absent.
  - `makes one state per agent and user, and closes it on unmount`, under Strict Mode too.
  - `refreshes as a reply ends`: `status` of the conversation going from streaming to idle sends one more query; streaming text sends none.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**, following `useAgentSessionState` (`useAgentOwner`, made in an effect). Use `isAnswering(status)` to see a reply end. Import `AgentSessionState` as a type only.
- [ ] **Step 4: Run the tests, then** `yarn api:snapshot`.
- [ ] **Step 5: Commit** `feat(core): useAgentHistoryState and historyGroups`.

### Task 4: The view: list, search and states

**Files:** create `history/AgentHistoryView.tsx`, `history/HistoryRow.tsx`, `styles/50-history.css`, and icons not there yet (sidebar, search, more, pin, chats) in `icons.tsx`; export from `index.ts`; test `packages/react-sdk/tests/AgentHistoryView.test.tsx`.

**Interfaces, produced:**

```ts
type AgentHistoryViewProps = {
  readonly state: AgentHistoryState;
  readonly selectedId?: string | undefined;
  readonly onOpen: (item: AgentHistoryItem) => void;
  readonly onNewChat: () => void;
  readonly footer?: ReactNode;
  readonly className?: string | undefined;
};
```

Copy, by key: `history.newChat.label` "New chat"; `history.search.label` "Search"; `history.search.cancel.label` "Cancel"; `history.group.pinned` "Pinned", `.today` "Today", `.previous7Days` "Previous 7 Days", `.earlier` "Earlier"; `history.untitled.label` "New conversation"; `history.empty.title` "No conversations yet" and `.description` "Start a chat and it will show up here"; `history.noResults.title` "No conversations found" and `.description`, whose text is read from Figma; `history.failed.title` "Couldn't load conversations"; `history.changeFailed.text` "Couldn't save that change".

- [ ] **Step 1: Write failing tests**, over `AgentHistoryState.preview`:
  - `shows the groups in order, the open conversation marked`: `aria-current="page"` on `selectedId` only.
  - `opens with a click or Enter`; `moves between rows with Up and Down, one stop for Tab`.
  - `searches from its button`: the field takes focus; Down goes to the first result; Escape and Cancel clear it and return focus to the button.
  - `says there are none, with search disabled`; `announces no results`: the text is in a `role="status"`.
  - `shows placeholders only after 300ms, New chat working meanwhile`.
  - `offers Retry when nothing loaded`: a press calls `reload`.
  - `loads more as the end comes into view`: a stubbed `IntersectionObserver` calls `loadMore`.
- [ ] **Step 2: Run** `yarn workspace @stream-io/stream-agents-react test`. Expected: FAIL.
- [ ] **Step 3: Implement** and style from Figma: Open, Search, No Results, Empty, Loading, Long List, Row States.
- [ ] **Step 4: Run** `build-translations`, add the keys to `REACT_ONLY`, then the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(react): AgentHistoryView`.

### Task 5: Row menu, rename and delete

**Files:** create `internal/menuKeys.ts`, `history/DeleteConversationDialog.tsx`; modify `HistoryRow.tsx`, `AgentHistoryView.tsx`, `composer/chat-options/MessageComposerPickerView.tsx`; test `AgentHistoryView.test.tsx`.

**Interfaces, produced:** `moveInMenu(event: KeyboardEvent<HTMLElement>): void`, the composer menu's Up, Down, Home and End, moved out of `MessageComposerPickerView` unchanged.

Copy: `history.row.more.label` "More options"; `history.row.pin.label` "Pin", `.unpin` "Unpin", `.rename` "Rename", `.delete` "Delete"; `history.rename.label` "Conversation title"; `history.delete.title` "Delete conversation?"; `history.delete.description` "'{{ title }}' will be deleted for good."

- [ ] **Step 1: Write failing tests:**
  - `opens the menu from the more button, Right on a row, or a long press`: 500ms of a touch that doesn't move; one that moves 10px opens nothing, and the click after a long press doesn't open the conversation.
  - `says Unpin for a pinned conversation`; `goes through the menu with the arrows, and Escape returns to the row`.
  - `renames in place`: the cursor is at the end; Enter and blur save, Escape doesn't; an empty title isn't saved; Enter with `isComposing` does nothing.
  - `asks before deleting, on Cancel first`; Escape cancels.
  - `starts a new chat when the open conversation is deleted`: `onNewChat` once for `selectedId`, never for another.
  - `says so when a change is refused`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** The menu uses `role="menu"`; the dialog is a modal `<dialog>`, opened as `AttachmentLightbox` opens its own.
- [ ] **Step 4: Run all react-sdk tests**, the composer menu's included. Expected: PASS.
- [ ] **Step 5: Commit** `feat(react): pin, rename and delete from the history`.

### Task 6: The layout and the toggle

**Files:** create `history/AgentHistoryLayout.tsx`; modify `AgentHistoryView.tsx`, `50-history.css`, `index.ts`; test `packages/react-sdk/tests/AgentHistoryLayout.test.tsx`.

**Interfaces, produced:**

```ts
type AgentHistoryLayoutProps = {
  readonly sidebar: ReactNode;
  readonly children: ReactNode;
  readonly defaultOpen?: boolean | undefined; // true; a wide layout only
  readonly onOpenChange?:
    ((open: boolean, how: { readonly isOverlay: boolean }) => void) | undefined;
  readonly className?: string | undefined;
};
function useAgentHistoryLayout():
  { isOpen: boolean; isOverlay: boolean; toggle: () => void } | undefined;
const AgentHistoryToggle: (props: { className?: string }) => ReactNode; // null while open, or outside a layout
```

Copy: `history.open.label` "Open sidebar"; `history.close.label` "Close sidebar".

- [ ] **Step 1: Write failing tests**, with a stubbed `ResizeObserver`:
  - `starts as defaultOpen says when wide, and closed when narrow`: at 1024 and 1023.
  - `tells the app of each change`: `onOpenChange` gets `(false, { isOverlay: false })`; crossing 1024 alone calls nothing.
  - `keeps its children mounted`: a child's mount count stays 1 through toggles and resizes.
  - `closes the overlay on the scrim, Escape, opening and starting a conversation`, focus going to the toggle; when wide those leave it open.
  - `keeps focus inside the overlay`: the children are `inert` while it is open.
  - `closes one thing at a time on Escape`: with a row menu, a rename, a search or the delete dialog open, Escape leaves the overlay open.
  - `is out of reach while closed`: the sidebar is `inert`.
  - `has no shortcut and stores nothing`: Cmd+. does nothing and `localStorage` is empty.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Wide and narrow keep their own open state, so resizing back restores the wide one.
- [ ] **Step 4: Run the tests, then** `yarn api:snapshot`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(react): AgentHistoryLayout and AgentHistoryToggle`.

### Task 7: The sample, docs and a live check

**Files:** modify the sample's `App.tsx`, `ChatView.tsx`, `styles.css`, `strings.ts` (Italian for the new keys), `README.md` and tests; delete `ConversationList.tsx`, `conversations.ts`, `sections.ts` and tests only of those; modify `packages/react-sdk/DEVELOPMENT.md` (its table of views); create `.changeset/agent-history.md`.

- [ ] **Step 1: Write a failing sample test:** `toggles the sidebar with Cmd+. and Ctrl+., and remembers a wide one`, on the existing `juno.sidebar-collapsed` flag.
- [ ] **Step 2: Move the sample over.** The account and theme switch become `footer`. URL, Back and incognito behavior stay as they are.
- [ ] **Step 3: Write the changeset**, `patch` for core and react: what each part does, and that shortcuts and remembering are the app's.
- [ ] **Step 4: Run everything:** `lint:ci:all`, `build:all`, `typecheck:all`, `test:scripts`, `test:ci:all`, `api:check`, `changeset:check`. Expected: each exits 0.
- [ ] **Step 5: Check it live in Chrome**, light and dark, at 1440 and 800 wide: open, search, pin and unpin. Rename and delete only a conversation made for the check. Open and close the sidebar during a reply: it goes on. Compare sizes with Figma.
- [ ] **Step 6: Commit** `feat(sample): use the SDK's history sidebar`.

Not covered by these checks: a long press on a real phone.
