import * as React from 'react';

export function useRitualTimeout() {
  const ritualTimerRef = React.useRef<number | null>(null);
  const clearRitualTimer = React.useCallback(() => {
    if (ritualTimerRef.current !== null) {
      window.clearTimeout(ritualTimerRef.current);
      ritualTimerRef.current = null;
    }
  }, []);
  React.useEffect(() => clearRitualTimer, [clearRitualTimer]);
  const schedule = (action: () => void, delay: number) => {
    clearRitualTimer();
    ritualTimerRef.current = window.setTimeout(() => {
      ritualTimerRef.current = null;
      action();
    }, delay);
  };
  return { ritualTimerRef, clearRitualTimer, schedule };
}
