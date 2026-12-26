import qizhengData from './qizheng-tables.json';
import { indexBy } from '../shared/declarative';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import { timingQuestion } from '../../router-model/question-clean';
import { civilDateAtReference } from '../shared/civil-time';
import { anniversaryAt, astroCivilClock, skyTargetWindows, skyTargetYears } from '../astronomy/target-windows';
import { resolveFlowTime } from './flow-time';
import { qizhengBirthdayCounterpart, qizhengBirthdayMinorLimit, timeLords } from './time-lords';
import { resolveOffsetAtInstant } from '../shared/resolved-instant';
import { QIZHENG_PALACE_RULERS as masters, qizhengStarName } from './tradition';
import type { QizhengData } from '../qizheng';

type Data = QizhengData;
const shortMasterToEnNanName: Record<string, string> = qizhengData.shortMasterToEnNanName;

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
  visibleTransits: Data['aspects'] = [],
): string {
  const birthYear = data.input.birth.year;
  // 与行限实取时刻一致。年度盘在参考日重取行限时，立春只是年度快照。
  const reference = flowing && !isExactRefAnchor ? new Date(flowing.time.timestamp) : referenceTime;
  if (!reference || !Number.isFinite(new Date(reference).getTime())) return '';
  const civilReference = civilDateAtReference(reference, data.input.birth, 8);
  const maxYear = 2200;
  const fScope = inferFortuneScope(question, civilReference.year, civilReference, birthYear, timingMode, { minYear: 1900, maxYear });
  const periods = fScope.calendarPeriods;
  if (periods && !periods.ranges.length) return periods.note;
  if (fScope.granularity === 'natal') return '';
  if (fScope.springFestival && fScope.springFestival.year > 2199) return '该年超出春节历表范围，未补排所问时段。';
  const civil = astroCivilClock({ ...data.input.birth, timezone: data.basis.civilTimezone ?? data.basis.timezone });
  const windows = skyTargetWindows(fScope, timingQuestion(question), data.basis.utcTimestamp, civil);
  const years = windows ? skyTargetYears(windows, civil) : fScope.years;
  const targetYears = years.filter(y => y >= birthYear && y <= maxYear);
  const limitNote = years.some(y => y > maxYear) ? `超过${maxYear}年的部分未补排。` : '';
  if (new Date(reference).getTime() < data.basis.utcTimestamp || !targetYears.length) {
    return [periods?.note, limitNote, '参考时刻或所问区间内无支持的出生后时点，不补排行限。'].filter(Boolean).join('\n');
  }
  while (!windows && targetYears.length < 3 && targetYears.at(-1)! < maxYear) targetYears.push(targetYears.at(-1)! + 1);
  const omitted = targetYears.splice(5);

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
    const flowHit = visibleTransits
      .filter((t) => {
        const s1 = stripFlowPrefix(t.star1);
        const s2 = stripFlowPrefix(t.star2);
        return (s1 === canonical || s2 === canonical || s1 === data.mingZhu || s2 === data.mingZhu)
          && t.orb <= 3;
      })
      .slice(0, 2)
      .map((t) => `${t.star1}${t.type}${t.star2}`);
    return `主星${shortMaster}[${role}${dig}]${flowHit.length ? `·流曜触发:${flowHit.join('/')}` : ''}`;
  };

  if (!flowing) {
    const flowTimestamp = new Date(reference).getTime();
    limits = timeLords({
      gender: data.input.gender, birthYear, flowYear: civilReference.year,
      birthTimestamp: data.basis.utcTimestamp, flowTimestamp, palaces: data.twelvePalaces,
      birthTimezone: data.basis.civilTimezone ?? data.basis.timezone,
      flowTimezone: resolveOffsetAtInstant(flowTimestamp, data.input.birth), timeZoneId: data.input.birth.timeZoneId,
      mingDu: data.mingDu, mansionBoundaries: data.mansionBoundaries,
    });
  }
  let line1: string;
  const activeLimit = limits?.currentMajorLimit;
  if (limits && activeLimit) {
    const dwMaster = masters[activeLimit.signBranch];
    const continuousNominalAge = (limits.elapsedAgeYears + 1).toFixed(2);
    line1 = `洞微大限：虚岁${continuousNominalAge}岁行${activeLimit.signBranch}宫${activeLimit.palace}（虚岁${activeLimit.startNominalAge.toFixed(2)}–${activeLimit.endNominalAge.toFixed(2)}岁·${describeMasterStatus(dwMaster)}）｜${flowing ? '流年' : '参考日'}太岁${limits.annualBranch}入${limits.annualPalace.palace}`;
  } else {
    line1 = '缺少命度行限资料，不以固定年数替代洞微实度。';
  }

  if (windows && fScope.explicitAges?.length) {
    const natal = data.basis.utcTimestamp;
    const wallBirth = civil.toWall(natal);
    const stamp = (time: number) => new Date(civil.toWall(time)).toISOString().slice(0, 19).replace('T', ' ');
    const supported = windows.filter(w => new Date(civil.toWall(w.from)).getUTCFullYear() <= maxYear);
    const rows = supported.slice(0, 5).map(w => {
      const until = Math.min(w.until, civil.fromWall(Date.UTC(maxYear + 1, 0, 1)));
      const cuts = new Set([w.from]);
      const annual = new Map<number, number>();
      for (const year of skyTargetYears([{ ...w, until }], civil)) {
        const lichun = resolveFlowTime({ kind: 'year', year }, data.input.birth).timestamp;
        annual.set(year, lichun);
        const birthday = year === birthYear ? natal : civil.fromWall(anniversaryAt(wallBirth, year));
        for (const t of [lichun, birthday]) if (w.from < t && t < until) cuts.add(t);
      }
      const pieces = [...cuts].sort((a, b) => a - b).map(time => {
        const year = new Date(civil.toWall(time)).getUTCFullYear();
        const gz = getYearSixtyCycle(year - Number(time < annual.get(year)!));
        const minor = qizhengBirthdayMinorLimit(data.twelvePalaces, natal, time, data.basis.civilTimezone ?? data.basis.timezone,
          resolveOffsetAtInstant(time, data.input.birth), data.input.birth.timeZoneId);
        const master = masters[minor.signBranch];
        return `${stamp(time)}起${gz}·${minor.completedAge}周岁·小限${minor.signBranch}${minor.palace}·主星${master}[${enNanRole(master)}]`;
      });
      return `${w.label}：${pieces.join(' → ')}`;
    });
    return [`参考时刻｜${line1}`, '所问小限（出生地当地钟点换岁，年干支依立春）：', ...rows,
      supported.length > rows.length ? `共${supported.length}个问期，仅列前${rows.length}段。` : '', limitNote].filter(Boolean).join('\n');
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
    const sampleYear = useLimitsNow ? civilReference.year : y;
    const curTag = useLimitsNow ? (sampleYear === y ? '·当前' : `·当前（公历${sampleYear}年立春前）`)
      : target.timestamp < data.basis.utcTimestamp ? '·自出生时起' : '';
    let afterBirthdayTag = '';
    if (!useLimitsNow || flowing?.time.kind === 'year') {
      const other = qizhengBirthdayCounterpart(data.twelvePalaces, data.basis.utcTimestamp, sampleYear, minor.completedAge,
        data.basis.civilTimezone ?? data.basis.timezone, data.input.birth.timeZoneId);
      if (other) afterBirthdayTag = `/${other.side}满${other.completedAge}岁→${other.signBranch}${other.palace}`;
    }
    return `${y}${gz}(${minor.completedAge}周岁·小限${minor.signBranch}${minor.palace}·主星${masterShort}[${enNanRole(masterShort)}]${curTag}${afterBirthdayTag})`;
  });
  const line2 = `流年小限：${yearEntries.join('｜')}（生日换岁，干支依立春）`;
  return [periods?.note, windows ? '仅列参考行限与出生后有效问期所涉公历年的年度背景，不作所问月或逐日断语。' : '',
    line1, line2, omitted.length ? `仅列前5年，未列${omitted.join('、')}年。` : ''].filter(Boolean).join('\n');
}
