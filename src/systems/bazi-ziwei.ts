import type { z } from 'zod';
import type { baziZiweiIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { calculateBaziIndependentData } from './bazi';
import { resolveBaziDayHour } from './bazi/pillars';
import { resolveBaziRules } from './defaults';
import { repromptFallbackOptions } from './shared/declarative';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { getSolarYmdDaySixtyCycle } from './calendar';
import { calculateZiweiIndependentData, formatZiweiStarLabel, selectZiweiClassicsForPalaces } from './ziwei';
import { parseSolarDate, resolveOppositePalace } from './ziwei/index';
import { isLunarDateDiscrepancyWarning } from './birth-time';
import { dedupeExcerpts, formatClassicExcerpts, selectBaziClassics } from './classics/index';
import { baziSchools } from './bazi/prompt-options';
import { summarizeClimate } from './bazi/climate';
import { summarizeClimateDecision } from './bazi/climate-decision';
import { summarizeUsefulStrategy } from './bazi/useful-strategy';
import { formatUsefulGod } from './bazi/useful-god';
import { formatPatternEvidence } from './bazi/pattern-evidence';
import { formatFortuneShensha } from './bazi/fortune-shensha';
import { formatBaziShensha, formatBaziShenshaHits, partitionBaziShensha } from './bazi/shensha';
import { formatNatalFlying, formatScopeMutagens } from './ziwei-flying';
import { evaluateBaziZiweiCorroboration, evaluateBaziZiweiTiming, formatCorroborationSection, formatCrossSystemBalanceSection, type BaziZiweiCorroborationResult } from './bazi-ziwei-corroboration';
import { assertAlignedBaziZiweiCharts } from './bazi-ziwei-alignment';
import { buildMethodSituationDigest } from './situation-digest';
import { DomainError } from '../core/domain-error-base';
import { isExactCrossBalance, type PromptMeta } from '../prompt/prompt-meta';

type Input = z.infer<typeof baziZiweiIndependentInput>;
type Source = Pick<Input, 'birth' | 'gender' | 'referenceTime' | 'ziweiRules' | 'prompt'>;
export const baziZiweiThemes = [
  { id: 'overview', label: '命局总纲', pillars: ['year', 'month', 'day', 'hour'], palaces: ['命宫', '福德', '迁移'] },
  { id: 'character', label: '性情与能力', pillars: ['month', 'day', 'hour'], palaces: ['命宫', '福德'] },
  { id: 'career', label: '事业与发展', pillars: ['month', 'day', 'hour'], palaces: ['官禄', '命宫', '迁移', '财帛'] },
  { id: 'wealth', label: '财帛与资源', pillars: ['month', 'day', 'hour'], palaces: ['财帛', '田宅', '官禄'] },
  { id: 'relationships', label: '感情与关系', pillars: ['day', 'hour'], palaces: ['夫妻', '福德', '命宫'] },
  { id: 'family', label: '家庭与六亲', pillars: ['year', 'month', 'day', 'hour'], palaces: ['父母', '兄弟', '子女', '田宅'] },
  { id: 'wellbeing', label: '身心与健康', pillars: ['month', 'day', 'hour'], palaces: ['疾厄', '福德', '命宫'] },
  { id: 'mobility', label: '迁移与环境', pillars: ['year', 'month', 'day'], palaces: ['迁移', '田宅', '官禄'] },
  { id: 'inner-world', label: '内在状态', pillars: ['month', 'day', 'hour'], palaces: ['福德', '命宫'] },
  { id: 'timing', label: '大运与流年', pillars: ['year', 'month', 'day', 'hour'], palaces: ['命宫', '官禄', '财帛'] },
] as const;
type Position = 'year' | 'month' | 'day' | 'hour';
const labels: Record<Position, string> = { year: '年', month: '月', day: '日', hour: '时' };
const ziweiSchools = { sanhe: '三合：核对命身宫与三方四正所列星曜及吉煞成败。', feixing: '飞星：核对本命宫干化星、落宫与离心/向心自化，以及已列运限四化落点（逐宫运限飞化按本命宫干映射参断）。', sihua: '四化：分别核对生年和所列运限的四化及我宫/他宫归属。', zhongzhou: '中州：核对对宫借星、双星组合、邻宫夹辅与运限流曜。' } as const;

async function calculateData(input: Source, context?: RuntimeContext) {
  const source = { birth: input.birth, gender: input.gender, ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}), ...(input.ziweiRules ? { ziweiRules: input.ziweiRules } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) };
  const { birth, gender, referenceTime } = source;
  const bazi = await calculateBaziIndependentData({ birth, gender, ...(birth.clock.kind === 'exact' && referenceTime ? { referenceTime } : {}) }, context);
  const ziwei = await calculateZiweiIndependentData({ birth, gender, referenceTime, rules: source.ziweiRules });
  return assembleData(source, bazi, ziwei);
}

function assembleData(source: Source, bazi: Awaited<ReturnType<typeof calculateBaziIndependentData>>, ziwei: Awaited<ReturnType<typeof calculateZiweiIndependentData>>) {
  const alignment = assertAlignedBaziZiweiCharts(bazi, ziwei);
  const calendarWarnings = ('unknown' in ziwei ? ziwei.unknown.candidates.flatMap((item) => item.chart.limitations) : ziwei.limitations).filter(isLunarDateDiscrepancyWarning);
  let corroboration: BaziZiweiCorroborationResult | undefined;
  if (alignment.kind === 'exact' && bazi.chart && !('unknown' in ziwei)) {
    corroboration = evaluateBaziZiweiCorroboration(bazi.chart, ziwei, evaluateBaziZiweiTiming(bazi, ziwei));
  } else if (alignment.kind === 'candidates' && source.prompt?.candidateIndex !== undefined && bazi.unknown && 'unknown' in ziwei) {
    const chosen = alignment.candidates[source.prompt.candidateIndex];
    if (chosen) corroboration = evaluateBaziZiweiCorroboration(bazi.unknown.segments[chosen.baziIndex], ziwei.unknown.candidates[chosen.ziweiIndex].chart);
  }
  return { input: source, charts: { bazi, ziwei }, alignment, ...(corroboration ? { corroboration } : {}), themes: structuredClone(baziZiweiThemes),
    limitations: ['两套体系共用真实出生瞬时，但干支、历法与时区分界口径可能不同，不能强行认定结果相同。', '八字旺衰、化气、曲直、从儿及普通格局成败为所列条件模型；紫微本命宫干四化、本命格局及所列运限四化落点均已展开，跨层逐宫飞化按本命宫干映射参断。', '不确定出生时只比较真实时间有交集的候选；八字精确起运和岁运未计算，候选首秒不是确定出生时刻。', '跨体系并列证据不等于独立验证或对现实结果的保证。', ...new Set(calendarWarnings)] };
}
type Data = Awaited<ReturnType<typeof calculateData>>;

export function resolveBaziZiweiCandidate(alignment: Data['alignment'], index: number | undefined) {
  if (index === undefined) return undefined;
  const invalid = (message: string) => new DomainError('INPUT_VALIDATION_ERROR', message, { path: 'prompt.candidateIndex' });
  if (alignment.kind === 'exact') throw invalid('精确出生不接受候选索引。');
  const candidate = alignment.candidates[index];
  if (!candidate) throw invalid('合参出生候选索引超出范围。');
  return candidate;
}

function render(data: Data, question: string, options?: Input['prompt']) {
  const { bazi, ziwei } = data.charts, selected = options?.candidateIndex;
  resolveBaziZiweiCandidate(data.alignment, selected);
  const topic = options?.topic, chosenThemes = topic ? baziZiweiThemes.filter((item) => item.id === topic) : baziZiweiThemes;
  const detail = options?.detailLevel ?? 'standard';
  const view = (index?: number) => {
    if (data.alignment.kind === 'exact') {
      if (!bazi.chart || 'unknown' in ziwei) throw new Error('合参缺少精确盘面。');
      return { pillars: bazi.chart.pillars, natalFacts: bazi.chart.natalFacts, shensha: bazi.chart.shensha, strength: bazi.chart.strength, ordinaryPattern: bazi.chart.ordinaryPattern, transformation: bazi.chart.transformation, quzhi: bazi.chart.quzhi, conger: bazi.chart.conger, patternOverview: bazi.chart.patternOverview, patternEvidence: bazi.chart.patternEvidence, usefulBaseline: bazi.chart.usefulBaseline, climate: bazi.chart.climate, climateDecision: bazi.chart.climateDecision, usefulStrategy: bazi.chart.usefulStrategy, usefulGod: bazi.chart.usefulGod, monthCommander: bazi.chart.monthCommander, ziwei: ziwei.natal, ziweiBasis: ziwei.basis, ziweiReference: ziwei.reference, baziLocated: bazi.located };
    }
    const item = data.alignment.candidates[index!];
    if (!bazi.unknown || !('unknown' in ziwei)) throw new Error('合参缺少出生候选。');
    const bz = bazi.unknown.segments[item.baziIndex], zw = ziwei.unknown.candidates[item.ziweiIndex].chart;
    return { pillars: bz.pillars, natalFacts: bz.natalFacts, shensha: bz.shensha, strength: bz.strength, ordinaryPattern: bz.ordinaryPattern, transformation: bz.transformation, quzhi: bz.quzhi, conger: bz.conger, patternOverview: bz.patternOverview, patternEvidence: bz.patternEvidence, usefulBaseline: bz.usefulBaseline, climate: bz.climate, climateDecision: bz.climateDecision, usefulStrategy: bz.usefulStrategy, usefulGod: bz.usefulGod, monthCommander: bz.monthCommander, ziwei: zw.natal, ziweiBasis: zw.basis, ziweiReference: zw.reference, baziLocated: null };
  };
  const describe = (index?: number) => {
    const value = view(index), pillarText = (Object.keys(labels) as Position[]).map((key) => `${labels[key]}柱${value.pillars[key].ganZhi}（${value.pillars[key].tenGod}）`).join('、');
    const { year: zy, month: zm, day: zd } = parseSolarDate(value.ziweiBasis.effectiveDate);
    const ziweiDay = getSolarYmdDaySixtyCycle(zy, zm, zd);
    const difference = ziweiDay && ziweiDay !== value.pillars.day.ganZhi ? `八字日柱${value.pillars.day.ganZhi}与紫微排盘日柱${ziweiDay}不同，应核对各自分界口径。` : '两体系所列日柱相同，仍应分别核对分界口径。';
    const body = chosenThemes.map((theme) => {
      const baziFacts = theme.pillars.map((key) => `${labels[key]}${value.pillars[key].ganZhi}${value.pillars[key].tenGod}`).join('、');
      const palaceFacts = value.ziwei.palaces.filter((palace) => (theme.palaces as readonly string[]).includes(palace.name) || (palace.isBodyPalace && ['overview', 'character', 'inner-world'].includes(theme.id))).map((palace) => {
        const selectedStars = detail === 'concise' ? palace.majorStars : detail === 'standard' ? [...palace.majorStars, ...palace.minorStars] : [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars];
        const opp = resolveOppositePalace(value.ziwei.palaces, palace);
        const emptyBorrow = palace.majorStars.length === 0 && opp && opp.majorStars.length > 0
          ? `［空宫，借对宫${opp.name}${opp.majorStars.map((s) => formatZiweiStarLabel(s)).join('、')}］`
          : '';
        return `${palace.name}${palace.earthlyBranch}${palace.isBodyPalace ? '（身）' : ''}${emptyBorrow}：${selectedStars.map((star) => formatZiweiStarLabel(star)).join('、') || '未列星曜'}`;
      });
      const timing = theme.id === 'timing' ? `；八字${value.baziLocated ? `当前${value.baziLocated.cycle ? `大运${value.baziLocated.cycle.ganZhi}` : '童限'}、流年${value.baziLocated.year.ganZhi}` : '精确起运或岁运未计算'}；紫微${value.ziweiReference ? `${value.ziweiReference.layers.decadal.name || '大限'}${value.ziweiReference.layers.decadal.heavenlyStem}${value.ziweiReference.layers.decadal.earthlyBranch}（${formatScopeMutagens(value.ziweiReference.layers.decadal.mutagenPlacements)}）、流年${value.ziweiReference.layers.yearly.heavenlyStem}${value.ziweiReference.layers.yearly.earthlyBranch}（${formatScopeMutagens(value.ziweiReference.layers.yearly.mutagenPlacements)}）` : '未指定运限参考时刻'}` : '';
      const baziLine = chosenThemes.length > 1 && theme.id !== 'overview'
        ? (detail === 'professional' ? `关联八字柱位：${theme.pillars.map((key) => `${labels[key]}柱`).join('、')}` : '')
        : `八字：${baziFacts}；月令司权${value.monthCommander.stem}`;
      return chosenThemes.length > 1
        ? `【${theme.label}】${baziLine ? `${baziLine}｜` : ''}紫微：${palaceFacts.join('；') || '未找到相应宫位'}${timing}。`
        : `【${theme.label}】\n${baziLine}。\n紫微：${palaceFacts.join('；') || '未找到相应宫位'}${timing}。`;
    }).join(chosenThemes.length > 1 ? '\n' : '\n\n');
    const relevantPalaces = value.ziwei.palaces.filter((palace) => !topic || chosenThemes.some((theme) => (theme.palaces as readonly string[]).includes(palace.name) || (palace.isBodyPalace && ['overview', 'character', 'inner-world'].includes(theme.id))));
    const specialParts = [
      value.transformation ? `化气${value.transformation.pattern}（${value.transformation.status}）` : detail === 'professional' ? '化气未见日干配合' : '',
      value.quzhi ? `曲直${value.quzhi.route}（${value.quzhi.status}）` : detail === 'professional' ? '曲直未命中' : '',
      value.conger?.route ? `从儿${value.conger.route}（${value.conger.status}）` : detail === 'professional' ? '从儿未命中' : '',
      value.conger?.competingWealth ? `从财优先${value.conger.competingWealth}` : detail === 'professional' ? '从财优先未命中' : '',
    ].filter(Boolean);
    const genderLabel = data.input.gender === 'male' ? '乾造（男）' : data.input.gender === 'female' ? '坤造（女）' : '';
    const baziHeaderLine = [
      genderLabel ? `性别：${genderLabel}` : '',
      `八字：${pillarText}`,
      `旺衰模型${value.strength.status}（月令${value.strength.tendencies.month}、根气${value.strength.tendencies.root}、结构${value.strength.tendencies.structure}）`,
      `主格取向「${value.patternOverview.pattern}」（候选${value.ordinaryPattern.candidate}·${value.ordinaryPattern.source}）`,
      ...(specialParts.length ? [specialParts.join('；')] : []),
    ].filter(Boolean).join('；');
    const climateLine = `取用与调候：基础有利${value.usefulBaseline.favorable.join('、') || '中和随运调衡'}、不利${value.usefulBaseline.unfavorable.join('、') || '随岁运偏颇防忌'}；${summarizeClimate(value.climate)}；${summarizeClimateDecision(value.climateDecision)}。`;
    const ziweiHeaderLine = `紫微骨架：命宫${value.ziwei.soulBranch}、身宫${value.ziwei.bodyBranch}、命主${value.ziwei.soul}、身主${value.ziwei.body}、${value.ziwei.fiveElementsClass}。${difference}`;
    return `【双系统盘面】\n${baziHeaderLine}\n${climateLine}\n${ziweiHeaderLine}\n\n${body}\n\n【紫微相关宫位的本命宫干四化】\n${formatNatalFlying(relevantPalaces)}`;
  };
  let facts: string;
  if (data.alignment.kind === 'exact') facts = describe();
  else if (selected !== undefined) {
    const item = data.alignment.candidates[selected];
    facts = `【合参出生候选 ${selected}】\nUTC ${new Date(item.startTimestamp).toISOString()} 至 ${new Date(item.endTimestamp).toISOString()}（不含终点）；八字候选 ${item.baziIndex}、紫微候选 ${item.ziweiIndex}。该区间并非确定出生时刻。\n\n${describe(selected)}`;
  } else {
    const rows = data.alignment.candidates.map((item, index) => {
      const value = view(index), pillars = (Object.keys(labels) as Position[]).map((key) => value.pillars[key].ganZhi).join(' ');
      return `候选 ${index}：UTC ${new Date(item.startTimestamp).toISOString()} 至 ${new Date(item.endTimestamp).toISOString()}（不含终点），UTC${item.timezone >= 0 ? '+' : ''}${item.timezone}；八字${pillars}，旺衰模型${value.strength.status}，普通取格候选${value.ordinaryPattern.candidate}，化气${value.transformation ? `${value.transformation.pattern}（${value.transformation.status}）` : '未见日干配合'}，曲直${value.quzhi ? `${value.quzhi.route}（${value.quzhi.status}）` : '未命中'}，从儿${value.conger?.route ? `${value.conger.route}（${value.conger.status}）` : '未命中'}，从财优先${value.conger?.competingWealth ?? '未命中'}，已核算路线优先${value.patternOverview.pattern}，基础有利${value.usefulBaseline.favorable.join('、') || '中和随运调衡'}、不利${value.usefulBaseline.unfavorable.join('、') || '随岁运偏颇防忌'}；${summarizeClimate(value.climate)}；${summarizeClimateDecision(value.climateDecision)}；紫微命宫${value.ziwei.soulBranch}、身宫${value.ziwei.bodyBranch}、${value.ziwei.fiveElementsClass}。${topic ? `\n${describe(index)}` : ''}`;
    });
    facts = `【出生时间交集】\n共 ${rows.length} 段，只组合实际时间重叠的八字与紫微候选；不能将任一候选当作确定出生时刻，精确起运和岁运未计算。\n${rows.join('\n')}\n完整双盘见结构化结果；用 candidateIndex 选择一个交集候选查看十项主题证据。`;
  }
  const bzSchools = options?.baziSchools?.map((school) => `${baziSchools[school].label}：${baziSchools[school].task}`).join('\n');
  const zwSchools = options?.ziweiSchools?.map((school) => ziweiSchools[school]).join('\n');
  const useful = data.alignment.kind === 'exact' ? `${summarizeUsefulStrategy(view().usefulStrategy)}\n${formatUsefulGod(view().usefulGod, { compact: detail !== 'professional' })}` : selected !== undefined ? `${summarizeUsefulStrategy(view(selected).usefulStrategy)}\n${formatUsefulGod(view(selected).usefulGod, { compact: detail !== 'professional' })}` : data.alignment.candidates.map((_, index) => `候选 ${index}：${summarizeUsefulStrategy(view(index).usefulStrategy)}；用神裁定${view(index).usefulGod.incrementStatus}（主用${view(index).usefulGod.useful}、喜${view(index).usefulGod.favorableWuxing.join('、') || '中和随运调衡'}、忌${view(index).usefulGod.unfavorableWuxing.join('、') || '随岁运偏颇防忌'}）`).join('\n');
  const patternEvidence = data.alignment.kind === 'exact' ? formatPatternEvidence(view().patternEvidence) : selected !== undefined ? formatPatternEvidence(view(selected).patternEvidence) : '格局透干根气按各出生候选分别保存在结构化结果；选择候选后可展开。';
  const formatShenshaCompact = (s: ReturnType<typeof view>['shensha']) =>
    detail === 'professional'
      ? formatBaziShensha(s)
      : `${formatBaziShenshaHits(s, false)}${s.unavailable.length ? `\n${s.unavailable.map((item) => item.name).join('、')}因未提供性别未计算。` : ''}`;
  let shensha: string;
  if (data.alignment.kind === 'exact') shensha = formatShenshaCompact(view().shensha);
  else if (selected !== undefined) shensha = formatShenshaCompact(view(selected).shensha);
  else {
    const parts = partitionBaziShensha(data.alignment.candidates.map((_, index) => view(index).shensha));
    const withBasis = detail === 'professional';
    shensha = `各候选共同：${formatBaziShenshaHits(parts.common, withBasis, '没有共同命中项')}\n各候选仅列与共同项的差异：\n${parts.differences.map((item, index) => `候选 ${index}：${formatBaziShenshaHits(item, withBasis, '无额外命中')}`).join('\n')}\n${withBasis ? `${parts.common.rule}\n` : ''}${parts.common.limitation}`;
  }
  const timingShensha = (!topic || topic === 'timing') && data.alignment.kind === 'exact' && bazi.located
    ? formatFortuneShensha(bazi.located.shensha, ['dayun', 'year', 'month', 'day', 'hour'], detail === 'professional') : '';
  const activeCorroboration = data.alignment.kind === 'exact'
    ? data.corroboration
    : selected !== undefined
      ? (selected === data.input.prompt?.candidateIndex && data.corroboration
          ? data.corroboration
          : evaluateBaziZiweiCorroboration(
              bazi.unknown!.segments[data.alignment.candidates[selected].baziIndex],
              ('unknown' in ziwei ? ziwei.unknown.candidates[data.alignment.candidates[selected].ziweiIndex].chart : ziwei),
            ))
      : undefined;
  const corroborationText = activeCorroboration
    ? formatCorroborationSection(activeCorroboration)
    : '跨盘互证条件按各出生候选分别核验；选择候选后可展开。';
  const crossSystemBalanceText = activeCorroboration
    ? formatCrossSystemBalanceSection(activeCorroboration, { compact: detail !== 'professional' })
    : '跨体系同向共振与分歧制衡按各出生候选分别核验；选择候选后可展开。';
  const classics = options?.includeClassics
    ? (() => {
        const views = data.alignment.kind === 'exact'
          ? [view()]
          : selected !== undefined
            ? [view(selected)]
            : data.alignment.candidates.map((_, index) => view(index));
        const listsByCandidate = views.map((v) => dedupeExcerpts([
          ...selectBaziClassics(
            v.pillars.day.gan,
            v.patternOverview.pattern || v.ordinaryPattern.candidate,
            v.pillars.month.zhi,
            {
              climateApplicability: v.climate.applicability,
              climateMissingInputs: [...new Set(v.climate.candidates.flatMap((c) => c.missingInputs))],
              climateConflicts: v.climateDecision.conflicts.map(
                (id) => v.climate.candidates.find((c) => c.id === id)?.label ?? '调候候选存在冲突',
              ),
              patternStatus: v.patternEvidence.decision?.status,
              patternReason: v.patternEvidence.decision?.reason,
              schools: options.baziSchools?.map((s) => baziSchools[s].label),
              isUnknownTime: data.alignment.kind !== 'exact',
            },
          ),
          ...selectZiweiClassicsForPalaces(v.ziwei.palaces, {
            schools: options.ziweiSchools,
            isUnknownTime: data.alignment.kind !== 'exact',
          }),
        ]));
        const selectedExcerpts = listsByCandidate.length <= 1
          ? (listsByCandidate[0] ?? [])
          : (() => {
              const keyOf = (e: { book: string; chapter?: string; title: string; quote: string }) =>
                `${e.book}::${e.chapter ?? ''}::${e.title}::${e.quote}`;
              const common = new Set(listsByCandidate[0].map(keyOf));
              for (const list of listsByCandidate.slice(1)) {
                const keys = new Set(list.map(keyOf));
                for (const k of common) {
                  if (!keys.has(k)) common.delete(k);
                }
              }
              return listsByCandidate[0].filter((e) => common.has(keyOf(e)));
            })();
        return formatClassicExcerpts(selectedExcerpts, '典籍片段', { showEmptyNote: true });
      })()
    : '';
  const digestPayload = activeCorroboration && activeCorroboration !== data.corroboration
    ? { ...data, corroboration: activeCorroboration, ...(selected !== undefined ? { selectedCandidateIndex: selected } : {}) }
    : selected !== undefined
      ? { ...data, selectedCandidateIndex: selected }
      : data;
  const situationLines = buildMethodSituationDigest('bazi-ziwei', digestPayload, question);
  const calendarWarnings = data.limitations.filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const text = [
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    calendarWarnings.length ? `【历法差异】\n${calendarWarnings.join('\n')}` : '',
    facts,
    `【八字本命神煞】\n${shensha}`,
    timingShensha ? `【八字岁运神煞】\n${timingShensha}` : '',
    `【八字取用条件候选】\n${useful}`,
    detail === 'professional' ? `【八字格局根气条件】\n${patternEvidence}` : '',
    ...(detail === 'professional'
      ? [
          `【跨盘互证条件】\n${corroborationText}`,
          `【跨体系同向共振与分歧制衡】\n${crossSystemBalanceText}`,
        ]
      : [
          `【跨体系互证与制衡】\n${activeCorroboration ? `${corroborationText}\n${crossSystemBalanceText}` : '跨盘互证与制衡按各出生候选分别核验；选择候选后可展开。'}`,
        ]),
    bzSchools ? `【八字口径】\n${bzSchools}` : '',
    zwSchools ? `【紫微口径】\n${zwSchools}` : '',
    classics,
    topic === 'wellbeing' ? '【安全边界】\n传统取象不能替代医疗判断。' : '',
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text };
}
export function buildBaziZiweiPromptMeta(data: Data): PromptMeta {
  const uncertainTime = data.alignment.kind !== 'exact';
  return {
    uncertainTime,
    hasExactCrossBalance: !uncertainTime && isExactCrossBalance(data.corroboration),
    isPaginated: false,
    hasTiming: Boolean(
      data.charts.bazi.located
      || ('reference' in data.charts.ziwei && data.charts.ziwei.reference)
      || ('unknown' in data.charts.ziwei && data.charts.ziwei.unknown.candidates.some((c) => Boolean(c.chart.reference))),
    ),
  };
}
export async function baziZiweiIndependent(input: Input, context?: RuntimeContext) {
  const data = await calculateData(input, context);
  return {
    data,
    summary: { title: '八字紫微合参', lines: [data.alignment.kind === 'exact' ? '两盘共用精确出生瞬时' : `出生时间交集：${data.alignment.candidates.length} 段`, `主题：${baziZiweiThemes.length} 项`] },
    prompt: render(data, input.question, input.prompt),
    promptMeta: buildBaziZiweiPromptMeta(data),
  };
}
export async function promptForSavedBaziZiweiIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const fallback = repromptFallbackOptions(source.prompt);
  const expected = await calculateData(source, context);
  assertSavedSnapshotMatch(data, expected, '八字紫微合参与出生资料不一致。', 1e-9);
  return { ...render(expected, question, options ?? fallback), promptMeta: buildBaziZiweiPromptMeta(expected) };
}
