import * as React from 'react';
import { subscribeServiceWorkerControllerChange } from '../../lib/pwa';
import { getActiveSkinThemeFromDocument, getRemoteSkinsVersion, REMOTE_SKINS_LOADED_EVENT } from '../../web/remote-assets';
import { THEME_CHANGED_EVENT } from '../../web/workspace/workspace-preferences';

const skinEvents = [THEME_CHANGED_EVENT, REMOTE_SKINS_LOADED_EVENT] as const;

type SkinEventHost = Pick<Window, 'addEventListener' | 'removeEventListener'> & {
  navigator?: { serviceWorker?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> };
};

export function subscribeSkinAssets(
  host: SkinEventHost,
  listener: () => void,
  options?: { includeTheme?: boolean },
): () => void {
  const events = options?.includeTheme === false ? [REMOTE_SKINS_LOADED_EVENT] : skinEvents;
  for (const event of events) host.addEventListener(event, listener);
  const unsubscribeController = subscribeServiceWorkerControllerChange(listener, host);
  return () => {
    for (const event of events) host.removeEventListener(event, listener);
    unsubscribeController();
  };
}

const subscribers = new Set<() => void>();
let skinArtworkEventVersion = 0;
let skinArtworkVersion = 0;
let lastSnapshotSignature: string | undefined;
let stopSkinSubscription: (() => void) | undefined;

function notifySkinChange() {
  skinArtworkEventVersion += 1;
  subscribers.forEach((listener) => listener());
}

function subscribeToSkinArtwork(listener: () => void) {
  if (typeof window === 'undefined') return () => {};
  if (subscribers.size === 0) {
    stopSkinSubscription = subscribeSkinAssets(window, notifySkinChange);
  }
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
    if (subscribers.size === 0) {
      stopSkinSubscription?.();
      stopSkinSubscription = undefined;
    }
  };
}

function getSkinArtworkSnapshot(): number {
  const signature = `${getActiveSkinThemeFromDocument() ?? ''}:${getRemoteSkinsVersion()}:${skinArtworkEventVersion}`;
  if (lastSnapshotSignature === undefined) {
    lastSnapshotSignature = signature;
  } else if (signature !== lastSnapshotSignature) {
    lastSnapshotSignature = signature;
    skinArtworkVersion += 1;
  }
  return skinArtworkVersion;
}

function getSkinArtworkServerSnapshot(): number {
  return 0;
}

export function useSkinArtworkVersion(): number {
  return React.useSyncExternalStore(
    subscribeToSkinArtwork,
    getSkinArtworkSnapshot,
    getSkinArtworkServerSnapshot,
  );
}

export function useSkinArtwork() {
  const version = useSkinArtworkVersion();
  return { theme: getActiveSkinThemeFromDocument(), version };
}
