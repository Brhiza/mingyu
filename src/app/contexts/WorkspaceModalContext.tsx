import * as React from 'react';
import type { LocationEntry } from '../../systems/location';
import type { SynastryRelationship } from '../../systems/focus-presets';
import type { InspirationContextMode, InspirationMethod } from '../../web/workspace/inspiration-library-data';

import type { BirthPlaceSelection } from '../../web/workspace/birth-place-index';
export type { BirthPlaceSelection };

export interface BirthPlaceModalOptions {
  purpose?: 'birth' | 'observer';
  backdropClassName?: string;
  initialRegion?: 'domestic' | 'overseas';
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

export interface DetailModalSession {
  key: number;
  dismiss: () => void;
}

export interface WorkspaceModalSnapshot {
  place: PlaceModalSession | null;
  inspiration: InspirationModalSession | null;
  term: TermModalSession | null;
  detail: readonly DetailModalSession[];
}

export function hasOpenWorkspacePortalModal(snapshot: WorkspaceModalSnapshot): boolean {
  return Boolean(snapshot.place || snapshot.inspiration || snapshot.term || snapshot.detail.length > 0);
}

type ModalKind = keyof WorkspaceModalSnapshot;
const empty: WorkspaceModalSnapshot = { place: null, inspiration: null, term: null, detail: [] };
const fallbackActions: WorkspaceModalActions = {
  getSnapshot: () => empty,
  subscribe: () => () => {},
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
  subscribe: (listener: () => void) => () => void;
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
  const listeners = React.useRef(new Set<() => void>());
  const actions = React.useMemo<WorkspaceModalActions>(() => {
    function update(next: WorkspaceModalSnapshot) {
      current.current = next;
      setSnapshot(next);
      for (const listener of [...listeners.current]) listener();
    }
    function close(kind: ModalKind, key?: number) {
      if (kind === 'detail') {
        const stack = current.current.detail;
        const target = key !== undefined ? stack.find((item) => item.key === key) : stack[stack.length - 1];
        if (!target) return;
        update({ ...current.current, detail: stack.filter((item) => item.key !== target.key) });
        target.dismiss();
        return;
      }
      const session = current.current[kind];
      if (!session || (key !== undefined && session.key !== key)) return;
      update({ ...current.current, [kind]: null });
      if ('options' in session) session.options.onClose?.();
    }
    return {
      getSnapshot: () => current.current,
      subscribe: (listener) => {
        listeners.current.add(listener);
        return () => {
          listeners.current.delete(listener);
        };
      },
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
        update({ ...current.current, detail: [...current.current.detail, { key, dismiss }] });
        return () => {
          const stack = current.current.detail;
          if (!stack.some((item) => item.key === key)) return;
          update({ ...current.current, detail: stack.filter((item) => item.key !== key) });
        };
      },
      close,
      closeAll() {
        const { place, detail } = current.current;
        update(empty);
        for (const entry of [...detail].reverse()) entry.dismiss();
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
  const setOpenRef = React.useRef(setOpen);
  setOpenRef.current = setOpen;
  React.useLayoutEffect(() => {
    if (open && actions) return actions.registerDetail(() => setOpenRef.current(false));
    return undefined;
  }, [actions, open]);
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
  initialRegion?: 'domestic' | 'overseas';
  currentDisplayName?: string;
  onSelect: (entry: LocationEntry) => void;
}): void {
  openBirthPlaceModal({
    purpose: 'observer',
    initialRegion: options.initialRegion,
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
