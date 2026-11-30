import { useLayoutEffect, type RefObject } from 'react';
import { clearVisualBoard, renderVisualBoard } from '../../web-boards';

export function useVisualBoard(ref: RefObject<HTMLElement | null>, method: string, result: unknown) {
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host || !result) return;
    void renderVisualBoard(host, method, result);
    return () => clearVisualBoard(host);
  }, [ref, method, result]);
}
