import { querentConflict } from '../../web/workspace/querent-background';
import * as React from 'react';
import { CopyButton } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import type { Method } from '../../method-meta';
import { distillPromptForTier, stripQuestionSectionFromPrompt } from '../../prompt/prompt-profile';
import {
  normalizePromptTier, resolveInitialPromptTier, resolveVisiblePromptTiers, type PromptTier,
} from '../../prompt/prompt-tiers';
import { useQuerentReading } from './divination/useQuerentReading';
import {
  DEFAULT_SUPPLEMENTARY_VALUES, formatSupplementaryAppendix, inferInspirationMode,
} from '../../web/workspace/supplementary-info';
import { isBuiltinWebAiActive, isWebAiConfigured, isWebAiEnabled } from '../../web/web-ai';
import { loadGlobalRules } from '../../web/web-settings';
import { useWorkspaceModals } from '../contexts/WorkspaceModalContext';
import { buildPromptFollowUps, estimatePromptTokens } from './result/result-prompt';
import { useExpandableOverlay } from './shared/AiReadingBlocks';
import { ChartAiReadingPanel } from './shared/ChartAiReadingPanel';
import {
  buildLiveReadingKey,
  buildRecordReadingKey,
  clearChartReadingMemory,
  exportChartReadingMarkdown,
  readChartReadingMemory,
  readChartReadingMemoryWithFallback,
  saveChartReadingMemory,
} from './shared/chart-reading-persistence';
import { PromptDeliveryPanel } from './shared/PromptDeliveryPanel';
import { PromptBackgroundControl, useQuerentCaseSelection } from './shared/PromptBackgroundControl';
import { ResultMobileDock, resultDockCopyClass } from './shared/ResultMobileDock';
import { appendPromptContext } from './shared/PromptContextDrawer';
import { useWebAiSettings } from './shared/useStreamingChartReading';

export type LiveChartMethod =
  | 'qimen' | 'liuren' | 'taiyi' | 'huangji-jingshi' | 'wuyun-liuqi'
  | 'liuyao' | 'meihua' | 'jinkoujue' | 'xiaoliuren' | 'horary';
export type LiveDockMethod = Method | 'custom-oracle';
export type { PromptTier };

export function getDefaultPromptTier(supportsClassics = true): PromptTier {
  return resolveInitialPromptTier(loadGlobalRules().prompt, supportsClassics, isBuiltinWebAiActive());
}

export interface LivePromptAiDockProps {
  method: LiveDockMethod;
  rawPromptText: string;
  savedResult?: unknown;
  question: string;
  onChangeQuestion: (next: string) => void;
  promptTier: PromptTier;
  onChangePromptTier: (next: PromptTier) => void;
  supportsClassics: boolean;
  isUpdatingPrompt: boolean;
  boardSignature: string;
  recordId?: string;
  hideTierSelector?: boolean;
  onUserEngage?: () => void;
  onOpenConnect?: () => void;
}

export function LivePromptAiDock({
  method, rawPromptText, savedResult, question, onChangeQuestion, promptTier, onChangePromptTier,
  supportsClassics, isUpdatingPrompt, boardSignature, recordId, hideTierSelector, onUserEngage, onOpenConnect,
}: LivePromptAiDockProps) {
  const modals = useWorkspaceModals();
  const aiReady = useWebAiSettings(() => isWebAiEnabled() && isWebAiConfigured());
  const { cases, selectedCaseId, setSelectedCaseId, setManual, background } = useQuerentCaseSelection();
  const [supplementary, setSupplementary] = React.useState(() => ({ ...DEFAULT_SUPPLEMENTARY_VALUES }));
  const [expanded, setExpanded] = React.useState(false);
  const [mobileView, setMobileView] = React.useState<'board' | 'assistant'>('board');
  const boardScrollYRef = React.useRef(0);
  const restoreScrollRafRef = React.useRef<number | null>(null);
  const inspirationKey = React.useRef<number | undefined>(undefined);
  const closeExpanded = React.useCallback(() => setExpanded(false), []);
  useExpandableOverlay(aiReady && expanded, closeExpanded);

  React.useEffect(() => () => {
    if (restoreScrollRafRef.current !== null) window.cancelAnimationFrame(restoreScrollRafRef.current);
  }, []);

  React.useEffect(() => {
    setMobileView('board');
    setExpanded(false);
  }, [method]);
  React.useEffect(() => { if (!aiReady) setExpanded(false); }, [aiReady]);
  React.useEffect(() => {
    if (!supportsClassics && promptTier === 'deep') onChangePromptTier('standard');
  }, [onChangePromptTier, promptTier, supportsClassics]);
  React.useLayoutEffect(() => () => {
    if (inspirationKey.current !== undefined) modals.close('inspiration', inspirationKey.current);
  }, [method, boardSignature, modals]);

  const tier = normalizePromptTier(promptTier, supportsClassics);
  const caseKey = JSON.stringify([method, boardSignature, question.trim(), selectedCaseId, background]);
  const [attached, setAttached] = React.useState('');
  // 预选案例只供查看。换题、换盘、换人、改动资料均须重新明确附入。
  const conflict = querentConflict(question, background);
  const useBackground = !conflict && attached === caseKey;
  React.useEffect(() => {
    if (!useBackground && attached) setAttached('');
  }, [attached, useBackground]);
  const appendix = formatSupplementaryAppendix(useBackground ? { ...supplementary, ...background } : supplementary);
  const reading = useQuerentReading(method, savedResult, question, appendix);
  const prompt = React.useMemo(() => {
    const text = reading?.text ?? rawPromptText;
    if (isUpdatingPrompt || !text) return '';
    const distilled = distillPromptForTier(text, tier);
    const base = question.trim() || reading ? distilled : stripQuestionSectionFromPrompt(distilled);
    return reading ? base : appendPromptContext(base, appendix);
  }, [reading, appendix, isUpdatingPrompt, question, rawPromptText, tier]);
  const followUps = React.useMemo(() => method === 'custom-oracle' ? []
    : buildPromptFollowUps(method, null, 'general', new Date().getFullYear()), [method]);

  function selectMobileView(view: 'board' | 'assistant') {
    if (restoreScrollRafRef.current !== null) {
      window.cancelAnimationFrame(restoreScrollRafRef.current);
      restoreScrollRafRef.current = null;
    }
    if (view === 'assistant' && mobileView !== 'assistant') {
      boardScrollYRef.current = window.scrollY;
      setMobileView('assistant');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    setMobileView(view);
    if (view === 'board') {
      setExpanded(false);
      const restoreY = boardScrollYRef.current;
      restoreScrollRafRef.current = window.requestAnimationFrame(() => {
        restoreScrollRafRef.current = null;
        window.scrollTo({ top: restoreY, behavior: 'instant' });
      });
    }
  }

  const openInspiration = () => {
    inspirationKey.current = modals.openInspiration({
      method,
      mode: inferInspirationMode(method),
      selectedQuestion: question.trim(),
      onSelect: (selected) => {
        onChangeQuestion(selected);
        onUserEngage?.();
      },
    });
  };

  const renderBackgroundControl = (layout: 'inline' | 'rows') => (
    <>
    <PromptBackgroundControl
      layout={layout}
      cases={cases}
      selectedCaseId={selectedCaseId}
      onSelectCaseId={setSelectedCaseId}
      gender={background.gender}
      birthDate={background.birthDate}
      birthYearFallback={background.birthYear}
      onChangeGender={(gender) => setManual((prev) => ({ ...prev, gender }))}
      onChangeBirthDate={(birthDate) => setManual((prev) => ({ ...prev, birthDate }))}
    />
    {(background.gender || background.birthYear || background.birthDate) && <label className="inline-flex items-center gap-1 text-xs">
      <input type="checkbox" disabled={!!conflict} checked={useBackground} onChange={event => setAttached(event.currentTarget.checked ? caseKey : '')} />
      附入本题（性别与{background.birthCalendar ? '农历' : ''}生日）
    </label>}
    {conflict && <span role="alert" className="text-xs text-destructive">{conflict}</span>}
    {reading?.error && <span role="alert" className="text-xs text-destructive">{reading.error}</span>}
    </>
  );

  const visibleTiers = resolveVisiblePromptTiers(supportsClassics);
  const liveKey = React.useMemo(() => buildLiveReadingKey(method, boardSignature), [method, boardSignature]);
  const recordKey = React.useMemo(() => buildRecordReadingKey(recordId), [recordId]);
  const readingKey = recordKey || liveKey;
  const initialReading = React.useMemo(
    () => readChartReadingMemoryWithFallback(recordKey, liveKey),
    [liveKey, recordKey],
  );
  React.useEffect(() => {
    if (!recordKey || !liveKey || recordKey === liveKey) return;
    if (readChartReadingMemory(recordKey)) return;
    const liveMemory = readChartReadingMemory(liveKey);
    if (liveMemory?.turns.length) {
      void saveChartReadingMemory(recordKey, liveMemory);
    }
  }, [liveKey, recordKey]);
  const promptMeta = isUpdatingPrompt ? '更新中…' : prompt ? `~${estimatePromptTokens(prompt)} tok` : '待生成';

  return (
    <div className="contents divination-prompt-dock">
      {aiReady && expanded ? <div className="live-dock-backdrop" aria-hidden="true" onClick={closeExpanded} /> : null}
      <aside aria-label={aiReady ? 'AI 对话解读' : '专属提示词工作舱'} data-mobile-view={mobileView}
        className={cn('live-prompt-dock is-mobile-dock-managed',
          mobileView === 'assistant' ? 'is-mobile-active' : 'is-mobile-hidden',
          aiReady && 'is-chat-mode', aiReady && expanded && 'is-expanded')}>
        {aiReady ? (
          <ChartAiReadingPanel
            key={method}
            variant="dock"
            readingKey={readingKey}
            prompt={prompt}
            boardSignature={boardSignature}
            followUps={followUps}
            initialReading={initialReading}
            onSave={(memory, saveKey) => {
              const primary = saveKey ?? readingKey;
              const saved = saveChartReadingMemory(primary, memory);
              if (recordKey && primary !== recordKey) {
                void saveChartReadingMemory(recordKey, memory);
              }
              return saved;
            }}
            onClear={(clearKey) => {
              const res = clearChartReadingMemory(clearKey ?? readingKey);
              if (recordKey && liveKey && recordKey !== liveKey) {
                void clearChartReadingMemory(liveKey);
              }
              return res;
            }}
            onExport={exportChartReadingMarkdown}
            onEngage={onUserEngage}
            onConfigure={onOpenConnect}
            onBackToBoard={() => selectMobileView('board')}
            copyPrompt={{ text: prompt, disabled: !prompt, onCopied: onUserEngage }}
            expandControl={{ expanded, onToggle: () => setExpanded((open) => !open) }}
            inspiration={{ method }}
            onQuestion={(text) => { if (!question.trim()) onChangeQuestion(text); }}
          />
        ) : (
          <PromptDeliveryPanel
            variant="dock"
            promptText={prompt}
            promptMeta={promptMeta}
            disabled={!prompt}
            onShare={onUserEngage}
            tier={tier}
            tiers={hideTierSelector ? undefined : visibleTiers}
            onChangeTier={onChangePromptTier}
            question={question}
            onChangeQuestion={onChangeQuestion}
            onOpenInspiration={openInspiration}
            supplementary={supplementary}
            onChangeSupplementary={setSupplementary}
            contextFields={renderBackgroundControl('inline')}
            settingRows={renderBackgroundControl('rows')}
          />
        )}
      </aside>
      <ResultMobileDock live assistantOpen={mobileView === 'assistant'} assistantLabel={aiReady ? 'AI 解读' : '提示词'}
        onSelect={(open) => selectMobileView(open ? 'assistant' : 'board')}
        action={<CopyButton className={resultDockCopyClass} text={prompt} label="复制提示词" disabled={!prompt}
          toastSuccess="已复制专属提示词" toastError="复制失败，请展开提示词预览后复制" onCopied={onUserEngage} />} />
    </div>
  );
}
