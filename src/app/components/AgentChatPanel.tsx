import { WorkspaceSkeleton } from './WorkspaceSkeleton';
import { toast } from '../../components/ui/toast';
import * as React from 'react';
import { Bot, Sparkles } from 'lucide-react';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { BUILTIN_AI_BASE_URL } from '../../lib/ai-config';
import type { AgentChatSession, AgentToolTrace } from '../../web/web-agent';
import {
  isChatAgentConfigured,
  readWebAiConfig,
  subscribeWebAiConfig,
} from '../../web/web-ai-core';
import type { AiConfigProfile } from '../../web/web-ai-profiles';
import { cn } from '../../lib/utils';
import { useAgentChatViewport } from '../hooks/useAgentChatViewport';
import { useCopyFeedback } from '../hooks/useCopyFeedback';
import { AgentChatComposer } from '../views/AgentChatComposer';
import { resolveLocalAgentSubmission, type LocalAgentApplyPayload } from '../views/agent-chat-local-router';

export type { LocalAgentApplyPayload };

const AgentChatMessages = React.lazy(() => import('../views/AgentChatMessages')
  .then(({ AgentChatMessages }) => ({ default: AgentChatMessages })));
const Select = React.lazy(() => import('../../components/ui/select')
  .then(({ Select }) => ({ default: Select })));

export interface AgentChatPanelProps {
  variant: 'home-hero' | 'full-page';
  session: AgentChatSession;
  cases: readonly PersonalCase[];
  isRunning: boolean;
  statusText: string;
  brandSeal?: React.ReactNode;
  onSendMessage: (text: string) => void;
  onStop: () => void;
  onNewChat: () => void;
  onSelectAttachedCase: (caseId: string | null) => void;
  onOpenConnect: () => void;
  onOpenFullChat?: () => void;
  onOpenVisualResult: (trace: AgentToolTrace) => void;
  onOpenMobileTools?: () => void;
  onApplyLocalAgentRecommendation?: (payload: LocalAgentApplyPayload) => void | Promise<void>;
  focusKey?: number;
}

export function AgentChatPanel({
  variant,
  session,
  cases,
  isRunning,
  statusText,
  brandSeal,
  onSendMessage,
  onStop,
  onNewChat: _onNewChat,
  onSelectAttachedCase,
  onOpenConnect,
  onOpenVisualResult,
  onOpenMobileTools,
  onApplyLocalAgentRecommendation,
  focusKey = 0,
}: AgentChatPanelProps) {
  const [draft, setDraft] = React.useState('');
  const [isLocalRouting, setIsLocalRouting] = React.useState(false);
  const [localRoutingNotice, setLocalRoutingNotice] = React.useState('');
  const { copiedId: copiedMsgId, copy: handleCopy } = useCopyFeedback();
  const isHomeHero = variant === 'home-hero';
  const [profiles, setProfiles] = React.useState<AiConfigProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = React.useState<string | null>(null);
  const profilesApiRef = React.useRef<typeof import('../../web/web-ai-profiles') | null>(null);
  const [aiConfig, setAiConfig] = React.useState(() => readWebAiConfig());
  const [composerFocused, setComposerFocused] = React.useState(false);
  const mountedRef = React.useRef(true);

  React.useEffect(() => () => {
    mountedRef.current = false;
  }, []);

  React.useEffect(() => {
    if (isHomeHero) return;
    let active = true;
    const syncProfiles = (api: typeof import('../../web/web-ai-profiles')) => {
      if (!active) return;
      setProfiles(api.loadWebAiProfiles());
      setActiveProfileId(api.getActiveWebAiProfileId());
    };
    const loaded = profilesApiRef.current;
    if (loaded) {
      syncProfiles(loaded);
      return;
    }
    void import('../../web/web-ai-profiles').then((mod) => {
      profilesApiRef.current = mod;
      syncProfiles(mod);
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, [isHomeHero]);

  React.useEffect(() => {
    const sync = () => {
      setAiConfig(readWebAiConfig());
      const api = profilesApiRef.current;
      if (!isHomeHero && api) {
        setProfiles(api.loadWebAiProfiles());
        setActiveProfileId(api.getActiveWebAiProfileId());
      }
    };
    return subscribeWebAiConfig(sync);
  }, [isHomeHero]);

  React.useEffect(() => {
    setDraft('');
    setLocalRoutingNotice('');
  }, [session.id]);

  const isBuiltinMode = aiConfig.baseUrl.trim() === BUILTIN_AI_BASE_URL;
  const configured = isChatAgentConfigured(aiConfig);
  const useLocalRouter = isHomeHero && Boolean(onApplyLocalAgentRecommendation);
  const hasMessages = !isHomeHero && session.messages.length > 0;
  const canInteract = useLocalRouter || configured;

  const { scrollRef, nearBottomRef, composerRef, isMobileViewport, visualBottomY, keyboardOpen } =
    useAgentChatViewport({
      sessionId: session.id,
      messages: session.messages,
      statusText,
      isHomeHero,
      hasMessages,
      canInteract,
      isRunning,
      isLocalRouting,
      focusKey,
      composerFocused,
    });

  const handleSubmit = async (textOverride?: string) => {
    const content = (textOverride ?? draft).trim();
    if (!content) return;
    if (useLocalRouter) {
      if (isLocalRouting || !onApplyLocalAgentRecommendation) return;
      setIsLocalRouting(true);
      setLocalRoutingNotice('');
      try {
        const result = await resolveLocalAgentSubmission(content, session.attachedCaseId, aiConfig);
        if (!mountedRef.current) return;
        if (!result.ok) {
          setLocalRoutingNotice(result.notice);
          return;
        }
        if (!textOverride) {
          setDraft('');
          if (composerRef.current) composerRef.current.style.height = '';
        }
        await onApplyLocalAgentRecommendation(result.payload);
      } catch {
        if (mountedRef.current) {
          setLocalRoutingNotice('本地智能分流暂不可用，请检查网络或直接从顶部菜单选择术数起盘。');
        }
      } finally {
        if (mountedRef.current) setIsLocalRouting(false);
      }
      return;
    }

    if (isRunning || !configured) return;
    if (!textOverride) {
      setDraft('');
      if (composerRef.current) composerRef.current.style.height = '';
    }
    onSendMessage(content);
  };

  const hasHero = isHomeHero && !hasMessages;
  const HeroIcon = useLocalRouter ? Sparkles : Bot;
  const fullHeight = 'min-[680px]:h-full min-[680px]:min-h-0 min-[680px]:flex-1';
  const composer = {
    isHomeHero, isMobileViewport, keyboardOpen, visualBottomY, composerRef, draft, useLocalRouter,
    isLocalRouting, configured, isBuiltinMode, setComposerFocused, setDraft, handleSubmit, hasMessages,
    cases, session, onSelectAttachedCase, onOpenMobileTools, onOpenConnect, localRoutingNotice, isRunning, statusText, onStop,
  };

  return <section aria-label={isHomeHero ? '智能路由' : '对话详情'} className={cn(
    'mx-auto flex w-full min-w-0 flex-col',
    isHomeHero ? 'max-w-[1040px]' : 'max-w-195',
    hasHero ? 'pt-1 pb-0 min-[680px]:gap-2.5'
      : isHomeHero ? `gap-3 py-1 ${fullHeight}` : 'h-full min-h-0 flex-1 gap-2',
  )}>
    {hasHero ? <div className="flex flex-col items-center gap-2.5 text-center min-[680px]:gap-3">
      {brandSeal ?? <span className="grid size-10 place-items-center rounded-[12px] bg-primary-strong text-primary-foreground shadow-[0_4px_14px_var(--accent-soft-strong)]">
        <HeroIcon className="size-5" aria-hidden="true" />
      </span>}
      <h1 className="m-0 pl-[0.42em] font-sans text-[20px] font-semibold leading-[1.25] tracking-[-0.02em] text-foreground min-[680px]:text-[22px]">今天想问什么？</h1>
    </div> : hasMessages && <div className="flex flex-wrap items-center justify-between gap-2 px-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="grid size-6.5 shrink-0 place-items-center rounded-lg bg-primary-strong text-primary-foreground">
          <Bot className="size-3.5" aria-hidden="true" />
        </span>
        <strong className="truncate text-sm font-extrabold text-foreground">{session.title || '新对话'}</strong>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {profiles.length >= 2 && <React.Suspense fallback={null}>
          <Select aria-label="切换模型配置" size="sm" value={activeProfileId ?? ''} disabled={isRunning}
            className="w-auto max-w-37 font-semibold" onValueChange={(id) => {
              const api = profilesApiRef.current;
              if (!api) return;
              try {
                const profile = api.activateWebAiProfile(id);
                if (profile) setActiveProfileId(profile.id);
              } catch (error) {
                toast.error(error instanceof Error ? error.message : '切换模型配置失败，请检查浏览器存储。');
              }
            }}>
            {profiles.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </React.Suspense>}
      </div>
    </div>}
    {!hasHero && <React.Suspense fallback={<WorkspaceSkeleton variant="chat" />}>
      <AgentChatMessages {...{ scrollRef, nearBottomRef, isHomeHero, hasMessages, brandSeal, session,
        onOpenVisualResult, statusText, handleCopy }} copiedMsgId={copiedMsgId}
        onRetryMessage={canInteract && !isRunning && !isLocalRouting ? (msgId) => {
          const idx = session.messages.findIndex((m) => m.id === msgId);
          for (let i = idx - 1; i >= 0; i--) {
            const candidate = session.messages[i];
            if (candidate?.role === 'user' && candidate.content.trim()) {
              void handleSubmit(candidate.content);
              return;
            }
          }
        } : undefined} />
    </React.Suspense>}
    <AgentChatComposer {...composer} />
  </section>;
}
