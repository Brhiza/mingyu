import * as React from 'react';
import { cn } from '../../../lib/utils';
import { isWebAiConfigured, isWebAiEnabled } from '../../../web/web-ai';
import { useIsMobileViewport } from '../shared/MobilePromptPanel';
import { useWebAiSettings } from '../shared/useStreamingChartReading';
import type { ResultSession } from './useResultCalculation';

export function useResultPresentation(session: ResultSession, visible: boolean) {
  const phone = useIsMobileViewport();
  const ai = useWebAiSettings(() => isWebAiEnabled() && isWebAiConfigured());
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
