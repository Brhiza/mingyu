import { qimenPointSnapshotSchema, rangeBranchesSchema } from '../reprompt/contract';
import { fromZodError } from '../domain-error';
import { estimateYingQi } from './qimen/ying-qi';
import { resolveQimenMatterFocus } from './situation-digest/qimen';
import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import { computeQimen } from './qimen/compute';
import { analyzeQimenEvidence, buildQimenStarDoorStateSummary, getQimenActiveSpecialConditionText } from './qimen/evidence';
import { formatQimenPatternRelations } from './qimen/patterns';
import type { QimenData } from './qimen/types';
import type { qimenInput } from '../schema';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt-selection';
import { evaluateQimenSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { generateQimenRange, type QimenRange } from './qimen/range';
import reference from './qimen-reference.json';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  selectQimenClassics,
  type ReferenceClassicEntry,
} from './classics';
import { createTimezoneOffsetReader, formatFixedTimezoneOffset } from './huangji/civil-time';
import { buildMethodSituationDigest } from './situation-digest';
import { isPreGregorianReformUtc } from './calendar';
import { withLegacyQimenDayOfficer } from './qimen/seasonality';
import { isKe } from './ganzhi-foundation';
import { QIMEN_PUNISHMENTS, doorElements, getTianPanStems, hasTianPanStar, hasTianPanStem, stemTombs } from './qimen/palace';
import { getDunJiaStem, isLegacyQimenWithoutHiddenStems, stripQimenHiddenStems } from './qimen/layout';

type Input = z.infer<typeof qimenInput>;
type Options = Input['prompt'];
const scopes = { hour: 'hourly', day: 'daily', month: 'monthly', year: 'yearly' } as const;

function seasonalityText(data: QimenData) {
  const season = data.seasonality;
  if (!season || !['hour', 'day'].includes(data.scope ?? '')) return '';
  return `实际节气${season.currentJieQi}；定局${data.timeInfo.juTerm || data.timeInfo.solarTerm}${data.timeInfo.epoch}；季节五行${season.seasonalElement}；日干${season.dayStem}属${season.dayElement}，${season.seasonRelationDescription}；月相${season.lunarPhase}（${season.lunarPhaseDetail}）；建除${season.dayOfficer}（${season.dayOfficerFortuneLabel}）；四柱互动${season.ganzhiInteractions.map((item) => item.description).join('、') || '未检出明确合冲刑害'}`;
}

async function canonicalChart(data: QimenData & { pointSnapshotTime?: unknown }) {
  if (!data || !Number.isSafeInteger(data.timestamp) || !['hour', 'day', 'month', 'year'].includes(data.scope ?? '') ||
      !['zhuanpan', 'feipan'].includes(data.method ?? '') || !Number.isInteger(data.timezoneOffsetMinutes)) {
    throw new Error('奇门结果缺少有效时间、层级、时区或排盘方式。');
  }
  if ((!data.civilTime && data.timezoneOffsetMinutes !== 480) ||
      (['hour', 'day'].includes(data.scope!) && !['chaibu', 'zhirun', 'maoshan'].includes(data.juMethod ?? '')) ||
      (['month', 'year'].includes(data.scope!) && data.juMethod !== undefined) ||
      (data.centerPalace !== undefined && !['kun2', 'yang-gen8-yin-kun2'].includes(data.centerPalace)) ||
      (data.feipanMode !== undefined && (data.method !== 'feipan' || !['star-only', 'all-fly'].includes(data.feipanMode)))) {
    throw new Error('奇门结果包含当前入口不支持的排盘设置。');
  }
  const context = data.timeContext;
  if (data.civilTime && context) throw new Error('奇门结果不能同时使用地方时与真太阳时。');
  if (data.civilTime && (typeof data.civilTime !== 'object' || Array.isArray(data.civilTime) ||
      (data.civilTime.timezone === undefined) === (data.civilTime.timeZoneId === undefined) ||
      (data.civilTime.timezone !== undefined && (typeof data.civilTime.timezone !== 'number' || !Number.isFinite(data.civilTime.timezone))) ||
      (data.civilTime.timeZoneId !== undefined && (typeof data.civilTime.timeZoneId !== 'string' || !data.civilTime.timeZoneId.trim())))) throw new Error('奇门地方时区配置无效。');
  if (context && (context.standard !== 'true-solar' || !Number.isSafeInteger(context.referenceTimestamp) || !Number.isFinite(context.longitude) || context.longitude < -180 || context.longitude > 180 || data.termReferenceTimestamp !== context.referenceTimestamp)) throw new Error('真太阳时结果缺少有效的实际占时或经度。');
  if (!context && data.termReferenceTimestamp !== undefined) throw new Error('奇门结果缺少真太阳时设置。');
  const settings = { method: data.method, ...(data.feipanMode ? { feipanMode: data.feipanMode } : {}), scope: data.scope, juMethod: data.juMethod, ...(data.centerPalace ? { centerPalace: data.centerPalace } : {}), ...(context ? { timeStandard: 'true-solar' as const, longitude: context.longitude } : data.civilTime ? { timeStandard: 'civil' as const, ...data.civilTime } : {}) };
  const refTimestamp = context?.referenceTimestamp ?? data.timestamp;
  const expected = await computeQimen(new Date(refTimestamp), settings);
  const { evidenceAnalysis: _savedEvidence, pointSnapshotTime: _savedTime, ...saved } = data;
  const matchesCanonical = (candidate: typeof expected) => {
    const compare = (target: typeof expected) => {
      const { evidenceAnalysis: _expectedEvidence, ...canonical } = target;
      const isLegacyWithoutHiddenStems = isLegacyQimenWithoutHiddenStems(saved.jiuGongGe);
      return isLegacyWithoutHiddenStems
        ? sameJsonValue(
            stripQimenHiddenStems(saved as unknown as { jiuGongGe: ReadonlyArray<Record<string, unknown>> }),
            stripQimenHiddenStems(canonical as unknown as { jiuGongGe: ReadonlyArray<Record<string, unknown>> }),
          )
        : sameJsonValue(saved, canonical);
    };
    if (compare(candidate)) return true;
    return Boolean(saved.seasonality && candidate.seasonality && compare(withLegacyQimenDayOfficer(candidate)));
  };
  // Results are JSON values at the HTTP/MCP boundary; normalize optional undefined
  // fields before comparing so a serialized saved chart has the same semantics.
  if (!matchesCanonical(expected)) {
    if (isPreGregorianReformUtc(refTimestamp)) {
      let legacyExpected: typeof expected | undefined;
      try {
        legacyExpected = await computeQimen(new Date(refTimestamp), settings, true, true);
      } catch {
        legacyExpected = undefined;
      }
      if (legacyExpected && matchesCanonical(legacyExpected)) return legacyExpected;
    }
    throw new Error('奇门盘面与起局时间和排盘设置不一致。');
  }
  return expected;
}

const QIMEN_INNER_YANG = new Set([1, 8, 3, 4]);
const QIMEN_INNER_YIN = new Set([9, 2, 7, 6]);
function collectQimenFourHarms(data: QimenData) {
  const harms: string[] = [];
  const voidSet = new Set((data.voidPalaces ?? []).map((v) => v.palace));
  let hasMenPo = false;
  let hasRuMu = false;
  let hasJiXing = false;
  let hasYinTombVariantPalace = false;
  const harmGongs = new Set<number>();

  for (const p of data.jiuGongGe) {
    if (p.gong === 5) continue;
    const tags: string[] = [];
    const stems = getTianPanStems(p);
    for (const stem of stems) {
      if (QIMEN_PUNISHMENTS[stem] === p.gong) {
        hasJiXing = true;
        tags.push(stem === p.tianPan.companionStem ? `寄干${stem}击刑` : '击刑');
      }
      const tombInfo = stemTombs[stem];
      if (tombInfo && tombInfo.palace === p.gong) {
        hasRuMu = true;
        const prefix = stem === p.tianPan.companionStem ? `天盘寄干${stem}` : `天盘${stem}`;
        tags.push(`${prefix}入墓(${tombInfo.branch})`);
      }
      if ((stem === '乙' && (p.gong === 2 || p.gong === 6)) || (stem === '辛' && (p.gong === 8 || p.gong === 4))) {
        hasYinTombVariantPalace = true;
      }
    }
    if (voidSet.has(p.gong)) tags.push('旬空');
    const doorEl = p.renPan.door ? doorElements[p.renPan.door] : undefined;
    if (doorEl && p.element && isKe(doorEl, p.element)) {
      hasMenPo = true;
      tags.push(`${p.renPan.door}门迫`);
    }
    if (tags.length) {
      harmGongs.add(p.gong);
      harms.push(`${p.name}（${tags.join('＋')}）`);
    }
  }

  return { harms, hasMenPo, hasRuMu, hasJiXing, hasYinTombVariantPalace, harmGongs };
}

function buildQimenInnerOuterAndFourHarmsSummary(data: QimenData): string {
  const innerSet = data.isYangDun ? QIMEN_INNER_YANG : QIMEN_INNER_YIN;
  const isInner = (gong: number) => innerSet.has(gong);
  const zhiFuPalace = data.jiuGongGe.find((p) => p.gong !== 5 && hasTianPanStar(p, data.zhiFu));
  const zhiShiPalace = data.jiuGongGe.find((p) => p.gong !== 5 && p.renPan.door === data.zhiShi);

  const scopeParts: string[] = [];
  if (zhiFuPalace) {
    scopeParts.push(`值符${data.zhiFu}落${zhiFuPalace.name}（${isInner(zhiFuPalace.gong) ? '内盘·主近主快' : '外盘·主远主慢'}）`);
  }
  if (zhiShiPalace) {
    scopeParts.push(`值使${data.zhiShi}落${zhiShiPalace.name}（${isInner(zhiShiPalace.gong) ? '内盘·主近主快' : '外盘·主远主慢'}）`);
  }
  let paceHint = '';
  if (zhiFuPalace && zhiShiPalace) {
    const fIn = isInner(zhiFuPalace.gong);
    const sIn = isInner(zhiShiPalace.gong);
    paceHint = fIn && sIn ? '（符使俱在内盘，事偏近、应期偏快）' : !fIn && !sIn ? '（符使俱在外盘，事偏远、宜防拉长周期）' : '（符使一内一外，主过程有缓急转折或异地联动）';
  }

  const { harms, hasYinTombVariantPalace } = collectQimenFourHarms(data);
  const tombVariantNote = hasYinTombVariantPalace
    ? '- 入墓流派口径注：本盘入墓与格局引擎统一采用《奇门遁甲统宗》口径（乙癸坤2未、丙戊乾6戌、丁己庚辛艮8丑、壬巽4辰）；阴干逆行长生别派作乙入乾6(戌)、辛入巽4(辰)，涉及乙/辛宫位时须注明流派口径。'
    : '';

  return [
    scopeParts.length ? `- 内外盘与节奏：${scopeParts.join('；')}${paceHint}。` : '',
    harms.length ? `- 九宫四害分级核查（门迫/击刑/入墓/旬空）：${harms.join('；')}。` : '- 九宫四害核查：未见明显门迫/击刑/入墓叠加宫。',
    tombVariantNote,
  ]
    .filter(Boolean)
    .join('\n');
}

function collectQimenFocalClassicInputs(data: QimenData, schools?: string[]) {
  const { hasMenPo, hasRuMu, hasJiXing, harmGongs } = collectQimenFourHarms(data);
  const focalGongs = new Set<number>();
  const dayEffective = data.ganzhi.day ? getDunJiaStem(data.ganzhi.day) : '';
  const hourEffective = data.ganzhi.hour ? getDunJiaStem(data.ganzhi.hour) : '';

  for (const p of data.jiuGongGe) {
    if (p.gong === 5) continue;
    if (
      hasTianPanStar(p, data.zhiFu)
      || p.renPan.door === data.zhiShi
      || (dayEffective && hasTianPanStem(p, dayEffective))
      || (hourEffective && hasTianPanStem(p, hourEffective))
      || harmGongs.has(p.gong)
    ) {
      focalGongs.add(p.gong);
    }
  }
  for (const pattern of data.classicPatterns ?? []) {
    for (const g of pattern.palaces ?? []) {
      if (g !== 5) focalGongs.add(g);
    }
  }

  const focalPalaces = data.jiuGongGe.filter((p) => p.gong !== 5 && focalGongs.has(p.gong));
  const corePalaces = data.jiuGongGe.filter(
    (p) =>
      p.gong !== 5
      && (hasTianPanStar(p, data.zhiFu)
        || p.renPan.door === data.zhiShi
        || (dayEffective && hasTianPanStem(p, dayEffective))
        || (hourEffective && hasTianPanStem(p, hourEffective))),
  );
  const deities = [...new Set(corePalaces.map((p) => p.shenPan.god).filter(Boolean))];
  const stemPairs = [...new Set(
    focalPalaces.flatMap((gong) => {
      const di = gong.diPan.stem;
      if (!di) return [];
      return getTianPanStems(gong).map((tian) => `${tian}+${di}`);
    }),
  )];
  const hitPatterns = [
    ...(data.patternTags ?? []),
    ...(data.classicPatterns ?? []).map((p) => p.name),
  ];

  return {
    zhiFu: data.zhiFu,
    zhiShi: data.zhiShi,
    deities,
    stemPairs,
    hitPatterns,
    hasMenPo,
    hasRuMu,
    hasJiXing,
    schools,
  };
}

function withCandidateTiming(data: QimenData, timing: ReturnType<typeof estimateYingQi> | undefined): QimenData {
  return { ...data, evidenceAnalysis: {
    ...(data.evidenceAnalysis ?? analyzeQimenEvidence(data)),
    candidateTriggers: timing?.candidateTriggers ?? [],
    ...(timing ? { timingBoundary: timing.boundary } : {}),
  } };
}

function buildPrompt(data: QimenData, question: string, options: Options, now: string) {
  const evidence = data.evidenceAnalysis ?? analyzeQimenEvidence(data);
  const selection = resolvePromptSelection('qimen', options, scopes[data.scope!]);
  const schools = formatSchoolGuidance(options?.schools, reference.schools, {
    multiNote: '多口径合参：分别依据各口径分析，再比较共同点、分歧及其对应盘面依据。',
  });
  const schoolAlgorithmsText = formatSchoolAlgorithmSection(evaluateQimenSchoolAlgorithms(data, options?.schools));
  const hasMenPo = data.jiuGongGe.some(
    (p) => p.gong !== 5 && p.renPan.door && doorElements[p.renPan.door] && isKe(doorElements[p.renPan.door], p.element),
  );
  const hasGongPo = data.jiuGongGe.some(
    (p) => p.gong !== 5 && p.renPan.door && doorElements[p.renPan.door] && isKe(p.element, doorElements[p.renPan.door]),
  );
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'qimen-yin-yang-dun-and-palaces') {
            const matched = Boolean(
              data.jiuGongGe.length === 9 && data.zhiFu && data.zhiShi && Number.isFinite(data.juShu),
            );
            return {
              matched,
              matchedCondition: `${data.isYangDun ? '阳遁' : '阴遁'}${data.juShu}局九宫排布完整，值符${data.zhiFu}、值使${data.zhiShi}`,
            };
          }
          if (entry.id === 'qimen-door-palace-control') {
            const hits = [hasMenPo ? '门迫（门克宫）' : '', hasGongPo ? '宫迫（宫克门）' : ''].filter(Boolean);
            return {
              matched: hits.length > 0,
              matchedCondition: `本盘实测命中${hits.join('、')}`,
            };
          }
          return false;
        },
        '经典依据',
      )
    : '';
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectQimenClassics(collectQimenFocalClassicInputs(data, options?.schools)),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const special = getQimenActiveSpecialConditionText(data);
  const season = seasonalityText(data);
  const setupRuleLine = evidence.ruleSourceFacts[0]?.promptText ?? '';
  const starDoorStateLine = buildQimenStarDoorStateSummary(data);
  const concisePatterns = data.patternTags?.length
    ? [`全局格局标签：${data.patternTags.join('、')}`]
    : [];
  const patternRelationsText = [
    formatQimenPatternRelations(data),
    buildQimenInnerOuterAndFourHarmsSummary(data),
  ]
    .filter(Boolean)
    .join('\n');
  const filteredCounters = evidence.counterEvidenceFacts
    .map((item) => item.promptText)
    .filter((text) => !/同宫，宜防阻力、口舌或反复。$/u.test(text));
  const actionableDirections = evidence.directionFacts.filter((item) => item.kind !== '候选宫方位');
  const matterFocus = resolveQimenMatterFocus(
    question,
    data.jiuGongGe,
    data.voidBranches,
    data.zhiFu,
    data.ganzhi,
  );
  const fu = data.jiuGongGe.find((palace) => hasTianPanStar(palace, data.zhiFu))?.gong;
  const shi = data.jiuGongGe.find((palace) => palace.renPan.door === data.zhiShi)?.gong;
  const timingPalace = matterFocus.primaryPalace ?? fu;
  const timingVoid = (data.voidPalaces ?? []).filter((v) => v.palace === timingPalace).map((v) => v.branch);
  const timing = fu && shi ? estimateYingQi({
    isYangDun: data.isYangDun, zhiFuLandingPalace: fu, zhiShiLandingPalace: shi,
    isFuyin: Boolean(data.patternTags?.some((tag) => tag.endsWith('伏吟'))),
    isFanyin: Boolean(data.patternTags?.some((tag) => tag.endsWith('反吟'))),
    hasHorse: Boolean(data.horseStar && (data.horseStar.palace === timingPalace || data.horseStar.palace === shi)),
    hasVoid: timingVoid.length > 0, classicPatterns: data.classicPatterns ?? [], voidBranches: timingVoid,
  }, { chart: data, yongShenPalace: matterFocus.primaryPalace }) : undefined;
  const digestLines = buildMethodSituationDigest('qimen', data, question);
  const sections = [
    '【传统依据】\n按本次排盘层级和定局方法确定九宫；先结合问题确定主体、事项用神与主客，再以门星神、天地盘干及实际命中格局取证。',
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    matterFocus.text,
    data.timeContext
      ? `【时间】\n实际起局：${new Date(data.timeContext.referenceTimestamp).toISOString()}；真太阳时钟表：${new Date(data.timestamp + 8 * 3_600_000).toISOString().slice(0, 19)}（按北京时间钟表口径校正）；经度 ${data.timeContext.longitude}°，经度修正 ${data.timeContext.longitudeCorrectionMinutes.toFixed(3)} 分钟，均时差 ${data.timeContext.equationOfTimeMinutes.toFixed(3)} 分钟，合计 ${data.timeContext.totalCorrectionMinutes.toFixed(3)} 分钟。节气及年月按实际起局瞬时确定，日时按真太阳时确定；提示词时间：${now}。`
      : `【时间】\n起局：${new Date(data.timestamp).toISOString()}；历法时区 UTC${formatFixedTimezoneOffset(data.timezoneOffsetMinutes! / 60)}${data.civilTime?.timeZoneId ? `（${data.civilTime.timeZoneId}）` : ''}；提示词时间：${now}。`,
    `【起局与规则】\n${evidence.calculationEvidenceFacts.map((fact) => fact.promptText).join('；')}${setupRuleLine ? `\n${setupRuleLine}` : ''}`,
    special ? `【特殊条件】\n${special}` : '',
    season ? `【节令背景】\n${season}` : '',
    data.seasonality?.lunarDateWarning ? `【历法差异】\n${data.seasonality.lunarDateWarning}` : '',
    `【九宫】\n${evidence.palaceFacts.map((item) => item.promptText).join('\n')}${starDoorStateLine ? `\n${starDoorStateLine}` : ''}`,
    concisePatterns.length ? `【盘面格局】\n${concisePatterns.join('\n')}` : '',
    `【格局叠加与吉凶制衡关系】\n${patternRelationsText}`,
    evidence.relations.length ? `【候选宫间关系】\n${evidence.relations.map((item) => item.promptText).join('；')}` : '',
    filteredCounters.length ? `【反证】\n${filteredCounters.join('；')}` : '',
    evidence.timingFacts.length ? `【应期条件】\n${evidence.timingFacts.map((item) => item.promptText).join('；')}` : '',
    timing ? ['【候选应期触发】', ...timing.candidateTriggers.map((trigger) => trigger.condition), timing.boundary].join('\n') : '',
    actionableDirections.length ? `【方位条件】\n${actionableDirections.map((item) => item.promptText).join('；')}` : '',
    selection ? `【解读选择】\n${selection.section}` : '',
    schools,
    schoolAlgorithmsText,
    classics,
    classicExcerpts,
    `【任务】\n围绕问题先明确主体、事项用神和主客身份，逐宫核验门星神、天地盘干、空亡马星及命中格局；列出支持、反证、成立条件与现实核验点。${selection ? `\n${selection.task}` : ''}`,
    `【问题】\n${question}`,
  ].filter(Boolean);
  const user = sections.join('\n\n');
  return { text: user, timing };
}

function rangePrompt(range: QimenRange, question: string, options: Options, now: string) {
  const civil = range.input.qimen.timeStandard === 'civil', zone = range.input.qimen.timeZoneId;
  const readOffset = civil && zone ? createTimezoneOffsetReader(zone) : undefined;
  const format = (timestamp: number) => {
    const offset = civil ? readOffset ? readOffset(timestamp) : range.input.qimen.timezone! : 8;
    return `${new Date(timestamp + offset * 3_600_000).toISOString().slice(0, 19).replace('T', ' ')}（${civil ? `UTC${formatFixedTimezoneOffset(offset)}${zone ? `，${zone}` : ''}` : '北京时间'}）`;
  };
  const branches: QimenRange['branches'] = [];
  const sections = range.branches.map((branch, index) => {
    const prompt = buildPrompt(branch.data, question, options, now);
    branches.push({ ...branch, data: withCandidateTiming(branch.data, prompt.timing) });
    const phase = branch.data.scope === 'hour' || branch.data.scope === 'day'
      ? `月相起止采样：${format(branch.moonPhaseEvidence.start.utcTimestamp)} ${branch.moonPhaseEvidence.start.eightPhaseName}，照明 ${branch.moonPhaseEvidence.start.illuminationPercent.toFixed(3)}%；${format(branch.moonPhaseEvidence.end.utcTimestamp)} ${branch.moonPhaseEvidence.end.eightPhaseName}，照明 ${branch.moonPhaseEvidence.end.illuminationPercent.toFixed(3)}%；月相连续变化，采样值只代表所标注时刻。`
      : '';
    return [`【分支 ${index + 1}】\n${format(branch.startTimestamp)} 至 ${format(branch.endTimestamp)}（起点含、终点不含）`, phase, prompt.text].filter(Boolean).join('\n');
  });
  const standard = range.input.qimen.timeStandard === 'true-solar' ? `真太阳时（经度 ${range.input.qimen.longitude}°）` : range.input.qimen.timeStandard === 'civil' ? `地方民用时（${range.source.timezone}）` : '北京时间';
  const text = [`【时间范围】\n${format(range.source.startTimestamp)} 至 ${format(range.source.endTimestamp)}（起点含、终点不含）；按${standard}的时辰、日界及实际瞬时的节气、节令阶段切分，共 ${range.branches.length} 段。`, ...sections, '【范围任务】\n分别分析每个分支的共同点和差异，结论须标明适用时间段；不将任一分支当作整个范围的确定结果。'].join('\n\n');
  return { text, branches };
}

function withoutCachedEvidence(range: QimenRange, stripHiddenStems = false) {
  return {
    ...range,
    branches: range.branches.map((branch) => {
      const { evidenceAnalysis: _evidence, ...data } = branch.data;
      return {
        ...branch,
        data: stripHiddenStems
          ? stripQimenHiddenStems(data as unknown as { jiuGongGe: ReadonlyArray<Record<string, unknown>> })
          : data,
      };
    }),
  };
}

const savedRangeBranches = rangeBranchesSchema(qimenPointSnapshotSchema);

async function canonicalRange(value: unknown, input: Input): Promise<QimenRange> {
  if (!value || typeof value !== 'object') throw new Error('奇门范围结果无效。');
  const data = value as QimenRange;
  if (data.kind !== 'range' || !data.input) throw new Error('奇门范围结果缺少原始输入。');
  const branches = savedRangeBranches.safeParse(data.branches);
  if (!branches.success) throw fromZodError(branches.error, ['result', 'data', 'branches']);
  if (!input.range) throw new Error('奇门范围结果缺少有效区间。');
  const expected = await generateQimenRange(input.range, input.qimen);
  const isLegacyWithoutHiddenStems = data.branches.length > 0
    && data.branches.every((branch) => isLegacyQimenWithoutHiddenStems(branch?.data?.jiuGongGe));
  const savedClean = withoutCachedEvidence(data, isLegacyWithoutHiddenStems);
  const matchesRange = (candidate: QimenRange) => {
    if (sameJsonValue(savedClean, withoutCachedEvidence(candidate, isLegacyWithoutHiddenStems))) return true;
    return sameJsonValue(savedClean, withoutCachedEvidence({
      ...candidate,
      branches: candidate.branches.map((branch) => ({ ...branch, data: withLegacyQimenDayOfficer(branch.data) })),
    }, isLegacyWithoutHiddenStems));
  };
  if (!matchesRange(expected)) {
    if (isPreGregorianReformUtc(Date.parse(input.range.start))) {
      let legacyExpected: QimenRange | undefined;
      try {
        legacyExpected = await generateQimenRange(input.range, input.qimen, true);
      } catch {
        legacyExpected = undefined;
      }
      if (legacyExpected && matchesRange(legacyExpected)) return legacyExpected;
    }
    throw new Error('奇门范围结果与原始输入不一致。');
  }
  return expected;
}

export async function qimen(input: Input, now: string) {
  if (input.range) {
    const data = await generateQimenRange(input.range, input.qimen);
    const summary = { title: '奇门遁甲范围起局', tags: [data.status === 'stable' ? '盘面稳定' : '条件分支', `${data.branches.length} 段`], lines: [...data.branches.map((branch, i) => `分支 ${i + 1}：${new Date(branch.startTimestamp).toISOString()} 至 ${new Date(branch.endTimestamp).toISOString()}（终点不含）；${branch.data.isYangDun ? '阳遁' : '阴遁'}${branch.data.juShu}局，值符${branch.data.zhiFu}，值使${branch.data.zhiShi}`), ...new Set(data.branches.flatMap((branch) => branch.data.seasonality?.lunarDateWarning ? [branch.data.seasonality.lunarDateWarning] : []))] };
    const { branches, ...prompt } = rangePrompt(data, input.question, input.prompt, now);
    return { data: { ...data, branches }, summary, prompt };
  }
  const data = await computeQimen(new Date(input.divinationTime ?? now), input.qimen);
  const evidenceAnalysis = data.evidenceAnalysis ?? analyzeQimenEvidence(data);
  const summary = {
    title: '奇门遁甲排盘结果', tags: [`${data.isYangDun ? '阳遁' : '阴遁'}${data.juShu}局`, `值符：${data.zhiFu}`, `值使：${data.zhiShi}`],
    lines: [...evidenceAnalysis.calculationEvidenceFacts.map((fact) => fact.promptText), ...(data.seasonality?.lunarDateWarning ? [data.seasonality.lunarDateWarning] : [])],
  };
  const { timing, ...prompt } = buildPrompt(data, input.question, input.prompt, now);
  return { data: withCandidateTiming(data, timing), summary, prompt };
}

export async function promptForQimenRange(data: unknown, input: Input, now: string) {
  const range = await canonicalRange(data, input);
  const { text } = rangePrompt(range, input.question, input.prompt, now);
  return { text };
}

export async function promptForQimen(value: unknown, question: string, options: Options, now: string) {
  const { timing: _timing, ...prompt } = buildPrompt(await canonicalChart((value && typeof value === 'object' ? value : {}) as QimenData), question, options, now);
  return prompt;
}
