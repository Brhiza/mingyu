import catalog from './data/ying-qi-catalog.json';
import { findNearestGanzhiDates, formatNearestGanzhiMatches } from '../shared/ganzhi-date-scan';
import { EARTHLY_BRANCHES, LIUCHONG_MAP, LIUHE_MAP, type EarthlyBranch } from '../ganzhi-foundation';
import type { futureDayReferences } from '../../router-model/relative-day';
import { branchPalaces, findTianPanByStem, getTianPanStems, hasTianPanStem, inspectQimenPalaceObstructions, punishmentBranches, qimenSector, stemTombs } from './palace';
import { describeQimenStem, findDiPanByStem, getDunJiaStem } from './layout';
import type { QimenData } from './types';

type TimingChart = Pick<QimenData, 'jiuGongGe' | 'voidPalaces' | 'horseStar' | 'timezoneOffsetMinutes' | 'civilTime'>;
const dateClock = (chart: TimingChart) => ({
  timezoneOffsetMinutes: chart.timezoneOffsetMinutes,
  timeZoneId: chart.civilTime?.timeZoneId,
  ziHourMode: '23:00' as const,
});
export interface QimenTimingTrigger {
  kind: '用神冲合' | '填实' | '冲空' | '合空' | '庚格' | '冲墓' | '冲刑' | '冲宫' | '冲迫' | '值使宫数' | '马星冲动';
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
  ganzhi?: { month?: string; day?: string };
}

/** 未按具体事项选用神时，仅以值符宫作通用应期参考。 */
export function estimateYingQiRhythm(options: TimingConditions, yongShen?: TimingChart['jiuGongGe'][number]) {
  const { isYangDun, zhiFuLandingPalace: fu, zhiShiLandingPalace: shi, isFuyin, isFanyin, hasHorse, hasVoid } = options;
  if ([fu, shi].some((palace) => !Number.isInteger(palace) || palace < 1 || palace > 9)) throw new Error('奇门应期宫位必须是 1-9 的整数。');
  const base = `${qimenSector(isYangDun, yongShen?.gong ?? fu)}宫` as const;
  const shiDistance = `${qimenSector(isYangDun, shi)}宫` as const;
  const dun = isYangDun ? '阳遁' : '阴遁';
  const distanceWeight = (position: typeof base) => position === '内宫' ? -1 : position === '外宫' ? 1 : 0;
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
    let hasActiveClash = false;
    const voidDesc = options.voidBranches.map((branch) => {
      if (!Object.hasOwn(LIUCHONG_MAP, branch)) return branch;
      const clash = LIUCHONG_MAP[branch as EarthlyBranch];
      const activeTags = [
        options.ganzhi?.month?.[1] === clash ? '月' : '',
        options.ganzhi?.day?.[1] === clash ? '日' : '',
      ].filter(Boolean);
      if (activeTags.length) hasActiveClash = true;
      return activeTags.length
        ? `${branch}（已值${activeTags.join('/')}${clash}冲空，候${branch}填实）`
        : `${branch}（逢${clash}冲实）`;
    }).join('、');
    sources.push(hasActiveClash ? `空亡在${voidDesc}，已值当下冲空，后续候填实之月日应` : `空亡在${voidDesc}，待填实/冲实之月日应`);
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

export function estimateYingQi(options: TimingConditions, context?: { chart: TimingChart; yongShenPalace?: number; ganzhi?: { month?: string; day?: string }; includeHeVoid?: boolean; timestamp?: number }) {
  const { zhiFuLandingPalace: fu, zhiShiLandingPalace: shi } = options;
  const yongShen = context?.chart.jiuGongGe.find((p) => p.gong === context.yongShenPalace);
  const palace = yongShen ?? context?.chart.jiuGongGe.find((p) => p.gong === fu);
  const voidBranches = context ? context.chart.voidPalaces?.filter((v) => v.palace === palace?.gong).map((v) => v.branch) ?? [] : options.voidBranches;
  const horse = context?.chart.horseStar;
  const ganzhi = context?.ganzhi ?? options.ganzhi;
  const rhythm = estimateYingQiRhythm(context ? {
    ...options, voidBranches, hasVoid: voidBranches.length > 0,
    hasHorse: Boolean(horse && (horse.palace === palace?.gong || horse.palace === shi)),
    ganzhi,
  } : options, yongShen);
  const candidateTriggers: QimenTimingTrigger[] = [{
    kind: '值使宫数', palace: shi, count: shi, condition: '值使落' + shi + '宫，取宫数' + shi + '作参考，时间尺度随问题期限核定',
  }];
  const palaceBranches = EARTHLY_BRANCHES.filter((branch) => branchPalaces[branch] === palace?.gong);
  const addBranches = (kind: QimenTimingTrigger['kind'], branches: readonly string[], condition: string, options?: { requireNextXun?: boolean; dayGanZhi?: string; suffix?: string }) => {
    if (!branches.length) return;
    const near = context?.timestamp !== undefined
      ? formatNearestGanzhiMatches(findNearestGanzhiDates(context.timestamp, {
        ...dateClock(context.chart), branches, maxDays: 60, limit: 1,
        requireNextXun: options?.requireNextXun, dayGanZhi: options?.dayGanZhi,
      }))
      : '';
    const dateTag = near ? `(${near})` : '';
    candidateTriggers.push({
      kind, palace: palace?.gong, branches,
      condition: options?.suffix
        ? `${condition}${branches.join('、')}${dateTag}${options.suffix}`
        : `${condition}${branches.join('、')}${dateTag}`,
    });
  };
  const opposite = (branches: readonly EarthlyBranch[]) => [...new Set(branches.map((b) => LIUCHONG_MAP[b]))];
  if (yongShen) addBranches('用神冲合', [...new Set(palaceBranches.flatMap((b) => [LIUCHONG_MAP[b], LIUHE_MAP[b]]))], yongShen.name + '支逢冲或六合：');
  const matchBranchTags = (branch: string) =>
    [ganzhi?.month?.[1] === branch ? '月' : '', ganzhi?.day?.[1] === branch ? '日' : ''].filter(Boolean);
  const addVoidTiming = (
    kind: '填实' | '冲空' | '合空',
    branches: readonly string[],
    activeLabel: string,
    pendingLabel: string,
  ) => {
    const active = branches.filter((b) => matchBranchTags(b).length > 0);
    const pending = branches.filter((b) => !active.includes(b));
    if (active.length) {
      const tags = [...new Set(active.flatMap(matchBranchTags))].join('/');
      addBranches(kind, active, `参考宫旬空已值${tags}建${activeLabel}：`);
    }
    addBranches(kind, pending, pendingLabel);
  };
  addVoidTiming('填实', voidBranches, '填实出空', '参考宫旬空，候同支填实：');
  const validVoidBranches = voidBranches.filter((b): b is EarthlyBranch => Object.hasOwn(LIUCHONG_MAP, b));
  addVoidTiming('冲空', opposite(validVoidBranches), '冲空', '参考宫旬空，候对支冲空：');
  const heVoidBranches = [...new Set(validVoidBranches.map((b) => LIUHE_MAP[b]))];
  if (context?.includeHeVoid) {
    addVoidTiming('合空', heVoidBranches, '六合解空（合空暂应，仍宜候填实）', '参考宫旬空，候六合解空之支：');
  }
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
    if (counterStems.length) {
      const stemNear = context?.timestamp !== undefined
        ? formatNearestGanzhiMatches(findNearestGanzhiDates(context.timestamp, { ...dateClock(context.chart), stems: counterStems, maxDays: 30, limit: 1 }))
        : '';
      candidateTriggers.push({ kind: '庚格', palace: palace.gong, stems: counterStems,
        condition: palace.name + '见庚与' + counterStems.join('、') + '同宫，结合占事动静复核相应干的月日时' + (stemNear ? `(${stemNear})` : '') });
    }
  }
  if (horse && Object.hasOwn(LIUCHONG_MAP, horse.branch)) {
    const clashBranch = LIUCHONG_MAP[horse.branch as EarthlyBranch];
    const horseNear = context?.timestamp !== undefined
      ? formatNearestGanzhiMatches(findNearestGanzhiDates(context.timestamp, { ...dateClock(context.chart), branches: [clashBranch], maxDays: 60, limit: 1 }))
      : '';
    candidateTriggers.push({
      kind: '马星冲动', palace: horse.palace, branches: [clashBranch],
      condition: '马星' + horse.branch + '逢冲时' + (horseNear ? `(${horseNear})` : '') + '，观察行动、迁移或消息流转是否启动',
    });
  }
  return { ...rhythm, candidateTriggers, boundary: QIMEN_TIMING_BOUNDARY };
}

/** 目标日按盘面钟表的公历日递推；盘内日柱仍按原换日口径。 */
export function buildQimenTomorrowNote(
  data: QimenData,
  days: ReturnType<typeof futureDayReferences>,
  focalGongs: ReadonlySet<number>,
  compactBoard: boolean,
): string {
  return days.map(({ offset, label }) => {
    const [day] = findNearestGanzhiDates(data.timestamp, {
      ...dateClock(data), startOffsetDays: offset, maxDays: offset, limit: 1,
    });
    if (!day) return `${label}的当地公历日不存在，不作引动推算`;
    return `盘面钟表${day.date}：${targetDayNote(data, label, day.ganZhi, focalGongs, compactBoard)}`;
  }).join('；');
}

function targetDayNote(data: QimenData, label: string, cycle: string, focalGongs: ReadonlySet<number>, compactBoard: boolean) {
  const tmrStem = getDunJiaStem(cycle);
  const br = cycle[1];
  const gongNum = br ? branchPalaces[br] : undefined;
  const tmrPalace = gongNum ? data.jiuGongGe.find((p) => p.gong === gongNum) : undefined;
  const isTmrVoid = Boolean(tmrPalace && data.voidPalaces?.some((v) => v.branch === br));
  const pairTag = tmrPalace ? `引动${tmrPalace.tianPan.stem}+${tmrPalace.diPan.stem}` : '';
  const stemPalace = findTianPanByStem(data, tmrStem);
  const stemDiPalace = findDiPanByStem(data, tmrStem);
  const tmrTombStems = tmrPalace
    ? [tmrPalace.tianPan.stem, tmrPalace.tianPan.companionStem].filter((s): s is string => Boolean(s && stemTombs[s]?.palace === tmrPalace.gong))
    : [];
  const tmrTombNote = tmrTombStems.length ? `·正值天盘${tmrTombStems.join('/')}墓库实临` : '';
  const punishments = stemDiPalace ? inspectQimenPalaceObstructions(stemDiPalace).punishments : [];
  const stemDiXingNote = punishments.length ? `（引动该宫${punishments.join('/')}击刑风险区）` : '';
  const stemNote = tmrStem && (stemPalace || stemDiPalace)
    ? `；${label}日干${describeQimenStem(cycle)}天落${stemPalace?.name ?? '—'}/地落${stemDiPalace?.name ?? '—'}${stemDiXingNote}`
    : '';
  const chongBr = br ? LIUCHONG_MAP[br as keyof typeof LIUCHONG_MAP] : undefined;
  const heBr = br ? LIUHE_MAP[br as keyof typeof LIUHE_MAP] : undefined;
  const chongPalace = chongBr && branchPalaces[chongBr] ? data.jiuGongGe.find((p) => p.gong === branchPalaces[chongBr]) : undefined;
  const hePalace = heBr && branchPalaces[heBr] ? data.jiuGongGe.find((p) => p.gong === branchPalaces[heBr]) : undefined;
  const chongVoid = Boolean(chongPalace && data.voidPalaces?.some((v) => v.branch === chongBr));
  const brInteract = [
    chongPalace ? `冲${chongPalace.name}(${chongBr}${chongVoid ? '·冲空' : ''})` : '',
    hePalace ? `合${hePalace.name}(${heBr})` : '',
  ].filter(Boolean).join('·');
  const monthBr = data.ganzhi.month?.[1];
  const stillEmpty = [...new Set(
    (data.voidPalaces ?? [])
      .filter((v) => v.branch !== br && v.branch !== chongBr && (!focalGongs.size || focalGongs.has(v.palace)))
      .map((v) => {
        const fillNear = formatNearestGanzhiMatches(findNearestGanzhiDates(data.timestamp, {
          ...dateClock(data), branches: [v.branch], maxDays: 12, limit: 1,
        }));
        const fillNote = fillNear ? `·填${fillNear}` : '';
        if (compactBoard) {
          const vClash = LIUCHONG_MAP[v.branch as keyof typeof LIUCHONG_MAP];
          const mClash = Boolean(monthBr && vClash === monthBr);
          const dClash = vClash === br;
          const heWithTmr = heBr === v.branch;
          if (mClash || dClash) {
            return `${v.name}(${v.branch}·${mClash ? '已值月冲空' : `${label}冲空`}${heWithTmr ? `且${label}${br}合暂引` : ''}，仍待${v.branch}填实${fillNear ? `(${fillNear})` : ''})`;
          }
        }
        return `${v.name}(${v.branch}${fillNote})`;
      }),
  )];
  return `${label}干支${cycle}${tmrPalace ? `（${br}${isTmrVoid ? '填' : '临'}${tmrPalace.name}${tmrTombNote}${pairTag ? `·${pairTag}` : ''}${brInteract ? `·${brInteract}` : ''}）` : ''}${stemNote}${stillEmpty.length ? `；焦点宫${stillEmpty.join('、')}仍空` : ''}`;
}
