import { toast } from '../../components/ui/toast';
import type { AsyncGenerationToken } from '../../lib/async-generation';
import type { Method } from '../../method-meta';
import { runCalculateInBackground } from '../../workers/calc-runner';
import { getActiveCaseId, getPersonalCaseById, saveDivinationRecord } from '../../web/workspace/cases-store';
import { getCaseQuerentBackground } from '../../web/workspace/supplementary-info';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../../web/web-settings';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceResults } from './useWorkspaceResults';
import type { TopDomainId } from '../workspace-catalog';

interface WorkspaceDivinationContext {
  activeDomain: TopDomainId;
  resultOpenGeneration: ReturnType<typeof useWorkspaceResultState>['resultOpenGeneration'];
  navigateToRoute: ReturnType<typeof useWorkspaceNavigation>['navigateToRoute'];
  openResult: ReturnType<typeof useWorkspaceResults>['openResult'];
}

export async function executeWorkspaceDivination(
  { activeDomain, resultOpenGeneration, navigateToRoute, openResult }: WorkspaceDivinationContext,
  generation: AsyncGenerationToken,
  method: Method,
  rawPayload: Record<string, unknown>,
  options?: { autoStartAi?: boolean },
): Promise<void> {
  const isCurrent = () => resultOpenGeneration.isCurrent(generation);
  try {
    if (!isCurrent()) return;
    const payload = applyGlobalRulesToPayload(method, rawPayload, method !== 'random-divination') as Record<
      string,
      unknown
    >;
    const res = (await runCalculateInBackground(method, payload, {
      promptGuidance: loadGlobalRules().prompt,
    })) as {
      summary?: unknown;
      prompt?: { text: string };
      data?: unknown;
    };
    if (!isCurrent()) return;
    const q = typeof payload.question === 'string' ? payload.question : '';
    const activeCaseId = getActiveCaseId();
    const activeCase = activeCaseId ? getPersonalCaseById(activeCaseId) : null;
    const savedDiv = await saveDivinationRecord({
      type: 'divination',
      method,
      question: q,
      caseId: activeCase?.id ?? null,
      ...(activeCase?.name ? { caseName: activeCase.name } : {}),
      ...(activeCase ? { supplementaryInfo: JSON.stringify(getCaseQuerentBackground(activeCase)) } : {}),
      inputJson: JSON.stringify(payload),
      result: res,
    });
    if (!isCurrent()) return;
    await openResult({
      mode: 'divination',
      activeMethod: method,
      question: q,
      recordId: savedDiv?.id,
      ...(options?.autoStartAi && { autoStartAi: true }),
      initialPayload: payload,
      initialResult: res,
    }, () => navigateToRoute('result', {
      featureId: method,
      method,
      domain: activeDomain === 'utilities' ? 'utilities' : 'divination',
      resultRef: {
        mode: 'divination',
        recordId: savedDiv?.id,
      },
    }), generation);
  } catch {
    if (isCurrent()) toast.error('推演失败，请检查输入后重试。');
  }
}
