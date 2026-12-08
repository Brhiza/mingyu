import { WorkspaceSkeleton } from './WorkspaceSkeleton';
import { toast } from '../../components/ui/toast';
import * as React from 'react';
import { Bot, Sparkles } from 'lucide-react';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { BUILTIN_AI_BASE_URL } from '../../ai';
import type { AgentChatSession, AgentToolTrace } from '../../web/web-agent';
import { activateWebAiProfile, getActiveWebAiProfileId, isChatAgentConfigured, isWebAiConfigured, isWebAiEnabled, loadWebAiProfiles, readWebAiConfig, subscribeWebAiConfig, type AiConfigProfile } from '../../web/web-ai';
import type { ExtractedBirthProfile, ExtractedStructuredInputs, PartnerBirthHint } from '../../router-model/birth-extractor';
import type { MethodId } from '../../router-model/index';
import type { SynastryRelationship } from '../../systems/focus-presets';
import { cn } from '../../lib/utils';
import { useMobileViewportKeyboard } from '../hooks/useMobileViewportKeyboard';
import { AgentChatComposer } from '../views/AgentChatComposer';

const AgentChatMessages = React.lazy(() => import('../views/AgentChatMessages')
  .then(({ AgentChatMessages }) => ({ default: AgentChatMessages })));
const Select = React.lazy(() => import('../../components/ui/select')
  .then(({ Select }) => ({ default: Select })));

export interface LocalAgentApplyPayload {
  method: MethodId;
  query: string;
  rawQuery?: string;
  profiles: ExtractedBirthProfile[];
  isTwoPerson: boolean;
  relationship?: SynastryRelationship;
  partnerHint?: PartnerBirthHint;
  structured: ExtractedStructuredInputs;
  attachedCaseId?: string | null;
  explicitYear?: number;
  fortuneScope?: 'daily' | 'monthly' | 'yearly';
  autoStartAi?: boolean;
}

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
  const [copiedMsgId, setCopiedMsgId] = React.useState<string | null>(null);
  const [profiles, setProfiles] = React.useState<AiConfigProfile[]>(() => loadWebAiProfiles());
  const [activeProfileId, setActiveProfileId] = React.useState<string | null>(() => getActiveWebAiProfileId());
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const nearBottomRef = React.useRef(true);
  const mountedRef = React.useRef(true);
  React.useEffect(() => () => {
    mountedRef.current = false;
  }, []);
  const [composerFocused, setComposerFocused] = React.useState(false);
  const { isMobileViewport, visualBottomY, keyboardOpen } =
    useMobileViewportKeyboard(composerFocused);

  React.useEffect(() => {
    const sync = () => {
      setProfiles(loadWebAiProfiles());
      setActiveProfileId(getActiveWebAiProfileId());
    };
    return subscribeWebAiConfig(sync);
  }, []);

  const aiConfig = readWebAiConfig();
  const isBuiltinMode = aiConfig.baseUrl.trim() === BUILTIN_AI_BASE_URL;
  const configured = isChatAgentConfigured(aiConfig);
  const isHomeHero = variant === 'home-hero';
  const useLocalRouter =
    isHomeHero && Boolean(onApplyLocalAgentRecommendation);
  const hasMessages = !isHomeHero && session.messages.length > 0;
  const canInteract = useLocalRouter || configured;

  React.useEffect(() => {
    setDraft('');
    setLocalRoutingNotice('');
  }, [session.id]);

  React.useLayoutEffect(() => {
    nearBottomRef.current = true;
  }, [session.id]);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [session.id, session.messages, statusText]);

  const handleSubmit = async (textOverride?: string) => {
    const content = (textOverride ?? draft).trim();
    if (!content) return;
    if (useLocalRouter) {
      if (isLocalRouting || !onApplyLocalAgentRecommendation) return;
      setIsLocalRouting(true);
      setLocalRoutingNotice('');
      try {
        const [{ runLocalAgentPlan }, { extractSubstantiveQuestion }] = await Promise.all([
          import('../../router-model/local-agent'),
          import('../../router-model/features'),
        ]);
        const plan = await runLocalAgentPlan(content);
        if (!mountedRef.current) return;
        const extracted = plan.analysis.extractedBirth;
        const method = plan.routing.recommendations[0]?.method;
        if (!method) {
          setLocalRoutingNotice(plan.routing.noRecommendationReason ?? '未匹配到可用术数。');
          return;
        }

        if (!textOverride) setDraft('');
        if (composerRef.current) {
          composerRef.current.style.height = '';
        }
        const aiReady = isWebAiEnabled() && isWebAiConfigured(aiConfig);
        const explicitYear = plan.analysis.fortuneScope.explicitYears[0];
        const fortuneScope = /本月|这个月|月运|流月/.test(content)
          ? 'monthly'
          : (/今年|明年|年运|流年/.test(content) || explicitYear !== undefined ? 'yearly' : 'daily');
        await onApplyLocalAgentRecommendation({
          method,
          query: extractSubstantiveQuestion(plan.query),
          rawQuery: content,
          profiles: extracted.profiles,
          isTwoPerson: extracted.isTwoPerson,
          relationship: extracted.relationship,
          ...(extracted.partnerHint && { partnerHint: extracted.partnerHint }),
          structured: extracted.structured,
          attachedCaseId: session.attachedCaseId,
          explicitYear,
          fortuneScope,
          autoStartAi: aiReady,
        });
      } finally {
        if (mountedRef.current) setIsLocalRouting(false);
      }
      return;
    }

    if (isRunning || !configured) return;
    if (!textOverride) setDraft('');
    onSendMessage(content);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      window.setTimeout(() => {
        setCopiedMsgId((cur) => (cur === id ? null : cur));
      }, 1800);
    } catch {}
  };

  const prevMsgCountRef = React.useRef(session.messages.length);
  const composerRef = React.useRef<HTMLTextAreaElement | null>(null);

  React.useEffect(() => {
    if (isMobileViewport || !isHomeHero || !canInteract || isRunning || isLocalRouting) return;
    const id = window.requestAnimationFrame(() => {
      composerRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(id);
  }, [isMobileViewport, isHomeHero, canInteract, isRunning, isLocalRouting, focusKey]);

  React.useEffect(() => {
    if (!isHomeHero || hasMessages || !isMobileViewport || !keyboardOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      if (window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isHomeHero, hasMessages, isMobileViewport, keyboardOpen]);

  React.useEffect(() => {
    const prevCount = prevMsgCountRef.current;
    prevMsgCountRef.current = session.messages.length;
    if (!isHomeHero || window.innerWidth >= 680) return;
    if (nearBottomRef.current && session.messages.length > prevCount) {
      const container = scrollRef.current;
      container?.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [isHomeHero, session.messages.length]);

  const hasHero = isHomeHero && !hasMessages;
  const HeroIcon = useLocalRouter ? Sparkles : Bot;
  const fullHeight = 'min-[680px]:h-full min-[680px]:min-h-0 min-[680px]:flex-1';
  const composer = {
    isHomeHero, isMobileViewport, keyboardOpen, visualBottomY, composerRef, draft, useLocalRouter,
    isLocalRouting, configured, isBuiltinMode, setComposerFocused, setDraft, handleSubmit, hasMessages,
    cases, session, onSelectAttachedCase, onOpenMobileTools, onOpenConnect, localRoutingNotice, isRunning, statusText, onStop,
  };

  return <section aria-label={isHomeHero ? '智能路由' : '对话详情'} className={cn(
    'mx-auto flex w-full min-w-0 max-w-195 flex-col',
    hasHero ? 'pt-2 pb-1 min-[680px]:gap-3'
      : isHomeHero ? `gap-3 py-1 ${fullHeight}` : 'h-full min-h-0 flex-1 gap-2',
  )}>
    {hasHero ? <div className="flex flex-col items-center gap-2.5 text-center min-[680px]:gap-3">
      {brandSeal ?? <span className="grid size-10 place-items-center rounded-[12px] bg-primary-strong text-primary-foreground shadow-[0_4px_14px_var(--accent-soft-strong)]">
        <HeroIcon className="size-5" aria-hidden="true" />
      </span>}
      <h1 className="m-0 pl-[0.42em] font-sans text-[21px] font-extrabold tracking-tight text-foreground min-[680px]:text-[26px]">今天想问什么？</h1>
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
              try {
                const profile = activateWebAiProfile(id);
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
        onOpenVisualResult, statusText, handleCopy }} copiedMsgId={copiedMsgId} />
    </React.Suspense>}
    <AgentChatComposer {...composer} />
  </section>;
}
