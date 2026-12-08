import * as React from 'react';
import { ArrowLeft, Bot, RotateCcw, Sparkles } from 'lucide-react';
import { createClientId } from '../../lib/client-id';
import { BUILTIN_AI_BASE_URL, type AiMessage } from '../../ai';
import { useStreamingChartReading } from './shared/useStreamingChartReading';
import {
  buildTimeReverseReadingKey,
  readChartReadingMemory,
  saveChartReadingMemory,
} from './shared/chart-reading-persistence';
import type { AiChatMessage } from './shared/AiReadingBlocks';
import type { BirthPlaceModalController } from '../contexts/WorkspaceModalContext';
import { type PersonalCase } from '../../web/workspace/cases-store';
import type { PersonRole } from './person/person-form-helpers';
import { buildTimeReversePrompt, computeTimeReverseCandidates, timeReversePlacePatch, countFilledTimeReverseClues, createEmptyTimeReverseDraft, hasValidBirthDateForCandidates, type TimeReverseCandidatesResult, type TimeReverseDraft, type TimeReverseKnownInfo, type TimeReverseMilestones } from '../../web/workspace/time-reverse';
import { isWebAiEnabled, readWebAiConfig, fetchBuiltinAiStatus, formatWebAiModelLabel, getCachedBuiltinAiModel } from '../../web/web-ai';
import { Button, Card, PageHeader, Textarea } from '../../components/ui/index';
import { toast } from '../../components/ui/toast';
import { TimeReverseResultPanel } from './time-reverse/TimeReverseResultPanel';
import { TimeReverseClues } from '../views/TimeReverseClues';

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
  const [draft, setDraft] = React.useState<TimeReverseDraft>(() =>
    createEmptyTimeReverseDraft(initialPerson),
  );
  const [candidates, setCandidates] = React.useState<{
    result: TimeReverseCandidatesResult;
    revision: number;
    known: TimeReverseKnownInfo;
  } | null>(null);
  const [isComputing, setIsComputing] = React.useState(false);

  const [generatedPrompt, setGeneratedPrompt] = React.useState('');
  const [isDirtySinceGenerate, setIsDirtySinceGenerate] = React.useState(false);

  // AI 解读状态
  const [webAiEnabled, setWebAiEnabledState] = React.useState(() => isWebAiEnabled());
  const [aiConfig, setAiConfig] = React.useState(() => readWebAiConfig());
  const isBuiltinConfig = aiConfig.baseUrl.trim() === BUILTIN_AI_BASE_URL || aiConfig.model.trim() === 'builtin';
  const [builtinModel, setBuiltinModel] = React.useState<string | undefined>(() => getCachedBuiltinAiModel());

  React.useEffect(() => {
    if (!isBuiltinConfig) {
      setBuiltinModel(undefined);
      return;
    }
    const controller = new AbortController();
    void fetchBuiltinAiStatus(fetch, aiConfig.builtinToken ?? '', controller.signal).then((next) => {
      if (!controller.signal.aborted) setBuiltinModel(next.model);
    });
    return () => controller.abort();
  }, [isBuiltinConfig, aiConfig.builtinToken]);
  const [outputTab, setOutputTab] = React.useState<'ai' | 'prompt'>(() =>
    isWebAiEnabled() ? 'ai' : 'prompt',
  );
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
  const activeStreamRef = React.useRef<{
    readingKey: string;
    messages: AiMessage[];
    content: string;
    lastSavedFingerprint: string;
    lastSavedAt: number;
  } | null>(null);

  const reading = useStreamingChartReading(() => {
    const enabled = isWebAiEnabled();
    setWebAiEnabledState(enabled);
    setAiConfig(readWebAiConfig());
    if (!enabled) setOutputTab('prompt');
  });
  const { isStreaming } = reading;
  const toReadingTurns = React.useCallback(
    (messages: readonly AiMessage[], lastStatus?: 'stopped' | 'incomplete' | 'failed'): AiChatMessage[] =>
      messages.slice(1).map((msg, idx, arr) => ({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: msg.content,
        ...(idx === arr.length - 1 && msg.role === 'assistant' && lastStatus ? { status: lastStatus } : {}),
      })),
    [],
  );

  const flushTimeReverseStream = React.useCallback((reason: 'checkpoint' | 'rescue') => {
    const snap = activeStreamRef.current;
    if (!snap || !snap.readingKey || !snap.content.trim()) return;
    const fingerprint = String(snap.content.length);
    if (fingerprint === snap.lastSavedFingerprint) return;
    const now = Date.now();
    if (reason === 'checkpoint' && now - snap.lastSavedAt < 1500) return;
    snap.lastSavedFingerprint = fingerprint;
    snap.lastSavedAt = now;
    const merged: AiMessage[] = [...snap.messages, { role: 'assistant', content: snap.content }];
    void saveChartReadingMemory(snap.readingKey, { context: '', turns: toReadingTurns(merged, 'stopped') });
  }, [toReadingTurns]);

  React.useLayoutEffect(() => {
    const handleHide = () => flushTimeReverseStream('rescue');
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        flushTimeReverseStream('rescue');
      }
    };
    const canListenWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    const canListenDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
    if (canListenWindow) window.addEventListener('pagehide', handleHide);
    if (canListenDocument) document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      generation.current++;
      computationRef.current?.abort();
      if (canListenWindow && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pagehide', handleHide);
      }
      if (canListenDocument && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      flushTimeReverseStream('rescue');
    };
  }, [flushTimeReverseStream]);

  const invalidatePrompt = () => {
    promptRevision.current++;
    setIsDirtySinceGenerate(true);
  };
  const updateDraft = <Section extends 'known' | 'profile' | 'milestones',>(
    section: Section, patch: Partial<TimeReverseDraft[Section]>,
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
  const aiConfigured = Boolean(
    webAiEnabled && aiConfig.baseUrl.trim() && aiConfig.model.trim(),
  );

  const handleOpenPlaceModal = () => {
    birthPlaceModal.open({
      purpose: 'birth',
      initialPlace: draft.known.birthPlace,
      onConfirm: (sel) => {
        updateKnown(timeReversePlacePatch(sel.displayName, sel));
      },
    });
  };

  const handleAddCustomMilestone = () => {
    const id = createClientId('m');
    updateMilestones({
      customMilestones: [
        ...draft.milestones.customMilestones,
        { id, when: '', event: '', impact: '' },
      ],
    });
  };

  const handleUpdateCustomMilestone = (
    id: string,
    patch: Partial<{ when: string; event: string; impact: string }>,
  ) => {
    updateMilestones({
      customMilestones: draft.milestones.customMilestones.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    });
  };

  const handleRemoveCustomMilestone = (id: string) => {
    updateMilestones({
      customMilestones: draft.milestones.customMilestones.filter((item) => item.id !== id),
    });
  };

  const handleReset = () => {
    generation.current++;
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
        const saved = readChartReadingMemory(buildTimeReverseReadingKey(nextPrompt));
        if (saved?.turns.length) {
          setConversation([
            { role: 'user', content: nextPrompt },
            ...saved.turns.map(({ role, content }) => ({ role, content })),
          ]);
        }
      }
      if (autoStartAi && aiConfigured) {
        setOutputTab('ai');
      }
      window.setTimeout(() => {
        if (requestId !== generation.current) return;
        outputSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
    await reading.run(aiConfig, messages, frame => {
      switch (frame.phase) {
        case 'started':
          activeStreamRef.current = {
            readingKey: promptKey,
            messages,
            content: '',
            lastSavedFingerprint: '',
            lastSavedAt: 0,
          };
          setStreamingContent('');
          setAiStatus('正在连接模型推演最可能的出生时辰…');
          break;
        case 'streaming':
          if (activeStreamRef.current) {
            activeStreamRef.current.content = frame.content;
            flushTimeReverseStream('checkpoint');
          }
          setStreamingContent(frame.content);
          setAiStatus('正在生成逆推分析…');
          break;
        case 'completed':
        case 'incomplete':
        case 'stopped': {
          activeStreamRef.current = null;
          const hasText = Boolean(frame.content.trim());
          if (frame.content || frame.phase !== 'stopped') {
            const nextConversation: AiMessage[] = [...messages, { role: 'assistant', content: frame.content }];
            setConversation(nextConversation);
            setStreamingContent('');
            if (promptKey && hasText) {
              const savedStatus = frame.phase === 'completed' ? undefined : frame.phase;
              void saveChartReadingMemory(promptKey, {
                context: '',
                turns: toReadingTurns(nextConversation, savedStatus),
              });
            }
          }
          if (followup && frame.phase !== 'stopped') setFollowupDraft('');
          setAiStatus(frame.phase === 'completed' ? '逆推分析完成，可继续在下方补充细节或回答校验问题。'
            : frame.phase === 'stopped' ? (hasText ? '已停止生成，已收到的内容已保存。' : '已停止生成。')
              : `回答未完整结束（${frame.finishReason}），已保留并保存本次内容，可重试或继续追问。`);
          break;
        }
        case 'failed':
          activeStreamRef.current = null;
          setAiStatus(frame.error instanceof TypeError
            ? '无法连接模型服务，请检查接口地址、网络及跨域设置。'
            : frame.error instanceof Error ? frame.error.message : '模型请求失败。');
      }
    });
  };

  const generate = async (analyze: boolean, reusePrompt = false) => {
    const request = generation.current;
    try {
      const prompt = reusePrompt && !isDirtySinceGenerate && generatedPrompt
        ? generatedPrompt : await runGenerate(analyze);
      if (!prompt || request !== generation.current) return;
      if (!analyze) {
        if (!aiConfigured) setOutputTab('prompt');
        return;
      }
      setOutputTab('ai');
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
    if (!text || isStreaming) return;
    if (!conversation.length) return;
    const nextHistory: AiMessage[] = [
      ...conversation,
      { role: 'user', content: text, submittedAt: new Date().toISOString() },
    ];
    setConversation(nextHistory);
    setFollowupDraft('');
    await startAiStream(nextHistory, true);
  };

  const visibleMessages = conversation.slice(1);

  const actions = [
    { analyze: true, visible: aiConfigured, Icon: Bot, label: isComputing ? '推演中…' : 'AI 逆推时辰' },
    { analyze: false, visible: true, Icon: Sparkles, label: !aiConfigured && isComputing ? '生成中…' : '生成提示词' },
  ];
  const result = {
    outputSectionRef, generatedPrompt, webAiEnabled, outputTab, onChangeOutputTab: setOutputTab, aiConfigured,
    aiModelName: formatWebAiModelLabel(aiConfig, builtinModel), isStreaming, isComputing, aiStatus, visibleMessages, streamingContent,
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
        <Textarea rows={2} value={draft.extraNote} onChange={(event) => {
          setDraft((previous) => ({ ...previous, extraNote: event.target.value }));
          invalidatePrompt();
        }} placeholder="例如：长辈一直争执我是早上七点多还是九点多生的；或者想顺便看看定完时辰后今年运势重点…"
          className="workspace-ui-control w-full rounded-xl border border-border bg-card p-3 text-[13.5px] font-normal text-card-foreground" />
      </label>
      <div className="flex flex-wrap items-center gap-2.5">
        {actions.filter(({ visible }) => visible).map(({ analyze, Icon, label }) => {
          const primary = analyze || !aiConfigured;
          return <Button key={String(analyze)} variant={primary ? 'primary' : 'secondary'} size="lg"
            disabled={isComputing || (analyze && isStreaming)} onClick={() => void generate(analyze)}
            className={primary ? 'flex-1 sm:flex-none' : undefined}><Icon className="size-4" aria-hidden="true" />{label}</Button>;
        })}
      </div>
    </Card>
    {generatedPrompt && <TimeReverseResultPanel {...result} />}
  </div>;
}
