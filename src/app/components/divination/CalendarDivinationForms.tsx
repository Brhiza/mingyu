import { useMemo } from 'react';
import { Select } from '../../../components/ui/index';
import type { ExtraSchoolField } from '../../../web/method-school-rules';
import { SIXTY_CYCLE } from '../../../systems/ganzhi-foundation';
import { LiveStudioForm } from './DivinationStudioForm';
import { useDivinationFormFields, useMethodFields, type DivinationFormOptions } from './useDivinationFormFields';

const HUANGJI_MODES = { year: '值年', datetime: '年月日时', 'six-day': '六日逐爻', reference: '资料表' };
const HORARY_SYSTEMS = { regiomontanus: '雷吉蒙塔努斯', alcabitius: '阿尔卡比图斯', whole_sign: '整宫制' };
const HORARY_HOUSES = ['自身处境', '钱财资产', '沟通学业', '家宅父母', '恋爱创意', '事务健康', '伴侣合作', '共有财务', '远行考学', '事业名望', '社群愿景', '隐秘暗耗'];

const HORARY_HOUSE_OPTIONS = HORARY_HOUSES.map((label, index) => ({
  value: index + 1,
  label: `${index + 1}宫 · ${label}`,
}));

export function HuangjiDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field, patch } = useMethodFields('huangji-jingshi', () => ({
    huangjiMode: 'year' as 'year' | 'datetime' | 'six-day' | 'reference',
    huangjiYear: String(fields.nowParts.year),
    huangjiRefTable: 'sound-rhythm' as 'sound-rhythm' | 'animal-plant' | 'historical-era',
    huangjiShiIndex: '2185',
  }));
  const { huangjiMode, huangjiYear } = state;
  const huangjiRefTable = state.huangjiRefTable ?? 'sound-rhythm';
  const huangjiShiIndex = state.huangjiShiIndex ?? '2185';
  const year = huangjiMode === 'year'
    ? { value: huangjiYear, min: -3000, max: 9999, onChange: field('huangjiYear') }
    : null;
  const extraSchoolFields = useMemo<ExtraSchoolField[]>(() => {
    if (huangjiMode !== 'reference') return [];
    const items: ExtraSchoolField[] = [{
      id: 'huangji-ref-table',
      label: '资料表',
      value: huangjiRefTable,
      defaultValue: 'sound-rhythm',
      options: [
        { value: 'sound-rhythm', label: '声音唱和数表' },
        { value: 'animal-plant', label: '动植飞走数表' },
        { value: 'historical-era', label: '经世历史纪年表' },
      ],
      onChange: (next) => patch({ huangjiRefTable: next as 'sound-rhythm' | 'animal-plant' | 'historical-era' }),
    }];
    if (huangjiRefTable === 'historical-era') {
      items.push({
        id: 'huangji-shi-index',
        label: '经辰序号',
        value: huangjiShiIndex,
        defaultValue: '2185',
        options: Array.from({ length: 60 }, (_, idx) => {
          const shi = 2149 + idx;
          return { value: String(shi), label: `第 ${shi} 经辰` };
        }),
        onChange: (next) => patch({ huangjiShiIndex: next }),
      });
    }
    return items;
  }, [huangjiMode, huangjiRefTable, huangjiShiIndex, patch]);

  return <LiveStudioForm fields={fields} options={options} methodState={state} label="推演时间" verb="推演" year={year}
    extraSchoolFields={extraSchoolFields}
    mode={{ label: '推演模式', value: huangjiMode, labels: HUANGJI_MODES, onChange: field('huangjiMode') }} />;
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
  return <LiveStudioForm fields={fields} options={options} methodState={state} label="起卦时间"
    mode={{
      kind: 'select',
      label: '事体宫位',
      value: horaryQuesitedHouse,
      options: HORARY_HOUSE_OPTIONS,
      onChange: (next) => setHouse(next || 7),
    }}
    extraSchoolFields={extraSchoolFields} />;
}

export function WuyunDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field, patch } = useMethodFields('wuyun-liuqi', () => ({
    wuyunYear: String(fields.nowParts.year),
    wuyunMode: 'year' as 'year' | 'ganzhi',
    wuyunGanZhi: '甲辰',
  }));
  const wuyunMode = state.wuyunMode ?? 'year';
  const wuyunGanZhi = state.wuyunGanZhi ?? '甲辰';
  const ganzhiSlot = wuyunMode === 'ganzhi' ? (
    <Select aria-label="选择年干支" size="sm" className="w-auto min-w-28" value={wuyunGanZhi}
      onChange={(event) => patch({ wuyunGanZhi: event.currentTarget.value })}>
      {SIXTY_CYCLE.map((gz) => <option key={gz} value={gz}>{`${gz}年`}</option>)}
    </Select>
  ) : undefined;
  return <LiveStudioForm fields={fields} options={options} methodState={state}
    mode={{
      label: '起运方式',
      value: wuyunMode,
      labels: { year: '公历年份', ganzhi: '年干支' },
      onChange: (next: 'year' | 'ganzhi') => patch({ wuyunMode: next }),
    }}
    year={wuyunMode === 'year' ? { value: state.wuyunYear, min: 1, max: 9999, onChange: field('wuyunYear') } : null}
    timeSlot={ganzhiSlot}
    timeSlotLabel="年干支" />;
}
