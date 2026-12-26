import * as React from 'react';
import type { AgentChatSession } from '../../web/web-agent';
import { useMobileViewportKeyboard } from './useMobileViewportKeyboard';

export function useAgentChatViewport({
  sessionId,
  messages,
  statusText,
  isHomeHero,
  hasMessages,
  canInteract,
  isRunning,
  isLocalRouting,
  focusKey,
  composerFocused,
}: {
  sessionId: string;
  messages: AgentChatSession['messages'];
  statusText: string;
  isHomeHero: boolean;
  hasMessages: boolean;
  canInteract: boolean;
  isRunning: boolean;
  isLocalRouting: boolean;
  focusKey: number;
  composerFocused: boolean;
}) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const nearBottomRef = React.useRef(true);
  const prevMsgCountRef = React.useRef(messages.length);
  const prevSessionIdRef = React.useRef(sessionId);
  const composerRef = React.useRef<HTMLTextAreaElement | null>(null);
  const { isMobileViewport, visualBottomY, keyboardOpen } = useMobileViewportKeyboard(composerFocused);

  React.useLayoutEffect(() => {
    nearBottomRef.current = true;
  }, [sessionId]);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [sessionId, messages, statusText]);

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
    const sameSession = prevSessionIdRef.current === sessionId;
    prevMsgCountRef.current = messages.length;
    prevSessionIdRef.current = sessionId;
    if (!sameSession || !isHomeHero || typeof window === 'undefined' || window.innerWidth >= 680) return;
    if (nearBottomRef.current && messages.length > prevCount) {
      const container = scrollRef.current;
      container?.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [isHomeHero, sessionId, messages.length]);

  return {
    scrollRef,
    nearBottomRef,
    composerRef,
    isMobileViewport,
    visualBottomY,
    keyboardOpen,
  };
}
