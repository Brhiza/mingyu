import { evaluateSchoolRules } from './shared';

type Mountain = { sitMountain: string; houseGua: string };
export function evaluateBazhaiSchoolAlgorithms(
  data: { persons: Array<{ gua: string; group: string; year: number | null }>;
    houses: Array<Mountain & { facingMountain: string }>;
    comparisons: Array<Mountain & { mingGua: string; match: string;
      directions: Array<{ direction: string; ming: string; mingLuck: string; house: string; houseLuck: string }> }> },
  schools: readonly ('bazhaimingjing' | 'yangzhaisanyao')[] | undefined,
) {
  const person = data.persons[0], house = data.houses[0], comp = data.comparisons[0];
  return evaluateSchoolRules('bazhai', schools, 'yangzhaisanyao', {
    bazhaimingjing: () => ({ person, comp, house }),
    yangzhaisanyao: () => ({ house, houseGood: comp?.directions
      .filter((direction) => direction.houseLuck === '吉').map((direction) => `${direction.direction}(${direction.house})`).join('、') }),
  });
}

export function evaluateXuankongSchoolAlgorithms(
  data: { charts: Array<{ period: { yuan: string; yun: number }; sitMountain: string; facingMountain: string;
    mode: string; formation: string; arrival: { shanToMountain: boolean; xiangToFacing: boolean };
    combinations: readonly { name: string }[] }> },
  schools: readonly ('shenshi' | 'wuchang')[] | undefined,
) {
  const first = data.charts[0];
  const yesNo = (value?: boolean) => value ? '是' : '否';
  return evaluateSchoolRules('xuankong', schools, 'wuchang', {
    shenshi: () => ({ first, findings: yesNo(first?.arrival.shanToMountain), findings2: yesNo(first?.arrival.xiangToFacing),
      combinations: first?.combinations.map((combo) => combo.name).join('、') || '常规挨星' }),
    wuchang: () => ({ first, data }),
  });
}
