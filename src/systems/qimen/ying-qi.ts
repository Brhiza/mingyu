import catalog from './data/ying-qi-catalog.json';
import { EARTHLY_BRANCHES, LIUCHONG_MAP, LIUHE_MAP, type EarthlyBranch } from '../ganzhi-foundation';
import { branchPalaces, getTianPanStems, hasTianPanStem, inspectQimenPalaceObstructions } from './palace';
import type { QimenData } from './types';

type TimingChart = Pick<QimenData, 'jiuGongGe' | 'voidPalaces' | 'horseStar'>;
export interface QimenTimingTrigger {
  kind: '用神冲合' | '填实' | '冲空' | '庚格' | '冲墓' | '冲刑' | '冲宫' | '冲迫' | '值使宫数' | '马星冲动';
  palace?: number;
  branches?: readonly string[];
  stems?: readonly string[];
  count?: number;
  condition: string;
}
export const QIMEN_TIMING_BOUNDARY = catalog.QIMEN_TIMING_BOUNDARY as '候选干支与宫数只作条件窗口，须结合事项期限和实际变化核验，不据此确定应验时间。';


interface TimingConditions {
  isYangDun: boolean;
  zhiFuLandingPalace: number;
  zhiShiLandingPalace: number;
  isFuyin: boolean;
  isFanyin: boolean;
  hasHorse: boolean;
  hasVoid: boolean;
  classicPatterns: unknown[];
  voidBranches: string[];
}
const yangInner = new Set(catalog.yangInner);
// 六仪所刑之支。同一宫含两支时，只取其一作为该仪的刑支。
const punishmentBranches: Record<string, EarthlyBranch> = { 戊: '卯', 己: '未', 庚: '寅', 辛: '午', 壬: '辰', 癸: '巳' };
const distance = (palace: number, isYangDun: boolean) => palace === 5 ? '中宫' : (yangInner.has(palace) === isYangDun ? '内宫' : '外宫');

/** 未按具体事项选用神时，仅以值符宫作通用应期参考。 */
export function estimateYingQiRhythm(options: TimingConditions, yongShen?: TimingChart['jiuGongGe'][number]) {
  const { isYangDun, zhiFuLandingPalace: fu, zhiShiLandingPalace: shi, isFuyin, isFanyin, hasHorse, hasVoid } = options;
  if ([fu, shi].some((palace) => !Number.isInteger(palace) || palace < 1 || palace > 9)) throw new Error('奇门应期宫位必须是 1-9 的整数。');
  const base = distance(yongShen?.gong ?? fu, isYangDun), shiDistance = distance(shi, isYangDun), dun = isYangDun ? '阳遁' : '阴遁';
  const distanceWeight = (position: ReturnType<typeof distance>) => position === '内宫' ? -1 : position === '外宫' ? 1 : 0;
  let weight = distanceWeight(base) + distanceWeight(shiDistance);
  const sources = [yongShen ? '事项用神落' + yongShen.name + '（' + dun + base + '）' : base === '中宫' ? `值符通用参考落${fu}宫（中宫），盘内远近取象居中`
    : `值符通用参考落${fu}宫（${dun}${base}${base === '内宫' ? '速' : '迟'}应取象），盘内远近取象偏${base === '内宫' ? '近' : '远'}`];
  if (shiDistance !== '中宫') sources.push(`值使落${shi}宫（${dun}${shiDistance}），应期略${shiDistance === '内宫' ? '快' : '迟'}`);
  for (const rule of catalog.sources) {
    if (!options[rule.flag as keyof TimingConditions]) continue;
    weight += rule.weight;
    sources.push(rule.text);
  }
  if (hasVoid && options.voidBranches.length) {
    const voidDesc = options.voidBranches.map((branch) => {
      const index = EARTHLY_BRANCHES.indexOf(branch as EarthlyBranch);
      return index < 0 ? branch : `${branch}（逢${EARTHLY_BRANCHES[(index + 6) % 12]}冲实）`;
    }).join('、');
    sources.push(`空亡在${voidDesc}，待填实/冲实之月日应`);
  }
  if (!yongShen && options.classicPatterns.length) sources.push(catalog.broadReference);
  const rhythm: '快' | '中' | '慢' = weight >= 2 ? '慢' : weight <= -2 ? '快' : '中';
  const matched = sources.filter((source) => /逢|填实|冲实|行动|迁移|消息流转|条件具备|处理阻滞/.test(source));
  const triggerConditions = matched.length ? matched : [catalog.defaultTrigger];
  const limitations = catalog.limitations.slice(0, yongShen ? 2 : undefined);
  const parts = [`盘内应期节奏为${rhythm}，不机械换算固定天数。`];
  for (const { flag, text } of catalog.descriptions) {
    if (options[flag as keyof TimingConditions]) parts.push(text);
  }
  if (!yongShen && base === '内宫' && !hasVoid && !isFuyin) parts.push('值符通用参考落内宫，盘内节奏偏近。');
  if (!yongShen && base === '外宫' && !hasHorse && !isFanyin) parts.push('值符通用参考落外宫，盘内节奏偏远。');
  return { rhythm, sources, triggerConditions, limitations, description: parts.join('') };
}

export function estimateYingQi(options: TimingConditions, context?: { chart: TimingChart; yongShenPalace?: number }) {
  const { zhiFuLandingPalace: fu, zhiShiLandingPalace: shi } = options;
  const yongShen = context?.chart.jiuGongGe.find((p) => p.gong === context.yongShenPalace);
  const palace = yongShen ?? context?.chart.jiuGongGe.find((p) => p.gong === fu);
  const voidBranches = context ? context.chart.voidPalaces?.filter((v) => v.palace === palace?.gong).map((v) => v.branch) ?? [] : options.voidBranches;
  const horse = context?.chart.horseStar;
  const rhythm = estimateYingQiRhythm(context ? {
    ...options, voidBranches, hasVoid: voidBranches.length > 0,
    hasHorse: Boolean(horse && (horse.palace === palace?.gong || horse.palace === shi)),
  } : options, yongShen);
  const candidateTriggers: QimenTimingTrigger[] = [{
    kind: '值使宫数', palace: shi, count: shi, condition: '值使落' + shi + '宫，取宫数' + shi + '作参考，时间尺度随问题期限核定',
  }];
  const palaceBranches = EARTHLY_BRANCHES.filter((branch) => branchPalaces[branch] === palace?.gong);
  const addBranches = (kind: QimenTimingTrigger['kind'], branches: readonly string[], condition: string) => {
    if (branches.length) candidateTriggers.push({ kind, palace: palace?.gong, branches, condition: condition + branches.join('、') });
  };
  const opposite = (branches: readonly EarthlyBranch[]) => [...new Set(branches.map((b) => LIUCHONG_MAP[b]))];
  if (yongShen) addBranches('用神冲合', [...new Set(palaceBranches.flatMap((b) => [LIUCHONG_MAP[b], LIUHE_MAP[b]]))], yongShen.name + '支逢冲或六合：');
  addBranches('填实', voidBranches, '参考宫旬空，候同支填实：');
  addBranches('冲空', opposite(voidBranches.filter((b): b is EarthlyBranch => Object.hasOwn(LIUCHONG_MAP, b))), '参考宫旬空，候对支冲空：');
  if (palace) {
    const stems = getTianPanStems(palace);
    const { doorPressure, punishments, tombs } = inspectQimenPalaceObstructions(palace);
    addBranches('冲墓', opposite(tombs.map(({ branch }) => branch)), palace.name + '入墓，候冲墓支：');
    if (punishments.length) {
      const penaltyClashes = opposite(punishments.map((stem) => punishmentBranches[stem]));
      addBranches('冲刑', penaltyClashes, palace.name + '击刑，候冲实际刑支：');
      addBranches('冲宫', opposite(palaceBranches).filter((branch) => !penaltyClashes.includes(branch)), palace.name + '其余宫支逢冲，观察宫内事项变化：');
    }
    if (doorPressure) addBranches('冲迫', opposite(palaceBranches), palace.name + '门迫，观察冲宫支与实际阻力缓解：');
    const shang = hasTianPanStem(palace, '庚');
    const xia = palace.diPan.stem === '庚';
    const counterStems = [...new Set([...(shang ? [palace.diPan.stem] : []), ...(xia ? stems : [])])].filter(Boolean);
    if (counterStems.length) candidateTriggers.push({ kind: '庚格', palace: palace.gong, stems: counterStems,
      condition: palace.name + '见庚与' + counterStems.join('、') + '同宫，结合占事动静复核相应干的月日时' });
  }
  if (horse && Object.hasOwn(LIUCHONG_MAP, horse.branch)) candidateTriggers.push({
    kind: '马星冲动', palace: horse.palace, branches: [LIUCHONG_MAP[horse.branch as EarthlyBranch]],
    condition: '马星' + horse.branch + '逢冲时，观察行动、迁移或消息流转是否启动',
  });
  return { ...rhythm, candidateTriggers, boundary: QIMEN_TIMING_BOUNDARY };
}
