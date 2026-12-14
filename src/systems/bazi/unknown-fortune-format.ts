import { resolveBaziRules } from '../defaults';
import { getSolarTermPillarsAt } from '../calendar';
import { baziCycleTransitions, baziYearWindow } from './flow-boundaries';
import { cycleCoverage, formatDecadalAgeRange } from './decadal-window';
import { chinaParts } from '../luck';
import { getYearMonthGanZhi, JIE_TERM_MONTH_INDEX, type EarthRule } from '../ganzhi-foundation';
import { formatCivilDate } from '../shared/civil-time';
import { branchFormationGroups, comparePillars } from './natal-facts';
import { formatRecentAnnualTriggersOnPillars } from './natal-prompt';
import { buildPillarFact, resolveBaziTermTimestamp, type BaziPillar, type BaziRules } from './pillars';
import { pillarPositions as positions, shortPillarLabels as shortLabels } from './pillar-labels';
import { computeApproximateFortune, computeEpochApproximateFortunes, type calculateUnknownBaziTime } from './unknown-time';

type UnknownResult = Awaited<ReturnType<typeof calculateUnknownBaziTime>>;
type UnknownSegment = UnknownResult['segments'][number];

type ApproxCycle = NonNullable<UnknownResult['approximateFortune']>['cycles'][number];

function startWindow(cycle: ApproxCycle) {
  const min = formatCivilDate(chinaParts(cycle.startTimestamp));
  const max = formatCivilDate(chinaParts(cycle.latestStartTimestamp));
  return min === max ? min : `${min}～${max}`;
}

function cycleLabel(index: number, coverage: ReturnType<typeof cycleCoverage>) {
  return `第${index + 1}步${coverage === 'certain' ? '·当前' : coverage === 'possible' ? '·当前待定' : ''}`;
}

export function wuxingSenseTag(p: BaziPillar, fav: readonly string[], unfav: readonly string[]): string {
  const f = new Set(fav), u = new Set(unfav);
  const tag = (el: string) => (f.has(el) ? `喜${el}` : u.has(el) ? `忌${el}` : `平${el}`);
  if (f.has(p.stemElement) && f.has(p.branchElement)) return `喜${p.stemElement === p.branchElement ? p.stemElement : p.stemElement + p.branchElement}`;
  if (u.has(p.stemElement) && u.has(p.branchElement)) return `忌${p.stemElement === p.branchElement ? p.stemElement : p.stemElement + p.branchElement}`;
  if (!f.has(p.stemElement) && !u.has(p.stemElement) && !f.has(p.branchElement) && !u.has(p.branchElement)) {
    return `平${p.stemElement === p.branchElement ? p.stemElement : `${p.stemElement}${p.branchElement}`}`;
  }
  return `${tag(p.stemElement)}/${tag(p.branchElement)}`;
}

/** 单段确定时辰的大运、近期流年与流月参考格式化。 */
export function formatSingleShichenFortune(params: {
  unknown: UnknownResult;
  seg: UnknownSegment;
  gender?: 'male' | 'female';
  earthRule?: EarthRule;
  rules?: Pick<BaziRules, 'yearBoundary' | 'solarTermMode'>;
  anchorTs: number;
  anchorYear: number;
}): string {
  const { unknown, seg, earthRule, anchorTs, anchorYear } = params;
  const approxFortune = unknown.approximateFortune;
  const annualRef = formatRecentAnnualTriggersOnPillars(seg.pillars, positions, earthRule, anchorYear, 3);
  if (!approxFortune) {
    return `【参考大运（区间估算，非精确起运）】\n未计算：缺少性别信息，无法排定大运顺逆；近期流年引动（仅计固定四柱）：${annualRef}。`;
  }
  const { favorableWuxing: fav, unfavorableWuxing: unfav } = seg.usefulGod;
  const { solarTermMode } = params.rules ?? {};
  const transitions = baziCycleTransitions(approxFortune.cycles, [baziYearWindow(anchorYear, anchorYear + 3, params.rules)])
    .map(({ previous, current }) => `${startWindow(current)} ${previous.ganZhi}→${current.ganZhi}`);
  const stepText = approxFortune.cycles.map((c) => {
    const coverage = cycleCoverage(c, anchorTs);
    const sense = c.pillar ? wuxingSenseTag(c.pillar, fav, unfav) : '';
    return `${c.ganZhi}(${cycleLabel(c.index, coverage)}${sense ? `·${sense}` : ''})`;
  }).join('｜');
  // 节月从交节时刻或交节日零时起算，月柱仍由立春节年起寅。
  const term = getSolarTermPillarsAt(resolveBaziTermTimestamp(anchorTs, solarTermMode));
  const startMonth = JIE_TERM_MONTH_INDEX[term.jieName] + 2;
  const months: string[] = [];
  for (let i = 0; i < 3; i++) {
    const total = (term.solarTermYear * 12 + (startMonth - 1)) + i;
    const my = Math.floor(total / 12);
    const mm = (total % 12) + 1;
    const mgz = mm === 1 ? getYearMonthGanZhi(my - 1, 11) : getYearMonthGanZhi(my, mm - 2);
    const mp = buildPillarFact(mgz, seg.pillars.day.gan, false, earthRule);
    months.push(`${my}/${mm}月${mgz}(${wuxingSenseTag(mp, fav, unfav)})`);
  }
  const dirLabel = approxFortune.direction === 'forward' ? '顺行' : '逆行';
  const transNote = transitions.length ? `；与三年窗口相交的交脱范围：${transitions.join('、')}` : '';
  return [
    `【参考大运（区间估算，非精确起运）】`,
    `${dirLabel}；起运约 ${startWindow(approxFortune.cycles[0]!)}（北京时间，${formatDecadalAgeRange(approxFortune)}${transNote}）。`,
    `大运：${stepText}`,
    `近期流年引动（仅计四柱，精确交运日与流时从略）：${annualRef}。`,
    `近期流月（按月初节气换柱，与出生秒无关）：${months.join('｜')}。`,
  ].join('\n');
}

/** 多候选/跨节气未知时辰大运格式化（含 100% 确定当前大运检测与跨节气分纪元大运）。 */
export function formatUnknownMultiFortune(params: {
  unknown: UnknownResult;
  gender?: 'male' | 'female';
  rules?: Pick<BaziRules, 'fortuneRule' | 'earthRule' | 'solarTermMode' | 'yearBoundary'>;
  anchorTs: number;
  anchorYear: number;
  isFull: boolean;
  fixedPositions: ReadonlyArray<'year' | 'month' | 'day'>;
}): string {
  const { unknown, gender, rules, anchorTs, anchorYear, isFull, fixedPositions } = params;
  const earthRule = rules?.earthRule;
  const firstSeg = unknown.segments[0]!;
  const approxFortune = unknown.approximateFortune;

  if (approxFortune && unknown.common.day) {
    const fixedAnnual = `\n近期流年参考（固定三柱，逐段只计候选共同行运）：${formatRecentAnnualTriggersOnPillars(firstSeg.pillars, fixedPositions, earthRule, anchorYear, 3, approxFortune.cycles, rules)}。`;
    const deterministicCycle = approxFortune.cycles.find(c => cycleCoverage(c, anchorTs) === 'certain');
    let deterministicNote = '';
    if (deterministicCycle) {
      const cyclePillar = deterministicCycle.pillar ?? buildPillarFact(deterministicCycle.ganZhi, firstSeg.pillars.day.gan, false, earthRule);
      const hits = fixedPositions.flatMap((pos) =>
        comparePillars(cyclePillar, firstSeg.pillars[pos]).map((r) => `${r.name}${shortLabels[pos]}${firstSeg.pillars[pos].zhi}`),
      );
      const hitStr = hits.length ? `；引动：${hits.join('·')}` : '';
      deterministicNote = `\n参考时刻所有候选共行${deterministicCycle.ganZhi}运（北京时间交运日期约${startWindow(deterministicCycle)}${hitStr}）。`;
    } else if (approxFortune.cycles.some(c => cycleCoverage(c, anchorTs) === 'possible')) {
      deterministicNote = '\n参考时刻在交运候选范围内，不能认定唯一大运。';
    }
    const fortuneLimitNote = isFull ? `（${approxFortune.limitation}）` : '';
    const cycleArrow = isFull ? ' → ' : '→';
    const shownCycles = approxFortune.cycles;
    const stepLabel = '十二步大运：';
    return `【参考大运（区间估算，非精确起运）】\n${approxFortune.direction === 'forward' ? '顺行' : '逆行'}；起运约${formatDecadalAgeRange(approxFortune)}${fortuneLimitNote}；${stepLabel}${shownCycles.map((c) => `${c.ganZhi}${c.pillar?.tenGod ? `(${c.pillar.tenGod})` : ''}`).join(cycleArrow)}。${deterministicNote}${fixedAnnual}`;
  }

  const epochFortunes = approxFortune
    ? [{ yearGanZhi: firstSeg.pillars.year.ganZhi, monthGanZhi: firstSeg.pillars.month.ganZhi, fortune: approxFortune }]
    : gender ? computeEpochApproximateFortunes(unknown.segments, gender, rules ?? resolveBaziRules()) : undefined;
  if (gender && epochFortunes?.length) {
    const sameDirection = epochFortunes.every((ef) => ef.fortune.direction === epochFortunes[0]!.fortune.direction);
    const dirSummary = sameDirection
      ? `各候选均为「${epochFortunes[0]!.fortune.direction === 'forward' ? '顺行' : '逆行'}」，以下按各组出生时段分别推算：`
      : '大运因跨年柱改变年干阴阳，顺逆与序列随分界切换：';
    const epochCycleMap = new Map<string, NonNullable<typeof epochFortunes>[number]['fortune']['cycles']>();
    const lines = epochFortunes.flatMap((ef) => {
      const f = ef.fortune;
      const matchedSegs = unknown.segments.filter(
        (s) => s.pillars.year.ganZhi === ef.yearGanZhi && s.pillars.month.ganZhi === ef.monthGanZhi,
      );
      const dayGroups: UnknownSegment[] = [];
      const seenDayGans = new Set<string>();
      for (const s of matchedSegs) {
        if (seenDayGans.has(s.pillars.day.ganZhi)) continue;
        seenDayGans.add(s.pillars.day.ganZhi);
        dayGroups.push(s);
      }
      return dayGroups.map((sampleSeg) => {
        const sameGroupSegs = matchedSegs.filter((s) => s.pillars.day.ganZhi === sampleSeg.pillars.day.ganZhi);
        const dayFortune = dayGroups.length > 1 && sameGroupSegs.length
          ? (computeApproximateFortune(sameGroupSegs, gender, rules ?? resolveBaziRules()) ?? f)
          : f;
        epochCycleMap.set(`${ef.yearGanZhi}|${ef.monthGanZhi}|${sampleSeg.pillars.day.ganZhi}`, dayFortune.cycles);
        const dayAgeRange = formatDecadalAgeRange(dayFortune);
        const campKeys = new Set(sameGroupSegs.map((s) => `${s.usefulGod.favorableWuxing.join('')}|${s.usefulGod.unfavorableWuxing.join('')}`));
        const multiCamp = campKeys.size > 1;
        const { favorableWuxing: fav, unfavorableWuxing: unfav } = sampleSeg.usefulGod;
        const activePositions = sameGroupSegs.every(s => s.pillars.hour.ganZhi === sampleSeg.pillars.hour.ganZhi) ? positions : (['year', 'month', 'day'] as const);
        const natalBranches = new Set(activePositions.map((pos) => sampleSeg.pillars[pos].zhi));
        const steps = dayFortune.cycles.map((c) => {
          const coverage = cycleCoverage(c, anchorTs);
          const cPillar = c.pillar ?? buildPillarFact(c.ganZhi, sampleSeg.pillars.day.gan, false, earthRule);
          let sense = multiCamp ? '' : wuxingSenseTag(cPillar, fav, unfav);
          let curTrigger = '';
          const unfavSet = new Set(unfav);
          const favSet = new Set(fav);
          if (coverage === 'certain') {
            const cHits = activePositions.flatMap((pos) =>
              comparePillars(cPillar, sampleSeg.pillars[pos])
                .filter((r) => ['fuyin', 'tiankediChong', 'liuchong', 'xing', 'liuhai', 'liuhe', 'tianhe', 'tianchong'].includes(r.kind))
                .map((r) => r.kind === 'tianchong'
                  ? `天干相冲${shortLabels[pos]}${sampleSeg.pillars[pos].gan}`
                  : `${r.name}${shortLabels[pos]}${sampleSeg.pillars[pos].zhi}`),
            );
            const combined = new Set([...natalBranches, cPillar.zhi]);
            const cFormGroups = branchFormationGroups.filter((g) => {
              const ms = [...g.members];
              return ms.includes(cPillar.zhi) && !ms.every((b) => natalBranches.has(b)) && ms.every((b) => combined.has(b));
            });
            const cForms = cFormGroups.map((g) => `${g.members}${g.name}${g.element}`);
            const badFormedEl = cFormGroups.find((g) => unfavSet.has(g.element))?.element;
            if (badFormedEl && sense && favSet.has(cPillar.branchElement)) {
              const stemPart = favSet.has(cPillar.stemElement)
                ? `喜${cPillar.stemElement}`
                : unfavSet.has(cPillar.stemElement) ? `忌${cPillar.stemElement}` : cPillar.stemElement;
              sense = `${stemPart}·支${cPillar.branchElement}(合忌${badFormedEl})`;
            }
            const allHits = [...new Set([...cForms, ...cHits])];
            if (allHits.length) curTrigger = `引:${allHits.join('·')}`;
          }
          const tagParts = [isFull || coverage !== 'outside' ? cycleLabel(c.index, coverage) : '', sense, curTrigger].filter(Boolean).join('·');
          return tagParts ? `${c.ganZhi}(${tagParts})` : c.ganZhi;
        }).join(isFull ? ' → ' : '→');
        const dayTag = `·${sampleSeg.pillars.day.ganZhi}日`;
        const campSuffix = multiCamp ? '｜喜忌随候分化' : '';
        return `- ${ef.yearGanZhi}年 ${ef.monthGanZhi}月${dayTag}（${dayFortune.direction === 'forward' ? '顺行' : '逆行'}，约${dayAgeRange}起运${campSuffix}）：${steps}`;
      });
    });
    const epochAnnualGroups: Array<{ label: string; seg: UnknownSegment; singleHour: boolean }> = [];
    const groupedByYmd = new Map<string, UnknownSegment[]>();
    for (const s of unknown.segments) {
      const k = `${s.pillars.year.ganZhi}|${s.pillars.month.ganZhi}|${s.pillars.day.ganZhi}`;
      const list = groupedByYmd.get(k) ?? [];
      list.push(s);
      groupedByYmd.set(k, list);
    }
    for (const list of groupedByYmd.values()) {
      const s = list[0]!;
      const singleHour = new Set(list.map((it) => it.pillars.hour.ganZhi)).size === 1;
      epochAnnualGroups.push({
        label: `${s.pillars.year.ganZhi}年${s.pillars.month.ganZhi}月${s.pillars.day.ganZhi}日${singleHour ? `${s.pillars.hour.ganZhi}时` : ''}`,
        seg: s,
        singleHour,
      });
    }
    const annualRef = `\n近期流年参考（分组引动，逐段只计组内共同行运）：${epochAnnualGroups.map((g) => {
          const cy = epochCycleMap.get(`${g.seg.pillars.year.ganZhi}|${g.seg.pillars.month.ganZhi}|${g.seg.pillars.day.ganZhi}`);
          return `［${g.label}］${formatRecentAnnualTriggersOnPillars(g.seg.pillars, g.singleHour ? (['year', 'month', 'day', 'hour'] as const) : (['year', 'month', 'day'] as const), earthRule, anchorYear, 3, cy, rules)}`;
        }).join('；')}。`;
    return `【参考大运（按年月日柱分列）】\n${dirSummary}\n${lines.join('\n')}${annualRef}`;
  }

  if (gender && unknown.possible.month.length > 1) {
    return `【参考大运（分段提示）】\n因候选跨越多个交节/换年边界（${unknown.possible.month.join('/')}），请先核对出生时间锁定所属纪元后，再逐段排定起运岁数与大运序列。`;
  }
  return '';
}
