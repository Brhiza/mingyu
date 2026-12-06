import { createAsyncGeneration, type AsyncGenerationToken } from '../../lib/async-generation';
import * as React from 'react';
import { type PersonalCase } from '../../web/workspace/cases-store';
import type { ResultPageController, ResultViewState } from '../components/result/result-state';
import { type ActiveResultMeta } from '../workspace-result-restore';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';

export type ReopenResultForCase = (person: PersonalCase, onOpened?: () => void) => Promise<AsyncGenerationToken | undefined>;

export function useWorkspaceResultState(
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'initialLocation'
  >,
) {
  const { initialLocation } = route;

  const [mobileResultAssistantOpen, setMobileResultAssistantOpen] = React.useState(false);

  const resultControllerRef = React.useRef<ResultPageController | null>(null);
  const [resultControllerReady, setResultControllerReady] = React.useState(false);

  const activeResultMetaRef = React.useRef<ActiveResultMeta>({
    mode: initialLocation.resultRef?.mode ?? 'personal',
    caseId: initialLocation.resultRef?.caseId,
    recordId: initialLocation.resultRef?.recordId,
    featureId: initialLocation.featureId,
    domainHint: initialLocation.domainHint,
  });
  const lastResultContextRef = React.useRef<{
    person?: PersonalCase;
    partner?: PersonalCase;
    viewState?: ResultViewState;
  }>({});
  const reopenPersonalCaseRef = React.useRef<ReopenResultForCase | null>(null);

  const [resultOpenGeneration] = React.useState(createAsyncGeneration);

  return {
    activeResultMetaRef, resultOpenGeneration, lastResultContextRef, reopenPersonalCaseRef, resultControllerRef,
    setMobileResultAssistantOpen, setResultControllerReady, mobileResultAssistantOpen,
    resultControllerReady,
  };
}
