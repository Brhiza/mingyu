import type { ComponentProps, ReactNode } from 'react';
import { DivinationFormLayout } from './DivinationFormLayout';
import { CardDrawStudio, LiveChartWorkbench } from './DivinationMethodRenderer';
import { ChartTimeControls, type TimeStep } from './ChartTimeControls';
import type { DivinationMethodState } from './divination-form-helpers';
import { useDivinationSubmission, type DivinationFormOptions, type useDivinationFormFields } from './useDivinationFormFields';

type CardProps = ComponentProps<typeof CardDrawStudio>;
type ChartProps = ComponentProps<typeof LiveChartWorkbench>;

interface StudioFormContext<Method extends DivinationMethodState['method']> {
  fields: ReturnType<typeof useDivinationFormFields>; options: DivinationFormOptions;
  methodState: Extract<DivinationMethodState, { method: Method }>;
}

export function CardStudioForm({ fields, options, methodState, ...props }:
  StudioFormContext<CardProps['method']> & Pick<CardProps, 'settings' | 'renderControls'>
) {
  const { buildPayload, handleSubmit, showSubmit } = useDivinationSubmission(fields, options, methodState);
  return <DivinationFormLayout method={methodState.method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit}>
    <CardDrawStudio {...props} method={methodState.method} showSubmitButton={showSubmit} buildPayload={buildPayload} question={fields.liveQuestion} onChangeQuestion={fields.setLiveQuestion} />
  </DivinationFormLayout>;
}

type LiveFormMethod = Extract<DivinationMethodState['method'], ChartProps['method']>;

export function LiveStudioForm({ fields, options, methodState, children, summary, clock = 'shichen',
  verb = '排盘', label = '起局时间', year,
}: StudioFormContext<LiveFormMethod> & {
  children?: ReactNode; summary?: string; clock?: TimeStep; verb?: string; label?: string; year?: ReactNode;
}) {
  const { method } = methodState;
  const { buildPayload, onOpenConnect, handleSubmit, showSubmit } = useDivinationSubmission(fields, options, methodState);
  return <DivinationFormLayout method={method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit} liveTime>
    <LiveChartWorkbench key={method} method={method} payload={buildPayload()} question={fields.liveQuestion} onChangeQuestion={fields.setLiveQuestion} onOpenConnect={onOpenConnect}
      showSubmitButton={showSubmit} mobilePrimary={summary ? year ?? fields.renderCompactTimeStepper(clock) : undefined} mobileSummary={summary}
      controls={children ? <ChartTimeControls time={year ?? fields.renderUnifiedTime(label, verb, false, clock)}>{children}</ChartTimeControls> : year} />
  </DivinationFormLayout>;
}
