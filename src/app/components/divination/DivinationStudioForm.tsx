import type { ComponentProps, ReactNode } from 'react';
import type { ExtraSchoolField } from '../../../web/method-school-rules';
import { DivinationFormLayout } from './DivinationFormLayout';
import { CardDrawStudio, LiveChartWorkbench } from './DivinationMethodRenderer';
import {
  buildLiveWorkbenchToolbarProps,
  type LiveModeDescriptor,
  type LiveYearDescriptor,
  type TimeStep,
} from './ChartTimeControls';
import { supportsDivinationRange, type DivinationMethodState } from './divination-form-helpers';
import { useDivinationSubmission, type DivinationFormOptions, type useDivinationFormFields } from './useDivinationFormFields';

type CardProps = ComponentProps<typeof CardDrawStudio>;
type ChartProps = ComponentProps<typeof LiveChartWorkbench>;

interface StudioFormContext<Method extends DivinationMethodState['method']> {
  fields: ReturnType<typeof useDivinationFormFields>; options: DivinationFormOptions;
  methodState: Extract<DivinationMethodState, { method: Method }>;
}

export function CardStudioForm({ fields, options, methodState, ...props }:
  StudioFormContext<CardProps['method']> & Pick<CardProps, 'settings' | 'buildExtraFields'>
) {
  const { buildPayload, onOpenConnect, handleSubmit, showSubmit } = useDivinationSubmission(fields, options, methodState);
  return <DivinationFormLayout method={methodState.method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit}>
    <CardDrawStudio {...props} method={methodState.method} showSubmitButton={showSubmit} buildPayload={buildPayload} question={fields.liveQuestion} onChangeQuestion={fields.setLiveQuestion} onOpenConnect={onOpenConnect} />
  </DivinationFormLayout>;
}

type LiveFormMethod = Extract<DivinationMethodState['method'], ChartProps['method']>;

export function LiveStudioForm<Value extends string = string>({ fields, options, methodState, mode, year,
  timeSlot, timeSlotLabel, clock = 'shichen', verb = '排盘', label = '起局时间', extraSchoolFields,
}: StudioFormContext<LiveFormMethod> & {
  mode?: LiveModeDescriptor<Value>;
  year?: LiveYearDescriptor | null;
  timeSlot?: ReactNode;
  timeSlotLabel?: string;
  clock?: TimeStep; verb?: string; label?: string;
  extraSchoolFields?: readonly ExtraSchoolField[];
}) {
  const { method } = methodState;
  const supportRange = supportsDivinationRange(methodState);
  const { buildPayload, onOpenConnect, handleSubmit, showSubmit } = useDivinationSubmission(fields, options, methodState);
  const toolbarProps = buildLiveWorkbenchToolbarProps(fields, { mode, year, timeSlot, timeSlotLabel, clock, verb, label, supportRange });
  return <DivinationFormLayout method={method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit} liveTime>
    <LiveChartWorkbench key={method} method={method} payload={buildPayload()} question={fields.liveQuestion} onChangeQuestion={fields.setLiveQuestion} onOpenConnect={onOpenConnect}
      showSubmitButton={showSubmit} extraSchoolFields={extraSchoolFields} {...toolbarProps} />
  </DivinationFormLayout>;
}
