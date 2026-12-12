import * as React from 'react';
import {
  deletePersonalCase, getActiveCaseId, getActiveOrTemporaryCase, getPersonalCaseById, loadTemporaryCase,
  setActiveCaseId, sortPersonalCases, withCaseRecordsWriteLock, togglePersonalCasePin, type PersonalCase,
} from '../../web/workspace/cases-store';
import { toast } from '../../components/ui/toast';
import { isPersonalChartMethod } from '../../web/workspace/chart-tabs';
import { loadGlobalRules } from '../../web/web-settings';
import { loadResultSnapshot } from '../workspace-router';
import { useHomeFortunePreview } from './useHomeFortunePreview';
import type { useCasesStore } from './useCasesStore';
import type { useWorkspaceChat } from './useWorkspaceChat';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceResultState } from './useWorkspaceResultState';

export function useWorkspaceCaseSelection(
  casesStore: Pick<ReturnType<typeof useCasesStore>,
    'personalCases' | 'storeRevision'
  >,
  chat: Pick<ReturnType<typeof useWorkspaceChat>,
    'syncDraftAttachedCase'
  >,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'personWorkspaceRef'
  >,
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'activeRoute' | 'activeMethod'
  >,
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    'activeResultMetaRef' | 'lastResultContextRef' | 'reopenPersonalCaseRef' | 'resultControllerRef' | 'resultOpenGeneration'
  >,
) {
  const { personalCases, storeRevision } = casesStore;
  const { syncDraftAttachedCase } = chat;
  const { personWorkspaceRef } = dialogs;
  const { activeRoute, activeMethod } = route;
  const { activeResultMetaRef, lastResultContextRef, reopenPersonalCaseRef, resultControllerRef, resultOpenGeneration } = resultState;
  const [ephemeralSelfSeed, setEphemeralSelfSeed] = React.useState<PersonalCase | null>(null);
  const caseOpen = React.useRef(0);
  React.useLayoutEffect(() => () => { caseOpen.current++; }, [activeRoute, activeMethod]);

  const sortedCases = React.useMemo(() => sortPersonalCases(personalCases, 'recent'), [personalCases]);
  const activeStoreCaseId = React.useMemo(() => {
    void storeRevision;
    return getActiveCaseId();
  }, [storeRevision]);
  const prevActiveCaseIdRef = React.useRef(activeStoreCaseId);
  const seedPersonalForm = React.useCallback((person: PersonalCase | null) => {
    // Keep this seed when the history selection and the form open share a render.
    prevActiveCaseIdRef.current = getActiveCaseId();
    setEphemeralSelfSeed(person);
  }, []);
  React.useEffect(() => {
    if (prevActiveCaseIdRef.current !== activeStoreCaseId) {
      prevActiveCaseIdRef.current = activeStoreCaseId;
      setEphemeralSelfSeed(null);
    }
  }, [activeStoreCaseId]);
  const selectedHomeCase =
    (activeStoreCaseId && sortedCases.find((c) => c.id === activeStoreCaseId)) || null;
  const homeFortunePreview = useHomeFortunePreview(selectedHomeCase, activeRoute === 'home');
  const selectCase = React.useCallback(
    async (person: PersonalCase) => {
      const id = person.isTemporary || person.id === 'temporary' ? null : person.id;
      const publishSelection = () => {
        setEphemeralSelfSeed(null);
        syncDraftAttachedCase(id);
      };
      const previousMeta = activeResultMetaRef.current;
      const reopen = reopenPersonalCaseRef.current;
      if (activeRoute === 'result' && previousMeta.mode === 'personal' &&
          !previousMeta.recordId && isPersonalChartMethod(activeMethod)) {
        if (!reopen) return;
        const attempt = ++caseOpen.current;
        const previousContext = lastResultContextRef.current;
        const previousHistory = window.history.state;
        const entryId = previousHistory?.mingyuResultEntryId;
        const url = window.location.pathname + window.location.search;
        const snapshot = loadResultSnapshot(entryId);
        const previousResult = snapshot?.url === url && snapshot.caseId === previousMeta.caseId ? snapshot : null;
        let committed = false;
        let persistenceFailed = false;
        const applySelection = () => {
          try {
            setActiveCaseId(id);
          } catch (error) {
            persistenceFailed = true;
            activeResultMetaRef.current = previousMeta;
            lastResultContextRef.current = previousContext;
            if (window.history.state?.mingyuResultEntryId !== entryId) {
              window.history.replaceState(previousHistory, '', url);
            }
            // Stop the result callback before it can publish the new URL, snapshot or prompt.
            throw error;
          }
          committed = true;
          publishSelection();
        };
        const generation = await reopen(person, applySelection);
        // A newer open can own the controller even while the URL and selected case still match.
        if (committed || !generation || !resultOpenGeneration.isCurrent(generation) ||
            caseOpen.current !== attempt || activeResultMetaRef.current !== previousMeta ||
            window.location.pathname + window.location.search !== url ||
            window.history.state?.mingyuResultEntryId !== entryId) return;

        const controller = resultControllerRef.current;
        if (!controller) return;
        if (!persistenceFailed) toast.error('盘面加载失败，请核对出生资料后重试。');
        // Cancel the pending case and restore the previous board and AI prompt together.
        controller.prepareForTransition();
        try {
          await controller.openWithContext({
            mode: 'personal', activeMethod,
            person: previousContext.person ?? (previousMeta.caseId
              ? getPersonalCaseById(previousMeta.caseId) ?? undefined
              : loadTemporaryCase()),
            initialPayload: previousResult?.initialPayload, initialResult: previousResult?.initialResult,
            question: previousResult?.question, viewState: previousContext.viewState ?? previousResult?.viewState,
          });
        } catch {
          if (resultOpenGeneration.isCurrent(generation)) toast.error('原盘恢复失败，请重新打开盘面。');
        }
        return;
      }
      try {
        const selected = setActiveCaseId(id);
        publishSelection();
        personWorkspaceRef.current?.selfCard?.setPerson(selected);
      } catch {
        // The store reports the failure and the form keeps the previous person.
      }
    },
    [activeRoute, activeMethod, activeResultMetaRef, lastResultContextRef, reopenPersonalCaseRef, resultControllerRef, resultOpenGeneration,
      syncDraftAttachedCase, personWorkspaceRef],
  );
  const handleGlobalSelectCase = React.useCallback((nextId: string | null) => {
    const picked = getPersonalCaseById(nextId);
    if (nextId && nextId !== 'temporary' && !picked) {
      toast.error('此档案已删除，请重新选择命主。');
      return;
    }
    return selectCase(picked ?? loadTemporaryCase());
  }, [selectCase]);

  const seededPerson = React.useMemo(() => {
    void activeRoute;
    if (ephemeralSelfSeed) return ephemeralSelfSeed;
    const activePerson = getActiveOrTemporaryCase();
    const rules = loadGlobalRules();
    if (activePerson.isTemporary && !activePerson.birthPlace && (rules.time.defaultBirthUseTrueSolar || rules.time.defaultTimeRegion === 'overseas')) {
      return {
        ...activePerson,
        useTrueSolarTime: Boolean(rules.time.defaultBirthUseTrueSolar),
        birthPlace: rules.time.defaultPlaceDisplayName,
        longitude: rules.time.defaultPlaceLongitude,
        latitude: rules.time.defaultPlaceLatitude,
        timezone: rules.time.defaultPlaceTimezone ?? 8,
        ...(rules.time.defaultPlaceTimeZoneId ? { timeZoneId: rules.time.defaultPlaceTimeZoneId } : {}),
      };
    }
    return activePerson;
  }, [activeRoute, ephemeralSelfSeed, storeRevision]);

  const handleToggleCasePin: (id: string) => void = async (id) => {
    try {
      await withCaseRecordsWriteLock(() => togglePersonalCasePin(id));
    } catch {
      return;
    }
  };

  const handleDeleteCase: (record: PersonalCase) => void = async (record) => {
    try {
      await withCaseRecordsWriteLock(() => deletePersonalCase(record.id));
    } catch {
      return;
    }
    setEphemeralSelfSeed(null);
  };

  const handleCaseSaved = (saved: PersonalCase) => selectCase(saved);

  return {
    handleToggleCasePin,
    handleDeleteCase,
    handleCaseSaved,
    seedPersonalForm,
    setEphemeralSelfSeed,
    seededPerson, sortedCases, activeStoreCaseId, handleGlobalSelectCase, homeFortunePreview,
    selectedHomeCase,
  };
}
