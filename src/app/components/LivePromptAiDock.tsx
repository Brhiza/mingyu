import * as React from 'react';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { CopyButton, DateField } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import type { Method } from '../../method-meta';
import { distillPromptForTier, stripQuestionSectionFromPrompt } from '../../prompt/prompt-profile';
import {
  normalizePromptTier, resolveInitialPromptTier, resolveVisiblePromptTiers, type PromptTier,
} from '../../prompt/prompt-tiers';
import { getYearSixtyCycle } from '../../systems/ganzhi-foundation';
import {
  DEFAULT_SUPPLEMENTARY_VALUES, formatSupplementaryAppendix, inferInspirationMode,
} from '../../web/workspace/supplementary-info';
import { getActiveCaseId, getPersonalCaseById, onCasesStoreChange, type PersonalCase } from '../../web/workspace/cases-store';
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
import { ExternalAiShareButtons } from './shared/ExternalAiShareButtons';
import { MobilePromptPanel, PromptSettingRow, useIsMobileViewport } from './shared/MobilePromptPanel';
import { ResultMobileDock, resultDockCopyClass } from './shared/ResultMobileDock';
import { appendPromptContext, PromptContextDrawer } from './shared/PromptContextDrawer';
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
  question: string;
  onChangeQuestion: (next: string) => void;
  promptTier: PromptTier;
  onChangePromptTier: (next: PromptTier) => void;
  supportsClassics: boolean;
  isUpdatingPrompt: boolean;
  boardSignature: string;
  recordId?: string;
  showArchiveSubmit?: boolean;
  hideTierSelector?: boolean;
  onUserEngage?: () => void;
  onOpenConnect?: () => void;
}

const readActiveCase = () => getPersonalCaseById(getActiveCaseId()) ?? null;
type Background = { gender: '' | '男' | '女'; date: string };

function getBackground(person: PersonalCase | null): Background {
  if (!person) return { gender: '', date: '' };
  const [year, month, day] = [person.year, person.month, person.day].map((value) => Number.parseInt(value, 10));
  const valid = year >= 1800 && year <= 2200 && month >= 1 && month <= 12 && day >= 1 && day <= 31;
  const gender = person.gender === 'male' ? '男' : person.gender === 'female' ? '女' : '';
  return { gender, date: valid ? [year, month, day].map((value) => String(value).padStart(2, '0')).join('-') : '' };
}

function formatBackground({ gender, date }: Background) {
  const year = Number(date.slice(0, 4));
  const ganzhi = year >= 1800 && year <= 2200 ? `（${year}${getYearSixtyCycle(year)}年生）` : '';
  const fields = [gender && `性别：${gender}`, date && `出生日期：${date}${ganzhi}`].filter(Boolean);
  return fields.length ? `【问测人背景】\n${fields.join('；')}` : '';
}

export function LivePromptAiDock({
  method, rawPromptText, question, onChangeQuestion, promptTier, onChangePromptTier,
  supportsClassics, isUpdatingPrompt, boardSignature, recordId, hideTierSelector, onUserEngage, onOpenConnect,
}: LivePromptAiDockProps) {
  const modals = useWorkspaceModals();
  const aiReady = useWebAiSettings(() => isWebAiEnabled() && isWebAiConfigured());
  const [person, setPerson] = React.useState(readActiveCase);
  const [manual, setManual] = React.useState<Background | null>(null);
  const [supplementary, setSupplementary] = React.useState(() => ({ ...DEFAULT_SUPPLEMENTARY_VALUES }));
  const [guideOpen, setGuideOpen] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [mobileView, setMobileView] = React.useState<'board' | 'assistant'>('board');
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const isMobile = useIsMobileViewport();
  const boardScrollYRef = React.useRef(0);
  const inspirationKey = React.useRef<number | undefined>(undefined);
  const closeExpanded = React.useCallback(() => setExpanded(false), []);
  useExpandableOverlay(aiReady && expanded, closeExpanded);

  React.useEffect(() => onCasesStoreChange(() => setPerson(readActiveCase())), []);
  React.useEffect(() => setManual(null), [person?.id]);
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
  const background = manual ?? getBackground(person);
  const prompt = React.useMemo(() => {
    if (isUpdatingPrompt || !rawPromptText) return '';
    const distilled = distillPromptForTier(rawPromptText, tier);
    const base = question.trim() ? distilled : stripQuestionSectionFromPrompt(distilled);
    return appendPromptContext(base, [formatBackground(background), formatSupplementaryAppendix(supplementary)].filter(Boolean).join('\n\n'));
  }, [background.gender, background.date, isUpdatingPrompt, question, rawPromptText, supplementary, tier]);
  const followUps = React.useMemo(() => method === 'custom-oracle' ? []
    : buildPromptFollowUps(method, null, 'general', new Date().getFullYear()), [method]);

  function selectMobileView(view: 'board' | 'assistant') {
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
      window.requestAnimationFrame(() => {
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

  const inspirationButton = (
    <button type="button" className="live-dock-inspiration-btn inline-flex items-center gap-1 whitespace-nowrap" onClick={openInspiration}>
      <Sparkles size={13} aria-hidden="true" /> 问题灵感
    </button>
  );

  const guide = <PromptContextDrawer values={supplementary} onChange={setSupplementary} open={guideOpen}
    onToggle={() => setGuideOpen((open) => !open)} compactInAi={aiReady} action={aiReady ? undefined : inspirationButton} />;
  const { gender, date } = background;
  const caseHasBackground = person && Object.values(getBackground(person)).some(Boolean);
  const backgroundBar = (
    <div className="live-dock-bg-bar">
      <div className="live-dock-bg-row">
        <div className="live-dock-gender-group" role="group" aria-label="问测人性别（选填）">
          {(['男', '女'] as const).map((value) => (
            <button key={value} type="button" aria-pressed={gender === value}
              className={cn('live-dock-gender-pill', gender === value && 'is-active')}
              onClick={() => setManual({ ...background, gender: gender === value ? '' : value })}>{value}</button>
          ))}
        </div>
        <DateField value={date} onChange={(nextDate) => setManual({ ...background, date: nextDate })}
          placeholder="出生日期（选填）" ariaLabel="出生日期（选填）" className="live-dock-date-input w-auto"
          defaultPickerValue="1995-01-01" clearable compact />
        {caseHasBackground ? (
          manual ? <button type="button" className="live-dock-case-btn" onClick={() => setManual(null)}>用{person.name}</button>
            : <span className="live-dock-case-btn is-static">案例·{person.name}</span>
        ) : null}
        {gender || date ? <button type="button" className="live-dock-bg-clear"
          onClick={() => setManual({ gender: '', date: '' })}>清除</button> : null}
      </div>
    </div>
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
  const useMobilePanel = !aiReady && isMobile;

  const mobileSettingRows = useMobilePanel ? (
    <>
      <PromptSettingRow
        label="问测人性别"
        hint={caseHasBackground && !manual ? `案例·${person.name}` : undefined}
      >
        {caseHasBackground && manual ? (
          <button
            type="button"
            onClick={() => setManual(null)}
            className="inline-flex h-7 cursor-pointer items-center rounded-md border border-border bg-muted px-2 text-xs text-content-secondary hover:border-border-contrast hover:text-primary-strong"
          >
            {`用${person.name}`}
          </button>
        ) : null}
        <div
          className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-border bg-muted p-0.5"
          role="group"
          aria-label="问测人性别（选填）"
        >
          {(['男', '女'] as const).map((value) => {
            const active = gender === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => setManual({ ...background, gender: active ? '' : value })}
                className={cn(
                  'inline-flex h-6.5 cursor-pointer items-center rounded-md px-2.5 text-xs font-semibold transition-colors',
                  active
                    ? 'bg-popover font-bold text-primary-strong shadow-xs'
                    : 'text-content-secondary hover:text-foreground',
                )}
              >
                {value}
              </button>
            );
          })}
        </div>
      </PromptSettingRow>
      <PromptSettingRow label="出生日期">
        <DateField
          value={date}
          onChange={(nextDate) => setManual({ ...background, date: nextDate })}
          placeholder="选填"
          ariaLabel="出生日期（选填）"
          className="w-auto"
          defaultPickerValue="1995-01-01"
          clearable
          compact
        />
      </PromptSettingRow>
    </>
  ) : null;

  return (
    <>
      {aiReady && expanded ? <div className="live-dock-backdrop" aria-hidden="true" onClick={closeExpanded} /> : null}
      <aside aria-label={aiReady ? 'AI 对话解读' : '专属提示词工作舱'} data-mobile-view={mobileView}
        className={cn('live-prompt-dock is-mobile-dock-managed',
          mobileView === 'assistant' ? 'is-mobile-active' : 'is-mobile-hidden',
          aiReady && 'is-chat-mode', aiReady && expanded && 'is-expanded')}>
        {useMobilePanel ? (
          <MobilePromptPanel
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
            settingRows={mobileSettingRows}
          />
        ) : aiReady ? (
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
          <>
            <div className="live-dock-head">
              <div className="live-dock-title-group">
                <Sparkles size={14} aria-hidden="true" />
                <strong>专属提示词</strong>
                <span className="live-dock-tok-pill">{promptMeta}</span>
              </div>
              <div className="live-dock-head-right">
                {!hideTierSelector ? (
                  <div className="live-dock-tier-pills" role="group" aria-label="提示词详略">
                    {visibleTiers.map(({ id, label, hint }) => (
                      <button key={id} type="button" title={hint} aria-pressed={tier === id}
                        className={cn('live-dock-tier-pill', tier === id && 'is-active')}
                        onClick={() => onChangePromptTier(id)}>{label}</button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="live-dock-actions">
              <CopyButton variant="primary" className="w-full" text={prompt} label="复制专属提示词"
                copiedLabel="已复制提示词" disabled={!prompt} onCopied={onUserEngage} />
            </div>
            <ExternalAiShareButtons promptText={prompt} disabled={!prompt} size="xs" onShare={onUserEngage} />
            {backgroundBar}
            <div className="live-dock-footer">
              <button type="button" className="live-dock-preview-toggle" disabled={!prompt}
                aria-expanded={previewOpen} onClick={() => setPreviewOpen((open) => !open)}>
                {previewOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                {previewOpen ? '收起提示词' : '预览提示词'}
              </button>
            </div>
            {previewOpen && prompt ? <pre className="live-dock-prompt-pre">{prompt}</pre> : null}
            <div className="live-dock-question-box">
              <textarea rows={2} value={question} aria-label="输入所问之事（选填）"
                placeholder="选填：写清想问的事"
                className="workspace-ui-control live-dock-question-textarea"
                onChange={(event) => onChangeQuestion(event.currentTarget.value)} />
            </div>
            {guide}
          </>
        )}
      </aside>
      <ResultMobileDock live assistantOpen={mobileView === 'assistant'} assistantLabel={aiReady ? 'AI 解读' : '提示词'}
        onSelect={(open) => selectMobileView(open ? 'assistant' : 'board')}
        action={<CopyButton className={resultDockCopyClass} text={prompt} label="复制提示词" disabled={!prompt}
          toastSuccess="已复制专属提示词" toastError="复制失败，请展开提示词预览后复制" onCopied={onUserEngage} />} />

    </>
  );
}
