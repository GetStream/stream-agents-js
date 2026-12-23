import { useStableCallback } from '@stream-io/stream-agents/react';
import { type RefObject, useEffect } from 'react';

/**
 * Shows `dialog` over the page for as long as it is mounted, with focus on `first`, and gives
 * focus back to what had it as it goes.
 */
export const useModalDialog = (
  dialog: RefObject<HTMLDialogElement | null>,
  first: RefObject<HTMLElement | null>,
  onClose: () => void,
) => {
  // Read when it is called, so a new `onClose` on each render of the parent doesn't close and
  // open the dialog again.
  const close = useStableCallback(onClose);
  useEffect(() => {
    const element = dialog.current;
    if (!element) {
      return;
    }
    const opener =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : undefined;
    // A modal dialog closes on Escape through its `cancel`; without one, Escape is listened for.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    const modal = typeof element.showModal === 'function';
    if (modal) {
      element.showModal();
    } else {
      element.setAttribute('open', '');
      document.addEventListener('keydown', onKey);
    }
    first.current?.focus();
    return () => {
      if (!modal) {
        document.removeEventListener('keydown', onKey);
      }
      if (element.open && typeof element.close === 'function') {
        element.close();
      }
      if (opener?.isConnected) {
        opener.focus();
      }
    };
  }, [close, dialog, first]);
};
