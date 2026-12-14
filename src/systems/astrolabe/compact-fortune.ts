import { formatOrb } from '../astronomy/circle-math';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { wholeSignHouse, zodiacSignIndex } from '../astronomy/circle-math';
import { WESTERN_SIGNS_ZH as signs } from '../astrology/constants';
import { anniversaryAt, calendarProfectionAge, profectionPlacement } from '../astrology/profection';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { allowsAstroSupplement, resolveAstroTimingWindow } from './annual-window';
import { uniqueFlowAxisContacts } from './synastry-axes';
import type { AstrolabeIndependentData } from '../astrolabe';
import { astroHouseDomains, classicalRulers, formatPointDignityAndSolar, houseDomains, natalSignPlacement } from './compact-basics';
import { formatAstroHouseSystem } from '../prompt-format';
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
  if (!allowsAstroSupplement(data, 'profection')) return '';
  const timing = resolveAstroTimingWindow(data, question, referenceTime, timingMode);
  if (!timing?.canSupplement || timing.scope.granularity === 'natal') return '';
  const { civil, refTs, refWall, refYear, scope } = timing;
  const birth = data.input.birth;
  const birthYear = birth.year;
  const flowTs = parseIsoTimestamp(data.flow?.reference.utcDateTime ?? '');
  const flowWall = Number.isFinite(flowTs) ? new Date(civil.toWall(flowTs)) : undefined;
  const flowProfection = data.flow?.profection;
  const flowYear = flowProfection?.status === 'calculated' ? flowWall?.getUTCFullYear() : undefined;
  const focusYear = flowYear ?? scope.referenceYear;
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
    const { house, signIndex, signZh } = profectionPlacement(ascSignIndex, age);
    return { age, houseNum: house, sign: signZh, ruler: classicalRulers[signIndex] };
  };
  const ageAt = (timestamp: number) => calendarProfectionAge(natalTs, timestamp, birth).years;
  const describe = (e: ReturnType<typeof atAge>) => `${e.age}岁·${e.houseNum}宫${e.sign}·年主${e.ruler.name}`;
  const sunLon = data.points.find((p) => p.id === 'sun')?.longitude ?? 0;
  if (timing.intervals) {
    const rulers = new Map<number, string>();
    const describeAge = (age: number) => {
      const entry = atAge(age);
      if (!rulers.has(age)) rulers.set(age, `${age}岁年主：${describeRuler(entry)}`);
      return describe(entry);
    };
    const visible = scope.focus === 'explicit-years' ? timing.intervals.slice(0, 5) : timing.intervals;
    const rows = visible.map(({ from, until, label }) => {
      const first = ageAt(from), last = ageAt(until - 1);
      const changes = [describeAge(first)];
      const natalYear = new Date(natalWall).getUTCFullYear();
      for (let age = first + 1; age <= last; age++) {
        const anniversary = civil.fromWall(anniversaryAt(natalWall, natalYear + age));
        const local = new Date(civil.toWall(anniversary)).toISOString().slice(0, 19);
        changes.push(`${local}起 ${describeAge(age)}`);
      }
      return `推运目标：${label} 小限（出生地当地时间）${changes.join(' → ')}`;
    });
    if (visible.length < timing.intervals.length) rows.push(`指定${timing.intervals.length}个有效时段，小限择列前5段。`);
    return [...rows, ...rulers.values()].join('\n');
  }
  const current = atAge(ageAt(refTs));
  type ProfectionEntry = ReturnType<typeof atAge> & { year: number; birthday?: string; afterBirthday?: ReturnType<typeof atAge> };
  const flowTarget: ProfectionEntry | undefined = flowProfection?.status === 'calculated' && flowYear !== undefined
    ? { year: flowYear, age: flowProfection.ageYears, houseNum: flowProfection.annual.house,
      sign: flowProfection.annual.signZh, ruler: classicalRulers[flowProfection.annual.signIndex] }
    : undefined;
  const profectFor = (year: number): ProfectionEntry => {
    const anniversary = year === birthYear ? natalTs : civil.fromWall(anniversaryAt(natalWall, year));
    const showBirthday = birth.month >= 10 || year === focusYear || scope.years.includes(year);
    if (year === scope.referenceYear) {
      if (refTs < anniversary && showBirthday) {
        const afterBirthday = atAge(ageAt(anniversary));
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
    const afterAge = atAge(ageAt(anniversary));
    if (year > birthYear && showBirthday && anniversary > civil.fromWall(Date.UTC(year, 0, 1))) {
      const beforeAge = atAge(ageAt(anniversary - 1));
      if (beforeAge.age !== afterAge.age) {
        return {
          year,
          ...beforeAge,
          birthday: new Date(civil.toWall(anniversary)).toISOString().slice(0, 19),
          afterBirthday: afterAge,
        };
      }
    }
    const timestamp = civil.fromWall(anniversaryAt(refWall, year));
    return { year, ...atAge(ageAt(Math.max(natalTs, timestamp))) };
  };

  const entries = targetYears.map(profectFor);
  const chainLine = `小限年运：${entries
    .map((e) => {
      const isCurrentYear = e.year === scope.referenceYear;
      const change = e.birthday && e.afterBirthday && e.age !== e.afterBirthday.age
        ? `${e.birthday.slice(5, 10)}起 → ${describe(e.afterBirthday)}`
        : '';
      if (isCurrentYear) {
        return `${e.year}(${describe(current)}·当前)${change ? `[${change}]` : ''}`;
      }
      return `${e.year}(${describe(e)}${change ? `｜${change}` : ''})`;
    })
    .join('｜')}`;
  const boundaryCandidates = entries.filter((e) => e.birthday);
  const boundary = boundaryCandidates.find((e) => e.year === scope.referenceYear)
    ?? boundaryCandidates.find((e) => e.year === focusYear) ?? boundaryCandidates[0];
  const boundaryLine = boundary ? `生日切换（出生地当地时间）：${boundary.birthday} 起为${describe(boundary.afterBirthday!)}。` : '';

  const sameYearFlow = flowTarget?.year === refYear && flowTs !== refTs ? flowTarget : undefined;
  const focus = sameYearFlow ?? entries.find((e) => e.year === focusYear) ?? entries[0]!;
  function describeRuler(entry: ReturnType<typeof atAge>) {
    const effectiveDomains = astroHouseDomains(entry.age < 16);
    const natalSystem = formatAstroHouseSystem(data.basis.houseSystem);
    const rulerPt = data.points.find((p) => p.id === entry.ruler.id);
    const dignity = rulerPt ? formatPointDignityAndSolar(rulerPt, sunLon).replace(/^（|）$/g, '') : '';
    const wsHouse = rulerPt ? wholeSignHouse(zodiacSignIndex(rulerPt.longitude), ascSignIndex) : undefined;
    const houseNote = rulerPt && data.basis.houseSystem !== 'whole_sign' && wsHouse !== undefined
      ? `${natalSystem}第${rulerPt.house}宫/整宫第${wsHouse}宫`
      : rulerPt ? `第${rulerPt.house}宫` : '';
    const ruler = rulerPt ? `${entry.ruler.name}(本命${rulerPt.sign}${houseNote}${dignity ? `·${dignity}` : ''})` : entry.ruler.name;
    let wholeSignTag = '';
    if (data.basis.houseSystem !== 'whole_sign') {
      const { cusps, holder } = natalSignPlacement(data.houses, entry.sign, signs.indexOf(entry.sign));
      const natalMap = cusps.length ? `对应${natalSystem}第${cusps.join('/')}宫首`
        : holder ? `被劫夺于${natalSystem}第${holder}宫内` : '本命宫首资料不足';
      wholeSignTag = `整宫制第${entry.houseNum}宫(${entry.sign}·${natalMap}，勿混本命宫)，`;
    }
    return `${ruler}，引动${entry.houseNum}宫（${wholeSignTag}${effectiveDomains[entry.houseNum - 1]}）`;
  }

  let flowNote = hasAutoTransit ? '轻量外行星行运见【推运参考】' : '未附行运快照，仅按本命小限年主定位';
  if (data.flow?.transit) {
    const topAspects = uniqueFlowAxisContacts(data.flow.transit.aspects)
      .sort((a, b) => a.deviation - b.deviation)
      .slice(0, 2)
      .map((a) => `${a.movingName}${a.label}本命${a.natalName}(${formatOrb(a.deviation, 1)}°)`);
    flowNote = topAspects.length ? `行运焦点：${topAspects.join('、')}` : '行运快照已附（无紧密主相位）';
  } else if (data.flow) {
    flowNote = '推运快照见下方明细';
  }

  const switchRule = birth.month === 2 && birth.day === 29 ? '闰年02-29、平年02-28换限'
    : `每年${String(birth.month).padStart(2, '0')}-${String(birth.day).padStart(2, '0')}换限`;
  const focusLabel = sameYearFlow ? '推运目标'
    : focus.year === scope.referenceYear ? '当前'
    : focus.birthday && focus.age !== focus.afterBirthday?.age ? '生日前'
    : `${focus.year}年目标`;
  const detailLine = `${focusLabel}年主：${describeRuler(focusLabel === '当前' ? current : focus)}（${switchRule}）；${flowNote}`;
  const afterTargetLine = focus.birthday && focus.afterBirthday && focus.age !== focus.afterBirthday.age && focus.year !== scope.referenceYear
    ? `${focus.year}年生日后年主：${describeRuler(focus.afterBirthday)}`
    : undefined;
  const currentLine = focusLabel !== '当前' ? `当前年主：${describeRuler(current)}` : undefined;
  const flowLine = sameYearFlow && flowWall
    ? `推运目标：${flowWall.toISOString().slice(0, 19).replace('T', ' ')}（当地）${describe(sameYearFlow)}`
    : undefined;
  return [chainLine, boundaryLine, flowLine, currentLine, detailLine, afterTargetLine].filter(Boolean).join('\n');
}
