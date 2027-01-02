import { useCallback, useMemo, useRef } from 'react';
import { useCasesStore } from './useCasesStore';
import { useWorkspacePreferences } from './useWorkspacePreferences';
import { useWorkspaceRouteState } from './useWorkspaceRouteState';
import { useWorkspaceDialogs } from './useWorkspaceDialogs';
import { useWorkspaceChat } from './useWorkspaceChat';
import { useWorkspaceResultState } from './useWorkspaceResultState';
import { useWorkspaceCaseSelection } from './useWorkspaceCaseSelection';
import { useWorkspaceNavigation } from './useWorkspaceNavigation';
import { useWorkspaceResults } from './useWorkspaceResults';
import { useWorkspaceBrowserNavigation } from './useWorkspaceBrowserNavigation';
import { useWorkspaceExecution } from './useWorkspaceExecution';
import { useWorkspaceHistory } from './useWorkspaceHistory';
import { useWorkspaceAgentNavigation } from './useWorkspaceAgentNavigation';

type Rec = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;

function shallowEq(a: unknown, b: unknown): boolean {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const x = a as Rec, y = b as Rec, ks = Object.keys(x);
  return ks.length === Object.keys(y).length && ks.every((k) => Object.is(x[k], y[k]));
}

function useStableSlice<T extends object>(raw: T, eq?: (k: string, a: unknown, b: unknown) => boolean): T {
  const ref = useRef<{ fns: Record<string, Fn>; wraps: Record<string, Fn>; prev: T | null }>({ fns: {}, wraps: {}, prev: null });
  const { fns, wraps } = ref.current;
  const src = raw as Rec, old = ref.current.prev as Rec | null, keys = Object.keys(src);
  let same = old !== null;
  for (const k of keys) {
    const v = src[k];
    if (typeof v === 'function') {
      fns[k] = v as Fn;
      wraps[k] ??= (...args: unknown[]) => fns[k]!(...args);
    } else if (same && old && !Object.is(old[k], v) && !eq?.(k, old[k], v)) {
      same = false;
    }
  }
  if (same && ref.current.prev) return ref.current.prev;
  const next: Rec = {};
  for (const k of keys) next[k] = typeof src[k] === 'function' ? wraps[k] : src[k];
  return (ref.current.prev = next as T);
}

const sameExec = (k: string, a: unknown, b: unknown) =>
  k === 'homeInstantPlace'
    ? shallowEq(a, b)
    : k === 'timeReverseTarget' &&
      (a as { person: unknown; role: unknown }).person === (b as { person: unknown; role: unknown }).person &&
      (a as { role: unknown }).role === (b as { role: unknown }).role &&
      shallowEq((a as { binding: unknown }).binding, (b as { binding: unknown }).binding);

function useStableBrowser(raw: ReturnType<typeof useWorkspaceBrowserNavigation>) {
  const ref = useRef({ tabs: raw.domainTabs, title: '', slice: null as null | typeof raw });
  ref.current.tabs = raw.domainTabs;
  const tabsKey = raw.domainTabs.map((t) => `${t.id}:${t.label}`).join('|');
  const title = raw.resolveMobileTitle();
  const domainTabs = useMemo(() => ref.current.tabs.map(({ id, label }, i) => ({ id, label, onClick: () => { ref.current.tabs[i]?.onClick(); } })), [tabsKey]);
  const stable = useStableSlice({ ...raw, domainTabs });
  if (ref.current.title === title && ref.current.slice === stable) return stable;
  const value = ref.current.title === title ? stable : { ...stable };
  ref.current.title = title;
  ref.current.slice = value;
  return value;
}

/**
 * 组装工作台全部全局状态与动作切片，通过分频 `WorkspaceProvider` 向壳层视图分发，减少无关重渲染。
 */
export function useWorkspaceController() {
  const appearance = useWorkspacePreferences();
  const { preferences } = appearance;
  const route = useStableSlice(useWorkspaceRouteState(preferences));
  const casesStore = useStableSlice(useCasesStore());
  const dialogs = useWorkspaceDialogs();
  const chat = useWorkspaceChat(route, casesStore);
  const resultState = useStableSlice(useWorkspaceResultState(route));
  const selection = useStableSlice(useWorkspaceCaseSelection(casesStore, chat, dialogs, route, resultState));
  const navigation = useStableSlice(useWorkspaceNavigation(route, chat, resultState, dialogs, casesStore));
  const results = useStableSlice(useWorkspaceResults(resultState, preferences, route, navigation, dialogs, selection.seedPersonalForm));
  const browser = useStableBrowser(useWorkspaceBrowserNavigation(route, resultState, dialogs, preferences, chat, navigation, results));
  const execution = useStableSlice(useWorkspaceExecution(resultState, casesStore, navigation, route, results, dialogs, selection), sameExec);
  const history = useStableSlice(useWorkspaceHistory(resultState, dialogs, navigation, route, results, chat));
  const agent = useWorkspaceAgentNavigation(resultState, navigation, results, selection, dialogs, route, execution);

  const openNewCase = useCallback(() => dialogs.setCaseEditorState({ open: true, editingCase: null }), [dialogs.setCaseEditorState]);
  const closeModalAndNavigate = useCallback((close: () => void, navigate: () => void) => {
    dialogs.parkModalHistoryGuard();
    close();
    navigate();
  }, [dialogs.parkModalHistoryGuard]);

  return useMemo(() => ({
    appearance, route, casesStore, dialogs, chat, resultState, selection, navigation,
    results, browser, execution, history, agent, openNewCase, closeModalAndNavigate,
  }), [
    appearance, route, casesStore, dialogs, chat, resultState, selection, navigation,
    results, browser, execution, history, agent, openNewCase, closeModalAndNavigate,
  ]);
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>;
