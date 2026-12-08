import type { ComponentProps, ReactNode } from 'react';
import type { ExtraSchoolField } from '../../../web/method-school-rules';
import { SettingsSection } from '../settings/SettingsFields';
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

export function LiveStudioForm({ fields, options, methodState, children, modeLabel, mobileModeControl, mobileYear,
  clock = 'shichen', verb = '排盘', label = '起局时间', year, extraSchoolFields,
}: StudioFormContext<LiveFormMethod> & {
  children?: ReactNode; modeLabel?: string; mobileModeControl?: ReactNode; mobileYear?: ReactNode;
  clock?: TimeStep; verb?: string; label?: string; year?: ReactNode;
  extraSchoolFields?: readonly ExtraSchoolField[];
}) {
  const { method } = methodState;
  const { buildPayload, onOpenConnect, handleSubmit, showSubmit } = useDivinationSubmission(fields, options, methodState);
  const timeControl = year ?? fields.renderUnifiedTime(label, verb, false, clock);
  const mobileControls = (mobileModeControl || !year) ? (
    <SettingsSection title={`${verb}参数`}>
      {mobileModeControl ? (
        <div className="grid gap-1.5">
          {modeLabel ? <span className="text-xs font-semibold text-content-secondary">{modeLabel}</span> : null}
          {mobileModeControl}
        </div>
      ) : null}
      {year ? (
        <div className="grid gap-1.5">
          <span className="text-xs font-semibold text-content-secondary">{`${verb}年份`}</span>
          {mobileYear ?? year}
        </div>
      ) : fields.renderUnifiedTime(label, verb, false, clock, 'sheet')}
    </SettingsSection>
  ) : undefined;
  return <DivinationFormLayout method={method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit} liveTime>
    <LiveChartWorkbench key={method} method={method} payload={buildPayload()} question={fields.liveQuestion} onChangeQuestion={fields.setLiveQuestion} onOpenConnect={onOpenConnect}
      showSubmitButton={showSubmit} mobilePrimary={year ?? fields.renderCompactTimeStepper(clock)}
      mobileControls={mobileControls}
      extraSchoolFields={extraSchoolFields} hasExtraControls={Boolean(children || !year)}
      controls={children ? <ChartTimeControls time={timeControl}>{children}</ChartTimeControls> : timeControl} />
  </DivinationFormLayout>;
}
