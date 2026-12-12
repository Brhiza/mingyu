import { useState } from 'react';
import type { QizhengMansionBoundary } from '../../../../systems/qizheng/mansions';
import { qizhengAnnualMinorLimit, resolveDongweiMajorLimit, type QizhengMajorLimit } from '../../../../systems/qizheng/time-lords';
import { qizhengStarName } from '../../../../systems/qizheng/tradition';
import { CycleStrip } from '../shared/CycleStrip';
import { asArray, asNumber, asString } from '../shared/types';
import type { QizhengData, QizhengPalace } from './QizhengWheel';

export function QizhengFortune({ chart, twelvePalaces, simple = false }: {
  chart: QizhengData; twelvePalaces: readonly QizhengPalace[]; simple?: boolean;
}) {
  const [selection, setSelection] = useState<{ index: number; age?: number }>();

  const timeLords = chart.timeLords;
  const birthYear = asNumber(chart.input?.birth?.year);
  const birthGanZhi = asString(chart.shensha?.basis?.yearGanZhi);
  const mingDegree = asNumber(timeLords?.mingDegree);
  const cycleYears = asNumber(timeLords?.totalCycleYears);
  const limits = asArray(timeLords?.majorLimits) as QizhengMajorLimit[];
  const boundaries = asArray(chart.mansionBoundaries) as QizhengMansionBoundary[];
  const palaces = twelvePalaces.flatMap((item) => {
    const palace = asString(item.palace), signIndex = asNumber(item.signIndex), signBranch = asString(item.signBranch);
    return palace && signIndex !== undefined && signBranch ? [{ palace, signIndex, signBranch }] : [];
  });
  if (birthYear === undefined || !birthGanZhi || mingDegree === undefined || cycleYears === undefined || cycleYears <= 0 ||
    limits.length !== 12 || boundaries.length !== 28 || palaces.length !== 12 ||
    !boundaries.every((item) => item && asString(item.mansion) && [item.longitude, item.widthDegrees].every(Number.isFinite)) ||
    !limits.every((item) => item && item.years > 0 && [item.signIndex, item.startAge, item.endAge, item.startNominalAge, item.endNominalAge].every(Number.isFinite))) return null;

  const current = timeLords?.currentMajorLimit;
  const currentYear = asNumber(chart.flowing?.time?.flowYear);
  const currentAge = currentYear === undefined ? undefined : asNumber(timeLords?.nominalAge);
  const cycle = asNumber(timeLords?.cycleNumber) ?? 1;
  const offset = (cycle - 1) * cycleYears;
  const currentIndex = limits.findIndex((limit) => limit.signIndex === asNumber(current?.signIndex));
  const index = selection?.index ?? Math.max(0, currentIndex);
  const limit = limits[index];
  const firstAge = Math.ceil(offset + limit.startAge + 1);
  const endAge = Math.ceil(offset + limit.endAge + 1);
  const pickedAge = selection?.age;
  const age = pickedAge !== undefined && pickedAge >= firstAge && pickedAge < endAge
    ? pickedAge : (index === currentIndex ? currentAge : undefined) ?? firstAge;
  let selectedLimit: ReturnType<typeof resolveDongweiMajorLimit>;
  try {
    selectedLimit = resolveDongweiMajorLimit(limits, mingDegree, boundaries, age);
  } catch {
    return null;
  }
  const title = cycle > 1 ? `洞微大限 · 第${cycle}轮` : '洞微大限';

  function minorAt(yearAge: number) {
    const annual = qizhengAnnualMinorLimit(palaces, birthYear!, birthGanZhi!, birthYear! + yearAge - 1);
    const reference = yearAge === currentAge ? timeLords?.currentMinorLimit : undefined;
    const hasBirthdayBasis = asString(timeLords?.minorLimitBasis) || asNumber(reference?.completedAge) !== undefined;
    return {
      palace: asString(reference?.palace) ?? annual.palace,
      signBranch: asString(reference?.signBranch) ?? annual.signBranch,
      basis: reference && hasBirthdayBasis ? '生日小限' : '立春年支对照',
    };
  }

  const minor = minorAt(age);
  const toAge = (value: number) => Number((value + offset).toFixed(1));
  const rows = [
    { label: title, active: index, select: (value: number) => { if (value !== index) setSelection({ index: value }); },
      choices: limits.map((item, value) => ({
        value, current: value === currentIndex && currentYear !== undefined,
        top: `${item.signBranch}${item.palace}`, sub: `${toAge(item.startNominalAge)}–${toAge(item.endNominalAge)}岁`,
      })) },
    { label: '小限年份对照', active: age, select: (value: number) => setSelection({ index, age: value }),
      choices: Array.from({ length: Math.max(0, endAge - firstAge) }, (_, i) => {
        const value = firstAge + i, picked = minorAt(value);
        return { value, current: value === currentAge, top: `${birthYear + value - 1}年`, sub: `${picked.signBranch}${picked.palace}` };
      }) },
  ];
  return <section className="qizheng-fortune-card" aria-label={title}>
    {(simple ? rows.slice(0, 1) : rows).map(({ label, active, select, choices }, index) => <div className="qizheng-fortune-row" key={label}>
      <div className="qizheng-fortune-row-title">{label}</div>
      <CycleStrip className="qizheng-fortune-strip" buttonClassName="qizheng-fortune-item"
        label={label} active={active} onSelect={select} layoutKey={chart} selectionKey={index === 1 ? selection : undefined}
        choices={choices.map(({ value, current, top, sub }) => ({ value, current, content: <>
          <span className="qizheng-fortune-top">{top}</span><span className="qizheng-fortune-sub">{sub}</span>
        </> }))} />
    </div>)}
    <p className="wb-note-box text-xs" aria-live="polite">
      {birthYear + age - 1}年 · 虚岁{age}岁 · {minor.basis}{minor.signBranch}{minor.palace} · 限度{selectedLimit.limitXiu}{selectedLimit.limitXiuDegree.toFixed(1)}° · {qizhengStarName(selectedLimit.limitDuZhu) ?? selectedLimit.limitDuZhu}
    </p>
  </section>;
}
