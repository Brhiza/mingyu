import { useCallback, useRef, useState } from 'react';
import { randomContext } from '../../../systems/random';

export function waitForCardBatch(signal: AbortSignal, delay = 110): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    signal.addEventListener('abort', finish, { once: true });
  });
}

export function pickAvailableCardSlot(count: number, picked: readonly number[], requested?: number) {
  const available = Array.from({ length: count }, (_, index) => index).filter((index) => !picked.includes(index));
  return requested !== undefined && available.includes(requested)
    ? requested
    : available[randomContext().integer(available.length)];
}

export function useCardDrawSession(resetDeck: () => void) {
  const [isBatchDrawing, setIsBatchDrawing] = useState(false);
  const [isShuffling, setIsShuffling] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [picked, setPicked] = useState<number[]>([]);
  const [focus, setFocus] = useState<number | null>(null);
  const draw = useRef<AbortController | null>(null);
  const timer = useRef<number | null>(null);

  const cancel = useCallback(() => {
    draw.current?.abort();
    draw.current = null;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    resetDeck();
  }, [resetDeck]);

  const clearTimers = useCallback(() => {
    cancel();
    setIsShuffling(false);
    setIsBatchDrawing(false);
  }, [cancel]);

  async function run(action: (signal: AbortSignal) => Promise<void>, batch = false) {
    if (timer.current !== null || draw.current) return;
    const controller = new AbortController();
    draw.current = controller;
    if (batch) setIsBatchDrawing(true);
    try {
      await action(controller.signal);
    } finally {
      if (draw.current === controller) {
        draw.current = null;
        if (batch) setIsBatchDrawing(false);
      }
    }
  }

  function shuffle(clearCards: () => void) {
    if (timer.current !== null || isBatchDrawing) return;
    clearTimers();
    setPicked([]);
    clearCards();
    setIsShuffling(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setIsShuffling(false);
      setShuffleSeed((seed) => seed + 1);
    }, 580);
  }

  return {
    isBatchDrawing, setIsBatchDrawing, isShuffling, setIsShuffling, shuffleSeed, setShuffleSeed,
    picked, setPicked, focus, setFocus, cancel, clearTimers, run, shuffle,
  };
}
