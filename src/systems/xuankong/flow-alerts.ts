import tables from './data/prompt.json';
import { TOPIC_TO_DOMAIN } from '../../router-model/topic-domain-map';
import { parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import type { calculateXuankongData } from '../xuankong';
import { resolveEffectivePeriod } from './foundation';
import {
  computeAnnualFengShuiSha,
  DOUBLE_STAR_META,
  evaluatePalaceFiveTwoSha,
  isGoodStarTime,
  starTimeliness,
  ZHENG_LING_TABLE,
} from './rules';

export type XuankongData = ReturnType<typeof calculateXuankongData>;
export type FengshuiScenario = 'wealth' | 'academic' | 'love' | 'health';

const YEAR_STAR_TAGS: Record<number, string> = tables.YEAR_STAR_TAGS;

export function formatYearStarTag(star: number, evaluationYun: number): string {
  if (evaluationYun === 9) {
    if (star === 8) return '八白退气';
    if (star === 1) return '一白生气';
    if (star === 2) return '二黑(九运进气·流年仍须防病符)';
  }
  return YEAR_STAR_TAGS[star] ?? '';
}

export const FLOW_EXTRA_BAD_COMBOS: Readonly<Partial<Record<string, { label: string; kind: 'bad' }>>> = {
  '35': { label: '碧黄同宫（木克五黄·病灾是非）', kind: 'bad' },
  '53': { label: '碧黄同宫（木克五黄·病灾是非）', kind: 'bad' },
  '36': { label: '六三金木相战（交剑伤足）', kind: 'bad' },
  '63': { label: '六三金木相战（交剑伤足）', kind: 'bad' },
  '22': { label: '双二黑病符叠临', kind: 'bad' },
  '55': { label: '双五黄重煞叠临', kind: 'bad' },
  '29': { label: '二九火生病符土（须静金泄土，忌红紫与动土）', kind: 'bad' },
  '92': { label: '二九火生病符土（须静金泄土，忌红紫与动土）', kind: 'bad' },
  '27': { label: '二七合火（先天火数助火患兼反生二黑病符土）', kind: 'bad' },
  '72': { label: '二七合火（先天火数助火患兼反生二黑病符土）', kind: 'bad' },
  '47': { label: '四七金木相战（七赤金克四绿木，防口舌文书损）', kind: 'bad' },
  '74': { label: '四七金木相战（七赤金克四绿木，防口舌文书损）', kind: 'bad' },
  '24': { label: '二四木克土（防脾胃母宅失和）', kind: 'bad' },
  '42': { label: '二四木克土（防脾胃母宅失和）', kind: 'bad' },
  '38': { label: '三八木克土（伤小口筋骨与土财）', kind: 'bad' },
  '83': { label: '三八木克土（伤小口筋骨与土财）', kind: 'bad' },
  '48': { label: '四八木克土（伤小口及口舌压抑）', kind: 'bad' },
  '84': { label: '四八木克土（伤小口及口舌压抑）', kind: 'bad' },
};

export const SAN_SHA_SIDE_MAP: Readonly<Record<string, readonly { earth: number; branch: string; label: string; shortTag: string }[]>> = {
  亥子丑: [
    { earth: 6, branch: '亥', label: '西北乾(亥·三煞旁位)', shortTag: '兼三煞亥位' },
    { earth: 8, branch: '丑', label: '东北艮(丑·三煞旁位)', shortTag: '兼三煞丑位' },
  ],
  申酉戌: [
    { earth: 2, branch: '申', label: '西南坤(申·三煞旁位)', shortTag: '兼三煞申位' },
    { earth: 6, branch: '戌', label: '西北乾(戌·三煞旁位)', shortTag: '兼三煞戌位' },
  ],
  巳午未: [
    { earth: 4, branch: '巳', label: '东南巽(巳·三煞旁位)', shortTag: '兼三煞巳位' },
    { earth: 2, branch: '未', label: '西南坤(未·三煞旁位)', shortTag: '兼三煞未位' },
  ],
  寅卯辰: [
    { earth: 8, branch: '寅', label: '东北艮(寅·三煞旁位)', shortTag: '兼三煞寅位' },
    { earth: 4, branch: '辰', label: '东南巽(辰·三煞旁位)', shortTag: '兼三煞辰位' },
  ],
};

/** 判断问题是否属于商业办公场景（单处统一口径，避免三处重复判断）。 */
export function isXuankongOfficeScenario(question = ''): boolean {
  const clean = stripNegatedClauses(stripQuestionBackground(question));
  return !/住宅|主卧|卧室|入户门|居家|客厅|灶位|厨房|睡床/u.test(clean)
    && /办公|公司|工位|办公室|写字楼|商业|商铺|店铺|门店|工作室|厂房|园区/u.test(clean);
}

export function resolveXuankongEvaluationYun(flowYear?: number) {
  return flowYear === undefined ? undefined : resolveEffectivePeriod(flowYear).yun;
}

export function timelinessScore(t: string): number {
  return t === '旺' ? 3 : t === '生' ? 2 : t === '进气' ? 1 : 0;
}

export function earthSetForRole(yun: number, key: 'ling' | 'zhao'): Set<number> {
  const entry = ZHENG_LING_TABLE[yun] ?? ZHENG_LING_TABLE[9]!;
  if (key in entry && typeof (entry as Record<string, unknown>)[key] === 'number') {
    return new Set([(entry as Record<string, number>)[key]!]);
  }
  return yun === 5 && key === 'ling' ? new Set([2, 8]) : new Set();
}

/** 评估照神所在宫是否因流年三八克土而暂禁见水催旺。 */
export function evaluateZhaoPalaceWaterBlock(
  chart: XuankongData['charts'][number],
  evaluationYun: number,
): string {
  const zhaoPalace = chart.palaces.find((p) => earthSetForRole(evaluationYun, 'zhao').has(p.earth));
  if (!zhaoPalace || zhaoPalace.yearStar !== 3 || (zhaoPalace.mountain !== 8 && zhaoPalace.water !== 8)) {
    return '';
  }
  const zhaoWaterTime = starTimeliness(zhaoPalace.water, evaluationYun);
  const zhaoWaterLabel = zhaoWaterTime === '退' ? '退气' : zhaoWaterTime;
  return isGoodStarTime(zhaoWaterTime)
    ? `（⚠️注：本年${zhaoPalace.name}宫叠三八木克土，暂忌见水生木助克，待年星移宫再按照神辅水）`
    : `（⚠️注：本年${zhaoPalace.name}宫叠三八木克土，暂忌见水生木助克；且本宫向星${zhaoPalace.water}在${evaluationYun}运已属${zhaoWaterLabel}，待年星移宫后亦不宜强催动水，以洁净开阔为宜）`;
}

export function lookupBadFlowCombo(a: number, b: number, allowTwoNine = true) {
  const key = `${a}${b}`;
  const m = DOUBLE_STAR_META[key];
  if (m?.kind === 'bad') return m;
  if (!allowTwoNine && (key === '29' || key === '92')) return undefined;
  return FLOW_EXTRA_BAD_COMBOS[key];
}

export function formatPairLabel(pairKey: string, label: string, isOfficeScenario = false): string {
  let out = (pairKey === '37' || pairKey === '73')
    ? label.replace(/穿途/gu, '穿心/叠至')
    : label;
  if (isOfficeScenario) {
    out = out.replace(/伤小口/gu, '损基层团队/新业务');
  }
  return out;
}

/** 九运下仅流二叠原九论凶（流九叠原二因二黑进气暂缓）；一至八运二者均论凶。 */
export function allowsTwoNineFlowCombo(flowStar: number, evaluationYun: number): boolean {
  return flowStar === 2 || evaluationYun !== 9;
}

export function hasFlowDangerInPalace(
  p: XuankongData['charts'][number]['palaces'][number],
  showMonthFlow: boolean,
  showDayFlow: boolean,
  evaluationYun = 9,
): boolean {
  const mStar = showMonthFlow ? p.monthStar : undefined;
  const dStar = showDayFlow ? p.dayStar : undefined;
  if (p.yearStar === 5 || mStar === 5 || dStar === 5) return true;
  if (p.yearStar === 2 || mStar === 2 || dStar === 2) return true;
  for (const flowStar of [p.yearStar, mStar, dStar]) {
    if (flowStar === undefined) continue;
    const allowTwoNine = allowsTwoNineFlowCombo(flowStar, evaluationYun);
    if (lookupBadFlowCombo(flowStar, p.mountain, allowTwoNine) || lookupBadFlowCombo(flowStar, p.water, allowTwoNine)) return true;
  }
  if (p.yearStar !== undefined && mStar !== undefined && lookupBadFlowCombo(mStar, p.yearStar, true)) {
    return true;
  }
  return false;
}

export function formatXuankongCombinationName(
  item: XuankongData['charts'][number]['combinations'][number],
  palaces: XuankongData['charts'][number]['palaces'],
): string {
  if (!item.name.startsWith('单宫') || !item.palaces?.length) return item.name;
  const names = item.palaces.map((key) => {
    const p = palaces.find((x) => x.key === key);
    return p ? (p.direction === '中' && p.name === '中' ? '中宫' : `${p.direction}${p.name}宫`) : key;
  });
  return `${item.name}［${names.join('、')}］`;
}

/** 汇总流年岁方（太岁/岁破/三煞）与五二叠煞禁动土预警，以及流年/流月/流日叠原局与年月互叠组合煞。 */
export function buildXuankongFlowAlerts(
  chart: XuankongData['charts'][number],
  evaluationYun: number,
  flowYear?: number,
  showMonthFlow = true,
  showDayFlow = true,
  isOfficeScenario = false,
): string[] {
  const hasFlowStars = chart.palaces.some((p) => p.yearStar !== undefined || (showMonthFlow && p.monthStar !== undefined));
  if (flowYear === undefined && !hasFlowStars) return [];
  const lines: string[] = [];
  if (flowYear !== undefined) {
    const annual = computeAnnualFengShuiSha(flowYear);
    const diggingWarnings: string[] = [];
    for (const p of chart.palaces) {
      if (p.earth === 5) continue;
      const shaTags = [
        p.earth === annual.taiSui.earth ? '太岁' : '',
        p.earth === annual.suiPo.earth ? '岁破' : '',
        p.earth === annual.sanSha.earth ? '三煞' : '',
      ].filter(Boolean);
      if (!shaTags.length) continue;
      const { hasFive, hasTwo, riskLabels } = evaluatePalaceFiveTwoSha(
        { mountain: p.mountain, water: p.water, year: p.yearStar, month: showMonthFlow ? p.monthStar : undefined, day: showDayFlow ? p.dayStar : undefined },
        evaluationYun,
        'short',
        { ignoreNineYunNatal: true },
      );
      if (hasFive || hasTwo) {
        diggingWarnings.push(`${p.direction}${p.name}宫（${shaTags.join('+')}叠${riskLabels.join('·')}）`);
      }
    }
    const sideShaItems = (SAN_SHA_SIDE_MAP[annual.sanSha.mountains] ?? []).map((s) => s.label).join('、');
    const exactMountainHits = [
      chart.sitMountain === annual.taiSui.branch ? `坐${chart.sitMountain}山正犯太岁` : '',
      chart.facingMountain === annual.taiSui.branch ? `向${chart.facingMountain}山正冲太岁（坐岁破）` : '',
      chart.sitMountain === annual.suiPo.branch ? `坐${chart.sitMountain}山正犯岁破` : '',
      annual.sanSha.mountains.includes(chart.sitMountain) ? `坐${chart.sitMountain}山正犯三煞(${annual.sanSha.mountains})` : '',
      annual.sanSha.mountains.includes(chart.facingMountain) ? `向${chart.facingMountain}山临三煞(${annual.sanSha.mountains})` : '',
    ].filter(Boolean);
    lines.push(
      `流年岁方（${annual.ganZhi}年）：太岁${annual.taiSui.direction}、岁破${annual.suiPo.direction}、正三煞${annual.sanSha.direction}（${annual.sanSha.mountains}；兼及${sideShaItems || annual.sanSha.mountains}）忌动土${exactMountainHits.length ? `；坐向精确逢煞：${exactMountainHits.join('、')}` : ''}${diggingWarnings.length ? `；重煞叠土（严禁动土）：${diggingWarnings.join('、')}` : ''}。`,
    );
  }
  const combosByPalace = new Map<string, string[]>();
  const goodFlowCombos: string[] = [];
  const seen = new Set<string>();
  const pushCombo = (gongLabel: string, earth: number, tag: string, flowLabel: string, text: string) => {
    const key = `${earth}-${tag}-${flowLabel}`;
    if (seen.has(key)) return;
    seen.add(key);
    const list = combosByPalace.get(gongLabel) ?? [];
    list.push(text);
    combosByPalace.set(gongLabel, list);
  };
  for (const p of chart.palaces) {
    const mStar = showMonthFlow ? p.monthStar : undefined;
    const dStar = showDayFlow ? p.dayStar : undefined;
    const gongLabel = p.direction === '中' && p.name === '中' ? '中宫' : `${p.direction}${p.name}宫`;
    if (p.yearStar === 5 && mStar === 5) {
      pushCombo(gongLabel, p.earth, '重五煞', '年月', `年5叠月5重五黄${p.mountain === 5 || p.water === 5 ? `同会原局${p.mountain === 5 ? '山5' : ''}${p.water === 5 ? '向5' : ''}` : ''}`);
    }
    for (const [flowLabel, flowStar] of [['年', p.yearStar], ['月', mStar], ['日', dStar]] as const) {
      if (flowStar === undefined) continue;
      for (const [baseLabel, baseStar] of [['山', p.mountain], ['向', p.water]] as const) {
        if (flowLabel !== '日' && p.yearStar === 5 && mStar === 5 && flowStar === 5 && baseStar === 5) continue;
        const meta = lookupBadFlowCombo(flowStar, baseStar, allowsTwoNineFlowCombo(flowStar, evaluationYun) || p.mountain === 5 || p.water === 5);
        if (meta) {
          const dispLabel = formatPairLabel(`${flowStar}${baseStar}`, meta.label, isOfficeScenario);
          pushCombo(gongLabel, p.earth, meta.label, flowLabel, `${flowLabel}${flowStar}叠${baseLabel}${baseStar}→${dispLabel}`);
        } else if (
          ((flowStar === 4 && baseStar === 9) || (flowStar === 9 && baseStar === 4))
          && ![p.yearStar, mStar, dStar].some(star => star === 5 || star === 2)
        ) {
          const natalPair = DOUBLE_STAR_META[`${p.mountain}${p.water}`];
          const soilMod = natalPair?.kind === 'bad'
            ? (p.earth === 8 || p.earth === 2
              ? `兼原局${formatPairLabel(`${p.mountain}${p.water}`, natalPair.label, isOfficeScenario)}，本宫自带土气，仅宜洁净明亮温和过渡，忌再添厚重土石压泄旺火`
              : `兼原局${formatPairLabel(`${p.mountain}${p.water}`, natalPair.label, isOfficeScenario)}煞，仅宜极轻量微土温和通关，忌大土重泄压旺火`)
            : '此处忌大土重泄';
          goodFlowCombos.push(`${gongLabel}（${flowLabel}${flowStar}生合${baseLabel}${baseStar}·四九木火通明，利文创名望·${soilMod}）`);
        }
      }
    }
    if (p.yearStar === 5 && flowYear !== undefined) {
      const annual = computeAnnualFengShuiSha(flowYear);
      if (p.earth === annual.taiSui.earth) {
        pushCombo(gongLabel, p.earth, '太岁叠五黄', '年', `太岁叠年5黄${p.mountain === 1 || p.water === 1 ? '·并原局1白五一土克水' : ''}`);
      }
    }
    if (p.yearStar === 3 && ((p.mountain === 8 && p.water === 8) || (p.earth === 7 && (p.mountain === 8 || p.water === 8)))) {
      const extra38Label = FLOW_EXTRA_BAD_COMBOS['38']?.label ?? '';
      if (!seen.has(`${p.earth}-${extra38Label}-年`)) {
        const suffix = isOfficeScenario ? '（损基层团队/新业务与财账）' : '';
        pushCombo(gongLabel, p.earth, extra38Label || '三八克土', '年', `年3三碧木叠原局${p.mountain === 8 && p.water === 8 ? '双8土' : '8白土'}→三八木克土${suffix}`);
      }
    }
    if (p.yearStar === 3 && (p.earth === 7 || p.earth === 6)) {
      pushCombo(gongLabel, p.earth, '三碧临金', '年', `年3三碧是非临${p.name}金（金木相战主口舌争讼）`);
    }
    if (p.yearStar === 6 && ((p.mountain === 2 && p.water === 5) || (p.mountain === 5 && p.water === 2))) {
      goodFlowCombos.push(`${gongLabel}（年6六白金略泄原局二五土煞，惟若叠岁破正三煞且向逢五黄，仍严忌动土与见水）`);
    }
    if ((evaluationYun === 2 || p.mountain === 2 || p.water === 2) && p.yearStar === 4) {
      pushCombo(gongLabel, p.earth, '二四克土', '年', `年4叠运/原局2黑→二四木克土`);
    }
    if (p.yearStar !== undefined && mStar !== undefined && !(p.yearStar === 5 && mStar === 5)) {
      const ym = lookupBadFlowCombo(mStar, p.yearStar);
      if (ym) {
        pushCombo(gongLabel, p.earth, ym.label, '年月', `月${mStar}叠年${p.yearStar}→${formatPairLabel(`${mStar}${p.yearStar}`, ym.label, isOfficeScenario)}`);
      } else if (mStar === 7 && p.yearStar === 7 && (p.water === 9 || p.mountain === 9 || p.water === 3 || p.mountain === 3)) {
        pushCombo(gongLabel, p.earth, '双七交战', '年月', '月7叠年7助破耗');
      }
    }
  }
  if (goodFlowCombos.length) lines.push(`流曜生旺组合：${[...new Set(goodFlowCombos)].join('；')}。`);
  if (combosByPalace.size) {
    lines.push('流曜叠原局组合煞：');
    for (const [gongLabel, items] of combosByPalace) {
      lines.push(`  · ${gongLabel}：${items.join('；')}。`);
    }
  }
  return lines;
}

/** 流时星单列只读参考提示（严守 HOURLY_STAR_SCOPE，绝不混入方位仲裁或 zone-verdicts）。 */
export function summarizeHourlyFlowHints(
  chart: XuankongData['charts'][number],
  evaluationYun: number,
  isOfficeScenario = false,
): string {
  const hits: string[] = [];
  for (const p of chart.palaces) {
    const hStar = p.hourStar;
    if (hStar === undefined) continue;
    const gongLabel = p.direction === '中' && p.name === '中' ? '中宫' : `${p.direction}${p.name}宫`;
    const tags: string[] = [];
    if (hStar === 5) tags.push('时五黄');
    else if (hStar === 2) tags.push('时二黑');
    for (const [baseLabel, baseStar] of [['山', p.mountain], ['向', p.water]] as const) {
      const meta = lookupBadFlowCombo(hStar, baseStar, hStar === 2 || evaluationYun !== 9 || p.mountain === 5 || p.water === 5);
      if (meta) tags.push(`时${hStar}叠${baseLabel}${baseStar}→${formatPairLabel(`${hStar}${baseStar}`, meta.label, isOfficeScenario)}`);
    }
    if (p.dayStar !== undefined) {
      const hd = lookupBadFlowCombo(hStar, p.dayStar, true);
      if (hd) tags.push(`时${hStar}叠日${p.dayStar}→${formatPairLabel(`${hStar}${p.dayStar}`, hd.label, isOfficeScenario)}`);
    }
    if (tags.length) hits.push(`${gongLabel}（${[...new Set(tags)].join('、')}）`);
  }
  return hits.length
    ? `流时星单列参考（不入方位仲裁）：${hits.join('；')}。`
    : '';
}

/** 从问题中识别风水场景重点（催财/书房文昌/桃花感情/健康主卧），无明确指向返回 null。 */
export function detectFengshuiScenario(question = ''): FengshuiScenario | null {
  const stripped = stripNegatedClauses(stripQuestionBackground(question));
  const clean = stripped.trim().replace(/(?:按命卦|风水|居家|住宅|布局|方位)调理/gu, '调适布局');
  if (!clean) return null;
  if (/财位|催财|招财|旺财|偏财|正财|财运|生意|营收|店铺|门面/.test(clean)) return 'wealth';
  if (/书房|文昌|考运|考试|考研|考公|升学|学业|读书|备考|专注/.test(clean)) return 'academic';
  if (/桃花|姻缘|脱单|恋爱|感情|夫妻|婚姻|合婚/.test(clean)) return 'love';
  if (/健康|失眠|噩梦|睡眠|养病|病符|身体|老人房|儿童房|备孕|安胎/.test(clean)) return 'health';
  const ctx = parseQuestionContext(question.replace(/(?:按命卦|风水|居家|住宅|布局|方位)调理/gu, '调适布局'));
  // 风水场景用通用题域。奇门的“关系”兼含普通社交，不能直接引成桃花。
  for (const topic of [ctx.inferredTopic, ctx.secondaryTopic]) {
    if (!topic) continue;
    const domain = TOPIC_TO_DOMAIN[topic];
    if (domain === 'study') return 'academic';
    if (domain === 'wealth' || domain === 'love' || domain === 'health') return domain;
    if (domain === 'career' || domain === 'travel') break;
  }
  return null;
}
