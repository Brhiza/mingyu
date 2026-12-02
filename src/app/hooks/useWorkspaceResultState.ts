import { createAsyncGeneration } from '../../lib/async-generation';
import * as React from 'react';
import { type PersonalCase } from '../../v2-ui/cases-store';
import type { ResultPageController, ResultViewState } from '../../v2-ui/result-page';
import { type ActiveResultMeta } from '../workspace-result-restore';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';

export function useWorkspaceResultState(
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'initialLocation'
  >,
) {
  const { initialLocation } = route;

  const [mobileResultAssistantOpen, setMobileResultAssistantOpen] = React.useState(false);

  const resultStageRef = React.useRef<HTMLDivElement>(null);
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

  const [resultOpenGeneration] = React.useState(createAsyncGeneration);

  return {
    activeResultMetaRef, resultOpenGeneration, lastResultContextRef, resultControllerRef,
    setMobileResultAssistantOpen, resultStageRef, setResultControllerReady, mobileResultAssistantOpen,
    resultControllerReady,
  };
}
