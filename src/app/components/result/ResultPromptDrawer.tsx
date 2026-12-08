import * as React from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';
import { Button, Select, Input, Textarea } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import type { FortuneTimingMode } from '../../../router-model/fortune-timing-provider';
import { getSynastryRelationshipOption, isSynastryRelationship, SYNASTRY_RELATIONSHIP_OPTIONS } from '../../../systems/focus-presets';
import { inferInspirationMode } from '../../../web/workspace/supplementary-info';
import { useWorkspaceModals } from '../../contexts/WorkspaceModalContext';
import { ExternalAiShareButtons } from '../shared/ExternalAiShareButtons';
import { MobilePromptPanel, PromptSettingRow, useIsMobileViewport } from '../shared/MobilePromptPanel';
import { PromptContextDrawer } from '../shared/PromptContextDrawer';
import { supportsResultTimingMode } from './calculate-result';
import { resolveResultQuestion } from './result-prompt';
import { resolveVisiblePromptTiers } from '../../../prompt/prompt-tiers';
import { supportsUiClassicsTier } from './result-state';
import type { ResultSession } from './useResultCalculation';
import type { useResultPromptShare } from './useResultPromptShare';
const timing = [
  { value: 'auto', label: '自动' }, { value: 'natal', label: '仅看原局' }, { value: 'years', label: '近 3 年' },
  { value: 'months', label: '含流月' }, { value: 'days', label: '含流日' },
];
const contextMethods = new Set([
  'liuyao', 'meihua', 'qimen', 'liuren', 'jinkoujue', 'taiyi', 'xiaoliuren', 'sanshan-shengbei',
  'tarot', 'lenormand', 'ssgw', 'zhuge', 'runes', 'ziwei-cards', 'yapai', 'random-divination',
]);

export function ResultPromptContext({ session }: { session: ResultSession }) {
  const { currentCtx, activeMethod, supplementary, compatRelationship } = session.state;
  const [birthYear, setBirthYear] = React.useState(supplementary.birthYear);
  React.useEffect(() => setBirthYear(supplementary.birthYear), [supplementary.birthYear]);
  function saveBirthYear(value: string) {
    if ((value.length === 4 || !value) && value !== supplementary.birthYear) {
      session.setSupplementary((previous) => ({ ...previous, birthYear: value }));
    }
  }

  if (currentCtx?.mode === 'compatibility') {
    const stages = getSynastryRelationshipOption(compatRelationship).stageOptions;
    return (
      <div className="workspace-prompt-context-strip flex flex-col gap-2">
        <div className="context-strip-row flex flex-wrap items-center gap-x-2 gap-y-1.5 is-selects">
          <div className="context-inline-field text-[12px] inline-flex items-center gap-1.5 text-muted-foreground font-semibold whitespace-nowrap"><span>合盘关系</span>
            <Select size="sm" aria-label="合盘关系" value={compatRelationship} options={SYNASTRY_RELATIONSHIP_OPTIONS}
              onValueChange={(value) => { if (isSynastryRelationship(value)) session.setRelationship(value); }} />
          </div>
          {stages.length ? <div className="context-inline-field text-[12px] inline-flex items-center gap-1.5 text-muted-foreground font-semibold whitespace-nowrap"><span>相处阶段</span>
            <Select size="sm" aria-label="相处阶段" value={supplementary.lifeStageContext}
              options={[{ value: '', label: '不限' }, ...stages.filter(({ value }) => value)]}
              onValueChange={(value) => session.setSupplementary((previous) => ({ ...previous, lifeStageContext: value }))} />
          </div> : null}
        </div>
      </div>
    );
  }
  if (!contextMethods.has(activeMethod)) return null;
  return (
    <div className="workspace-prompt-context-strip flex flex-col gap-2">
      <div className="context-strip-row flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="context-inline-field text-[12px] inline-flex items-center gap-1.5 text-muted-foreground font-semibold whitespace-nowrap">
          <span>性别</span>
          <div className="context-gender-group border border-border bg-muted inline-flex items-center p-0.5 gap-0.5 rounded-full" role="group" aria-label="求测人性别">
            {(['', '男', '女'] as const).map((value) => (
              <button key={value} type="button" aria-pressed={supplementary.gender === value}
                className={cn(`context-gender-pill border-0 bg-transparent text-content-secondary text-[11.5px] font-semibold py-0.75 px-2.25 rounded-full cursor-pointer [transition:background-color_0.14s_ease,_color_0.14s_ease]`, value === supplementary.gender && 'is-active bg-primary text-primary-foreground')}
                onClick={() => session.setSupplementary((previous) => ({ ...previous, gender: value }))}>{value || '不填'}</button>
            ))}
          </div>
        </div>
        <label className="context-inline-field text-[12px] inline-flex items-center gap-1.5 text-muted-foreground font-semibold whitespace-nowrap"><span>生年</span>
          <Input inputMode="numeric" maxLength={4} placeholder="如 1995" aria-label="出生年份" className="context-year-input w-17 h-7 py-0 px-2 rounded-[8px] border border-border bg-popover text-foreground text-[12px] font-medium text-center focus:[outline:none] focus:border-primary"
            value={birthYear} onChange={(event) => {
              const value = event.currentTarget.value.replace(/\D/g, '').slice(0, 4);
              setBirthYear(value);
              if (value.length === 4) saveBirthYear(value);
            }}
            onBlur={() => saveBirthYear(birthYear)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); saveBirthYear(birthYear); }
            }} />
        </label>
      </div>
    </div>
  );
}

function usePromptDrawerSupport(session: ResultSession, active: boolean) {
  const modals = useWorkspaceModals();
  const [guideOpen, setGuideOpen] = React.useState(false);
  const inspiration = React.useRef<number | undefined>(undefined);
  const { state } = session;
  const { activeMethod, contextKey, currentCtx, compatRelationship, questionDraft } = state;

  React.useLayoutEffect(() => {
    setGuideOpen(false);
    return () => {
      if (inspiration.current !== undefined) modals.close('inspiration', inspiration.current);
      inspiration.current = undefined;
    };
  }, [contextKey, activeMethod, active, modals]);

  const openInspiration = () => {
    if (!currentCtx) return;
    const mode = inferInspirationMode(activeMethod, currentCtx.mode === 'personal' ? undefined : currentCtx.mode);
    inspiration.current = modals.openInspiration({
      method: activeMethod, mode,
      compatRelationship: mode === 'compatibility' ? compatRelationship : undefined,
      selectedQuestion: questionDraft.trim(),
      onSelect: (question) => session.setQuestion(question, true),
    });
  };

  const visibleTiers = resolveVisiblePromptTiers(!session.state.isCompatOverviewMode() && supportsUiClassicsTier(activeMethod));
  const questionPlaceholder = (currentCtx?.mode === 'divination' && !questionDraft.trim()
    ? resolveResultQuestion(activeMethod, state.latestPayload, '', currentCtx)
    : '') || '写清想问的事（选填）';

  return { guideOpen, setGuideOpen, openInspiration, visibleTiers, questionPlaceholder };
}

function ResultMobileSettingRows({ session }: { session: ResultSession }) {
  const { state } = session;
  const { activeMethod, currentCtx, supplementary, compatRelationship } = state;
  const [birthYear, setBirthYear] = React.useState(supplementary.birthYear);
  React.useEffect(() => setBirthYear(supplementary.birthYear), [supplementary.birthYear]);

  function saveBirthYear(value: string) {
    if ((value.length === 4 || !value) && value !== supplementary.birthYear) {
      session.setSupplementary((previous) => ({ ...previous, birthYear: value }));
    }
  }

  const showTiming = supportsResultTimingMode(activeMethod);
  const isCompat = currentCtx?.mode === 'compatibility';
  const showPersonalContext = !isCompat && contextMethods.has(activeMethod);
  const stages = isCompat ? getSynastryRelationshipOption(compatRelationship).stageOptions : [];

  return (
    <>
      {showTiming ? (
        <PromptSettingRow label="岁运范围">
          <Select
            size="sm"
            aria-label="岁运时间窗"
            className="w-auto min-w-28 shrink-0"
            options={timing}
            value={state.selectedTimingMode}
            onValueChange={(value) => session.setTiming(value as FortuneTimingMode)}
          />
        </PromptSettingRow>
      ) : null}
      {isCompat ? (
        <>
          <PromptSettingRow label="合盘关系">
            <Select
              size="sm"
              aria-label="合盘关系"
              className="w-auto min-w-28 shrink-0"
              value={compatRelationship}
              options={SYNASTRY_RELATIONSHIP_OPTIONS}
              onValueChange={(value) => {
                if (isSynastryRelationship(value)) session.setRelationship(value);
              }}
            />
          </PromptSettingRow>
          {stages.length ? (
            <PromptSettingRow label="相处阶段">
              <Select
                size="sm"
                aria-label="相处阶段"
                className="w-auto min-w-28 shrink-0"
                value={supplementary.lifeStageContext}
                options={[{ value: '', label: '不限' }, ...stages.filter(({ value }) => value)]}
                onValueChange={(value) =>
                  session.setSupplementary((previous) => ({ ...previous, lifeStageContext: value }))
                }
              />
            </PromptSettingRow>
          ) : null}
        </>
      ) : null}
      {showPersonalContext ? (
        <>
          <PromptSettingRow label="求测人性别">
            <div
              className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-border bg-muted p-0.5"
              role="group"
              aria-label="求测人性别"
            >
              {(['', '男', '女'] as const).map((value) => {
                const active = supplementary.gender === value;
                return (
                  <button
                    key={value || 'none'}
                    type="button"
                    aria-pressed={active}
                    onClick={() => session.setSupplementary((previous) => ({ ...previous, gender: value }))}
                    className={cn(
                      'inline-flex h-6.5 cursor-pointer items-center rounded-md px-2.5 text-xs font-semibold transition-colors',
                      active
                        ? 'bg-popover font-bold text-primary-strong shadow-xs'
                        : 'text-content-secondary hover:text-foreground',
                    )}
                  >
                    {value || '不填'}
                  </button>
                );
              })}
            </div>
          </PromptSettingRow>
          <PromptSettingRow label="出生年份">
            <Input
              inputMode="numeric"
              maxLength={4}
              placeholder="如 1995"
              aria-label="出生年份"
              className="h-8 w-22 rounded-lg border border-border bg-muted px-2 text-center text-xs font-medium text-foreground focus:border-primary focus:outline-none"
              value={birthYear}
              onChange={(event) => {
                const value = event.currentTarget.value.replace(/\D/g, '').slice(0, 4);
                setBirthYear(value);
                if (value.length === 4) saveBirthYear(value);
              }}
              onBlur={() => saveBirthYear(birthYear)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  saveBirthYear(birthYear);
                }
              }}
            />
          </PromptSettingRow>
        </>
      ) : null}
    </>
  );
}

export function ResultPromptDrawer({ session, share, hidden }: {
  session: ResultSession;
  share: ReturnType<typeof useResultPromptShare>;
  hidden: boolean;
}) {
  const { state } = session;
  const { activeMethod, currentCtx, questionDraft } = state;
  const isMobile = useIsMobileViewport();
  const { guideOpen, setGuideOpen, openInspiration, visibleTiers, questionPlaceholder } = usePromptDrawerSupport(session, !hidden);
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      void import('../../../router-model/neural-engine');
    }, 600);
    return () => window.clearTimeout(timer);
  }, []);

  if (isMobile && !hidden) {
    const hasSettingRows = supportsResultTimingMode(activeMethod)
      || currentCtx?.mode === 'compatibility'
      || contextMethods.has(activeMethod);

    return (
      <div className="workspace-prompt-layout is-workbench mx-auto flex min-h-0 w-full max-w-[900px] flex-col gap-3">
        <MobilePromptPanel
          promptText={share.text}
          promptMeta={share.text ? `${share.text.length} 字` : undefined}
          disabled={share.disabled}
          tier={state.promptDensityTier}
          tiers={visibleTiers}
          onChangeTier={(tier) => session.setTier(tier)}
          question={questionDraft}
          questionPlaceholder={questionPlaceholder}
          onChangeQuestion={(value) => session.setQuestion(value)}
          onBlurQuestion={session.applyQuestion}
          onCommitQuestion={session.applyQuestion}
          onOpenInspiration={currentCtx ? openInspiration : undefined}
          supplementary={state.supplementary}
          onChangeSupplementary={session.setSupplementary}
          settingRows={hasSettingRows ? <ResultMobileSettingRows session={session} /> : undefined}
          shareKey={state.readingRevision}
          notice={state.promptError ? (
            <div className="workspace-prompt-refresh-notice flex flex-wrap items-center justify-between gap-2 text-sm" role="status">
              <span>提示词更新失败，已保留当前盘面。</span>
              <Button variant="ghost" size="xs" className="workspace-prompt-refresh-retry" onClick={() => void session.refreshPrompt()}>
                重试更新提示词
              </Button>
            </div>
          ) : undefined}
        />
      </div>
    );
  }

  return (
    <div className="workspace-prompt-layout is-workbench mx-auto flex min-h-0 w-full max-w-[900px] flex-col gap-3 min-[680px]:overflow-y-auto" hidden={hidden}>
      <section className="workspace-ui-surface workspace-prompt-delivery grid min-w-0 gap-3 rounded-2xl border border-border bg-popover p-4 max-[679px]:rounded-none max-[679px]:border-0 max-[679px]:bg-transparent max-[679px]:px-0 max-[679px]:py-1.5">
        <div className="workspace-prompt-card-head grid gap-2">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="workspace-prompt-card-copy flex min-w-0 items-baseline gap-2">
              <h3 className="m-0 shrink-0 text-sm font-extrabold text-foreground">专属提示词</h3>
            </div>
            <div className="workspace-prompt-depth-pills inline-flex shrink-0 items-center gap-0.5 rounded-[9px] border border-border bg-muted p-0.5" role="group" aria-label="提示词详略">
              {visibleTiers.map(({ id, label, hint }) => (
                <button key={id} type="button" title={hint} aria-pressed={state.promptDensityTier === id}
                  className={cn(`workspace-prompt-depth-pill border-0 rounded-[7px] bg-transparent py-0.75 px-2 text-[11.5px] font-semibold text-content-secondary whitespace-nowrap cursor-pointer [transition:background-color_0.15s_ease,_color_0.15s_ease] hover:text-foreground`, state.promptDensityTier === id && 'is-active bg-popover text-primary-strong font-extrabold shadow-xs')}
                  onClick={() => session.setTier(id)}>{label}</button>
              ))}
            </div>
          </div>
          {supportsResultTimingMode(activeMethod) ? (
            <div className="workspace-prompt-card-head-right flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">岁运范围</span>
              <Select size="sm" aria-label="岁运时间窗" className="w-auto min-w-28 shrink-0" options={timing} value={state.selectedTimingMode}
                onValueChange={(value) => session.setTiming(value as FortuneTimingMode)} />
            </div>
          ) : null}
        </div>
        <div className="workspace-prompt-hero-card grid [container-type:inline-size] gap-2.5 w-full min-w-0">
          <Button type="button" variant="primary" size="lg" disabled={share.disabled}
            className={cn('workspace-prompt-delivery-button is-hero-copy w-full', share.copied && 'is-copied border-[var(--success-text)] [background:var(--success-text)] hover:border-[var(--success-text)] hover:[background:var(--success-text)]')}
            onClick={() => void share.copy()}>
            {share.copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            <span>{share.copied ? '已复制' : '复制提示词'}</span>
          </Button>
          <ExternalAiShareButtons key={state.readingRevision} promptText={share.text} disabled={share.disabled} />
        </div>
        <ResultPromptContext session={session} />
        <details className="workspace-prompt-preview group border-t border-border pt-1.5">
          <summary className="workspace-prompt-preview-summary flex min-h-8 cursor-pointer list-none items-center gap-2 text-xs font-semibold text-content-secondary after:ml-auto after:text-primary-strong after:content-['查看'] group-open:after:content-['收起']">
            <span>预览提示词</span><small className="tabular-nums text-muted-foreground">{share.text ? `${share.text.length} 字` : ''}</small>
          </summary>
          <div className="workspace-prompt-preview-body overflow-hidden rounded-lg border border-border bg-muted" aria-live="polite">
            <pre className="ws-scroll-fade-y ws-scroll-fade-sm ws-scrollbar-subtle wrap-anywhere whitespace-pre-wrap p-3 font-mono text-xs min-[680px]:max-h-105 min-[680px]:overflow-y-auto">{share.text}</pre>
          </div>
        </details>
        {state.promptError && <div className="workspace-prompt-refresh-notice flex flex-wrap items-center justify-between gap-2 text-sm" role="status">
          <span>提示词更新失败，已保留当前盘面。</span>
          <Button variant="ghost" size="xs" className="workspace-prompt-refresh-retry" onClick={() => void session.refreshPrompt()}>重试更新提示词</Button>
        </div>}
        <div className="workspace-question-composer-box grid [gap:9px]">
          <label className="workspace-prompt-question-input grid gap-1 text-xs font-semibold text-content-secondary">
            <span>问题</span>
            <Textarea className="max-h-45 max-[679px]:min-h-19 max-[679px]:max-h-26 max-[679px]:resize-none" rows={3} value={questionDraft}
              placeholder={questionPlaceholder}
              onChange={(event) => session.setQuestion(event.currentTarget.value)}
              onBlur={session.applyQuestion}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  session.applyQuestion();
                }
              }} />
          </label>
          <PromptContextDrawer values={state.supplementary} onChange={session.setSupplementary}
            open={guideOpen} onToggle={() => setGuideOpen((open) => !open)}
            action={<button type="button" className={`workspace-prompt-inspiration-btn inline-flex items-center justify-center gap-1 flex-none min-h-8 py-1
              px-2.5 rounded-lg border border-border-contrast bg-[var(--accent-surface)] text-primary-deep
              text-[12px] font-bold whitespace-nowrap cursor-pointer
              transition-[border-color,background-color,transform] duration-150 hover:border-primary-strong hover:bg-accent hover:text-accent-foreground active:scale-[0.98]`} onClick={openInspiration}>
              <Sparkles size={13} aria-hidden="true" /> 问题灵感
            </button>} />
        </div>
      </section>
    </div>
  );
}
