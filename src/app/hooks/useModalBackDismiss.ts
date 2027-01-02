import * as React from 'react';
import { useWorkspaceModals } from '../contexts/WorkspaceModalContext';
export { closeWorkspacePortalModals } from '../contexts/WorkspaceModalContext';

const MODAL_HISTORY_FLAG = '__mingyuModal';
const MODAL_BASE_URL_FLAG = '__mingyuModalBaseUrl';

type ModalDismissLayer = {
  id: string;
  dismiss: () => void;
};

export function createModalBackDismiss(
  host: Pick<Window, 'history' | 'location'>,
  getTopPortalDismiss: () => (() => void) | undefined = () => undefined,
) {
  const { history, location } = host;
  let reactLayers: ModalDismissLayer[] = [];
  let guardUrl: string | undefined;

  const getGuard = (): true | 'dismissed' | undefined => history.state?.[MODAL_HISTORY_FLAG];
  const getGuardBaseUrl = (): string | undefined => {
    const raw = history.state?.[MODAL_BASE_URL_FLAG];
    return typeof raw === 'string' && raw ? raw : undefined;
  };
  const syncGuard = () => {
    const guard = getGuard();
    const open = reactLayers.length > 0 || Boolean(getTopPortalDismiss());
    if (!guard) {
      guardUrl = undefined;
    } else {
      // Do not overwrite guardUrl with the mutated location.href after replaceState on the guard entry.
      guardUrl = getGuardBaseUrl() ?? guardUrl ?? location.href;
    }
    if (open ? guard === true : guard !== true) return;

    try {
      const baseUrl = guard ? (guardUrl ?? location.href) : location.href;
      const state = {
        ...history.state,
        [MODAL_HISTORY_FLAG]: open ? true : 'dismissed',
        [MODAL_BASE_URL_FLAG]: baseUrl,
      };
      if (guard) history.replaceState(state, '', location.href);
      else history.pushState(state, '', location.href);
      guardUrl = baseUrl;
    } catch {
      // The browser may restrict history writes until the document is interactive.
    }
  };

  return {
    syncGuard,
    parkGuard() {
      if (getGuard() !== true) return;
      try {
        history.replaceState({
          ...history.state,
          [MODAL_HISTORY_FLAG]: 'dismissed',
          [MODAL_BASE_URL_FLAG]: getGuardBaseUrl() ?? guardUrl ?? location.href,
        }, '', location.href);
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
      guardUrl = getGuard() ? (getGuardBaseUrl() ?? location.href) : undefined;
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
  const modals = useWorkspaceModals();
  const [controller] = React.useState(() =>
    typeof window === 'undefined' ? null : createModalBackDismiss(window, () => {
      const { place, inspiration, term, detail } = modals.getSnapshot();
      const topDetail = detail[detail.length - 1];
      const newestKey = Math.max(place?.key ?? 0, inspiration?.key ?? 0, term?.key ?? 0, topDetail?.key ?? 0);
      if (newestKey === 0) return undefined;
      if (place?.key === newestKey) return () => modals.close('place', place.key);
      if (inspiration?.key === newestKey) return () => modals.close('inspiration', inspiration.key);
      if (topDetail?.key === newestKey) return () => modals.close('detail', topDetail.key);
      if (term?.key === newestKey) return () => modals.close('term', term.key);
      return undefined;
    }),
  );

  React.useLayoutEffect(() => {
    controller?.setReactLayers(layers);
  }, [controller, layers]);

  React.useLayoutEffect(() => {
    if (!controller) return undefined;
    return modals.subscribe(() => controller.syncGuard());
  }, [controller, modals]);

  return {
    consumePopState: controller?.consumePopState ?? ignorePopState,
    parkGuard: controller?.parkGuard ?? ignorePopState,
  };
}

const ignorePopState = () => false;
