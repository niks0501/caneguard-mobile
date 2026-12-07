import { useCallback, useEffect, useRef } from 'react';

type DragCallbacks = {
  onDragBegin: () => void;
  onDragMove: (translationX: number, translationY: number) => void;
  onDragEnd: () => void;
};

/** Keep a gesture's callbacks current without rebuilding it during a drag. */
export function useStableDragCallbacks(callbacks: DragCallbacks) {
  const latest = useRef(callbacks);
  useEffect(() => { latest.current = callbacks; });
  const onBegin = useCallback(() => latest.current.onDragBegin(), []);
  const onMove = useCallback((translationX: number, translationY: number) => {
    latest.current.onDragMove(translationX, translationY);
  }, []);
  const onEnd = useCallback(() => latest.current.onDragEnd(), []);
  return { onBegin, onMove, onEnd };
}
