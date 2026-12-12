import qizhengData from './qizheng-tables.json';
import { indexBy } from '../shared/declarative';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import { civilDateAtReference, civilDateTimeToUtcTimestamp } from '../shared/civil-time';
import { resolveFlowTime } from './flow-time';
import { qizhengBirthdayMinorLimit } from './time-lords';
import { QIZHENG_PALACE_RULERS as masters, qizhengStarName } from './tradition';
import type { QizhengData } from '../qizheng';

type Data = QizhengData;
const shortMasterToEnNanName: Record<string, string> = qizhengData.shortMasterToEnNanName;
const dongweiStandardPalaceYears: Record<string, number> = qizhengData.dongweiStandardPalaceYears;

export const isNodeOppositionPair = (star1: string, star2: string) => {
  const s1 = qizhengStarName(star1.replace(/^(?:流曜|本命)/u, '')) ?? star1;
  const s2 = qizhengStarName(star2.replace(/^(?:流曜|本命)/u, '')) ?? star2;
  return (s1 === '罗睺' && s2 === '计都') || (s1 === '计都' && s2 === '罗睺');
};

export function buildQizhengCompactFortune(
  data: Data,
  question: string,
  flowing: Data['flowing'],
  limits: Data['timeLords'],
  referenceTime?: string,
  timingMode?: FortuneTimingMode,
  isExactRefAnchor = false,
): string {
  const birthYear = data.input.birth.year;
  const reference = flowing ? new Date(flowing.time.timestamp) : referenceTime;
  const civilReference = reference && Number.isFinite(new Date(reference).getTime())
    ? civilDateAtReference(reference, data.input.birth, 8) : undefined;
  const refTs = civilReference && civilDateTimeToUtcTimestamp(civilReference, data.basis.timezone);
  const maxYear = 2200;
  const fScope = inferFortuneScope(question, civilReference?.year, refTs, birthYear, timingMode, { minYear: 1900, maxYear });
  if (fScope.granularity === 'natal') return '';

  let targetYears = fScope.years.filter((y) => y >= birthYear);
  if (!targetYears.length) targetYears = [Math.max(fScope.referenceYear, birthYear)];
  while (targetYears.length < 3 && targetYears.at(-1)! < maxYear) targetYears.push(targetYears.at(-1)! + 1);
  if (targetYears.length > 5) targetYears = targetYears.slice(0, 5);

  const enNanRole = (shortMaster: string): string => {
    if (shortMaster === data.mingZhu) return '命主';
    const canonical = shortMasterToEnNanName[shortMaster] ?? shortMaster;
    if (data.enNan.enStars.includes(canonical)) return '恩';
    if (data.enNan.yongStars.includes(canonical)) return '用';
    if (data.enNan.chouStars.includes(canonical)) return '仇';
    if (data.enNan.nanStars.includes(canonical)) return '难';
    return '比';
  };
  const starByName = indexBy(data.stars, ({ name }) => qizhengStarName(name) ?? name);
  const describeMasterStatus = (shortMaster: string) => {
    const canonical = qizhengStarName(shortMaster) ?? shortMaster;
    const star = starByName.get(canonical);
    const role = enNanRole(shortMaster);
    const dig = star ? `/${star.dignity}${star.retrograde ? '·逆' : ''}` : '';
    const stripFlowPrefix = (s: string) => qizhengStarName(s.replace(/^(?:流曜|本命)/u, '')) ?? s.replace(/^(?:流曜|本命)/u, '');
    const flowHit = flowing?.transits
      .filter((t) => {
        const s1 = stripFlowPrefix(t.star1);
        const s2 = stripFlowPrefix(t.star2);
        return t.type !== '六合'
          && !isNodeOppositionPair(s1, s2)
          && (s1 === canonical || s2 === canonical || s1 === data.mingZhu || s2 === data.mingZhu)
          && t.orb <= 3;
      })
      .slice(0, 2)
      .map((t) => `${t.star1}${t.type}${t.star2}`) ?? [];
    return `主星${shortMaster}[${role}${dig}]${flowHit.length ? `·流曜触发:${flowHit.join('/')}` : ''}`;
  };

  let line1: string;
  const activeLimit = limits?.currentMajorLimit;
  if (limits && activeLimit) {
    const dwMaster = masters[activeLimit.signBranch];
    const continuousNominalAge = (limits.elapsedAgeYears + 1).toFixed(2);
    line1 = `洞微大限：虚岁${continuousNominalAge}岁行${activeLimit.signBranch}宫${activeLimit.palace}（虚岁${activeLimit.startNominalAge.toFixed(2)}–${activeLimit.endNominalAge.toFixed(2)}岁·${describeMasterStatus(dwMaster)}）${flowing ? `｜流年太岁${limits.annualBranch}入${limits.annualPalace.palace}` : '｜出生基准'}`;
  } else {
    const refNominalAge = Math.max(1, fScope.referenceYear - birthYear + 1);
    let cursor = 1;
    const stdLimits = Array.from({ length: 12 }, (_, step) => {
      const p = data.twelvePalaces[(12 - step) % 12];
      const span = dongweiStandardPalaceYears[p.palace] ?? 10;
      const startAge = cursor;
      const endAge = cursor + span;
      cursor = endAge;
      return { ...p, startAge, endAge };
    });
    const totalSpan = cursor - 1;
    const cycleAge = ((refNominalAge - 1) % totalSpan) + 1;
    const active = stdLimits.find((item) => cycleAge >= item.startAge && cycleAge < item.endAge) ?? stdLimits.at(-1)!;
    const dwMaster = masters[active.signBranch];
    line1 = `洞微大限：虚岁${refNominalAge}岁行${active.signBranch}宫${active.palace}（虚岁${active.startAge}–${active.endAge - 1}岁/${active.endAge}交下限·${describeMasterStatus(dwMaster)}）｜命主${data.mingZhu}(${data.enNan.mingElement})`;
  }

  const yearEntries = [...new Set(targetYears)].map((y) => {
    const useLimitsNow = Boolean(limits && flowing && y === flowing.time.flowYear);
    const target = y === flowing?.time.flowYear ? flowing.time : resolveFlowTime({ kind: 'year', year: y }, data.input.birth);
    const minor = useLimitsNow && limits
      ? limits.currentMinorLimit
      : qizhengBirthdayMinorLimit(data.twelvePalaces, data.basis.utcTimestamp, Math.max(data.basis.utcTimestamp, target.timestamp),
        (data.basis.civilTimezone ?? data.basis.timezone), target.timestamp < data.basis.utcTimestamp ? (data.basis.civilTimezone ?? data.basis.timezone) : target.timezone, data.input.birth.timeZoneId);
    const gz = useLimitsNow && limits
      ? limits.annualGanZhi
      : target.timestamp < data.basis.utcTimestamp ? data.shensha.basis.yearGanZhi : getYearSixtyCycle(y);
    const masterShort = masters[minor.signBranch];
    const curTag = flowing && y === flowing.time.flowYear ? '·当前' : '';
    let afterBirthdayTag = '';
    if ((!useLimitsNow || flowing?.time.kind === 'year') && minor.completedAge === y - birthYear - 1) {
      const birthTz = data.basis.civilTimezone ?? data.basis.timezone;
      const bdayTs = civilDateTimeToUtcTimestamp(
        { year: y, month: data.input.birth.month, day: data.input.birth.day, hour: 23, minute: 59, second: 0 },
        birthTz,
      ) + 3_600_000;
      const afterMinor = qizhengBirthdayMinorLimit(
        data.twelvePalaces,
        data.basis.utcTimestamp,
        Math.max(data.basis.utcTimestamp, bdayTs),
        birthTz,
        birthTz,
        data.input.birth.timeZoneId,
      );
      afterBirthdayTag = `/生日后满${afterMinor.completedAge}岁→${afterMinor.signBranch}${afterMinor.palace}`;
    } else if (isExactRefAnchor && y === flowing?.time.flowYear && minor.completedAge === y - birthYear && y > birthYear) {
      const birthTz = data.basis.civilTimezone ?? data.basis.timezone;
      const preBdayTs = civilDateTimeToUtcTimestamp(
        { year: y, month: 1, day: 15, hour: 12, minute: 0, second: 0 },
        birthTz,
      );
      if (preBdayTs >= data.basis.utcTimestamp) {
        const beforeMinor = qizhengBirthdayMinorLimit(
          data.twelvePalaces,
          data.basis.utcTimestamp,
          preBdayTs,
          birthTz,
          birthTz,
          data.input.birth.timeZoneId,
        );
        if (beforeMinor.completedAge !== minor.completedAge) {
          afterBirthdayTag = `/生日前满${beforeMinor.completedAge}岁→${beforeMinor.signBranch}${beforeMinor.palace}`;
        }
      }
    }
    return `${y}${gz}(${minor.completedAge}周岁·小限${minor.signBranch}${minor.palace}·主星${masterShort}[${enNanRole(masterShort)}]${curTag}${afterBirthdayTag})`;
  });
  const line2 = `流年小限：${yearEntries.join('｜')}（生日换岁，干支依立春）`;
  return `${line1}\n${line2}`;
}
