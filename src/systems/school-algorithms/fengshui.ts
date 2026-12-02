import type { SchoolAlgorithmEvaluation } from './shared';

export function evaluateBazhaiSchoolAlgorithms(
  data: {
    persons: Array<{ gua: string; group: string; year: number | null }>;
    houses: Array<{ sitMountain: string; facingMountain: string; houseGua: string }>;
    comparisons: Array<{
      mingGua: string;
      sitMountain: string;
      houseGua: string;
      match: string;
      directions: Array<{ direction: string; ming: string; mingLuck: string; house: string; houseLuck: string }>;
    }>;
  },
  schools: readonly ('bazhaimingjing' | 'yangzhaisanyao')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  const person = data.persons[0];
  const house = data.houses[0];
  const comp = data.comparisons[0];
  return unique.map((school) => {
    if (school === 'bazhaimingjing') {
      return {
        school,
        label: '《八宅明镜》口径',
        ruleFocus: '以人宅命卦与宅卦东四西四相配、游年翻卦四吉四凶为主',
        findings: [
          person ? `命卦${person.gua}（${person.group}）` : '未提供命卦',
          comp ? `与${comp.sitMountain}山${comp.houseGua}宅「${comp.match}」` : house ? `宅卦${house.sitMountain}山${house.houseGua}宅` : '未提供坐山',
        ],
      };
    }
    const houseGood = comp?.directions.filter((d) => d.houseLuck === '吉').map((d) => `${d.direction}(${d.house})`).join('、');
    return {
      school,
      label: '《阳宅三要》口径',
      ruleFocus: '以大门、主房、灶位三要方位五行生克与静宅动变为核验重点',
      findings: [
        house ? `${house.sitMountain}山${house.facingMountain}向（${house.houseGua}宅）` : '未指定坐山，按命卦四吉方参考',
        houseGood ? `宅卦四吉方（宜门/主/灶）：${houseGood}` : '需结合实际门、主卧、灶口方位核对星宫生克',
      ],
    };
  });
}

export function evaluateXuankongSchoolAlgorithms(
  data: {
    charts: Array<{
      period: { yuan: string; yun: number };
      sitMountain: string;
      facingMountain: string;
      mode: string;
      formation: string;
      arrival: { shanToMountain: boolean; xiangToFacing: boolean };
      combinations: readonly { name: string }[];
    }>;
  },
  schools: readonly ('shenshi' | 'wuchang')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  const first = data.charts[0];
  return unique.map((school) => {
    if (school === 'shenshi') {
      return {
        school,
        label: '沈氏玄空派口径',
        ruleFocus: '重九星挨排、山向旺衰格局（旺山旺向/上山下水）、令星入囚与组合格局',
        findings: first
          ? [
              `${first.period.yuan}${first.period.yun}运 ${first.sitMountain}山${first.facingMountain}向（${first.mode}）：${first.formation}`,
              `当令到山=${first.arrival.shanToMountain ? '是' : '否'}、到向=${first.arrival.xiangToFacing ? '是' : '否'}；组合：${first.combinations.map((c) => c.name).join('、') || '常规挨星'}`,
            ]
          : ['暂无候选盘面'],
      };
    }
    return {
      school,
      label: '无常派玄空口径',
      ruleFocus: '兼重下卦替卦挨星、城门诀纳气及山向交界跨运校验',
      findings: first
        ? [
            `当前采用「${first.mode}」起星；共产生 ${data.charts.length} 个候选盘面供交界复核`,
          ]
        : ['暂无候选盘面'],
    };
  });
}
