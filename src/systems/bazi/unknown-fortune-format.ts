import { resolveBaziRules } from '../defaults';
import { getYearMonthGanZhi, type EarthRule } from '../ganzhi-foundation';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS } from '../shared/civil-time';
import { branchFormationGroups, comparePillars } from './natal-facts';
import { formatRecentAnnualTriggersOnPillars } from './natal-prompt';
import { buildPillarFact, type BaziPillar, type BaziRules } from './pillars';
import { pillarPositions as positions, shortPillarLabels as shortLabels } from './pillar-labels';
import { computeApproximateFortune, computeEpochApproximateFortunes, type calculateUnknownBaziTime } from './unknown-time';

type UnknownResult = Awaited<ReturnType<typeof calculateUnknownBaziTime>>;
type UnknownSegment = UnknownResult['segments'][number];

const formatApproxAge = ({ years, months, days }: { years: number; months: number; days: number }) =>
  `${years}岁${months ? `${months}月` : ''}${days ? `${days}天` : ''}`;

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
  const beijingAnchor = new Date(anchorTs + BEIJING_TIMEZONE_HOURS * HOUR_MS);
  const birthYear = unknown.input.year;
  const approxStartYear = new Date(approxFortune.cycles[0]!.startTimestamp + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();
  const minWindow = Date.UTC(anchorYear, 0, 1);
  const maxWindow = Date.UTC(anchorYear + 2, 11, 31, 23, 59, 59);
  const transitions: string[] = [];
  for (let i = 1; i < approxFortune.cycles.length; i++) {
    const c = approxFortune.cycles[i]!;
    if (c.startTimestamp >= minWindow && c.startTimestamp <= maxWindow) {
      const d = new Date(c.startTimestamp + BEIJING_TIMEZONE_HOURS * HOUR_MS);
      transitions.push(`${d.getUTCFullYear()}/${d.getUTCMonth() + 1}月${approxFortune.cycles[i - 1]!.ganZhi}→${c.ganZhi}`);
    }
  }
  const stepText = approxFortune.cycles.slice(0, 8).map((c) => {
    const startAge = approxFortune.minStartAge.years + c.index * 10;
    const isCurrent = c.startTimestamp <= anchorTs && anchorTs < c.endTimestamp;
    const sense = c.pillar ? wuxingSenseTag(c.pillar, fav, unfav) : '';
    return `${c.ganZhi}(${startAge}-${startAge + 9}${isCurrent ? '·当前' : ''}${sense ? `·${sense}` : ''})`;
  }).join('｜');
  const startMonth = beijingAnchor.getUTCMonth() + 1;
  const months: string[] = [];
  for (let i = 0; i < 3; i++) {
    const total = (anchorYear * 12 + (startMonth - 1)) + i;
    const my = Math.floor(total / 12);
    const mm = (total % 12) + 1;
    const mgz = mm === 1 ? getYearMonthGanZhi(my - 1, 11) : getYearMonthGanZhi(my, mm - 2);
    const mp = buildPillarFact(mgz, seg.pillars.day.gan, false, earthRule);
    months.push(`${my}/${mm}月${mgz}(${wuxingSenseTag(mp, fav, unfav)})`);
  }
  const dirLabel = approxFortune.direction === 'forward' ? '顺行' : '逆行';
  const transNote = transitions.length ? `；⚠️窗内交脱：${transitions.join('、')}` : '';
  return [
    `【参考大运（区间估算，非精确起运）】`,
    `${dirLabel}；起运约 ${approxStartYear}年（${formatApproxAge(approxFortune.minStartAge)}～${formatApproxAge(approxFortune.maxStartAge)}，较出生年+${approxStartYear - birthYear}年${transNote}）。`,
    `大运：${stepText}`,
    `近期流年引动（仅计四柱，精确交运日与流时从略）：${annualRef}。`,
    `近期流月（按月初节气换柱，与出生秒无关）：${months.join('｜')}。`,
  ].join('\n');
}

/** 多候选/跨节气未知时辰大运格式化（含 100% 确定当前大运检测与跨节气分纪元大运）。 */
export function formatUnknownMultiFortune(params: {
  unknown: UnknownResult;
  gender?: 'male' | 'female';
  rules?: Pick<BaziRules, 'fortuneRule' | 'earthRule' | 'solarTermMode'>;
  anchorTs: number;
  anchorYear: number;
  isFull: boolean;
  fixedPositions: ReadonlyArray<'year' | 'month' | 'day'>;
  epochDayStemsCount: number;
}): string {
  const { unknown, gender, rules, anchorTs, anchorYear, isFull, fixedPositions, epochDayStemsCount } = params;
  const earthRule = rules?.earthRule;
  const firstSeg = unknown.segments[0]!;
  const approxFortune = unknown.approximateFortune;
  const beijingYear = (ts: number) => new Date(ts + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();

  if (approxFortune) {
    const dayDurations = new Map<string, { duration: number; seg: UnknownSegment }>();
    for (const seg of unknown.segments) {
      const k = seg.pillars.day.ganZhi;
      const prev = dayDurations.get(k);
      const dur = seg.endTimestamp - seg.startTimestamp;
      dayDurations.set(k, { duration: (prev?.duration ?? 0) + dur, seg: prev?.seg ?? seg });
    }
    const dominantSeg = [...dayDurations.values()].sort((a, b) => b.duration - a.duration)[0]?.seg ?? firstSeg;
    const useDominantDay = epochDayStemsCount > 1 && !fixedPositions.includes('day');
    const annualPositions = useDominantDay
      ? (['year', 'month', 'day'] as const)
      : fixedPositions;
    const fixedAnnual = annualPositions.length >= 2
      ? `\n近期流年参考（仅计与固定柱之确定引动，未计时柱${epochDayStemsCount > 1 ? `；按主流${dominantSeg.pillars.day.gan}日主计` : ''}）：${formatRecentAnnualTriggersOnPillars(dominantSeg.pillars, annualPositions, earthRule, anchorYear, 3, approxFortune.cycles)}。`
      : '';
    const deterministicCycle = approxFortune.cycles.find(
      (c) => c.latestStartTimestamp <= anchorTs && anchorTs < c.earliestEndTimestamp,
    );
    let deterministicNote = '';
    if (deterministicCycle) {
      const cyclePillar = deterministicCycle.pillar ?? buildPillarFact(deterministicCycle.ganZhi, dominantSeg.pillars.day.gan, false, earthRule);
      const hits = annualPositions.flatMap((pos) =>
        comparePillars(cyclePillar, dominantSeg.pillars[pos]).map((r) => `${r.name}${shortLabels[pos]}${dominantSeg.pillars[pos].zhi}`),
      );
      const startY = beijingYear(deterministicCycle.startTimestamp);
      const endY = beijingYear(deterministicCycle.endTimestamp);
      const hitStr = hits.length ? `；引动：${hits.join('·')}` : '';
      deterministicNote = `\n当前确定大运(${anchorYear})：${deterministicCycle.ganZhi}（${startY}–${endY}年${hitStr}）。`;
    }
    const fortuneLimitNote = isFull ? `（${approxFortune.limitation}）` : '';
    const cycleArrow = isFull ? ' → ' : '→';
    const shownCycles = isFull ? approxFortune.cycles : approxFortune.cycles.slice(0, 8);
    const stepLabel = isFull ? '十二步大运：' : '前八步：';
    return `【参考大运（区间估算，非精确起运）】\n${approxFortune.direction === 'forward' ? '顺行' : '逆行'}；起运约${formatApproxAge(approxFortune.minStartAge)}～${formatApproxAge(approxFortune.maxStartAge)}${fortuneLimitNote}；${stepLabel}${shownCycles.map((c) => `${c.ganZhi}${c.pillar?.tenGod ? `(${c.pillar.tenGod})` : ''}`).join(cycleArrow)}。${deterministicNote}${fixedAnnual}`;
  }

  const epochTimezoneOffset = unknown.input.timezone ?? ('timeZoneId' in unknown.source && unknown.source.timeZoneId === 'Asia/Shanghai' ? 8 : unknown.source.requiredTimezone);
  const epochFortunes = gender ? computeEpochApproximateFortunes(unknown.segments, gender, rules ?? resolveBaziRules(), epochTimezoneOffset) : undefined;
  if (gender && epochFortunes?.length) {
    const sameDirection = epochFortunes.every((ef) => ef.fortune.direction === epochFortunes[0]!.fortune.direction);
    const dirSummary = sameDirection
      ? `大运顺逆仅由年干阴阳与性别决定，本时段交节前后均为「${epochFortunes[0]!.fortune.direction === 'forward' ? '顺行' : '逆行'}」（顺逆不变），仅起运岁数与起始大运随交节前后切换：`
      : '大运因跨年柱改变年干阴阳，顺逆与序列随分界切换：';
    const epochCycleMap = new Map<string, NonNullable<typeof epochFortunes>[number]['fortune']['cycles']>();
    const lines = epochFortunes.flatMap((ef) => {
      const f = ef.fortune;
      const matchedSegs = unknown.segments.filter(
        (s) => s.pillars.year.ganZhi === ef.yearGanZhi && s.pillars.month.ganZhi === ef.monthGanZhi,
      );
      const dayGroups: UnknownSegment[] = [];
      const seenDayGans = new Set<string>();
      for (const s of matchedSegs.length ? matchedSegs : [firstSeg]) {
        if (seenDayGans.has(s.pillars.day.gan)) continue;
        seenDayGans.add(s.pillars.day.gan);
        dayGroups.push(s);
      }
      return dayGroups.map((sampleSeg) => {
        const sameGroupSegs = matchedSegs.filter((s) => s.pillars.day.gan === sampleSeg.pillars.day.gan);
        const dayFortune = dayGroups.length > 1 && sameGroupSegs.length
          ? (computeApproximateFortune(sameGroupSegs, gender, rules ?? resolveBaziRules()) ?? f)
          : f;
        epochCycleMap.set(`${ef.yearGanZhi}|${ef.monthGanZhi}|${sampleSeg.pillars.day.ganZhi}`, dayFortune.cycles);
        const dMinA = formatApproxAge(dayFortune.minStartAge);
        const dMaxA = formatApproxAge(dayFortune.maxStartAge);
        const dayAgeRange = dMinA === dMaxA ? dMinA : `${dMinA}～${dMaxA}`;
        const campKeys = new Set(sameGroupSegs.map((s) => `${s.usefulGod.favorableWuxing.join('')}|${s.usefulGod.unfavorableWuxing.join('')}`));
        const multiCamp = campKeys.size > 1;
        const { favorableWuxing: fav, unfavorableWuxing: unfav } = sampleSeg.usefulGod;
        const activePositions = sameGroupSegs.length === 1 ? positions : (['year', 'month', 'day'] as const);
        const natalBranches = new Set(activePositions.map((pos) => sampleSeg.pillars[pos].zhi));
        const steps = dayFortune.cycles.slice(0, 8).map((c) => {
          const startAge = dayFortune.minStartAge.years + c.index * 10;
          const isCur = c.startTimestamp <= anchorTs && anchorTs < c.endTimestamp;
          const cPillar = c.pillar ?? buildPillarFact(c.ganZhi, sampleSeg.pillars.day.gan, false, earthRule);
          let sense = multiCamp ? '' : wuxingSenseTag(cPillar, fav, unfav);
          let curTrigger = '';
          const unfavSet = new Set(unfav);
          const favSet = new Set(fav);
          if (isCur) {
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
            if (allHits.length) curTrigger = `引:${allHits.slice(0, 3).join('·')}`;
          }
          const tagParts = [`${startAge}-${startAge + 9}${isCur ? '·当前' : ''}`, sense, curTrigger].filter(Boolean).join('·');
          return `${c.ganZhi}(${tagParts})`;
        }).join(' → ');
        const dayTag = dayGroups.length > 1 ? `·${sampleSeg.pillars.day.ganZhi}日` : '';
        const campSuffix = multiCamp ? '｜喜忌随候分化' : '';
        return `- ${ef.yearGanZhi}年 ${ef.monthGanZhi}月${dayTag}（${dayFortune.direction === 'forward' ? '顺行' : '逆行'}，约${dayAgeRange}起运${campSuffix}）：${steps}`;
      });
    });
    let coTrackNote = '';
    if (epochFortunes.length >= 2) {
      const seq0 = epochFortunes[0]!.fortune.cycles.map((c) => c.ganZhi);
      const seq1 = epochFortunes[1]!.fortune.cycles.map((c) => c.ganZhi);
      for (let off = 1; off <= 3; off++) {
        if (seq0.slice(off, off + 3).join(',') === seq1.slice(0, 3).join(',')) {
          const overlapAge = epochFortunes[1]!.fortune.minStartAge.years;
          coTrackNote = `\n同轨辨识提示：交节前后约${overlapAge}岁起后段大运干支完全同轨（仅交运时间差数月），成年阶段无法靠大运干支本身辨时，须借0–${Math.max(1, overlapAge)}岁童限、换运交界年及流年刑冲定盘。`;
          break;
        }
      }
    }
    const refPositions = fixedPositions.length ? fixedPositions : (['year'] as const);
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
    const annualRef = epochAnnualGroups.length > 1
      ? `\n近期流年参考（按交节/换日分纪元引动）：${epochAnnualGroups.map((g) => {
          const cy = epochCycleMap.get(`${g.seg.pillars.year.ganZhi}|${g.seg.pillars.month.ganZhi}|${g.seg.pillars.day.ganZhi}`);
          return `［${g.label}］${formatRecentAnnualTriggersOnPillars(g.seg.pillars, g.singleHour ? (['year', 'month', 'day', 'hour'] as const) : (['year', 'month', 'day'] as const), earthRule, anchorYear, 3, cy)}`;
        }).join('；')}。`
      : `\n近期流年参考（仅计与共同固定柱之确定引动）：${formatRecentAnnualTriggersOnPillars(firstSeg.pillars, refPositions, earthRule, anchorYear, 3, epochFortunes[0]?.fortune.cycles)}。`;
    return `【参考大运（按交节纪元分列）】\n${dirSummary}\n${lines.join('\n')}${coTrackNote}${annualRef}`;
  }

  if (gender && unknown.possible.month.length > 1) {
    return `【参考大运（分段提示）】\n因候选跨越多个交节/换年边界（${unknown.possible.month.join('/')}），请先核对出生时间锁定所属纪元后，再逐段排定起运岁数与大运序列。`;
  }
  return '';
}
