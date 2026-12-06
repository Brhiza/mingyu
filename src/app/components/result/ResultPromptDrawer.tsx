import * as React from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';
import { Button, Select, Input, Textarea } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import type { FortuneTimingMode } from '../../../router-model/fortune-timing-provider';
import { getSynastryRelationshipOption, isSynastryRelationship, SYNASTRY_RELATIONSHIP_OPTIONS } from '../../../systems/focus-presets';
import { inferInspirationMode } from '../../../web/workspace/supplementary-info';
import { useWorkspaceModals } from '../../contexts/WorkspaceModalContext';
import { ExternalAiShareButtons } from '../shared/ExternalAiShareButtons';
import { PromptContextDrawer } from '../shared/PromptContextDrawer';
import { supportsResultTimingMode } from './calculate-result';
import { estimatePromptTokens, resolveResultQuestion } from './result-prompt';
import { supportsUiClassicsTier, type PromptDensityTier } from './result-state';
import type { ResultSession } from './useResultCalculation';
import type { useResultPromptShare } from './useResultPromptShare';

const tiers: { id: PromptDensityTier; label: string; hint: string }[] = [
  { id: 'brief', label: '精简', hint: '仅保留核心盘面事实' },
  { id: 'standard', label: '标准', hint: '平衡完整盘面与字数' },
  { id: 'deep', label: '典籍', hint: '附带已核验经典古籍原文依据' },
];
const timing = [
  { value: 'auto', label: '岁运：自动' }, { value: 'natal', label: '仅看原局' }, { value: 'years', label: '近 3 年' },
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
      <div className="workspace-prompt-context-strip flex flex-col gap-2 pb-2.5 [border-bottom:1px_dashed_color-mix(in_srgb,_var(--border-subtle)_80%,_transparent)]">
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
    <div className="workspace-prompt-context-strip flex flex-col gap-2 pb-2.5 [border-bottom:1px_dashed_color-mix(in_srgb,_var(--border-subtle)_80%,_transparent)]">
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

export function ResultPromptDrawer({ session, share, hidden }: {
  session: ResultSession;
  share: ReturnType<typeof useResultPromptShare>;
  hidden: boolean;
}) {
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
  }, [contextKey, activeMethod, hidden, modals]);

  function openInspiration() {
    if (!currentCtx) return;
    const mode = inferInspirationMode(activeMethod, currentCtx.mode === 'personal' ? undefined : currentCtx.mode);
    inspiration.current = modals.openInspiration({
      method: activeMethod, mode,
      compatRelationship: mode === 'compatibility' ? compatRelationship : undefined,
      selectedQuestion: questionDraft.trim(),
      onSelect: (question) => session.setQuestion(question, true),
    });
  }

  return (
    <div className="workspace-prompt-layout is-workbench mx-auto flex min-h-0 w-full max-w-[900px] flex-col gap-3 min-[680px]:overflow-y-auto" hidden={hidden}>
      <section className="workspace-ui-surface workspace-prompt-delivery grid min-w-0 gap-3 rounded-2xl border border-border bg-popover p-4 max-[679px]:rounded-none max-[679px]:border-0 max-[679px]:bg-transparent max-[679px]:px-0">
        <div className="workspace-prompt-card-head flex flex-wrap items-center justify-between gap-2">
          <div className="workspace-prompt-card-copy flex min-w-0 flex-wrap items-baseline gap-2">
            <h3 className="text-sm font-extrabold text-foreground">专属提示词</h3>
            <span className="workspace-prompt-meta-pill text-xs font-semibold tabular-nums text-muted-foreground">{share.text ? `~${estimatePromptTokens(share.text)} tok` : '待生成'}</span>
          </div>
          <div className="workspace-prompt-card-head-right flex flex-wrap items-center justify-end gap-1.5">
            {supportsResultTimingMode(activeMethod) ? (
              <Select size="sm" aria-label="岁运时间窗" options={timing} value={state.selectedTimingMode}
                onValueChange={(value) => session.setTiming(value as FortuneTimingMode)} />
            ) : null}
            <div className="workspace-prompt-depth-pills rounded-[9px] border border-border bg-muted inline-flex items-center gap-0.5 p-0.5 shrink-0" role="group" aria-label="提示词详略">
              {tiers.filter(({ id }) => id !== 'deep' || supportsUiClassicsTier(activeMethod)).map(({ id, label, hint }) => (
                <button key={id} type="button" title={hint} aria-pressed={state.promptDensityTier === id}
                  className={cn(`workspace-prompt-depth-pill border-0 rounded-[7px] bg-transparent py-0.75 px-2 text-[11.5px] font-semibold text-content-secondary whitespace-nowrap cursor-pointer [transition:background-color_0.15s_ease,_color_0.15s_ease] hover:text-foreground`, state.promptDensityTier === id && 'is-active bg-popover text-primary-strong font-extrabold shadow-xs')}
                  onClick={() => session.setTier(id)}>{label}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="workspace-prompt-hero-card grid [container-type:inline-size] gap-2.5 w-full min-w-0">
          <Button type="button" variant="primary" size="lg" disabled={share.disabled}
            className={cn('workspace-prompt-delivery-button is-hero-copy w-full', share.copied && 'is-copied border-[var(--success-text)] bg-[var(--success-text)]')}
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
          <div className="workspace-prompt-preview-body rounded-lg border border-border bg-muted" aria-live="polite">
            <pre className="ws-scroll-fade-y ws-scroll-fade-sm ws-scrollbar-subtle wrap-anywhere whitespace-pre-wrap p-3 font-mono text-xs min-[680px]:max-h-105 min-[680px]:overflow-y-auto">{share.text}</pre>
          </div>
        </details>
        {state.promptError && <div className="workspace-prompt-refresh-notice flex flex-wrap items-center justify-between gap-2 text-sm" role="status">
          <span>提示词更新失败，已保留当前盘面。</span>
          <Button variant="ghost" size="xs" className="workspace-prompt-refresh-retry" onClick={() => void session.refreshPrompt()}>重试更新提示词</Button>
        </div>}
        <div className="workspace-question-composer-box grid [gap:9px]">
          {currentCtx?.mode === 'divination' && (questionDraft.trim() || state.latestResult) ? (
            <div className={`workspace-prompt-current-question grid gap-1 py-2.5 px-3 border-l-[3px] border-l-primary-strong rounded-[4px_10px_10px_4px] bg-card`}>
              <span className="text-muted-foreground text-[11.5px] font-[750]">当前问题</span>
              <strong className="text-foreground text-[13.5px] leading-[1.55]">{resolveResultQuestion(activeMethod, state.latestPayload, questionDraft, currentCtx)}</strong>
            </div>
          ) : null}
          <label className="workspace-prompt-question-input grid gap-1 text-xs font-semibold text-content-secondary">
            <span>自定义问题（选填）</span>
            <Textarea className="workspace-ui-control max-h-45" rows={3} value={questionDraft}
              placeholder="选填：写清想问的事"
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
            action={<button type="button" className={`workspace-prompt-inspiration-btn inline-flex items-center justify-center gap-1 flex-none min-h-8.5 py-1.5
              [padding-inline:11px] rounded-[10px] border border-border-contrast bg-[var(--accent-surface)] text-primary-deep
              text-[12px] font-bold whitespace-nowrap cursor-pointer
              [transition:border-color_140ms_ease,_background-color_140ms_ease] hover:border-primary-strong`} onClick={openInspiration}>
              <Sparkles size={13} aria-hidden="true" /> 问题灵感
            </button>} />
        </div>
      </section>
    </div>
  );
}
