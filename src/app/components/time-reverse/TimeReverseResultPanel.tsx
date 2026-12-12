import * as React from 'react';
import { Bot, ChevronDown, ChevronUp, Square } from 'lucide-react';
import type { AiMessage } from '../../../ai';
import { NAVIGATE_CONNECT_EVENT } from '../../workspace-events';
import { Button, Card, CopyButton } from '../../../components/ui/index';
import { BIRTH_TIME_OPTIONS } from '../../../web/workspace/cases-store';
import type {
  TimeReverseCandidatesResult,
  TimeReverseKnownInfo,
} from '../../../web/workspace/time-reverse';
import { ExternalAiShareButtons } from '../shared/ExternalAiShareButtons';
import { AiFollowupComposer, AiMessageList, type AiChatMessage } from '../shared/AiReadingBlocks';

export interface TimeReverseResultPanelProps {
  outputSectionRef: React.RefObject<HTMLDivElement | null>;
  generatedPrompt: string;
  webAiEnabled: boolean;
  aiConfigured: boolean;
  aiModelName: string;
  isStreaming: boolean;
  isComputing: boolean;
  aiStatus: string;
  visibleMessages: AiMessage[];
  streamingContent: string;
  followupDraft: string;
  onChangeFollowupDraft: (next: string) => void;
  onStopStreaming: () => void;
  onStartAiFromPrompt: () => void;
  onSendFollowup: () => void;
  candidatesResult: TimeReverseCandidatesResult | null;
  draftKnown: TimeReverseKnownInfo;
  candidatesKnown?: TimeReverseKnownInfo | null;
  candidatesStale?: boolean;
  onApplyShichen: (
    shichenIndex: number,
    known: TimeReverseKnownInfo,
    openResultDirectly: boolean,
  ) => void;
}

const candidateActions = [
  { direct: false, variant: 'secondary', label: '回填时辰' },
  { direct: true, variant: 'outline', label: '直接排盘 →' },
] as const;

export function TimeReverseResultPanel({
  outputSectionRef, generatedPrompt, webAiEnabled, aiConfigured, aiModelName, isStreaming, isComputing, aiStatus,
  visibleMessages, streamingContent, followupDraft, onChangeFollowupDraft, onStopStreaming, onStartAiFromPrompt,
  onSendFollowup, candidatesResult, draftKnown, candidatesKnown, candidatesStale = false, onApplyShichen,
}: TimeReverseResultPanelProps) {
  const [promptOpen, setPromptOpen] = React.useState(false);
  const applyKnown = candidatesKnown ?? draftKnown;
  const aiReady = webAiEnabled && aiConfigured;
  const candidates = candidatesResult?.candidates ?? [];
  const ActionIcon = isStreaming ? Square : Bot;
  const chatMessages: AiChatMessage[] = React.useMemo(() => {
    const base: AiChatMessage[] = visibleMessages.map((msg) => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    }));
    if (isStreaming || streamingContent) {
      base.push({
        role: 'assistant',
        content: streamingContent,
        status: isStreaming ? 'streaming' : undefined,
      });
    }
    return base;
  }, [isStreaming, streamingContent, visibleMessages]);
  return <div ref={outputSectionRef} className="grid gap-3">
    <Card className="grid gap-3.5 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border pb-3">
        <strong className="text-sm text-foreground">{aiReady ? 'AI 逆推解读' : '时辰逆推提示词'}</strong>
        {aiReady ? (
          <div className="flex flex-wrap items-center gap-1">
            <CopyButton variant="ghost" size="xs" text={generatedPrompt} label="复制提示词" copiedLabel="已复制"
              disabled={!generatedPrompt} />
            <Button variant="ghost" size="xs" disabled={!generatedPrompt} aria-expanded={promptOpen}
              onClick={() => setPromptOpen((open) => !open)}>
              {promptOpen ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
              <span>{promptOpen ? '收起提示词' : '查看提示词'}</span>
            </Button>
          </div>
        ) : <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">约 {generatedPrompt.length} 字</span>
          <CopyButton variant="secondary" size="sm" text={generatedPrompt} label="复制提示词" copiedLabel="已复制" />
          <ExternalAiShareButtons promptText={generatedPrompt} size="sm" />
        </div>}
      </div>
      {aiReady ? <div className="grid gap-3">
        {promptOpen && generatedPrompt ? (
          <div className="grid gap-2 rounded-xl border border-border bg-muted/45 p-3">
            <pre className="m-0 max-h-72 overflow-auto font-sans text-xs leading-relaxed whitespace-pre-wrap break-words text-card-foreground">
              {generatedPrompt}
            </pre>
            <ExternalAiShareButtons promptText={generatedPrompt} size="xs" />
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="size-2 shrink-0 rounded-full bg-(--success-text)" aria-hidden="true" />
            <span className="truncate text-xs font-bold text-foreground">当前模型：{aiModelName}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="xs" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE_CONNECT_EVENT))}>配置 AI</Button>
            <Button variant={isStreaming ? 'destructive' : 'primary'} size="xs"
              disabled={!isStreaming && isComputing} onClick={isStreaming ? onStopStreaming : onStartAiFromPrompt}>
              <ActionIcon className={isStreaming ? 'size-3' : 'size-3.5'} aria-hidden="true" />
              <span>{isStreaming ? '停止' : visibleMessages.length ? '重新逆推' : 'AI 逆推'}</span>
            </Button>
          </div>
        </div>
        {aiStatus && <p role="status" className="m-0 text-xs text-muted-foreground">{aiStatus}</p>}
        {chatMessages.length > 0 && (
          <AiMessageList
            messages={chatMessages}
            variant="card"
            assistantLabel="AI 时辰逆推"
            thinkingText="正在推演最可能的出生时辰…"
          />
        )}
        {(visibleMessages.length > 0 || isStreaming) && <AiFollowupComposer value={followupDraft} onChange={onChangeFollowupDraft}
          onSend={onSendFollowup} onStop={onStopStreaming} streaming={isStreaming} sendDisabled={!followupDraft.trim()}
          sendLabel="继续核对" placeholder="回答 AI 的验证问题，或继续补充某个年份发生的事（Enter 发送，Shift+Enter 换行）…" />}
      </div> : <div className="grid gap-2">
        <pre className="m-0 max-h-105 overflow-auto rounded-xl border border-border bg-popover p-3.5 font-sans text-[13px] leading-relaxed whitespace-pre-wrap wrap-break-word text-card-foreground">
          {generatedPrompt}
        </pre>
      </div>}
    </Card>

    <Card className="grid gap-3 p-4 sm:p-5">
      <h3 className="m-0 text-[14.5px] font-bold text-foreground">选择候选时辰回填排盘</h3>
      {candidates.length ? <div className="grid gap-2 sm:grid-cols-2">
        {candidates.map((candidate, index) => <div key={`${candidate.shichenIndex}_${index}`}
          className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-popover p-3">
          <div className="grid gap-1">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-[13.5px] text-foreground">{candidate.shichenLabel}（{candidate.timeWindow}）</strong>
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11.5px] font-bold text-primary-strong">{candidate.hourPillar}时</span>
            </div>
            <div className="text-xs text-content-secondary">{candidate.baziNote}</div>
            {candidate.ziweiNote && <div className="text-xs text-muted-foreground">紫微：{candidate.ziweiNote}</div>}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {candidateActions.map(({ direct, variant, label }) => <Button key={label} variant={variant} size="xs" disabled={candidatesStale}
              onClick={() => onApplyShichen(candidate.shichenIndex, { ...applyKnown, selectedCandidate: candidate }, direct)}>{label}</Button>)}
          </div>
        </div>)}
      </div> : <div className="flex flex-wrap gap-1.5">
        {BIRTH_TIME_OPTIONS.map((option) => <button key={option.index} type="button"
          onClick={() => onApplyShichen(option.index, draftKnown, false)}
          className="cursor-pointer rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs font-semibold text-card-foreground transition-colors hover:border-primary-strong hover:text-primary-strong">
          {option.label}（{option.range}）
        </button>)}
      </div>}
    </Card>
  </div>;
}
