import { useMemo } from 'react';
import { useGlobalRules } from '../shared/PageSchoolSettingsButton';
import { LiveStudioForm } from './DivinationStudioForm';
import { CHART_TIME_STEPS, ChartField, ChartModeRow } from './ChartTimeControls';
import { useDivinationFormFields, useMethodFields, type DivinationFormOptions } from './useDivinationFormFields';

const QIMEN_SCOPES = { hour: '时家', day: '日家', month: '月家', year: '年家' };
const TAIYI_SCOPES = { year: '年计', month: '月计', day: '日计', hour: '时计' };

export function QimenDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const rules = useGlobalRules();
  const qimenMethod = rules.casting.qimenDefaultMethod;
  const { state: scopeState, field } = useMethodFields('qimen', () => ({
    qimenMethod, qimenScope: 'hour',
  }));
  const { qimenScope } = scopeState;
  const state = useMemo(() => ({ method: 'qimen' as const, qimenMethod, qimenScope }), [qimenMethod, qimenScope]);
  const step = CHART_TIME_STEPS[qimenScope];

  return <LiveStudioForm fields={fields} options={options} methodState={state} clock={step}
    modeLabel="排盘层级"
    mobileModeControl={<ChartField variant="sheet" value={qimenScope} onChange={field('qimenScope')} labels={QIMEN_SCOPES} />}>
    <ChartModeRow>
      <ChartField value={qimenScope} onChange={field('qimenScope')} labels={QIMEN_SCOPES} />
    </ChartModeRow>
  </LiveStudioForm>;
}

export function LiurenDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const rules = useGlobalRules();
  const liurenGuiRenTable = rules.liuren.guiRenTable;
  const state = useMemo(() => ({ method: 'liuren' as const, liurenGuiRenTable }), [liurenGuiRenTable]);
  return <LiveStudioForm fields={fields} options={options} methodState={state} label="起课时间" verb="起课" />;
}

export function TaiyiDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field } = useMethodFields('taiyi', () => ({ taiyiScope: 'year', taiyiYear: String(fields.nowParts.year) }));
  const { taiyiScope, taiyiYear } = state;
  const step = CHART_TIME_STEPS[taiyiScope];
  const yearPicker = taiyiScope === 'year' ? fields.renderInlineYearStepper(taiyiYear, 1900, 2200, field('taiyiYear')) : null;
  const mobileYear = taiyiScope === 'year' ? fields.renderInlineYearStepper(taiyiYear, 1900, 2200, field('taiyiYear'), 'sheet') : null;
  return <LiveStudioForm fields={fields} options={options} methodState={state} clock={step} year={yearPicker}
    mobileYear={mobileYear} modeLabel="推演周期"
    mobileModeControl={<ChartField variant="sheet" value={taiyiScope} onChange={field('taiyiScope')} labels={TAIYI_SCOPES} />}>
    <ChartField value={taiyiScope} onChange={field('taiyiScope')} labels={TAIYI_SCOPES} />
  </LiveStudioForm>;
}
