import * as React from 'react';
import { cn } from '../../../lib/utils';
import { isWebAiConfigured, isWebAiEnabled, subscribeWebAiConfig } from '../../../web/web-ai-core';
import { useIsMobileViewport } from '../../hooks/useMediaQuery';
import type { ResultSession } from './useResultCalculation';

const readAiEnabled = () => isWebAiEnabled() && isWebAiConfigured();

export function useResultPresentation(session: ResultSession, visible: boolean) {
  const phone = useIsMobileViewport();
  const ai = React.useSyncExternalStore(subscribeWebAiConfig, readAiEnabled, () => false);
  const { state } = session;
  const hecan = state.mode === 'personal' && state.activeMethod === 'bazi-ziwei';
  const minglu = state.mode !== 'divination' && state.activeMethod === 'minglu';
  const dock = visible && phone && !hecan && !minglu;
  const immersive = dock && state.mobileAssistantOpen;

  const { controller } = session;
  React.useEffect(() => {
    if (!dock && state.mobileAssistantOpen) controller.setMobileAssistantOpen(false);
  }, [controller, dock, state.mobileAssistantOpen]);

  return {
    phone, ai, hecan, minglu, dock, immersive,
    mainClassName: cn(dock && 'has-mobile-dock', immersive && 'is-result-assistant', immersive && ai && 'is-result-ai-stage'),
  };
}
