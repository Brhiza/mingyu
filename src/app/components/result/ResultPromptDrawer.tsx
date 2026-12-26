import { querentConflict } from '../../../web/workspace/querent-background';
import '../../../styles/result-assistant.css';
import * as React from 'react';
import { Button } from '../../../components/ui/button';
import { Select } from '../../../components/ui/select';
import type { FortuneTimingMode } from '../../../router-model/fortune-timing-provider';
import { getSynastryRelationshipOption, isSynastryRelationship, SYNASTRY_RELATIONSHIP_OPTIONS } from '../../../systems/focus-presets';
import { getActiveCaseId, onCasesStoreChange, type PersonalCase } from '../../../web/workspace/cases-store';
import { inferInspirationMode } from '../../../web/workspace/supplementary-info';
import { useWorkspaceModals } from '../../contexts/WorkspaceModalContext';
import { PromptDeliveryPanel, PromptSettingRow } from '../shared/PromptDeliveryPanel';
import { PromptContextDrawer, countPromptContextFields } from '../shared/PromptContextDrawer';
import { PromptBackgroundControl, getCaseQuerentBackground, readEligibleQuerentCases } from '../shared/PromptBackgroundControl';
import { supportsResultTimingMode } from './calculate-result';
import { estimatePromptTokens, resolveResultQuestion } from './result-prompt';
import { resolveVisiblePromptTiers } from '../../../prompt/prompt-tiers';
import { supportsUiClassicsTier } from './result-state';
import type { ResultSession } from './useResultCalculation';
import type { useResultPromptShare } from './useResultPromptShare';
const timing = [
  { value: 'auto', label: '自动' }, { value: 'natal', label: '仅看原局' }, { value: 'years', label: '近 3 年' },
  { value: 'months', label: '含流月' }, { value: 'days', label: '含流日' },
];
const outputLanguageOptions = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'vi', label: 'Tiếng Việt' },
];
const OUTPUT_LANGUAGE_LABELS: Record<string, string> = Object.fromEntries(outputLanguageOptions.map((item) => [item.value, item.label]));
const contextMethods = new Set([
  'liuyao', 'meihua', 'qimen', 'liuren', 'jinkoujue', 'taiyi', 'xiaoliuren', 'sanshan-shengbei',
  'tarot', 'lenormand', 'ssgw', 'zhuge', 'runes', 'ziwei-cards', 'yapai', 'random-divination',
]);

function matchCaseIdForSupplementary(
  cases: readonly PersonalCase[],
  supplementary: ResultSession['state']['supplementary'],
): string {
  const activeId = getActiveCaseId();
  const activeCase = activeId ? cases.find((item) => item.id === activeId) : undefined;
  if (!activeCase) return '';
  const bg = getCaseQuerentBackground(activeCase);
  const matchesGender = bg.gender === supplementary.gender;
  const matchesDate = Boolean(bg.birthDate && supplementary.birthDate === bg.birthDate)
    || Boolean(!bg.birthDate && !supplementary.birthDate && bg.birthYear === supplementary.birthYear);
  return matchesGender && matchesDate && bg.birthCalendar === supplementary.birthCalendar ? activeCase.id : '';
}

function ResultContextFields({ session, layout }: { session: ResultSession; layout: 'inline' | 'rows' }) {
  const { currentCtx, contextKey, activeMethod, supplementary, compatRelationship } = session.state;
  const [cases, setCases] = React.useState<PersonalCase[]>(readEligibleQuerentCases);
  const [selectedCaseId, setSelectedCaseId] = React.useState<string>(() =>
    matchCaseIdForSupplementary(readEligibleQuerentCases(), supplementary),
  );

  React.useEffect(() => onCasesStoreChange(() => {
    const nextCases = readEligibleQuerentCases();
    setCases(nextCases);
    setSelectedCaseId((prev) => (prev && !nextCases.some((item) => item.id === prev) ? '' : prev));
  }), []);

  React.useEffect(() => {
    setSelectedCaseId(matchCaseIdForSupplementary(cases, supplementary));
    // Re-evaluate initial case match only when switching result context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextKey]);

  if (currentCtx?.mode === 'compatibility') {
    const stages = getSynastryRelationshipOption(compatRelationship).stageOptions;
    const onSelectRel = (value: string) => {
      if (isSynastryRelationship(value)) session.setRelationship(value);
    };
    const onSelectStage = (value: string) =>
      session.setSupplementary((previous) => ({ ...previous, lifeStageContext: value }));

    if (layout === 'rows') {
      return (
        <>
          <PromptSettingRow label="合盘关系">
            <Select
              size="sm"
              aria-label="合盘关系"
              className="w-auto min-w-28 shrink-0"
              value={compatRelationship}
              options={SYNASTRY_RELATIONSHIP_OPTIONS}
              onValueChange={onSelectRel}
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
                onValueChange={onSelectStage}
              />
            </PromptSettingRow>
          ) : null}
        </>
      );
    }

    return (
      <div className="workspace-prompt-context-strip flex flex-col gap-2">
        <div className="context-strip-row flex flex-wrap items-center gap-x-2 gap-y-1.5 is-selects">
          <div className="context-inline-field text-[12px] inline-flex items-center gap-1.5 text-muted-foreground font-semibold whitespace-nowrap">
            <span>合盘关系</span>
            <Select size="sm" aria-label="合盘关系" value={compatRelationship} options={SYNASTRY_RELATIONSHIP_OPTIONS}
              onValueChange={onSelectRel} />
          </div>
          {stages.length ? (
            <div className="context-inline-field text-[12px] inline-flex items-center gap-1.5 text-muted-foreground font-semibold whitespace-nowrap">
              <span>相处阶段</span>
              <Select size="sm" aria-label="相处阶段" value={supplementary.lifeStageContext}
                options={[{ value: '', label: '不限' }, ...stages.filter(({ value }) => value)]}
                onValueChange={onSelectStage} />
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (!contextMethods.has(activeMethod)) return null;

  const conflict = querentConflict(session.state.questionDraft, supplementary);
  const handleSelectCase = (caseId: string) => {
    setSelectedCaseId(caseId);
    const matched = caseId ? cases.find((item) => item.id === caseId) : undefined;
    const bg = getCaseQuerentBackground(matched ?? null);
    session.setSupplementary((previous) => ({
      ...previous,
      ...bg, birthCalendar: bg.birthCalendar, pendingBackground: false,
    }));
  };

  return (
    <>
    <PromptBackgroundControl
      layout={layout}
      cases={cases}
      selectedCaseId={selectedCaseId}
      onSelectCaseId={handleSelectCase}
      gender={supplementary.gender}
      birthDate={supplementary.birthDate ?? ''}
      birthYearFallback={supplementary.birthDate ? undefined : supplementary.birthYear}
      onChangeGender={(gender) => session.setSupplementary((previous) => ({ ...previous, gender, pendingBackground: false }))}
      onChangeBirthDate={(birthDate) => session.setSupplementary((previous) => ({
        ...previous,
        birthDate, birthCalendar: undefined, pendingBackground: false,
        birthYear: birthDate ? birthDate.slice(0, 4) : '',
      }))}
      testIdPrefix="result-prompt"
    />
    {(supplementary.gender || supplementary.birthDate || supplementary.birthYear) && <label className="inline-flex items-center gap-1 text-xs">
      <input type="checkbox" disabled={!!conflict} checked={!conflict && !supplementary.pendingBackground} onChange={event => {
        const pendingBackground = !event.currentTarget.checked;
        session.setSupplementary(previous => ({ ...previous, pendingBackground }));
      }} />
      附入本题（性别与{supplementary.birthCalendar ? '农历' : ''}生日）
    </label>}
    {conflict && <span role="alert" className="text-xs text-destructive">{conflict}</span>}
    </>
  );
}

function usePromptDrawerSupport(session: ResultSession, active: boolean) {
  const modals = useWorkspaceModals();
  const inspiration = React.useRef<number | undefined>(undefined);
  const { state } = session;
  const { activeMethod, contextKey, currentCtx, compatRelationship, questionDraft } = state;

  React.useLayoutEffect(() => () => {
    if (inspiration.current !== undefined) modals.close('inspiration', inspiration.current);
    inspiration.current = undefined;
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

  return { openInspiration, visibleTiers, questionPlaceholder };
}

function ResultMobileSettingRows({ session }: { session: ResultSession }) {
  const { state } = session;
  const showTiming = supportsResultTimingMode(state.activeMethod);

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
      <PromptSettingRow label="输出语言">
        <Select
          size="sm"
          aria-label="输出语言"
          className="w-auto min-w-28 shrink-0"
          options={outputLanguageOptions}
          value={state.selectedOutputLanguage}
          onValueChange={(value) => session.setOutputLanguage(value)}
        />
      </PromptSettingRow>
      <ResultContextFields session={session} layout="rows" />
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
  const { openInspiration, visibleTiers, questionPlaceholder } = usePromptDrawerSupport(session, !hidden);

  const hasSettingRows = supportsResultTimingMode(activeMethod)
    || currentCtx?.mode === 'compatibility'
    || contextMethods.has(activeMethod);

  const showTiming = supportsResultTimingMode(activeMethod);
  const promptMeta = share.text ? `~${estimatePromptTokens(share.text)} tok` : undefined;

  return (
    <div className="workspace-prompt-layout is-workbench mx-auto flex min-h-0 w-full max-w-[900px] flex-col gap-3 min-[680px]:overflow-y-auto" hidden={hidden}>
      <PromptDeliveryPanel
        variant="drawer"
        promptText={share.text}
        promptMeta={promptMeta}
        disabled={share.disabled}
        copyAction={{
          copied: share.copied,
          onCopy: () => void share.copy(),
          label: '复制提示词',
          copiedLabel: '已复制',
        }}
        tier={state.promptDensityTier}
        tiers={visibleTiers}
        onChangeTier={(tier) => session.setTier(tier)}
        headerExtra={(
          <div className="workspace-prompt-card-head-right flex flex-wrap items-center justify-end gap-2">
            {showTiming ? (
              <>
                <span className="text-xs font-semibold text-muted-foreground">岁运范围</span>
                <Select size="sm" aria-label="岁运时间窗" className="w-auto min-w-28 shrink-0" options={timing} value={state.selectedTimingMode}
                  onValueChange={(value) => session.setTiming(value as FortuneTimingMode)} />
              </>
            ) : null}
            <Select size="sm" aria-label="输出语言" className="w-auto min-w-24 shrink-0" options={outputLanguageOptions} value={state.selectedOutputLanguage}
              onValueChange={(value) => session.setOutputLanguage(value)} />
          </div>
        )}
        question={questionDraft}
        questionPlaceholder={questionPlaceholder}
        onChangeQuestion={(value) => session.setQuestion(value)}
        onBlurQuestion={session.applyQuestion}
        onCommitQuestion={session.applyQuestion}
        onOpenInspiration={currentCtx ? openInspiration : undefined}
        supplementary={state.supplementary}
        onChangeSupplementary={session.setSupplementary}
        contextFields={<ResultContextFields session={session} layout="inline" />}
        settingRows={hasSettingRows ? <ResultMobileSettingRows session={session} /> : undefined}
        shareKey={state.readingRevision}
        notice={state.promptError ? (
          <div className="workspace-prompt-refresh-notice flex flex-wrap items-center justify-between gap-2 text-sm" role="status">
            <span>提示词更新失败，已保留当前盘面。若原盘资料缺失或计算口径已变化，请核对原始资料后重新排盘。</span>
            <Button variant="ghost" size="xs" className="workspace-prompt-refresh-retry" onClick={() => void session.refreshPrompt()}>
              重试更新提示词
            </Button>
          </div>
        ) : undefined}
      />
    </div>
  );
}

const TIMING_LABELS: Record<string, string> = Object.fromEntries(timing.map((item) => [item.value, item.label]));

export function ResultAiOptionsBar({ session }: { session: ResultSession }) {
  const { state } = session;
  const { activeMethod, currentCtx, compatRelationship, supplementary, promptDensityTier, selectedTimingMode, selectedOutputLanguage } = state;
  const [open, setOpen] = React.useState(false);
  const [bgOpen, setBgOpen] = React.useState(false);

  const visibleTiers = resolveVisiblePromptTiers(!session.state.isCompatOverviewMode() && supportsUiClassicsTier(activeMethod));
  const showTiming = supportsResultTimingMode(activeMethod);
  const hasContext = currentCtx?.mode === 'compatibility' || contextMethods.has(activeMethod);
  const filledBgCount = countPromptContextFields(supplementary);
  const activeTierLabel = visibleTiers.find((t) => t.id === promptDensityTier)?.label ?? '标准';
  const summaryParts = [
    visibleTiers.length > 1 ? `深度：${activeTierLabel}` : '',
    showTiming ? `岁运：${TIMING_LABELS[selectedTimingMode] ?? '自动'}` : '',
    selectedOutputLanguage !== 'zh-CN' ? `语言：${OUTPUT_LANGUAGE_LABELS[selectedOutputLanguage] ?? selectedOutputLanguage}` : '',
    currentCtx?.mode === 'compatibility'
      ? `关系：${getSynastryRelationshipOption(compatRelationship).label}`
      : '',
    filledBgCount > 0 ? `背景 ${filledBgCount} 项` : '',
  ].filter(Boolean);

  return (
    <div className="shrink-0 rounded-xl border border-border/80 bg-muted/40 px-2.5 py-1.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="truncate font-medium text-muted-foreground">
          {summaryParts.length ? summaryParts.join(' · ') : '解读参数'}
        </span>
        <Button type="button" variant="ghost" size="xs" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? '收起参数' : '调整参数'}
        </Button>
      </div>
      {open ? (
        <div className="mt-2 flex flex-col gap-2 border-t border-border/70 pt-2">
          {visibleTiers.length > 1 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-foreground">解读深度</span>
              <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-0.5" role="group" aria-label="解读深度">
                {visibleTiers.map(({ id, label }) => (
                  <button key={id} type="button" aria-pressed={promptDensityTier === id}
                    className={`rounded-md px-2 py-0.5 text-xs font-semibold cursor-pointer ${promptDensityTier === id ? 'bg-accent text-primary-strong font-bold' : 'text-muted-foreground hover:text-foreground'}`}
                    onClick={() => session.setTier(id)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {showTiming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-foreground">岁运范围</span>
              <Select size="sm" aria-label="岁运时间窗" className="w-auto min-w-28" options={timing} value={selectedTimingMode}
                onValueChange={(value) => session.setTiming(value as FortuneTimingMode)} />
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">输出语言</span>
            <Select size="sm" aria-label="输出语言" className="w-auto min-w-28" options={outputLanguageOptions} value={selectedOutputLanguage}
              onValueChange={(value) => session.setOutputLanguage(value)} />
          </div>
          {hasContext ? <ResultContextFields session={session} layout="inline" /> : null}
          <PromptContextDrawer values={supplementary} onChange={session.setSupplementary} open={bgOpen} onToggle={() => setBgOpen((v) => !v)} />
        </div>
      ) : null}
    </div>
  );
}
