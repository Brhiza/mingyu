import type { ComponentProps } from 'react';
import { LivePromptAiDock as SharedDock } from '../LivePromptAiDock';

export { getDefaultPromptTier, type LiveChartMethod, type LivePromptAiDockProps, type PromptTier } from '../LivePromptAiDock';

export function LivePromptAiDock(props: ComponentProps<typeof SharedDock>) {
  return <div className={"contents divination-prompt-dock"}><SharedDock {...props} /></div>;
}
