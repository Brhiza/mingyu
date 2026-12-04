import { LiveStudioForm } from './DivinationStudioForm';
import { CHART_TIME_DIVIDER, CHART_TIME_STEPS, ChartField, ChartModeRow } from './ChartTimeControls';
import { useDivinationFormFields, useMethodFields, type DivinationFormOptions } from './useDivinationFormFields';

const QIMEN_SCOPES = { hour: '时家', day: '日家', month: '月家', year: '年家' };
const QIMEN_METHODS = { zhuanpan: '转盘', feipan: '飞盘' };
const GUI_REN_TABLES = { 'jia-wu-geng-chou-wei': '甲戊庚牛羊', 'jia-yang-wu-geng-niu': '甲羊戊庚牛' };
const TAIYI_SCOPES = { year: '年计', month: '月计', day: '日计', hour: '时计' };

export function QimenDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field } = useMethodFields('qimen', () => ({
    qimenMethod: fields.globalPrefs.casting.qimenDefaultMethod, qimenScope: 'hour',
  }));
  const { qimenMethod, qimenScope } = state;
  const step = CHART_TIME_STEPS[qimenScope];

  return <LiveStudioForm fields={fields} options={options} methodState={state} clock={step}
    summary={`${QIMEN_SCOPES[qimenScope]}·${QIMEN_METHODS[qimenMethod]}`}>
    <ChartModeRow>
      <ChartField value={qimenScope} onChange={field('qimenScope')} labels={QIMEN_SCOPES} />
      <span className={CHART_TIME_DIVIDER} aria-hidden="true" />
      <ChartField value={qimenMethod} onChange={field('qimenMethod')} labels={QIMEN_METHODS} />
    </ChartModeRow>
  </LiveStudioForm>;
}

export function LiurenDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field } = useMethodFields('liuren', () => ({ liurenGuiRenTable: fields.globalPrefs.liuren.guiRenTable }));
  const { liurenGuiRenTable } = state;
  return <LiveStudioForm fields={fields} options={options} methodState={state} label="起课时间" verb="起课"
    summary={liurenGuiRenTable === 'jia-wu-geng-chou-wei' ? '牛羊' : '羊牛'}>
    <ChartField value={liurenGuiRenTable} onChange={field('liurenGuiRenTable')} labels={GUI_REN_TABLES} />
  </LiveStudioForm>;
}

export function TaiyiDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field } = useMethodFields('taiyi', () => ({ taiyiScope: 'year', taiyiYear: String(fields.nowParts.year) }));
  const { taiyiScope, taiyiYear } = state;
  const step = CHART_TIME_STEPS[taiyiScope];
  const yearPicker = taiyiScope === 'year' ? fields.renderInlineYearStepper(taiyiYear, 1900, 2200, field('taiyiYear')) : null;
  return <LiveStudioForm fields={fields} options={options} methodState={state} clock={step} year={yearPicker}
    summary={TAIYI_SCOPES[taiyiScope]}>
    <ChartField value={taiyiScope} onChange={field('taiyiScope')} labels={TAIYI_SCOPES} />
  </LiveStudioForm>;
}
