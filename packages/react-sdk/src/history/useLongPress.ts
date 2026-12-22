import { useStableCallback } from '@stream-io/stream-agents/react';
import { type MouseEvent, type PointerEvent, useEffect, useRef } from 'react';

const LONG_PRESS_MS = 500;
/** How far a finger or pen may stray and still be pressing. */
const STRAY_PX = 10;

/** The handlers of an element that a finger or pen held still for half a second acts on. */
export const useLongPress = (onLongPress: () => void) => {
  const act = useStableCallback(onLongPress);
  const press = useRef<{
    readonly x: number;
    readonly y: number;
    readonly end: () => void;
  }>(undefined);
  const isTouch = useRef(false);
  const end = () => press.current?.end();
  useEffect(() => () => press.current?.end(), []);
  return {
    onContextMenu: (event: MouseEvent) => {
      // Android's, which comes with a long press. A mouse's right click keeps its menu.
      if (isTouch.current) {
        event.preventDefault();
      }
    },
    onPointerCancel: end,
    onPointerDown: ({
      clientX,
      clientY,
      currentTarget,
      button,
      pointerType,
    }: PointerEvent) => {
      end();
      // A pen's side button is a right click.
      isTouch.current =
        pointerType === 'touch' || (pointerType === 'pen' && button === 0);
      if (!isTouch.current) {
        return;
      }
      const onScroll = ({ target }: Event) => {
        if (target instanceof Node && target.contains(currentTarget)) {
          end();
        }
      };
      const timer = setTimeout(() => {
        end();
        act();
      }, LONG_PRESS_MS);
      document.addEventListener('scroll', onScroll, true);
      press.current = {
        end: () => {
          clearTimeout(timer);
          document.removeEventListener('scroll', onScroll, true);
          press.current = undefined;
        },
        x: clientX,
        y: clientY,
      };
    },
    onPointerMove: ({ clientX, clientY }: PointerEvent) => {
      const { x = clientX, y = clientY } = press.current ?? {};
      if (Math.hypot(clientX - x, clientY - y) >= STRAY_PX) {
        end();
      }
    },
    onPointerUp: end,
  };
};
