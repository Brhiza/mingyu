import * as React from 'react';
import {
  getPwaSnapshot,
  getServerPwaSnapshot,
  subscribePwaStatus,
  type PwaSnapshot,
} from '../../lib/pwa';

export function usePwaStatus(): PwaSnapshot {
  return React.useSyncExternalStore(
    subscribePwaStatus,
    getPwaSnapshot,
    getServerPwaSnapshot,
  );
}
