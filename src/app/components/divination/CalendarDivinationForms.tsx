import { useMemo } from 'react';
import { Select } from '../../../components/ui/index';
import type { ExtraSchoolField } from '../../../web/method-school-rules';
import { ChartField, ChartModeRow } from './ChartTimeControls';
import { LiveStudioForm } from './DivinationStudioForm';
import { useDivinationFormFields, useMethodFields, type DivinationFormOptions } from './useDivinationFormFields';

const HUANGJI_MODES = { year: '值年', datetime: '年月日时', 'six-day': '六日逐爻' };
const HORARY_SYSTEMS = { regiomontanus: '雷吉蒙塔努斯', alcabitius: '阿尔卡比图斯', whole_sign: '整宫制' };
const HORARY_HOUSES = ['自身处境', '钱财资产', '沟通学业', '家宅父母', '恋爱创意', '事务健康', '伴侣合作', '共有财务', '远行考学', '事业名望', '社群愿景', '隐秘暗耗'];

export function HuangjiDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field } = useMethodFields('huangji-jingshi', () => ({
    huangjiMode: 'year', huangjiYear: String(fields.nowParts.year),
  }));
  const { huangjiMode, huangjiYear } = state;
  const yearPicker = huangjiMode === 'year' ? fields.renderInlineYearStepper(huangjiYear, -3000, 9999, field('huangjiYear')) : null;
  const mobileYear = huangjiMode === 'year' ? fields.renderInlineYearStepper(huangjiYear, -3000, 9999, field('huangjiYear'), 'sheet') : null;

  return <LiveStudioForm fields={fields} options={options} methodState={state} label="推演时间" verb="推演"
    year={yearPicker} mobileYear={mobileYear} modeLabel="推演模式"
    mobileModeControl={<ChartField variant="sheet" value={huangjiMode} onChange={field('huangjiMode')} labels={HUANGJI_MODES} />}>
    <ChartField value={huangjiMode} onChange={field('huangjiMode')} labels={HUANGJI_MODES} />
  </LiveStudioForm>;
}

export function HoraryDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field, patch } = useMethodFields('horary', () => ({ horaryQuesitedHouse: 7, horaryHouseSystem: 'regiomontanus' }));
  const { horaryQuesitedHouse, horaryHouseSystem } = state;
  const setHouse = field('horaryQuesitedHouse');
  const extraSchoolFields = useMemo<ExtraSchoolField[]>(() => [{
    id: 'horary-house-system',
    label: '卜卦宫位制',
    value: horaryHouseSystem,
    defaultValue: 'regiomontanus',
    options: (Object.keys(HORARY_SYSTEMS) as Array<keyof typeof HORARY_SYSTEMS>).map((value) => ({
      value,
      label: HORARY_SYSTEMS[value],
    })),
    onChange: (next) => patch({ horaryHouseSystem: next as keyof typeof HORARY_SYSTEMS }),
  }], [horaryHouseSystem, patch]);
  const houseSelect = (fullWidth = false) => (
    <Select aria-label="事体宫位" className={fullWidth ? 'w-full' : undefined} value={horaryQuesitedHouse}
      onChange={(event) => setHouse(Number(event.target.value) || 7)}>
      {HORARY_HOUSES.map((label, index) => <option key={label} value={index + 1}>{index + 1}宫 · {label}</option>)}
    </Select>
  );
  return <LiveStudioForm fields={fields} options={options} methodState={state} label="起卦时间"
    modeLabel="事体宫位" mobileModeControl={houseSelect(true)}
    extraSchoolFields={extraSchoolFields}>
    <ChartModeRow>
      {houseSelect()}
    </ChartModeRow>
  </LiveStudioForm>;
}

export function WuyunDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field } = useMethodFields('wuyun-liuqi', () => ({ wuyunYear: String(fields.nowParts.year) }));
  return <LiveStudioForm fields={fields} options={options} methodState={state}
    year={fields.renderInlineYearStepper(state.wuyunYear, 1, 9999, field('wuyunYear'))} />;
}
