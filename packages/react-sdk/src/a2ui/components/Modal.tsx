import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactA2uiComponentProps } from '@a2ui/react';
import type { ComponentContext } from '@a2ui/web_core';
import { useAgentTranslation } from '../../i18n/index.js';
import { accessibilityOf, type Weighted } from './shared.js';

type ModalProps = Weighted & { content: string; trigger: string };

// The type of a component of the surface, following it: an agent may write a component after
// the one that names it.
const useComponentType = (context: ComponentContext, id: string) => {
  const components = context.surfaceComponents;
  const subscribe = useCallback(
    (onChange: () => void) => {
      const created = components.onCreated.subscribe(onChange);
      const deleted = components.onDeleted.subscribe(onChange);
      return () => {
        created.unsubscribe();
        deleted.unsubscribe();
      };
    },
    [components],
  );
  return useSyncExternalStore(subscribe, () => components.get(id)?.type);
};

/**
 * A Modal that opens as a dialog: focus moves into it and stays there while it is open, Escape
 * and the backdrop close it, focus goes back to what opened it, and it shows above everything,
 * whatever the reply's layout. A tap on its trigger opens it, and a Button's own action still
 * runs; another trigger opens from the keyboard too.
 */
export const A2UIModal = ({
  accessibilityRef,
  buildChild,
  context,
  props,
}: ReactA2uiComponentProps<ModalProps>) => {
  const { t } = useAgentTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    if (!element || isOpen === element.open) return;
    if (isOpen) {
      if (typeof element.showModal === 'function') element.showModal();
      else element.setAttribute('open', '');
    } else if (typeof element.close === 'function') element.close();
    else element.removeAttribute('open');
  }, [isOpen]);
  // The trigger as the agent named it: `props` has it as the node it rendered.
  const { trigger } = context.componentModel.properties;
  const opensItself =
    useComponentType(context, typeof trigger === 'string' ? trigger : '') ===
    'Button';
  const open = () => setOpen(true);
  return (
    <>
      <div
        className="str-agents__a2ui-modal__trigger"
        onClickCapture={open}
        {...(opensItself
          ? {}
          : {
              onKeyDown: (event: KeyboardEvent) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                open();
              },
              role: 'button',
              tabIndex: 0,
            })}
      >
        {buildChild(props.trigger)}
      </div>
      <dialog
        {...accessibilityOf(props)}
        className="str-agents__a2ui-modal"
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
        onClose={() => setOpen(false)}
        ref={(element) => {
          dialog.current = element;
          accessibilityRef?.(element);
        }}
      >
        <div className="str-agents__a2ui-modal__content">
          <button
            aria-label={t('common.close.label', 'Close')}
            className="str-agents__a2ui-modal__close"
            onClick={() => setOpen(false)}
            type="button"
          >
            ×
          </button>
          {isOpen && buildChild(props.content)}
        </div>
      </dialog>
    </>
  );
};
