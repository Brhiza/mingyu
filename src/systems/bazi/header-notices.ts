import { resolveBaziPillarClock } from './pillars';
import { formatCivilDate, pad2 } from '../shared/fixed-offset-time';
import { pillarLabels as labels, pillarPositions as positions } from './pillar-labels';
import type { BaziNatalCoreSource } from './natal-prompt';
import type { baziIndependentInput } from '../../schemas/index';
import type { z } from 'zod';

type Input = z.infer<typeof baziIndependentInput>;
type Source = Pick<Input, 'birth' | 'birthRange' | 'gender' | 'referenceTime' | 'timelineYear' | 'dailyRange' | 'rules'>;
type Chart = BaziNatalCoreSource & {
  basis: {
    timezone: number;
    timeZoneId?: string;
    localDateTime: string;
    utcTimestamp: number;
    timeStandard?: string;
    usedChinaDstCorrection?: boolean;
    chinaDstWarning?: string;
    calculationClock: { year: number; month: number; day: number; hour: number; minute: number; second: number };
    trueSolar?: {
      longitude: number;
      longitudeCorrectionMinutes: number;
      equationOfTimeMinutes: number;
      totalCorrectionMinutes: number;
    };
  };
};

export async function formatPromptDstWarning(chart: Chart, input: Source): Promise<string> {
  const warning = chart.basis.chinaDstWarning;
  if (!warning) return '';
  if (input.birth && input.birth.clock.kind !== 'unknown') {
    try {
      const shifted = await resolveBaziPillarClock(
        { ...input.birth, clock: input.birth.clock, applyChinaDst: true },
        input.rules,
      );
      const hhmm = `${String(shifted.calculationClock.hour).padStart(2, '0')}:${String(shifted.calculationClock.minute).padStart(2, '0')}`;
      const diffs = positions
        .filter((pos) => shifted.names[pos] !== chart.pillars[pos].ganZhi)
        .map((pos) => `${labels[pos]}${chart.pillars[pos].ganZhi}→${shifted.names[pos]}`);
      if (!diffs.length) {
        return `\n⚠️ 出生时刻落于 1986–1991 年中国大陆历史夏令时区间（未启用校正）；已核验：若按夏令时减 1 小时为 ${hhmm}，四柱完全不变（仍为${chart.pillars.hour.ganZhi}时），仅交运微差数日，可直接按原盘直断。`;
      }
      const origFour = positions.map((pos) => chart.pillars[pos].ganZhi).join(' ');
      const nextFour = positions.map((pos) => shifted.names[pos]).join(' ');
      return `\n⚠️ 出生时刻落于 1986–1991 年中国大陆历史夏令时区间（未启用校正）；已核验：若按夏令时减 1 小时为 ${hhmm}，四柱由「${origFour}」变为「${nextFour}」（变动：${diffs.join('、')}），解读须分述两盘差异并请核实原始出生记录。`;
    } catch {
      // 跳时缺口或回拨重复边界退回静态提示
    }
  }
  return `\n⚠️ ${warning.replace(/，请核对后在出生地选择中国城市.*$/, '。')}`;
}

export function formatTrueSolarHeaderInfo(chart: Chart): { compact: string; full: string } | null {
  if (chart.basis.timeStandard !== 'true-solar' || !chart.basis.trueSolar) return null;
  const ts = chart.basis.trueSolar;
  const cc = chart.basis.calculationClock;
  const ew = ts.longitude >= 0 ? '东经' : '西经';
  const deg = `${ew}${Number(Math.abs(ts.longitude).toFixed(2))}°`;
  const signed = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}分`;
  const lonPart = `经${signed(ts.longitudeCorrectionMinutes)}`;
  const eotPart = `均时${signed(ts.equationOfTimeMinutes)}`;
  const totPart = signed(ts.totalCorrectionMinutes);
  const hhmm = `${pad2(cc.hour)}:${pad2(cc.minute)}`;
  const ccDate = formatCivilDate(cc);
  const crossDay = ccDate !== chart.basis.localDateTime.slice(0, 10) ? `${ccDate} ` : '';
  return {
    compact: `真太阳(${deg}/${lonPart}${eotPart}=${totPart}→${crossDay}${hhmm})`,
    full: `真太阳时（${deg}，经度差 ${signed(ts.longitudeCorrectionMinutes)} + 均时差 ${signed(ts.equationOfTimeMinutes)} = 总校正 ${totPart}，计算钟表 ${ccDate} ${hhmm}:${String(cc.second).padStart(2, '0')}；交节与起运依 UTC 绝对瞬时，真太阳时定日时柱）`,
  };
}

export function formatBoundaryClockNotice(chart: Chart, input: Source): string {
  if (chart.basis.timeStandard === 'true-solar' || input.birth?.clock.kind !== 'exact') return '';
  const m = chart.basis.localDateTime.match(/T(\d{2}):(\d{2})/);
  if (!m) return '';
  const totalMin = Number(m[1]) * 60 + Number(m[2]);
  let minDist = Infinity;
  for (let h = 1; h <= 23; h += 2) {
    const cut = h * 60;
    const d = Math.min(Math.abs(totalMin - cut), Math.abs(totalMin - (cut - 1440)), Math.abs(totalMin - (cut + 1440)));
    if (d < minDist) minDist = d;
  }
  return minDist <= 35
    ? `\n⚠️ 临界时辰：距邻近时辰仅 ${minDist} 分钟，真太阳时或致换时，请核对出生地经度。`
    : '';
}

export function formatLateZiSchoolNotice(chart: Chart, input: Source): string {
  if (input.birth?.clock.kind !== 'exact' || chart.basis.calculationClock.hour !== 23) return '';
  const min = chart.basis.calculationClock.minute ?? 0;
  const tsCorrMin = chart.basis.timeStandard === 'true-solar' && chart.basis.trueSolar
    ? Math.round(chart.basis.trueSolar.totalCorrectionMinutes)
    : 0;
  const civilCutTotalMin = ((23 * 60 - tsCorrMin) % 1440 + 1440) % 1440;
  const civilCutStr = `${String(Math.floor(civilCutTotalMin / 60)).padStart(2, '0')}:${String(civilCutTotalMin % 60).padStart(2, '0')}`;
  const civilMidnightMin = ((24 * 60 - tsCorrMin) % 1440 + 1440) % 1440;
  const civilMidnightStr = `${String(Math.floor(civilMidnightMin / 60)).padStart(2, '0')}:${String(civilMidnightMin % 60).padStart(2, '0')}`;
  const distNote = min >= 30
    ? `当前计算时刻${chart.basis.timeStandard === 'true-solar' ? '真太阳时' : ''}23:${String(min).padStart(2, '0')}距次日 00:00 早子时仅 ${60 - min} 分钟`
    : `当前计算时刻${chart.basis.timeStandard === 'true-solar' ? '真太阳时' : ''}23:${String(min).padStart(2, '0')}距 23:00 子初换日仅 ${min} 分钟`;
  const lonHint = min >= 30
    ? chart.basis.timeStandard === 'true-solar'
      ? `（已计经度与均时差）：若原始钟表偏晚逾 ${60 - min} 分钟（晚于当地钟表 ${civilMidnightStr}）即越过真太阳时 00:00 入次日早子时，日时柱仍维持当前不变且消解晚子分歧；唯原始钟表偏早逾 ${min} 分钟（早于当地钟表 ${civilCutStr}）方退入前一日亥时变盘，若真太阳时确在 23:00–23:59（当地钟表 ${civilCutStr}–${civilMidnightStr}）则须确认晚子换日流派`
      : `：若偏晚入00:00早子时则日时柱维持当前不变；唯未做真太阳时校正且实际偏早退过23:00方入亥时变盘`
    : chart.basis.timeStandard === 'true-solar'
      ? `（已计经度与均时差），偏早即退入前一日亥时变盘，请核对原始钟表（分界约当地钟表 ${civilCutStr}）并确认晚子换日流派`
      : '，未做真太阳时校正时需核对经度差';
  if (input.rules?.ziHourMode === 'split-zi') {
    const stemRule = input.rules.nightZiStemMode === 'next-day'
      ? '五鼠遁已按次日日干起时'
      : '五鼠遁仍从当日日干起时';
    return `\n⚠️ 晚子时分歧（23:00–23:59）：当前按“夜子时不换日/${stemRule}”排盘；越过 00:00 早子时将换入次日日柱，若改采“23:00 子初换日”流派则日柱进次日且时干须重核（${distNote}）。`;
  }
  return `\n⚠️ 晚子时分歧（23:00–23:59）：当前按23:00子初换次日排盘（五鼠遁依次日日干起时）；若按“夜子时不换日/五鼠遁仍从当日日干起时”流派，则日柱退前一日且时干亦变，全盘格局与喜忌须重判（${distNote}${lonHint}）。`;
}

export function formatBaziTimelineSection(
  timeline: {
    year: number;
    limitation: string;
    segments: ReadonlyArray<{
      startTimestamp: number;
      endTimestamp: number;
      jie: { name: string };
      cycle?: { ganZhi: string } | null;
      year: { ganZhi: string };
      month: { ganZhi: string };
      evidence: {
        comparisons: ReadonlyArray<{
          source: string;
          sourceGanZhi: string;
          target: string;
          targetGanZhi: string;
          relations: ReadonlyArray<{ name: string }>;
        }>;
        formations: ReadonlyArray<{
          branches: readonly string[];
          name: string;
          element: string;
          participants: ReadonlyArray<{ layer: string; branch: string }>;
        }>;
      };
    }>;
  },
  timezone: number,
  layerLabels: Record<string, string>,
  formatWindow: (startTs: number, endTs: number, timezone: number) => string,
): string {
  const fmtPair = (pair: (typeof timeline.segments)[number]['evidence']['comparisons'][number]) =>
    `${layerLabels[pair.source]}${pair.sourceGanZhi}与${layerLabels[pair.target]}${pair.targetGanZhi}：${pair.relations.map((r) => r.name).join('、')}`;
  const fmtForm = (f: (typeof timeline.segments)[number]['evidence']['formations'][number]) =>
    `${f.branches.join('')}${f.name}${f.element}（${f.participants.map((p) => `${layerLabels[p.layer]}${p.branch}`).join('、')}）`;

  const lines: string[] = [];
  let prevCycleKey: string | undefined;
  for (const item of timeline.segments) {
    const cycleKey = `${item.cycle?.ganZhi ?? '童限'}|${item.year.ganZhi}`;
    if (cycleKey !== prevCycleKey) {
      prevCycleKey = cycleKey;
      const baseRels = item.evidence.comparisons
        .filter((pair) => pair.relations.length > 0 && pair.source !== 'month' && pair.target !== 'month')
        .map(fmtPair);
      const baseForms = item.evidence.formations
        .filter((f) => !f.participants.some((p) => p.layer === 'month'))
        .map(fmtForm);
      const baseDesc = [...baseRels, ...baseForms].join('；') || '岁运基线未命中所列干支关系';
      lines.push(`岁运基线（${item.cycle ? `大运${item.cycle.ganZhi}` : '童限'}·流年${item.year.ganZhi}）：${baseDesc}`);
    }
    const monthRels = item.evidence.comparisons
      .filter((pair) => pair.relations.length > 0 && (pair.source === 'month' || pair.target === 'month'))
      .map(fmtPair);
    const monthForms = item.evidence.formations
      .filter((f) => f.participants.some((p) => p.layer === 'month'))
      .map(fmtForm);
    const monthDesc = [...monthRels, ...monthForms].join('；') || '未增流月干支关系';
    lines.push(`${formatWindow(item.startTimestamp, item.endTimestamp, timezone)}：${item.jie.name}节令，流月${item.month.ganZhi}；${monthDesc}`);
  }
  return `【${timeline.year}立春年流月时间线】\n${lines.join('\n')}\n${timeline.limitation}`;
}
