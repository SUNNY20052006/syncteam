import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
  type SetStateAction,
} from 'react';
import type Konva from 'konva';
import { GRID_SIZE, type View } from './canvas-viewport';

// Konva paints camera input at animation-frame cadence. Large boards throttle
// React culling/controls to ten updates/second, then commit the exact final view.
export function useCamera(stage: RefObject<Konva.Stage>, container: RefObject<HTMLDivElement>) {
  const [view, setState] = useState<View>({ x: 170, y: 120, scale: 1 });
  const live = useRef(view);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const paint = useCallback(() => {
    stage.current?.position(live.current);
    stage.current?.scale({ x: live.current.scale, y: live.current.scale });
    // Konva's setters already coalesce drawing into its animation frame.
    if (container.current) {
      container.current.style.backgroundPosition = `${live.current.x}px ${live.current.y}px`;
      container.current.style.backgroundSize = `${GRID_SIZE * live.current.scale}px ${GRID_SIZE * live.current.scale}px`;
    }
  }, []);
  const finish = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    paint();
    setState(live.current);
  }, [paint]);
  const change = useCallback((next: SetStateAction<View>) => {
    live.current = typeof next === 'function' ? next(live.current) : next;
  }, []);
  const setView = useCallback(
    (next: SetStateAction<View>) => {
      change(next);
      finish();
    },
    [change, finish],
  );
  const preview = useCallback(
    (next: SetStateAction<View>, throttle = true) => {
      change(next);
      paint();
      if (!throttle) {
        clearTimeout(timer.current);
        timer.current = undefined;
        setState(live.current);
        return;
      }
      timer.current ??= setTimeout(() => {
        timer.current = undefined;
        setState(live.current);
      }, 100);
    },
    [change, paint],
  );
  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );
  return { view, live, setView, preview, finish };
}
