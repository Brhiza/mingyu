import { cn } from '../../../lib/utils';
import { inferInspirationMode } from '../../../web/workspace/supplementary-info';
import { SingleChartAiPanel } from '../SingleChartAiPanel';
import type { ChartReadingCopyAction } from '../shared/ChartAiReadingPanel';
import { ResultAiOptionsBar } from './ResultPromptDrawer';
import type { ResultSession } from './useResultCalculation';

export function ResultAiAssistant({ session, copyPrompt, expanded, onExpandToggle, onConfigure, onBackToBoard }: {
  session: ResultSession;
  copyPrompt: ChartReadingCopyAction;
  expanded: boolean;
  onExpandToggle?: () => void;
  onConfigure: () => void;
  onBackToBoard?: () => void;
}) {
  const { state } = session;
  const { activeMethod, mode, currentCtx } = state;
  return (
    <div className={cn('flex h-full min-h-0 flex-1 flex-col', mode === 'divination' && 'divination-ai-card mx-auto w-full')}>
      <div className={cn('workspace-ai-layout is-answer-workbench mx-auto flex h-full min-h-0 w-full flex-1 flex-col', expanded ? 'max-w-[780px]' : 'max-w-[900px]')}>
        <section className="workspace-ui-surface panel-ai-chat is-workspace-chat flex h-full min-h-0 flex-1 flex-col rounded-2xl border border-border bg-popover p-3 max-[680px]:border-0 max-[680px]:rounded-none max-[680px]:bg-transparent max-[680px]:p-0 max-[680px]:shadow-none">
          <SingleChartAiPanel key={state.contextKey} method={activeMethod} recordId={currentCtx?.recordId}
            mode={inferInspirationMode(activeMethod, mode === 'personal' ? undefined : mode)}
            compatRelationship={mode === 'compatibility' ? state.compatRelationship : undefined}
            prompt={copyPrompt.text} followUps={state.latestFollowUps} onConfigure={onConfigure}
            onBackToBoard={onBackToBoard} copyPrompt={copyPrompt}
            expandControl={onExpandToggle ? { expanded, onToggle: onExpandToggle } : undefined}
            initialQuestion={state.questionDraft} autoStartToken={state.autoStartAiToken}
            autoStartPending={state.autoStartAiPending} onAutoStartConsumed={session.consumeAutoStartAi}>
            <ResultAiOptionsBar session={session} />
          </SingleChartAiPanel>
        </section>
      </div>
    </div>
  );
}
