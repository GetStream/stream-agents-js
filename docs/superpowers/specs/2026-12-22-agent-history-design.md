# Agent history: design

Status: approved and built. Source: Figma "Agent SDK Design", page Agent History, frame Web / History
(node 837-55331), all of whose screens are marked **Draft**.

## Intent

People who talk to an agent want to find, reopen and tidy up past conversations. Today an app has to
build that list itself: the web sample does, in `ConversationList.tsx`, `conversations.ts` and
`sections.ts`. The SDK should give it to customers, as it gives them the conversation.

**Goals**

- A web history sidebar that matches Figma and works once it is given an agent.
- State with no view in it, which React Native can use later.
- The web sample uses it in place of its own list.

**Not in this work**

- A React Native view, folders or projects, sharing, bulk actions, undoing a delete.
- Who is signed in: the SDK doesn't know the person's name or picture. The app gives the footer.
- Routing: the app decides what opening a conversation does to its URL.
- Keyboard shortcuts for the sidebar, and remembering whether it was open: the app does both.

**Would make it a failure**

- An app has to refresh the list by hand after a reply.
- Opening or closing the sidebar interrupts a reply or remounts the conversation.

## Approaches

1. **State plus view (picked).** The core owns loading, search and changes; React draws it. The same
   split as `AgentSessionState` and `AgentSessionView`. The most public API of the two.
2. **View only.** The app supplies rows and handlers. Smaller, but every app writes paging, search
   races and rollback again.

## Core: `AgentHistoryState`

In `packages/core/src/agent-history/`, exported from `@stream-io/stream-agents`: it needs no Stream Chat.

```ts
const history = AgentHistoryState.create(client.agent('support'), { pageSize: 50 });

type AgentHistoryStateValue = {
  readonly items: readonly AgentHistoryItem[]; // pinned first, then newest first
  readonly status: 'loading' | 'ready' | 'failed'; // of the list shown; a refresh stays 'ready'
  readonly error: unknown; // the last failure, of a read or a change, until the next success
  readonly search: string; // what is typed
  readonly searched: string; // what `items` answer
  readonly hasMore: boolean;
  readonly isLoadingMore: boolean;
};

type AgentHistoryItem = {
  readonly id: string; // the session's
  readonly title: string | undefined;
  readonly isPinned: boolean;
  readonly lastActiveAt: Date; // last_response_at, else created_at
};

history.reload(): Promise<void>;
history.loadMore(): Promise<void>;
history.setSearch(text: string): void; // waits 300ms for typing to pause; '' restores the list at once
history.rename(id: string, title: string): Promise<boolean>;
history.setPinned(id: string, pinned: boolean): Promise<boolean>;
history.delete(id: string): Promise<boolean>;
history.close(): void; // answers under way are ignored
AgentHistoryState.preview({ items }); // for stories and tests
```

- **Reading.** `sessions.query` sorted by `pinned`, then `last_message_at`; `sessions.search` when there
  is a search. Sessions without a `conversation_id` can't be reopened and are left out. A page left
  empty by that reads the next one.
- **Races.** Only the latest read's answer shows. Items are kept by id, so none shows twice.
- **Refreshing** keeps what is shown and rereads as many rows as are loaded, 200 at a time at most.
- **Changes** show at once and resolve `false` when they fail: the row goes back and `error` says why. A
  blank title is not sent. They never throw, as `AgentSessionState`'s actions don't.
- **Search** is the server's, which also reads descriptions, project and agent names. Figma says titles;
  filtering what is loaded would miss older conversations. Results come by relevance and are put in
  date order, since the design groups them.

In `@stream-io/stream-agents/react`:

```ts
const history = useAgentHistoryState(agent, { conversation });
```

It makes the state in an effect and closes it with the component, as `useAgentSessionState` does, and
makes another when the signed-in user changes. `conversation`, an `AgentSessionState`, is optional: the
list refreshes as each of its replies ends, which is when a new conversation appears. Its title comes a
little after the reply, so the list is read again until it is there, for up to 30 seconds.

`historyGroups(items, now)` gives the groups: `pinned`, `today`, `previous7Days`, `earlier`, without
empty ones. Days are the device's calendar days. The view translates the names.

## React: three parts

In `packages/react-sdk/src/history/`.

```tsx
<AgentHistoryLayout
  sidebar={
    history && (
      <AgentHistoryView
        state={history}
        selectedId={sessionId}
        onOpen={(item) => open(item.id)}
        onNewChat={() => open(undefined)}
        footer={<Account />}
      />
    )
  }
>
  <header>
    <AgentHistoryToggle /> Assistant
  </header>
  <AgentSessionView state={conversation} />
</AgentHistoryLayout>
```

**`AgentHistoryView`**: the sidebar's inside. Usable on its own, in an app with its own layout.

- Header with the toggle (inside a layout only) and search; "New chat"; the groups; `footer`.
- Only the list scrolls. A divider shows under "New chat" once it has. The end coming into view loads more.
- **Row:** Enter or a click opens it. Up and Down move between rows, Right to its more button, Tab leaves.
- **Row menu:** Pin or Unpin, Rename, Delete. The more button shows on hover and focus; a long press opens
  the menu on touch. Arrow keys move, Escape closes and returns focus to the row.
- **Rename:** in place, cursor at the end. Enter or a click outside saves, Escape restores.
- **Delete:** a dialog, focus on Cancel. Deleting the open conversation calls `onNewChat`.
- **Search:** the button becomes a field with focus. Down goes to the first result. Cancel or Escape clears.
- **States:** loading placeholders after 300ms; "No conversations yet", with search disabled; "No
  conversations found", announced; a failure with Retry when nothing could be loaded, a Retry under
  the list when its next page could not, and a short notice over it when a change failed.
- An untitled conversation reads "New conversation".

**`AgentHistoryLayout`**: the sidebar beside its children.

- Opens and closes in 240ms, ease-out; at once under reduced motion. Children stay mounted.
- Below 1024px of its own width the sidebar covers the children, behind a scrim. The scrim, Escape,
  opening a conversation or starting one closes it, and focus stays inside while it is open.
- The layout holds whether it is open. `defaultOpen` (true) says how a wide one starts; a narrow one always
  starts closed. `onOpenChange(open, { isOverlay })` tells the app of each change.
- It has no keyboard shortcut and stores nothing: both are the app's. Figma's Cmd+. / Ctrl+. and remembering
  the choice for the next visit are built from these:

```tsx
<AgentHistoryLayout
  defaultOpen={stored}
  onOpenChange={(open, { isOverlay }) => !isOverlay && store(open)}
  sidebar={…}
>

// Such as for a shortcut: `isOpen`, `isOverlay` and `toggle`, or undefined outside a layout.
const layout = useAgentHistoryLayout();
layout?.toggle();
```

**`AgentHistoryToggle`**: the sidebar button. In the app's header it shows only while the sidebar is
closed, in the same spot.

## Constraints

- Plain CSS, `str-agents__` classes, existing tokens, light and dark, right to left.
- Every string goes through translation, with generated keys. New keys are React-only in the parity test.
- The composer's menu already has the arrow-key logic; share it rather than copy it.
- A patch changeset for the core and React. Nothing here breaks existing code.

## Testing

- Core: paging, search races, rollback of each change, refreshing, closing.
- React: every keyboard path above, states, the narrow overlay, `onOpenChange` and `toggle`, accessibility names.
- Live in Chrome against the sample, in both themes, wide and narrow. Long press needs a real phone.

## The sample

`react-assistant` drops `ConversationList.tsx`, `conversations.ts` and `sections.ts`, and keeps its
account and theme switch as the footer. It adds the Cmd+. / Ctrl+. shortcut and
keeps the open state in its own `localStorage` flag, as it does today. Its collapsed icon rail goes, since Figma's closed state has none.

## Left to the builder

Exact sizes and colors, read from Figma as each part is built; file split; the wording of errors.

## Risk

The screens are drafts. State and behavior should hold if the look changes, so the core is built first.
