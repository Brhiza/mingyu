import { evaluateSchoolRules } from './shared';
import { buildAlmanacRecommendations, type DayForRecommendation } from '../almanac/screening';

type AlmanacDayWithSources = Omit<DayForRecommendation, 'gods'> & {
  gods: Array<{ name: string; luck: string; source?: string }>;
};

function isFullAlmanacDay(day: { date: string }): day is AlmanacDayWithSources {
  const candidate = day as Partial<AlmanacDayWithSources>;
  return Array.isArray(candidate.gods) && Array.isArray(candidate.taboos) && Boolean(candidate.screening && candidate.traditionalFacts && candidate.hours);
}

type SchoolAlmanacRecommendations = {
  preferredDays: Array<{ date: string }>;
  cautionDays: Array<{ date: string }>;
  ranked?: Array<{ date: string; tier: string; rankScore: number }>;
};

function buildOrthodoxAlmanacData<
  T extends { recommendations: SchoolAlmanacRecommendations; days: Array<{ date: string }> },
>(data: T, calendar?: readonly AlmanacDayWithSources[]) {
  if (!data.days.length || !data.days.every(isFullAlmanacDay)) {
    return { filtered: data, folkEvidence: null };
  }
  const hits: Array<{ date: string; names: string }> = [];
  const selected = new Set(data.days.map(day => day.date));
  // 先在连续日历（含末日次日）重算，后投影选中日期。不可将隔日选项当作相邻日。
  const source = calendar ?? data.days;
  const allDays: AlmanacDayWithSources[] = source.map((day) => {
    const folkGods = day.gods.filter((god) => god.source === 'tongshu-folk');
    const folkTaboos = day.taboos.filter((taboo) => taboo.basis === '通书民俗避忌');
    if (selected.has(day.date) && (folkGods.length || folkTaboos.length)) {
      hits.push({ date: day.date, names: [...new Set([...folkGods, ...folkTaboos].map(g => g.name))].join('、') });
    }
    const gods = day.gods.filter((god) => god.source !== 'tongshu-folk');
    const taboos = day.taboos.filter((taboo) => taboo.basis !== '通书民俗避忌');
    const reasons = day.screening.reasons.filter((reason) => reason.source !== '主要大煞' || !reason.text.includes('（通书民俗避忌）'));
    const status = reasons.some((reason) => reason.strength === '明确限制')
      ? ('有明确限制' as const)
      : reasons.length
        ? ('需要核对' as const)
        : ('未见已列限制' as const);
    return {
      ...day,
      gods,
      taboos,
      screening: { ...day.screening, reasons, status },
    };
  });
  const orthodoxDays = allDays.filter(day => selected.has(day.date));
  const allRecommendations = buildAlmanacRecommendations(allDays);
  const inView = (day: { date: string }) => selected.has(day.date);
  const recommendations = {
    ...allRecommendations,
    preferredDays: allRecommendations.preferredDays.filter(inView),
    secondaryDays: allRecommendations.secondaryDays.filter(inView),
    cautionDays: allRecommendations.cautionDays.filter(inView),
    ranked: allRecommendations.ranked.filter(inView),
  };
  const before = new Map(data.recommendations.ranked?.map(row => [row.date, row]));
  const after = new Map(recommendations.ranked.map(row => [row.date, row]));
  const folkEvidence = hits.map(({ date, names }) => {
    const a = before.get(date), b = after.get(date);
    return { label: date + names, original: a && `${a.tier}(${a.rankScore})`, revised: b && `${b.tier}(${b.rankScore})` };
  });
  return { filtered: { ...data, days: orthodoxDays, recommendations }, folkEvidence };
}

export function evaluateAlmanacSchoolAlgorithms(
  data: { recommendations: SchoolAlmanacRecommendations; days: Array<{ date: string }> },
  schools: readonly ('xiejibianfang' | 'tongshu')[] | undefined,
  calendar?: readonly AlmanacDayWithSources[],
) {
  if (!schools?.length) return [];
  const { filtered, folkEvidence } = buildOrthodoxAlmanacData(data, calendar);
  const evidence = (excludeFolk: boolean) => {
    if (!folkEvidence) return ['缺逐日神煞来源或初筛资料，无法分辨民俗项，不据原表宣称已剔除'];
    const total = folkEvidence.length;
    if (!total) return ['本范围未命中三娘煞/杨公忌等民俗忌日'];
    const head = excludeFolk ? `剔除民俗忌日影响 ${total} 天（通书→剔除后）` : `民俗忌神命中 ${total} 天，共慎用 ${data.recommendations.cautionDays.length} 天`;
    const details = folkEvidence.slice(0, 8).map(row => row.label + (row.original ? ' ' + row.original : '')
      + (excludeFolk && row.revised ? '→' + row.revised : ''));
    return [head + (total > details.length ? `，按日期列前${details.length}天` : '') + '：' + details.join('；')];
  };
  return evaluateSchoolRules('almanac', schools, 'tongshu', {
    xiejibianfang: () => ({ data: filtered, extra: evidence(true) }),
    tongshu: () => ({ extra: evidence(false) }),
  });
}
