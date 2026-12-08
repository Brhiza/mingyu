import * as React from 'react';
import type { LocationEntry } from '../../systems/location';
import type { SynastryRelationship } from '../../systems/focus-presets';
import type { InspirationContextMode, InspirationMethod } from '../../web/workspace/inspiration-library-data';

import type { BirthPlaceSelection } from '../../web/workspace/birth-place-index';
export type { BirthPlaceSelection };

export interface BirthPlaceModalOptions {
  purpose?: 'birth' | 'observer';
  backdropClassName?: string;
  initialPlace?: string;
  initialDistrictId?: string;
  container?: HTMLElement;
  onConfirm?: (selection: BirthPlaceSelection) => void;
  onClose?: () => void;
}

export interface BirthPlaceModalController {
  open: (options?: Partial<BirthPlaceModalOptions>) => void;
  close: () => void;
  destroy: () => void;
  isOpen: () => boolean;
}

export interface PlaceModalSession {
  key: number;
  options: BirthPlaceModalOptions;
}

export interface InspirationSelection {
  label?: string;
  question: string;
  prompt: string;
}

export interface InspirationModalSession {
  key: number;
  method?: InspirationMethod;
  mode?: InspirationContextMode;
  compatRelationship?: SynastryRelationship;
  selectedQuestion?: string;
  onSelect: (question: string, item?: InspirationSelection) => void;
}

export interface TermModalFallback {
  title?: string;
  subtitle?: string;
  category?: string;
  summary?: string;
  detail?: string;
  keywords?: string[];
  advice?: string;
  classicRef?: string;
  preferHexagram?: boolean;
}

export interface TermModalSession {
  key: number;
  query: string;
  fallback?: TermModalFallback;
}

export interface WorkspaceModalSnapshot {
  place: PlaceModalSession | null;
  inspiration: InspirationModalSession | null;
  term: TermModalSession | null;
  detail: { key: number; dismiss: () => void } | null;
}

type ModalKind = keyof WorkspaceModalSnapshot;
const empty: WorkspaceModalSnapshot = { place: null, inspiration: null, term: null, detail: null };
const fallbackActions: WorkspaceModalActions = {
  getSnapshot: () => empty,
  openPlace: () => 0,
  openInspiration: () => 0,
  openTerm: () => {},
  registerDetail: () => () => {},
  close: () => {},
  closeAll: () => {},
};
type PlaceOptions = Partial<BirthPlaceModalOptions>;
type InspirationOptions = Omit<InspirationModalSession, 'key'>;

interface WorkspaceModalActions {
  getSnapshot: () => WorkspaceModalSnapshot;
  openPlace: (options: BirthPlaceModalOptions) => number;
  openInspiration: (options: InspirationOptions) => number;
  openTerm: (query: string, fallback?: TermModalFallback) => void;
  registerDetail: (dismiss: () => void) => () => void;
  close: (kind: ModalKind, key?: number) => void;
  closeAll: () => void;
}

const ModalState = React.createContext(empty);
const ModalActions = React.createContext<WorkspaceModalActions | null>(null);

// Legacy board renderers and place-picker clients call into the mounted workspace.
let mountedActions: WorkspaceModalActions | null = null;

export function WorkspaceModalProvider({ children }: React.PropsWithChildren) {
  const [snapshot, setSnapshot] = React.useState(empty);
  const current = React.useRef(empty);
  const sequence = React.useRef(0);
  const actions = React.useMemo<WorkspaceModalActions>(() => {
    function update(next: WorkspaceModalSnapshot) {
      current.current = next;
      setSnapshot(next);
    }
    function close(kind: ModalKind, key?: number) {
      const session = current.current[kind];
      if (!session || (key !== undefined && session.key !== key)) return;
      update({ ...current.current, [kind]: null });
      if ('options' in session) session.options.onClose?.();
      if ('dismiss' in session) session.dismiss();
    }
    return {
      getSnapshot: () => current.current,
      openPlace: (options) => {
        const key = ++sequence.current;
        update({ ...current.current, place: { key, options } });
        return key;
      },
      openInspiration: (options) => {
        const key = ++sequence.current;
        update({ ...current.current, inspiration: { ...options, key } });
        return key;
      },
      openTerm: (query, fallback) => {
        const cleaned = query.trim();
        if (!cleaned) return;
        update({ ...current.current, term: { key: ++sequence.current, query: cleaned, fallback } });
      },
      registerDetail: (dismiss) => {
        const key = ++sequence.current;
        update({ ...current.current, detail: { key, dismiss } });
        return () => {
          if (current.current.detail?.key === key) update({ ...current.current, detail: null });
        };
      },
      close,
      closeAll() {
        const { place, detail } = current.current;
        update(empty);
        detail?.dismiss();
        place?.options.onClose?.();
      },
    };
  }, []);

  React.useLayoutEffect(() => {
    mountedActions = actions;
    return () => { if (mountedActions === actions) mountedActions = null; };
  }, [actions]);

  return (
    <ModalActions.Provider value={actions}>
      <ModalState.Provider value={snapshot}>{children}</ModalState.Provider>
    </ModalActions.Provider>
  );
}

export function useWorkspaceModalSnapshot() {
  return React.useContext(ModalState);
}

export function useWorkspaceModals() {
  return React.useContext(ModalActions) ?? fallbackActions;
}

export function useWorkspaceDetailDismiss(open: boolean, setOpen: (open: boolean) => void) {
  const actions = React.useContext(ModalActions);
  React.useLayoutEffect(() => {
    if (open && actions) return actions.registerDetail(() => setOpen(false));
  }, [actions, open, setOpen]);
}

export function openTermModalSession(query: string, fallback?: TermModalFallback) {
  mountedActions?.openTerm(query, fallback);
}

export function closeTermModalSession() {
  mountedActions?.close('term');
}

export function closeWorkspacePortalModals() {
  mountedActions?.closeAll();
}

export function createBirthPlaceModal(
  initialOptions: BirthPlaceModalOptions = {},
  getActions: () => WorkspaceModalActions | null = () => mountedActions,
): BirthPlaceModalController {
  let active: { actions: WorkspaceModalActions; key: number } | undefined;
  function close() {
    const open = active;
    active = undefined;
    open?.actions.close('place', open.key);
  }
  return {
    open(override: PlaceOptions = {}) {
      const merged = { ...initialOptions, ...override };
      const actions = getActions();
      active = actions ? { actions, key: actions.openPlace(merged) } : undefined;
    },
    close,
    destroy: close,
    isOpen: () => Boolean(active && active.actions.getSnapshot().place?.key === active.key),
  };
}

export function useBirthPlaceModal(): BirthPlaceModalController {
  const actions = useWorkspaceModals();
  const controller = React.useMemo(() => createBirthPlaceModal({}, () => actions), [actions]);
  React.useEffect(() => controller.destroy, [controller]);
  return controller;
}

export function openBirthPlaceModal(options: BirthPlaceModalOptions): BirthPlaceModalController {
  const controller = createBirthPlaceModal(options);
  controller.open();
  return controller;
}

/**
 * 打开三列省市区县地点选择弹窗（观测地/风水/天文等场景，回调转换为 LocationEntry）。
 */
export function openPlacePickerModal(options: {
  title?: string;
  currentDisplayName?: string;
  onSelect: (entry: LocationEntry) => void;
}): void {
  openBirthPlaceModal({
    purpose: 'observer',
    initialPlace: options.currentDisplayName,
    onConfirm: (selection) => {
      options.onSelect({
        name: selection.districtName,
        displayName: selection.displayName,
        level: selection.isOverseas ? 'overseas' : 'district',
        country: selection.isOverseas ? selection.cityName : '中国',
        province: selection.provinceName,
        city: selection.cityName,
        district: selection.districtName,
        longitude: selection.longitude,
        latitude: selection.latitude,
        ...(selection.timezone !== undefined ? { timezone: selection.timezone } : {}),
        ...(selection.timeZoneId ? { timeZoneId: selection.timeZoneId } : {}),
      });
    },
  });
}
