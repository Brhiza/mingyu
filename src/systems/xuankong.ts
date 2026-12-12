import type { z } from 'zod';
import type { xuankongInput } from '../schemas/index';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { degreeToSitting, measureSitDirection, mountainTrigram } from './compass';
import { resolveXuankongMode } from './defaults';
import { calculateXuanKongPlate, resolveEffectivePeriod, resolvePeriod, solarTermYearCandidates } from './xuankong/foundation';
import { dayFlyingStar, hourFlyingStar, monthFlyingStar, yearFlyingStar } from './xuankong/flow';
import { castleGate } from './xuankong/castle-gate';
import {
  buildXuankongFlowAlerts,
  buildXuankongZoneVerdicts,
  detectFengshuiScenario,
  renderXuankongPrompt,
  resolveXuankongEvaluationYun,
  type FengshuiScenario,
} from './xuankong/prompt';

export { buildXuankongFlowAlerts, buildXuankongZoneVerdicts, detectFengshuiScenario, resolveXuankongEvaluationYun, type FengshuiScenario };

type Input = z.infer<typeof xuankongInput>;
type Source = Pick<Input, 'construction' | 'orientation' | 'mode' | 'hourDunMode' | 'confirmJianXiang' | 'flow'>;

export function calculateXuankongData(source: Source) {
  const input = { construction: source.construction, orientation: source.orientation, ...(source.mode ? { mode: source.mode } : {}), ...(source.confirmJianXiang !== undefined ? { confirmJianXiang: source.confirmJianXiang } : {}), ...(source.flow ? { flow: source.flow } : {}), ...(source.hourDunMode ? { hourDunMode: source.hourDunMode } : {}) };
  const mode = resolveXuankongMode(input.mode);
  if (mode === '替卦' ? input.confirmJianXiang !== true : input.confirmJianXiang === true) throw inputError('替卦须显式确认已核定兼向；下卦不接受兼向确认。', 'confirmJianXiang');
  const { year, month, day } = input.construction;
  if ((month === undefined) !== (day === undefined)) throw inputError('建造或起运月日须同时提供。', 'construction');
  const birth = month !== undefined && day !== undefined ? solarTermYearCandidates({ year, month, day, timezone: 8 }) : null;
  const periodYears = birth ? birth.years : resolvePeriod(year).boundaryUncertain ? [year - 1, year] : [year];
  const uniqueYears = periodYears.filter((value, index, all) => all.findIndex((other) => resolveEffectivePeriod(other).startYear === resolveEffectivePeriod(value).startYear) === index);
  const orientation = input.orientation;
  const measurement = orientation.kind === 'degree' ? measureSitDirection({ ...orientation, degree: degreeToSitting(orientation.degree, orientation.reading) }) : null;
  if (mode === '替卦' && measurement && (
    measurement.input.northReference === 'unspecified' || measurement.candidates.length !== 1
    || !measurement.jianXiang.whollyWithinSubstituteBand
  )) {
    throw inputError('替卦须确认北向基准，且测量误差范围完整位于同一山的兼向外侧三度。', 'orientation');
  }
  const sits = orientation.kind === 'mountain' ? [orientation.sitMountain] : measurement!.candidates.map((item) => item.sitMountain);
  for (const sit of sits) mountainTrigram(sit);
  const flow = input.flow?.kind === 'year'
    ? { year: yearFlyingStar(input.flow.year), month: null, day: null, hour: null }
    : input.flow?.kind === 'date'
      ? (() => {
          const monthPlate = monthFlyingStar(input.flow.year, input.flow.month, input.flow.day, input.flow.hour);
          const dayPlate = dayFlyingStar(input.flow.year, input.flow.month, input.flow.day, input.flow.hour);
          const hourPlate = input.flow.hour !== undefined
            ? hourFlyingStar(input.flow.year, input.flow.month, input.flow.day, input.flow.hour, input.hourDunMode)
            : null;
          return { year: monthPlate.yearPlate, month: monthPlate, day: dayPlate, hour: hourPlate };
        })()
      : null;
  const evaluationYun = resolveXuankongEvaluationYun(flow?.year.year);
  const charts = uniqueYears.flatMap((effectiveYear) => sits.map((sit) => {
    const chart = calculateXuanKongPlate(effectiveYear, sit, mode, evaluationYun, measurement);
    return {
      ...chart,
      ...(measurement ? { isCenterReading: measurement.candidates.some((candidate) =>
        candidate.isCenterReading && candidate.sitMountain === sit) } : {}),
      castleGate: castleGate(chart.period.yun, chart.facingMountain, chart.palaces),
      palaces: chart.palaces.map((palace) => ({
        ...palace,
        ...(flow ? { yearStar: flow.year.plate[palace.earth - 1] } : {}),
        ...(flow?.month ? { monthStar: flow.month.plate[palace.earth - 1] } : {}),
        ...(flow?.day ? { dayStar: flow.day.plate[palace.earth - 1] } : {}),
        ...(flow?.hour ? { hourStar: flow.hour.plate[palace.earth - 1] } : {}),
      })),
    };
  }));
  return { input, periodYears: uniqueYears, periodBoundary: uniqueYears.length > 1 ? '交界双候选' as const : '已核定' as const, measurement, flow, charts,
    limitation: '本预览按所列运期与山向排盘；城门与格局按盘面计算，实地候选须核实门路和形峦；不包含形峦或住宅合参。传统格局不单独证明现实结果。' };
}
export function xuankong(input: Input) {
  const data = calculateXuankongData(input);
  return { data, summary: { title: '玄空飞星', lines: [`候选盘：${data.charts.length}`, `起法：${input.mode ?? '下卦'}`] }, prompt: renderXuankongPrompt(data, input.question, input.prompt) };
}
export function promptForSavedXuankong(data: unknown, source: Source, question: string, options?: Input['prompt']) {
  const expected = calculateXuankongData(source);
  assertSavedSnapshotMatch(data, expected, '玄空盘面与输入资料不一致。');
  return renderXuankongPrompt(expected, question, options);
}
