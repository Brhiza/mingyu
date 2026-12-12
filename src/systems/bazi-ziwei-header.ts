import { summarizeClimate } from './bazi/climate';
import { summarizeClimateDecision } from './bazi/climate-decision';
import { buildClimateUrgencyNote } from './bazi/pattern-relations';
import { formatBaziShensha, formatBaziShenshaHits, partitionBaziShensha } from './bazi/shensha';
import { formatUsefulGod } from './bazi/useful-god';
import { formatBaziGenderLabel } from './bazi/natal-facts';
import { summarizeUsefulStrategy } from './bazi/useful-strategy';
import { isChinaHistoricalDstZone, resolveChinaDstCandidateClock } from './birth-time';
import { getSolarYmdDaySixtyCycle } from './calendar';
import { getHistoricalTimezoneOffsetAt, parseIsoTimestamp } from './shared/civil-time';
import { civilYmdFromIso, computeExactAge, isMinorAge } from './minor-guard';
import { formatCivilDate, formatCivilDateTime, getCivilDateTimeAtFixedOffset } from './shared/fixed-offset-time';
import { formatZiweiStarLabel } from './ziwei';
import { parseSolarDate, resolveOppositePalace } from './ziwei/index';
import type { BaziZiweiData } from './bazi-ziwei';

export type BaziZiweiPosition = 'year' | 'month' | 'day' | 'hour';
export const BAZI_ZIWEI_PILLAR_LABELS: Record<BaziZiweiPosition, string> = {
  year: '年',
  month: '月',
  day: '日',
  hour: '时',
};

export const ZIWEI_SYNERGY_SCHOOL_COPY = {
  sanhe: '三合：核对命身宫与三方四正所列星曜及吉煞成败。',
  feixing: '飞星：核对本命宫干化星、落宫与离心/向心自化，以及已列运限四化落点（逐宫运限飞化按本命宫干映射参断）。',
  sihua: '四化：分别核对生年和所列运限的四化及我宫/他宫归属。',
  zhongzhou: '中州：核对对宫借星、双星组合、邻宫夹辅与运限流曜。',
} as const;

/** 多主题紧凑去重时的宫位主属归口：财帛归财、仆役/交友归人际关系，绝不把无关宫位塞进大运与流年。 */
export const COMPACT_THEME_OWNED_PALACES: Record<string, readonly string[]> = {
  overview: ['命宫', '福德', '迁移'],
  character: [],
  career: ['官禄'],
  wealth: ['财帛', '田宅'],
  relationships: ['夫妻', '仆役', '交友'],
  family: ['父母', '兄弟', '子女'],
  wellbeing: ['疾厄'],
  mobility: [],
  'inner-world': [],
  timing: [],
};

export function createBaziZiweiView(data: BaziZiweiData) {
  const { bazi, ziwei } = data.charts;
  return (index?: number) => {
    if (data.alignment.kind === 'exact') {
      if (!bazi.chart || 'unknown' in ziwei) throw new Error('合参缺少精确盘面。');
      return {
        pillars: bazi.chart.pillars, natalFacts: bazi.chart.natalFacts, shensha: bazi.chart.shensha,
        strength: bazi.chart.strength, ordinaryPattern: bazi.chart.ordinaryPattern,
        transformation: bazi.chart.transformation, quzhi: bazi.chart.quzhi, conger: bazi.chart.conger,
        patternOverview: bazi.chart.patternOverview, patternEvidence: bazi.chart.patternEvidence,
        usefulBaseline: bazi.chart.usefulBaseline, climate: bazi.chart.climate,
        climateDecision: bazi.chart.climateDecision, usefulStrategy: bazi.chart.usefulStrategy,
        usefulGod: bazi.chart.usefulGod, monthCommander: bazi.chart.monthCommander,
        ziwei: ziwei.natal, ziweiBasis: ziwei.basis, ziweiReference: ziwei.reference, baziLocated: bazi.located,
      };
    }
    const item = data.alignment.candidates[index!]!;
    if (!bazi.unknown || !('unknown' in ziwei)) throw new Error('合参缺少出生候选。');
    const bz = bazi.unknown.segments[item.baziIndex]!;
    const zw = ziwei.unknown.candidates[item.ziweiIndex]!.chart;
    return {
      pillars: bz.pillars, natalFacts: bz.natalFacts, shensha: bz.shensha, strength: bz.strength,
      ordinaryPattern: bz.ordinaryPattern, transformation: bz.transformation, quzhi: bz.quzhi,
      conger: bz.conger, patternOverview: bz.patternOverview, patternEvidence: bz.patternEvidence,
      usefulBaseline: bz.usefulBaseline, climate: bz.climate, climateDecision: bz.climateDecision,
      usefulStrategy: bz.usefulStrategy, usefulGod: bz.usefulGod, monthCommander: bz.monthCommander,
      ziwei: zw.natal, ziweiBasis: zw.basis, ziweiReference: zw.reference, baziLocated: null,
    };
  };
}

export type BaziZiweiView = ReturnType<ReturnType<typeof createBaziZiweiView>>;

export function formatBaziZiweiPalaceLine(
  palaces: BaziZiweiView['ziwei']['palaces'],
  palace: BaziZiweiView['ziwei']['palaces'][number],
  detail: 'concise' | 'standard' | 'professional',
): string {
  const tag = `${palace.name}${palace.earthlyBranch}${palace.isBodyPalace ? '（身）' : ''}`;
  const selectedStars = detail === 'concise'
    ? palace.majorStars
    : detail === 'standard'
      ? [...palace.majorStars, ...palace.minorStars]
      : [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars];
  const opp = resolveOppositePalace(palaces, palace);
  const emptyBorrow = palace.majorStars.length === 0 && opp && opp.majorStars.length > 0
    ? `［空宫，借对宫${opp.name}${opp.majorStars.map((s) => formatZiweiStarLabel(s)).join('、')}］`
    : '';
  return `${tag}${emptyBorrow}：${selectedStars.map((star) => formatZiweiStarLabel(star)).join('、') || '未列星曜'}`;
}

export function resolveBaziZiweiAgeContext(value: BaziZiweiView, anchorStr?: string, timeZoneId?: string) {
  const { year: zy, month: zm, day: zd } = parseSolarDate(value.ziweiBasis.effectiveDate);
  const refTsNum = anchorStr ? parseIsoTimestamp(anchorStr) : NaN;
  const birthYear = Number.isFinite(zy) ? zy : undefined;
  if (!Number.isFinite(refTsNum)) {
    return {
      ageAnchorText: '',
      isMinor: Number.isFinite(zy) && isMinorAge({ year: zy, month: zm, day: zd }, civilYmdFromIso(undefined, true)),
      birthYear,
      zy,
      zm,
      zd,
    };
  }
  const tz = timeZoneId
    ? getHistoricalTimezoneOffsetAt(new Date(refTsNum), timeZoneId)
    : (value.ziweiBasis.timezone ?? 8);
  const refCivil = getCivilDateTimeAtFixedOffset(new Date(refTsNum), tz);
  const refDate = formatCivilDate(refCivil);
  const age = Math.max(0, computeExactAge({ year: zy, month: zm, day: zd }, { year: refCivil.year, month: refCivil.month, day: refCivil.day }));
  const nomAge = Math.max(1, refCivil.year - zy + 1);
  return {
    ageAnchorText: `；基准${refDate}（${age}周岁/虚岁${nomAge}岁）`,
    isMinor: isMinorAge({ year: zy, month: zm, day: zd }, { year: refCivil.year, month: refCivil.month, day: refCivil.day }),
    birthYear,
    zy,
    zm,
    zd,
  };
}

export function buildBaziZiweiHeaderBlock(params: {
  data: BaziZiweiData;
  value: BaziZiweiView;
  detail: 'concise' | 'standard' | 'professional';
  anchorStr?: string;
}): { baziHeaderLine: string; climateLine: string; ziweiHeaderLine: string; difference: string } {
  const { data, value, detail, anchorStr } = params;
  const pillarText = detail === 'professional'
    ? (Object.keys(BAZI_ZIWEI_PILLAR_LABELS) as BaziZiweiPosition[]).map((key) => `${BAZI_ZIWEI_PILLAR_LABELS[key]}柱${value.pillars[key].ganZhi}（${value.pillars[key].tenGod}）`).join('、')
    : (Object.keys(BAZI_ZIWEI_PILLAR_LABELS) as BaziZiweiPosition[]).map((key) => `${BAZI_ZIWEI_PILLAR_LABELS[key]}${value.pillars[key].ganZhi}(${value.pillars[key].tenGod}·${value.pillars[key].hiddenStems.map((h) => h.stem).join('')})`).join('、');
  const natalRelShort = detail !== 'professional'
    ? value.natalFacts.relations
        .filter((r) => r.kind !== 'sameStem')
        .slice(0, 4)
        .map((r) => `${r.positions.map((p) => BAZI_ZIWEI_PILLAR_LABELS[p]).join('')}${r.name}${r.element ? `(${r.element})` : ''}`)
        .join('、')
    : '';
  const { ageAnchorText, zy, zm, zd } = resolveBaziZiweiAgeContext(value, anchorStr, data.input.birth?.timeZoneId);
  const ziweiDay = getSolarYmdDaySixtyCycle(zy, zm, zd);
  const difference = ziweiDay && ziweiDay !== value.pillars.day.ganZhi
    ? `（注：八字日柱${value.pillars.day.ganZhi}与紫微排盘日柱${ziweiDay}不同）`
    : '';
  const specialParts = [
    value.transformation ? `化气${value.transformation.pattern}（${value.transformation.status}）` : '',
    value.quzhi ? `曲直${value.quzhi.route}（${value.quzhi.status}）` : '',
    value.conger?.route ? `从儿${value.conger.route}（${value.conger.status}）` : '',
    value.conger?.competingWealth ? `从财优先${value.conger.competingWealth}` : '',
  ].filter(Boolean);
  const genderLabel = formatBaziGenderLabel(data.input.gender);
  const birthIso = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(Date.parse(value.ziweiBasis.utcDateTime)), value.ziweiBasis.timezone ?? 8)).replace('T', ' ');
  const baziChart = data.charts.bazi.chart;
  const isChinaBirthZone = Boolean(
    baziChart
    && baziChart.basis.timezone === 8
    && (!data.input.birth.timeZoneId || isChinaHistoricalDstZone(data.input.birth.timeZoneId)),
  );
  const dstHint = data.alignment.kind === 'exact'
    && isChinaBirthZone
    && resolveChinaDstCandidateClock(baziChart?.basis.utcTimestamp ?? 0).usedChinaDstCorrection
    ? '；夏令时区间（已按当地民用或真太阳口径核对）'
    : '';
  const baziHeaderLine = [
    genderLabel ? `性别：${genderLabel}` : '',
    `出生：${birthIso}${dstHint}${ageAnchorText}`,
    `八字：${pillarText}`,
    natalRelShort ? `结构：${natalRelShort}` : '',
    `旺衰模型${value.strength.status}（月令${value.strength.tendencies.month}、根气${value.strength.tendencies.root}、结构${value.strength.tendencies.structure}）`,
    `主格取向「${value.patternOverview.pattern}」（候选${value.ordinaryPattern.candidate}·${value.ordinaryPattern.source}）`,
    ...(specialParts.length ? [specialParts.join('；')] : []),
  ].filter(Boolean).join('；');
  const climateUrgency = buildClimateUrgencyNote({
    monthBranch: value.pillars.month.zhi,
    climate: value.climate,
    climateDecision: value.climateDecision,
    usefulGod: value.usefulGod,
    reconcileWithUsefulGod: value.climateDecision.applied.length > 0,
  });
  const climateLine = `取用与调候：基础有利${value.usefulBaseline.favorable.join('、') || '中和随运调衡'}、不利${value.usefulBaseline.unfavorable.join('、') || '随岁运偏颇防忌'}；${summarizeClimate(value.climate)}；${summarizeClimateDecision(value.climateDecision)}${climateUrgency ? `；${climateUrgency}` : ''}。`;
  const ziweiHeaderLine = `紫微骨架：命宫${value.ziwei.soulBranch}、身宫${value.ziwei.bodyBranch}、命主${value.ziwei.soul}、身主${value.ziwei.body}、${value.ziwei.fiveElementsClass}。${difference}`;
  return { baziHeaderLine, climateLine, ziweiHeaderLine, difference };
}

export function formatBaziZiweiUsefulSection(
  data: BaziZiweiData,
  view: (index?: number) => BaziZiweiView,
  selected: number | undefined,
  detail: 'concise' | 'standard' | 'professional',
): string {
  if (data.alignment.kind === 'exact') {
    return detail === 'professional'
      ? `${summarizeUsefulStrategy(view().usefulStrategy)}\n${formatUsefulGod(view().usefulGod, { compact: false })}`
      : `${summarizeUsefulStrategy(view().usefulStrategy).replace(/^条件层有利[^；]+；/, '')}\n${formatUsefulGod(view().usefulGod, { compact: true })}`;
  }
  if (selected !== undefined) {
    return `${summarizeUsefulStrategy(view(selected).usefulStrategy)}\n${formatUsefulGod(view(selected).usefulGod, { compact: detail !== 'professional' })}`;
  }
  const entries = data.alignment.candidates.map((_, index) => ({
    index,
    line: `${summarizeUsefulStrategy(view(index).usefulStrategy)}；用神裁定${view(index).usefulGod.incrementStatus}（主用${view(index).usefulGod.useful}、喜${view(index).usefulGod.favorableWuxing.join('、') || '中和随运调衡'}、忌${view(index).usefulGod.unfavorableWuxing.join('、') || '随岁运偏颇防忌'}）`,
  }));
  const grouped = new Map<string, number[]>();
  for (const entry of entries) {
    const list = grouped.get(entry.line) ?? [];
    list.push(entry.index);
    grouped.set(entry.line, list);
  }
  if (grouped.size === 1) return `各候选共用取用基准：${entries[0]!.line}`;
  return [...grouped.entries()].map(([line, indices]) => {
    const label = indices.length > 1 && indices.every((n, i) => i === 0 || n === indices[i - 1]! + 1)
      ? `候选 ${indices[0]}–${indices.at(-1)}`
      : `候选 ${indices.join('/')}`;
    return `${label}：${line}`;
  }).join('\n');
}

export function formatBaziZiweiShenshaSection(
  data: BaziZiweiData,
  view: (index?: number) => BaziZiweiView,
  selected: number | undefined,
  detail: 'concise' | 'standard' | 'professional',
  options?: { isMinor?: boolean },
): string {
  const excludeRomantic = Boolean(options?.isMinor);
  const formatSingle = (v: BaziZiweiView) =>
    detail === 'professional'
      ? formatBaziShensha(v.shensha)
      : `${formatBaziShenshaHits(v.shensha, false, undefined, { commonOnly: true, pillars: v.pillars, excludeRomantic })}${v.shensha.unavailable.length ? `\n${v.shensha.unavailable.map((item) => item.name).join('、')}因未提供性别未计算。` : ''}`;
  if (data.alignment.kind === 'exact') return formatSingle(view());
  if (selected !== undefined) return formatSingle(view(selected));
  const parts = partitionBaziShensha(data.alignment.candidates.map((_, index) => view(index).shensha));
  if (detail === 'professional') {
    return `各候选共同：${formatBaziShenshaHits(parts.common, true, '没有共同命中项')}\n各候选仅列与共同项的差异：\n${parts.differences.map((item, index) => `候选 ${index}：${formatBaziShenshaHits(item, true, '无额外命中')}`).join('\n')}\n${parts.common.rule}\n${parts.common.limitation}`;
  }
  const groups = new Map<string, Array<{ index: number; diff: BaziZiweiView['shensha']; pillars: BaziZiweiView['pillars'] }>>();
  parts.differences.forEach((diff, index) => {
    const v = view(index);
    const ymdKey = `${v.pillars.year.ganZhi}/${v.pillars.month.ganZhi}/${v.pillars.day.ganZhi}`;
    const list = groups.get(ymdKey) ?? [];
    list.push({ index, diff, pillars: v.pillars });
    groups.set(ymdKey, list);
  });
  const KEY_UNKNOWN_HOUR_SHENSHA = new Set([
    '天乙贵人', '太极贵人', '文昌贵人', '天德贵人', '月德贵人', '福星贵人', '国印贵人',
    '禄神', '羊刃', '驿马', '将星', '华盖', '红鸾', '天喜', '金舆', '学堂', '空亡',
  ]);
  const groupedDiffs = [...groups.entries()].map(([ymdKey, items]) => {
    const idxRange = items.length > 1 && items.every((it, i) => i === 0 || it.index === items[i - 1]!.index + 1)
      ? `候选 ${items[0]!.index}–${items.at(-1)!.index}`
      : `候选 ${items.map((it) => it.index).join('/')}`;
    if (items.length === 1) {
      return `${idxRange}（${ymdKey}）：${formatBaziShenshaHits(items[0]!.diff, false, '无额外命中', { commonOnly: true, pillars: items[0]!.pillars, excludeRomantic })}`;
    }
    const subParts = partitionBaziShensha(items.map((it) => it.diff));
    const sharedSub = formatBaziShenshaHits(subParts.common, false, '无共同额外项', { commonOnly: true, pillars: items[0]!.pillars, excludeRomantic });
    const perHour = subParts.differences.map((item, idx) => {
      const filtered = items.length >= 4
        ? { ...item, entries: item.entries.filter((e) => KEY_UNKNOWN_HOUR_SHENSHA.has(e.name)) }
        : item;
      return `候选 ${items[idx]!.index}：${formatBaziShenshaHits(filtered, false, '无额外要星', { commonOnly: true, pillars: items[idx]!.pillars, excludeRomantic })}`;
    }).join('\n');
    return `${idxRange}（${ymdKey}）共同：${sharedSub}\n${perHour}`;
  }).join('\n');
  return `各候选共同：${formatBaziShenshaHits(parts.common, false, '没有共同命中项', { excludeRomantic })}\n各候选仅列与共同项的差异：\n${groupedDiffs}`;
}
