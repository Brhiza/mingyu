import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { zodiacSignIndex } from '../astronomy/circle-math';
import { WESTERN_SIGNS_ZH as signs } from '../astrology/constants';
import { anniversaryAt, calendarProfectionAge, profectionCivilClock } from '../astrology/advanced';
import { inferFortuneScope, type TargetDate, type TargetMonth } from '../../router-model/fortune-scope';
import { BEIJING_TIMEZONE_HOURS, formatCivilDate, HOUR_MS, parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { AstrolabeIndependentData } from '../astrolabe';
import { classicalRulers, findNatalHouseByCusps, formatPointDignityAndSolar, houseDomains } from './compact-basics';
import { buildExtendedSolarReturnAnchors } from './compact-solar-return';
import { buildLightweightOuterTransitSection } from './compact-transit';

export {
  buildExtendedSolarReturnAnchors,
  buildLightweightOuterTransitSection,
  classicalRulers,
  formatPointDignityAndSolar,
  houseDomains,
};

export function buildAstrolabeCompactProfection(
  data: AstrolabeIndependentData,
  question = '',
  referenceTime?: string,
  timingMode?: FortuneTimingMode,
  hasAutoTransit = false,
): string {
  const birth = data.input.birth;
  const birthYear = birth.year;
  const civil = profectionCivilClock(birth);
  const flowTs = parseIsoTimestamp(data.flow?.reference.utcDateTime ?? '');
  const flowWall = Number.isFinite(flowTs) ? new Date(civil.toWall(flowTs)) : undefined;
  const flowProfection = data.flow?.profection;
  const parsedRefTs = parseIsoTimestamp(referenceTime ?? data.flow?.reference.utcDateTime ?? '');
  const refTs = Number.isFinite(parsedRefTs) ? parsedRefTs : undefined;
  const refWall = refTs === undefined ? undefined : civil.toWall(refTs);
  const refYear = refWall === undefined ? undefined : new Date(refWall).getUTCFullYear();
  // Encode the native civil date for the scope parser, which reads timestamps in UTC+8.
  const scope = inferFortuneScope(question, refYear,
    refWall === undefined ? undefined : refWall - BEIJING_TIMEZONE_HOURS * HOUR_MS, birthYear, timingMode);
  if (scope.granularity === 'natal') return '';
  const questionInstants = Array.from(
    question.matchAll(/\b(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})\b/gi),
    ([raw, rawYmd]) => ({ rawYmd, ts: parseIsoTimestamp(raw) }),
  ).filter((item) => Number.isFinite(item.ts));
  const dateKey = (d: TargetDate) => formatCivilDate(d);

  const dates = scope.anchorDate ? [scope.anchorDate] : scope.focus === 'full-month-days' ? [] : scope.dates;
  // A single explicit month has one lead-in month.
  const months = scope.focus === 'month-term' && scope.months.length === 4 && (question.match(/\d{1,2}\s*月/g)?.length ?? 0) === 1
    ? [scope.months[1]!] : scope.months;
  const flowYear = flowProfection?.status === 'calculated' ? flowWall?.getUTCFullYear() : undefined;
  const focusMonth = scope.focus === 'short-term' ? undefined : months[0];
  const focusYear = dates[0]?.year ?? focusMonth?.year ?? scope.explicitYears[0] ?? flowYear ?? scope.referenceYear;
  const targetYears = [...new Set([...scope.years, focusYear])].filter((y) => y >= birthYear).sort((a, b) => a - b);
  if (!targetYears.length) targetYears.push(Math.max(scope.referenceYear, birthYear));
  while (targetYears.length < 3) targetYears.push(targetYears[targetYears.length - 1]! + 1);
  if (targetYears.length > 5) {
    const removed = targetYears.splice(5);
    if (removed.includes(focusYear)) targetYears[4] = focusYear;
  }

  const natalTs = parseIsoTimestamp(data.basis.utcDateTime);
  const natalWall = civil.toWall(natalTs);
  const ascSignIndex = zodiacSignIndex(data.angles.find(({ id }) => id === 'asc')!.longitude);
  const atAge = (age: number) => {
    const houseNum = (age % 12) + 1;
    const signIndex = (ascSignIndex + (age % 12)) % 12;
    return { age, houseNum, sign: signs[signIndex], ruler: classicalRulers[signIndex] };
  };
  const ageAt = (timestamp: number) => Math.max(0, calendarProfectionAge(natalTs, timestamp, birth).years);
  const current = refTs !== undefined ? atAge(ageAt(refTs)) : undefined;
  type ProfectionEntry = ReturnType<typeof atAge> & { year: number; birthday?: string; afterBirthday?: ReturnType<typeof atAge> };
  const flowTarget: ProfectionEntry | undefined = flowProfection?.status === 'calculated' && flowYear !== undefined
    ? { year: flowYear, age: flowProfection.ageYears, houseNum: flowProfection.annual.house,
      sign: flowProfection.annual.signZh, ruler: classicalRulers[flowProfection.annual.signIndex] }
    : undefined;
  const profectFor = (year: number, date?: TargetDate, month?: TargetMonth, instant?: number): ProfectionEntry => {
    if (date) {
      const timestamp = instant ?? questionInstants.find(({ rawYmd }) => rawYmd === dateKey(date))?.ts
        ?? (flowWall?.getUTCFullYear() === year && flowWall.getUTCMonth() + 1 === date.month && flowWall.getUTCDate() === date.day
          ? flowTs : civil.fromWall(Date.UTC(year, date.month - 1, date.day, 12)));
      return { year, ...atAge(ageAt(timestamp)) };
    }
    if (month) {
      const start = civil.fromWall(Date.UTC(year, month.month - 1, 1));
      const end = civil.fromWall(Date.UTC(year, month.month, 1));
      const first = atAge(ageAt(start));
      const last = atAge(ageAt(end - 1000));
      const anniversary = year === birthYear ? natalTs : civil.fromWall(anniversaryAt(natalWall, year));
      return { year, ...first, ...(anniversary >= start && anniversary < end && {
        birthday: new Date(civil.toWall(anniversary)).toISOString().slice(0, 19), afterBirthday: last,
      }) };
    }
    if (current && year === scope.referenceYear) {
      const anniversary = year === birthYear ? natalTs : civil.fromWall(anniversaryAt(natalWall, year));
      if (refTs !== undefined && refTs < anniversary && (birth.month >= 10 || scope.explicitYears.includes(year) || year === focusYear || (!focusMonth && scope.years.includes(year)))) {
        const afterBirthday = atAge(ageAt(anniversary + 60_000));
        if (afterBirthday.age !== current.age) {
          return {
            year,
            ...current,
            birthday: new Date(civil.toWall(anniversary)).toISOString().slice(0, 19),
            afterBirthday,
          };
        }
      }
      return { year, ...current };
    }
    if (flowTarget?.year === year) return flowTarget;
    const anniversary = year === birthYear ? natalTs : civil.fromWall(anniversaryAt(natalWall, year));
    const afterAge = atAge(ageAt(anniversary + 60_000));
    if (year > birthYear && (birth.month >= 10 || scope.explicitYears.includes(year) || year === focusYear || (!focusMonth && scope.years.includes(year)))) {
      const beforeAge = atAge(Math.max(0, afterAge.age - 1));
      if (beforeAge.age !== afterAge.age) {
        return {
          year,
          ...beforeAge,
          birthday: new Date(civil.toWall(anniversary)).toISOString().slice(0, 19),
          afterBirthday: afterAge,
        };
      }
    }
    const timestamp = civil.fromWall(anniversaryAt(refWall ?? natalWall, year));
    return { year, ...atAge(ageAt(timestamp)) };
  };

  const entries = targetYears.map((year) => profectFor(year,
    dates.find((date) => date.year === year), months.find((month) => month.year === year)));
  const describe = (e: ReturnType<typeof atAge>) => `${e.age}岁·${e.houseNum}宫${e.sign}·年主${e.ruler.name}`;
  const chainLine = `小限年运：${entries
    .map((e) => {
      const isCurrentYear = e.year === scope.referenceYear;
      const change = e.birthday && e.afterBirthday && e.age !== e.afterBirthday.age
        ? `${e.birthday.slice(5, 10)}起 → ${describe(e.afterBirthday)}`
        : '';
      if (isCurrentYear && current) {
        return `${e.year}(${describe(current)}·当前)${change ? `[${change}]` : ''}`;
      }
      return `${e.year}(${describe(e)}${change ? `｜${change}` : ''}${isCurrentYear ? '·当前' : ''})`;
    })
    .join('｜')}`;
  const boundaryCandidates = entries.filter((e) => e.birthday);
  const explicitMonthBirthdays = months.length
    ? boundaryCandidates.filter((e) => months.some((m) => m.year === e.year))
    : [];
  const chosenBoundary = explicitMonthBirthdays.length
    ? explicitMonthBirthdays
    : (() => {
        const picked = boundaryCandidates.find((e) => e.year === scope.referenceYear)
          ?? boundaryCandidates.find((e) => e.year === focusYear)
          ?? boundaryCandidates[0];
        return picked ? [picked] : [];
      })();
  const boundaries = chosenBoundary.map((e) => `生日切换（出生地当地时间）：${e.birthday} 起为${describe(e.afterBirthday!)}。`);
  const isTargetDate = (target: TargetDate | TargetMonth): target is TargetDate => 'day' in target;
  const targets = scope.focus === 'short-term' ? [] : dates.length ? dates : months;
  const seenInstants = new Set<number>();
  const expandedTargets = targets.flatMap<{ target: TargetDate | TargetMonth; instant?: number }>((target) => {
    if (!isTargetDate(target) || !questionInstants.length) return [{ target }];
    const key = dateKey(target);
    const instants = questionInstants.filter(({ rawYmd }) => rawYmd === key);
    if (!instants.length) return [{ target }];
    return instants.flatMap(({ ts }) => {
      if (seenInstants.has(ts)) return [];
      seenInstants.add(ts);
      return [{ target, instant: ts }];
    });
  });
  const comparesDates = scope.focus === 'explicit-dates' && expandedTargets.length > 1;
  const questionTargets = comparesDates
    ? expandedTargets.filter(({ target }) => target.year >= birthYear)
    : expandedTargets.filter(({ target }) => current && target.year === scope.referenceYear).slice(0, 1);
  const datedEntries = questionTargets.map(({ target, instant }) => ({ target, instant,
    entry: isTargetDate(target) ? profectFor(target.year, target, undefined, instant) : profectFor(target.year, undefined, target),
  }));
  const questionTargetLines = datedEntries.map(({ target, entry }) =>
    `推运目标：${target.year}年${target.month}月${isTargetDate(target) ? `${target.day}日` : ''} ${describe(entry)}`);

  const sameYearFlow = flowTarget?.year === refYear && flowTs !== refTs ? flowTarget : undefined;
  const flowIsFocus = sameYearFlow && !dates[0] && !focusMonth && !scope.explicitYears[0];
  const focus = flowIsFocus ? sameYearFlow : entries.find((e) => e.year === focusYear) ?? entries[0]!;
  const sunLon = data.points.find((p) => p.id === 'sun')?.longitude ?? 0;
  const isMinor = current ? current.age < 16 : scope.referenceYear < birthYear + 16;
  const effectiveDomains = isMinor
    ? houseDomains.map((d, i) => (i === 4 ? '创造·兴趣' : i === 6 ? '合作·人际' : d))
    : houseDomains;
  const describeRuler = (entry: ReturnType<typeof atAge>) => {
    const rulerPt = data.points.find((p) => p.id === entry.ruler.id);
    const dignity = rulerPt ? formatPointDignityAndSolar(rulerPt, sunLon).replace(/^（|）$/g, '') : '';
    const wsHouse = rulerPt ? ((zodiacSignIndex(rulerPt.longitude) - ascSignIndex + 12) % 12) + 1 : undefined;
    const houseNote = rulerPt && data.basis.houseSystem !== 'whole_sign' && wsHouse !== undefined
      ? `四分仪第${rulerPt.house}宫/整宫第${wsHouse}宫`
      : rulerPt ? `第${rulerPt.house}宫` : '';
    const ruler = rulerPt ? `${entry.ruler.name}(本命${rulerPt.sign}${houseNote}${dignity ? `·${dignity}` : ''})` : entry.ruler.name;
    let wholeSignTag = '';
    if (data.basis.houseSystem !== 'whole_sign') {
      const cuspHouses = data.houses.filter((h) => h.sign === entry.sign).map((h) => h.house);
      const placidusMap = cuspHouses.length
        ? `对应四分仪第${cuspHouses.join('/')}宫首`
        : (() => {
            const signIdx = signs.indexOf(entry.sign);
            const holder = signIdx >= 0 ? findNatalHouseByCusps(data.houses, signIdx * 30 + 15) : undefined;
            return holder ? `被劫夺于四分仪第${holder}宫内` : '勿混四分仪本命宫';
          })();
      wholeSignTag = `整宫制第${entry.houseNum}宫(${entry.sign}·${placidusMap}，勿混四分仪本命宫)，`;
    }
    return `${ruler}，引动${entry.houseNum}宫（${wholeSignTag}${effectiveDomains[entry.houseNum - 1]}）`;
  };

  let flowNote = hasAutoTransit ? '轻量外行星行运见【推运参考】' : '未附行运快照，仅按本命小限年主定位';
  if (data.flow?.transit) {
    const topAspects = [...data.flow.transit.aspects]
      .sort((a, b) => a.deviation - b.deviation)
      .slice(0, 2)
      .map((a) => `${a.movingName}${a.label}本命${a.natalName}(${a.deviation.toFixed(1)}°)`);
    flowNote = topAspects.length ? `行运焦点：${topAspects.join('、')}` : '行运快照已附（无紧密主相位）';
  } else if (data.flow) {
    flowNote = '推运快照见下方明细';
  }

  const switchRule = `每年${String(birth.month).padStart(2, '0')}-${String(birth.day).padStart(2, '0')}换限`;
  const focusLabel = flowIsFocus ? '推运目标'
    : current && focus.year === scope.referenceYear ? '当前'
    : focus.birthday && focus.age !== focus.afterBirthday?.age ? '生日前'
    : focus.year !== scope.referenceYear ? `${focus.year}年目标` : '当前';
  const detailLine = `${focusLabel}年主：${describeRuler(focusLabel === '当前' && current ? current : focus)}（${switchRule}）；${flowNote}`;
  const afterTargetLine = focus.birthday && focus.afterBirthday && focus.age !== focus.afterBirthday.age && focus.year !== scope.referenceYear
    ? `${focus.year}年生日后年主：${describeRuler(focus.afterBirthday)}`
    : undefined;
  const currentLine = current && focusLabel !== '当前' ? `当前年主：${describeRuler(current)}` : undefined;
  const flowMatchesQuestion = sameYearFlow && flowWall && datedEntries.some(({ target, entry, instant }) =>
    instant !== undefined ? instant === flowTs
      : target.year === sameYearFlow.year && entry.age === sameYearFlow.age && flowWall.getUTCMonth() + 1 === target.month
        && (!isTargetDate(target) || flowWall.getUTCDate() === target.day));
  const flowLine = sameYearFlow && flowWall && !flowMatchesQuestion
    ? `推运目标：${flowWall.toISOString().slice(0, 19).replace('T', ' ')}（当地）${describe(sameYearFlow)}`
    : undefined;
  return [chainLine, ...boundaries, ...questionTargetLines, flowLine, currentLine, detailLine, afterTargetLine].filter(Boolean).join('\n');
}
