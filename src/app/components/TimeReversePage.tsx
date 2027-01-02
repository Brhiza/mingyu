import * as React from 'react';
import { ArrowLeft, Bot, RotateCcw, Sparkles } from 'lucide-react';
import type { AiMessage } from '../../ai';
import { Button, Card, PageHeader, Textarea } from '../../components/ui/index';
import { toast } from '../../components/ui/toast';
import { createClientId } from '../../lib/client-id';
import { subscribePageHideRescue } from '../../lib/page-lifecycle';
import { formatWebAiModelLabel, isWebAiConfigured, isWebAiEnabled, readWebAiConfig } from '../../web/web-ai';
import type { PersonalCase } from '../../web/workspace/cases-store';
import {
  buildTimeReversePrompt,
  computeTimeReverseCandidates,
  countFilledTimeReverseClues,
  createEmptyTimeReverseDraft,
  hasValidBirthDateForCandidates,
  timeReversePlacePatch,
  type TimeReverseCandidatesResult,
  type TimeReverseDraft,
  type TimeReverseKnownInfo,
  type TimeReverseMilestones,
} from '../../web/workspace/time-reverse';
import type { BirthPlaceModalController } from '../contexts/WorkspaceModalContext';
import { useBuiltinAiModel } from '../hooks/useBuiltinAiModel';
import { TimeReverseClues } from '../views/TimeReverseClues';
import type { PersonRole } from './person/person-form-helpers';
import { buildTimeReverseReadingKey, saveChartReadingMemory } from './shared/chart-reading-persistence';
import { useStreamingChartReading } from './shared/useStreamingChartReading';
import { TimeReverseResultPanel } from './time-reverse/TimeReverseResultPanel';
import {
  flushTimeReverseStreamSnapshot,
  resolveTimeReverseTerminalStatus,
  restoreTimeReverseConversation,
  toTimeReverseReadingTurns,
  type TimeReverseStreamSnapshot,
} from './time-reverse/time-reverse-reading';

export interface TimeReversePageProps {
  initialPerson: Partial<PersonalCase>;
  role: PersonRole;
  birthPlaceModal: BirthPlaceModalController;
  onBackToChartInput: () => void;
  onApplyShichen: (
    shichenIndex: number,
    known: TimeReverseKnownInfo,
    openResultDirectly: boolean,
  ) => void;
}

export function TimeReversePage({
  initialPerson,
  role,
  birthPlaceModal,
  onBackToChartInput,
  onApplyShichen,
}: TimeReversePageProps) {
  const [draft, setDraft] = React.useState<TimeReverseDraft>(() => createEmptyTimeReverseDraft(initialPerson));
  const [candidates, setCandidates] = React.useState<{
    result: TimeReverseCandidatesResult;
    revision: number;
    known: TimeReverseKnownInfo;
  } | null>(null);
  const [isComputing, setIsComputing] = React.useState(false);
  const [generatedPrompt, setGeneratedPrompt] = React.useState('');
  const [isDirtySinceGenerate, setIsDirtySinceGenerate] = React.useState(false);

  const [webAiEnabled, setWebAiEnabledState] = React.useState(() => isWebAiEnabled());
  const [aiConfig, setAiConfig] = React.useState(() => readWebAiConfig());
  const builtinModel = useBuiltinAiModel(aiConfig);
  const [conversation, setConversation] = React.useState<AiMessage[]>([]);
  const [streamingContent, setStreamingContent] = React.useState('');
  const [aiStatus, setAiStatus] = React.useState('');
  const [followupDraft, setFollowupDraft] = React.useState('');

  const generation = React.useRef(0);
  const promptRevision = React.useRef(0);
  const draftRevisionRef = React.useRef(0);
  const [draftRevision, setDraftRevision] = React.useState(0);
  const computationRef = React.useRef<AbortController | null>(null);
  const outputSectionRef = React.useRef<HTMLDivElement>(null);
  const scrollTimerRef = React.useRef<number | null>(null);
  const activeStreamRef = React.useRef<TimeReverseStreamSnapshot | null>(null);

  const clearScrollTimer = React.useCallback(() => {
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
  }, []);

  const reading = useStreamingChartReading(() => {
    setWebAiEnabledState(isWebAiEnabled());
    setAiConfig(readWebAiConfig());
  });
  const { isStreaming } = reading;

  React.useLayoutEffect(() => {
    const unsubscribe = subscribePageHideRescue(() => flushTimeReverseStreamSnapshot(activeStreamRef.current, 'rescue'));
    return () => {
      generation.current++;
      clearScrollTimer();
      computationRef.current?.abort();
      unsubscribe();
      flushTimeReverseStreamSnapshot(activeStreamRef.current, 'rescue');
    };
  }, [clearScrollTimer]);

  const invalidatePrompt = () => {
    promptRevision.current++;
    setIsDirtySinceGenerate(true);
  };
  const updateDraft = <Section extends 'known' | 'profile' | 'milestones',>(
    section: Section,
    patch: Partial<TimeReverseDraft[Section]>,
  ) => {
    setDraft((previous) => ({ ...previous, [section]: { ...previous[section], ...patch } }));
    invalidatePrompt();
  };
  const updateKnown = (patch: Partial<TimeReverseKnownInfo>) => {
    setDraftRevision(++draftRevisionRef.current);
    updateDraft('known', patch);
  };
  const updateMilestones = (patch: Partial<TimeReverseMilestones>) => updateDraft('milestones', patch);

  const filledCount = React.useMemo(() => countFilledTimeReverseClues(draft), [draft]);
  const hasDate = React.useMemo(() => hasValidBirthDateForCandidates(draft.known), [draft.known]);
  const aiConfigured = Boolean(webAiEnabled && isWebAiConfigured(aiConfig));

  const handleOpenPlaceModal = () => {
    birthPlaceModal.open({
      purpose: 'birth',
      initialPlace: draft.known.birthPlace,
      onConfirm: (sel) => updateKnown(timeReversePlacePatch(sel.displayName, sel)),
    });
  };

  const handleAddCustomMilestone = () => {
    updateMilestones({
      customMilestones: [...draft.milestones.customMilestones, { id: createClientId('m'), when: '', event: '', impact: '' }],
    });
  };

  const handleUpdateCustomMilestone = (id: string, patch: Partial<{ when: string; event: string; impact: string }>) => {
    updateMilestones({
      customMilestones: draft.milestones.customMilestones.map((item) => item.id === id ? { ...item, ...patch } : item),
    });
  };

  const handleRemoveCustomMilestone = (id: string) => {
    updateMilestones({ customMilestones: draft.milestones.customMilestones.filter((item) => item.id !== id) });
  };

  const handleReset = () => {
    generation.current++;
    clearScrollTimer();
    computationRef.current?.abort();
    computationRef.current = null;
    activeStreamRef.current = null;
    draftRevisionRef.current += 1;
    setDraftRevision(draftRevisionRef.current);
    reading.reset();
    setDraft(createEmptyTimeReverseDraft(initialPerson));
    setCandidates(null);
    setGeneratedPrompt('');
    setIsDirtySinceGenerate(false);
    setConversation([]);
    setStreamingContent('');
    setIsComputing(false);
    setFollowupDraft('');
    setAiStatus('');
  };

  const runGenerate = async (autoStartAi: boolean): Promise<string> => {
    computationRef.current?.abort();
    const controller = new AbortController();
    computationRef.current = controller;
    const requestId = generation.current;
    const submitRevision = draftRevisionRef.current;
    const submitPromptRevision = promptRevision.current;
    const submittedDraft = draft;
    const submittedKnown = { ...submittedDraft.known };
    setIsComputing(true);
    let computed: TimeReverseCandidatesResult | null = null;
    try {
      if (hasValidBirthDateForCandidates(submittedKnown)) {
        computed = await computeTimeReverseCandidates(submittedKnown, controller.signal);
      }
      if (controller.signal.aborted || requestId !== generation.current) return '';
      const resolvedKnown = computed?.known ?? submittedKnown;
      setCandidates(computed ? { result: computed, revision: submitRevision, known: resolvedKnown } : null);
      const nextPrompt = buildTimeReversePrompt({ ...submittedDraft, known: resolvedKnown }, computed);
      setGeneratedPrompt(nextPrompt);
      setIsDirtySinceGenerate(submitPromptRevision !== promptRevision.current);
      if (!autoStartAi) {
        const restored = restoreTimeReverseConversation(nextPrompt);
        if (restored) setConversation(restored);
      }
      clearScrollTimer();
      scrollTimerRef.current = window.setTimeout(() => {
        scrollTimerRef.current = null;
        if (requestId === generation.current) {
          outputSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
      return nextPrompt;
    } catch (error) {
      if (controller.signal.aborted) return '';
      throw error;
    } finally {
      if (computationRef.current === controller && requestId === generation.current) {
        computationRef.current = null;
        setIsComputing(false);
      }
    }
  };

  const startAiStream = async (messages: AiMessage[], followup: boolean) => {
    if (reading.isActive()) return;
    if (!aiConfigured) {
      setAiStatus('尚未配置或开启网页 AI 模型，请先到「设置 → AI 模型」填写接口地址与模型。');
      return;
    }
    const promptKey = buildTimeReverseReadingKey(messages[0]?.content ?? generatedPrompt);
    await reading.run(aiConfig, messages, (frame) => {
      if (frame.phase === 'started') {
        activeStreamRef.current = {
          readingKey: promptKey, messages, content: '', lastSavedFingerprint: '', lastSavedAt: 0,
        };
        setStreamingContent('');
        setAiStatus('正在连接模型推演最可能的出生时辰…');
        return;
      }
      if (frame.phase === 'streaming') {
        if (activeStreamRef.current) {
          activeStreamRef.current.content = frame.content;
          flushTimeReverseStreamSnapshot(activeStreamRef.current, 'checkpoint');
        }
        setStreamingContent(frame.content);
        setAiStatus('正在生成逆推分析…');
        return;
      }
      activeStreamRef.current = null;
      if (frame.phase === 'failed') {
        setStreamingContent('');
        if (followup && messages.length > 0 && messages.at(-1)?.role === 'user') {
          setFollowupDraft(messages.at(-1)!.content);
          setConversation(messages.slice(0, -1));
        }
        setAiStatus(resolveTimeReverseTerminalStatus('failed', false, undefined, frame.error));
        return;
      }
      const hasText = Boolean(frame.content.trim());
      if (frame.content || frame.phase !== 'stopped') {
        const nextConversation: AiMessage[] = [...messages, { role: 'assistant', content: frame.content }];
        setConversation(nextConversation);
        setStreamingContent('');
        if (promptKey && hasText) {
          const savedStatus = frame.phase === 'completed' ? undefined : frame.phase;
          void saveChartReadingMemory(promptKey, { context: '', turns: toTimeReverseReadingTurns(nextConversation, savedStatus) });
        }
      }
      if (followup && frame.phase !== 'stopped') setFollowupDraft('');
      setAiStatus(resolveTimeReverseTerminalStatus(frame.phase, hasText, 'finishReason' in frame ? frame.finishReason : undefined));
    });
  };

  const generate = async (analyze: boolean, reusePrompt = false) => {
    const request = generation.current;
    try {
      const prompt = reusePrompt && !isDirtySinceGenerate && generatedPrompt
        ? generatedPrompt
        : await runGenerate(analyze);
      if (!prompt || request !== generation.current || !analyze) return;
      setConversation([]);
      await startAiStream([{ role: 'user', content: prompt, submittedAt: new Date().toISOString() }], false);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      const message = error instanceof Error ? error.message : '逆推候选计算失败，请稍后重试。';
      setAiStatus(message);
      toast.error(message);
    }
  };

  const handleSendFollowup = async () => {
    const text = followupDraft.trim();
    if (!text || isStreaming || !conversation.length) return;
    const nextHistory: AiMessage[] = [
      ...conversation,
      { role: 'user', content: text, submittedAt: new Date().toISOString() },
    ];
    setConversation(nextHistory);
    setFollowupDraft('');
    await startAiStream(nextHistory, true);
  };

  const result = {
    outputSectionRef, generatedPrompt, webAiEnabled, aiConfigured,
    aiModelName: formatWebAiModelLabel(aiConfig, builtinModel), isStreaming, isComputing, aiStatus,
    visibleMessages: conversation.slice(1), streamingContent,
    followupDraft, onChangeFollowupDraft: setFollowupDraft, onStopStreaming: reading.stop,
    onStartAiFromPrompt: () => void generate(true, true), onSendFollowup: () => void handleSendFollowup(),
    candidatesResult: candidates?.result ?? null, draftKnown: draft.known, candidatesKnown: candidates?.known ?? null,
    candidatesStale: candidates !== null && candidates.revision !== draftRevision, onApplyShichen,
  };

  return <div className="workspace-ui-screen workspace-focused-page is-narrow time-reverse-page mx-auto grid w-full min-w-0 max-w-190 grid-cols-1 gap-3 max-[679px]:gap-1.5">
    <PageHeader title="时辰逆推" badgeText={role === 'partner' ? '命主二' : '生时校正'} rightSlot={
      <Button variant="secondary" size="sm" className="ws-desktop-only-action hidden min-[680px]:inline-flex" onClick={onBackToChartInput}>
        <ArrowLeft className="size-3.5" aria-hidden="true" /><span>返回排盘</span>
      </Button>
    } />
    <Card className="flex flex-wrap items-center justify-between gap-2 bg-muted px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-content-secondary">
        <Sparkles className="size-4 shrink-0 text-primary-strong" aria-hidden="true" />
        <span className="whitespace-nowrap">已填 <strong className="text-foreground">{filledCount}</strong> 项线索</span>
        {hasDate && <span className="whitespace-nowrap rounded-full bg-accent px-2 py-0.5 text-[11.5px] font-bold text-accent-foreground">
          已附十二时辰对照
        </span>}
      </div>
      {filledCount > 0 && <Button variant="ghost" size="xs" onClick={handleReset}><RotateCcw className="size-3.5" aria-hidden="true" /><span>清空</span></Button>}
    </Card>
    <TimeReverseClues {...{ updateKnown, draft, handleOpenPlaceModal, updateMilestones, handleAddCustomMilestone,
      handleUpdateCustomMilestone, handleRemoveCustomMilestone }} updateProfile={(patch) => updateDraft('profile', patch)} />
    <Card className="grid gap-3.5 p-4 sm:p-5">
      <label className="grid gap-1.5 text-xs font-bold text-foreground">
        <span>四、补充说明</span>
        <Textarea rows={3} value={draft.extraNote} onChange={(event) => {
          setDraft((previous) => ({ ...previous, extraNote: event.target.value }));
          invalidatePrompt();
        }} placeholder="例如：长辈一直争执我是早上七点多还是九点多生的；或者想顺便看看定完时辰后今年运势重点…"
          className="workspace-ui-control min-h-[80px] w-full rounded-xl border border-border bg-card p-3 text-[13.5px] font-normal text-card-foreground" />
      </label>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="primary" size="lg" disabled={isComputing || (aiConfigured && isStreaming)}
          onClick={() => void generate(aiConfigured)} className="flex-1 sm:flex-none">
          {aiConfigured ? <Bot className="size-4" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
          {aiConfigured ? (isComputing ? '推演中…' : 'AI 逆推时辰') : (isComputing ? '生成中…' : '生成提示词')}
        </Button>
      </div>
    </Card>
    {generatedPrompt && <TimeReverseResultPanel {...result} />}
  </div>;
}
