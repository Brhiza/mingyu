import * as React from 'react';
import {
  closePlaceModalSession,
  closeQuestionInspirationSession,
  closeTermModalSession,
  getModalBusSnapshot,
  subscribeModalBus,
} from '../modal-bus';

const MODAL_HISTORY_FLAG = '__mingyuModal';

type ModalDismissLayer = {
  id: string;
  dismiss: () => void;
};

export function closeWorkspacePortalModals(): void {
  const { place, inspiration } = getModalBusSnapshot();
  closeTermModalSession();
  if (inspiration) closeQuestionInspirationSession(inspiration.key);
  if (place) closePlaceModalSession(place.key);
}

function getTopPortalDismiss(): (() => void) | undefined {
  const { place, inspiration, term } = getModalBusSnapshot();
  const newestKey = Math.max(place?.key ?? 0, inspiration?.key ?? 0, term?.key ?? 0);
  if (place?.key === newestKey) return () => closePlaceModalSession(place.key);
  if (inspiration?.key === newestKey) return () => closeQuestionInspirationSession(inspiration.key);
  if (term?.key === newestKey) return closeTermModalSession;
}

export function createModalBackDismiss(host: Pick<Window, 'history' | 'location'>) {
  const { history, location } = host;
  let reactLayers: ModalDismissLayer[] = [];
  let guardUrl: string | undefined;

  const getGuard = (): true | 'dismissed' | undefined => history.state?.[MODAL_HISTORY_FLAG];
  const syncGuard = () => {
    const guard = getGuard();
    const open = reactLayers.length > 0 || Boolean(getTopPortalDismiss());
    guardUrl = guard ? location.href : undefined;
    if (open ? guard === true : guard !== true) return;

    try {
      const state = { ...history.state, [MODAL_HISTORY_FLAG]: open ? true : 'dismissed' };
      if (guard) history.replaceState(state, '', location.href);
      else history.pushState(state, '', location.href);
      guardUrl = location.href;
    } catch {
      // The browser may restrict history writes until the document is interactive.
    }
  };

  return {
    syncGuard,
    parkGuard() {
      if (getGuard() !== true) return;
      try {
        history.replaceState({ ...history.state, [MODAL_HISTORY_FLAG]: 'dismissed' }, '', location.href);
      } catch {
        // Navigation can still proceed if the history entry is read-only.
      }
    },
    setReactLayers(layers: ModalDismissLayer[]) {
      const next = new Map(layers.map((layer) => [layer.id, layer]));
      const ordered: ModalDismissLayer[] = [];
      for (const { id } of reactLayers) {
        const layer = next.get(id);
        if (layer) ordered.push(layer);
        next.delete(id);
      }
      reactLayers = [...ordered, ...next.values()];
      syncGuard();
    },
    consumePopState(): boolean {
      const fromGuard = guardUrl === location.href && !getGuard();
      guardUrl = getGuard() ? location.href : undefined;
      if (!fromGuard) return false;

      const dismissPortal = getTopPortalDismiss();
      const dismissLayer = dismissPortal ?? reactLayers.pop()?.dismiss;
      if (dismissLayer) {
        dismissLayer();
        syncGuard();
      } else {
        // A button-close parks the guard synchronously so it can't undo a route push.
        // A later browser Back skips the parked entry's identical underlying URL.
        history.back();
      }
      return true;
    },
  };
}

/** 让浏览器返回键每次关闭一层弹窗。 */
export function useModalBackDismiss(layers: ModalDismissLayer[]) {
  const [controller] = React.useState(() =>
    typeof window === 'undefined' ? null : createModalBackDismiss(window),
  );

  React.useLayoutEffect(() => {
    if (!controller) return;
    return subscribeModalBus(controller.syncGuard);
  }, [controller]);
  React.useLayoutEffect(() => {
    controller?.setReactLayers(layers);
  });

  return {
    consumePopState: controller?.consumePopState ?? ignorePopState,
    parkGuard: controller?.parkGuard ?? ignorePopState,
  };
}

const ignorePopState = () => false;
