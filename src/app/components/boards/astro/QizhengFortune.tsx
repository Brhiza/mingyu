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
  const [picked, setSelection] = useState<{ chart: QizhengData; index: number; age?: number }>();
  const selection = picked?.chart === chart ? picked : undefined;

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
  const cycle = asNumber(timeLords?.cycleNumber) ?? 1;
  const offset = (cycle - 1) * cycleYears;
  const currentIndex = limits.findIndex((limit) => limit.signIndex === asNumber(current?.signIndex));
  const minorSnap = timeLords?.currentMinorLimit;
  const elapsedAge = timeLords?.elapsedAgeYears;
  const hasSnapshotFields = Boolean(
    current && minorSnap && asString(minorSnap.signBranch) && asString(minorSnap.palace)
    && Number.isFinite(elapsedAge) && Number.isFinite(current.limitXiuDegree),
  );
  const index = selection?.index ?? Math.max(0, currentIndex);
  const snapshot = selection?.age === undefined && currentYear !== undefined && index === currentIndex && hasSnapshotFields ? current : undefined;
  const limit = limits[index];
  const firstAge = Math.ceil(offset + limit.startAge + 1);
  const endAge = Math.ceil(offset + limit.endAge + 1);
  const pickedAge = selection?.age;
  const age = pickedAge !== undefined && pickedAge >= firstAge && pickedAge < endAge ? pickedAge : firstAge;
  let selectedLimit: ReturnType<typeof resolveDongweiMajorLimit>;
  try {
    selectedLimit = snapshot ?? resolveDongweiMajorLimit(limits, mingDegree, boundaries, age);
  } catch {
    return null;
  }
  const title = cycle > 1 ? `洞微大限 · 第${cycle}轮` : '洞微大限';

  function minorAt(yearAge: number) {
    return qizhengAnnualMinorLimit(palaces, birthYear!, birthGanZhi!, birthYear! + yearAge - 1);
  }

  const minor = snapshot ? timeLords!.currentMinorLimit : minorAt(age);
  const toAge = (value: number) => Number((value + offset).toFixed(1));
  const rows = [
    { label: title, active: index, select: (value: number) => setSelection({ chart, index: value }),
      choices: limits.map((item, value) => ({
        value, current: value === currentIndex && currentYear !== undefined,
        top: `${item.signBranch}${item.palace}`, sub: `${toAge(item.startNominalAge)}–${toAge(item.endNominalAge)}岁`,
      })) },
    { label: '年支小限对照', active: snapshot ? -1 : age, select: (value: number) => setSelection({ chart, index, age: value }),
      choices: Array.from({ length: Math.max(0, endAge - firstAge) }, (_, i) => {
        const value = firstAge + i, picked = minorAt(value);
        return { value, current: false, top: `${birthYear + value - 1}年`, sub: `${picked.signBranch}${picked.palace}` };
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
      {snapshot
        ? `${chart.flowing?.time.kind === 'year' ? '立春快照' : '流曜时点'} ${chart.flowing?.time.localDateTime} · 实足${elapsedAge!.toFixed(2)}周岁 · 生日小限`
        : `${birthYear + age - 1}年 · 整数虚岁${age}岁对照 · ${age === 1 ? '出生年支' : '立春年支'}小限`}
      {minor.signBranch}{minor.palace} · 限度{selectedLimit.limitXiu}{Number.isFinite(selectedLimit.limitXiuDegree) ? `${selectedLimit.limitXiuDegree.toFixed(2)}°` : '—'} · {qizhengStarName(selectedLimit.limitDuZhu) ?? selectedLimit.limitDuZhu}
    </p>
  </section>;
}
