import { inferFortuneScope } from '../router-model/fortune-scope';
import { annualYearsForCivilScope } from './bazi/fortune-compact';
import { getYearSixtyCycle, LIUCHONG_MAP } from './ganzhi-foundation';
import { ziweiAnnualPeriods, type ZiweiPromptFlow } from './ziwei/horoscope-range';
import { formatBeijingInterval } from './shared/flow-window';
import { yearDivideLabels } from './ziwei/rule-summary';
import { synastryCivilWindows, synastryCoverage, withinSynastryWindows, ziweiYearsForWindows } from './synastry-windows';
import type { ZiweiExactData } from './ziwei';
import { getBeijingYear, parseIsoTimestamp } from './shared/civil-time';
import { formatScopeMutagens } from './ziwei-flying';
import { getMutagensByStem, getPalaceNames, type HeavenlyStem } from './ziwei/index';
import { computeZiweiSynastryFlowResonances, isSynastryKeyPalace } from './ziwei-synastry-flow-resonance';
import { isMinorZiweiSynastryCase, resolveEffectiveZiweiSynastryRelationship } from './ziwei-synastry-topic';
import { sanitizeMinorRomanceWording } from './minor-guard';
import type {
  ZiweiSynastryData,
  ZiweiSynastryPersonHoroscope,
  ZiweiSynastryPersonId,
} from './ziwei-synastry';

const periodName = (period: ZiweiSynastryPersonHoroscope['decadalPeriod']) =>
  period.kind === 'childhood' ? '童限' : '大限';

const periodLabel = (period: ZiweiSynastryPersonHoroscope['decadalPeriod']) =>
  `${periodName(period)}（${period.range.join('–')}岁）`;

function formatHoroscopePerson(label: string, h: ZiweiSynastryPersonHoroscope, flow?: ZiweiPromptFlow) {
  const age = flow ? `，${flow.exactAge}周岁/虚岁${flow.nominalAge}岁` : '';
  return `${label}（当地 ${h.localDateTime}，UTC${h.timezone >= 0 ? '+' : ''}${h.timezone}${age}）：\n`
    + `  ${periodName(h.decadalPeriod)}：${h.decadal.heavenlyStem}${h.decadal.earthlyBranch}（本命${h.decadal.natalPalace}，${h.decadalPeriod.range.join('–')}岁）；${formatScopeMutagens(h.decadal.mutagenPlacements)}\n`
    + `  流年：${h.yearly.heavenlyStem}${h.yearly.earthlyBranch}（本命${h.yearly.natalPalace}）；${formatScopeMutagens(h.yearly.mutagenPlacements)}`;
}

export type SynastryFlows = Record<ZiweiSynastryPersonId, ZiweiPromptFlow & { chart: ZiweiExactData }>;

/** 明确日历窗时覆盖双方异年界的错开段。仅问流年时仍取同一干支年的共同有效时段。 */
async function sharedYearPeriods(flows: SynastryFlows, years: number[], windows: ReturnType<typeof synastryCivilWindows>) {
  const limits = (flow: SynastryFlows['person1']) => ziweiAnnualPeriods(flow.chart, flow.validFrom, years);
  const [first, second] = await Promise.all([limits(flows.person1), limits(flows.person2)]);
  first.sort((a, b) => a.startTimestamp - b.startTimestamp);
  second.sort((a, b) => a.startTimestamp - b.startTimestamp);
  let cursor = 0;
  return first.flatMap(person1 => {
    while (cursor < second.length && second[cursor]!.endTimestamp <= person1.startTimestamp) cursor++;
    const parts = [];
    for (let i = cursor; i < second.length; i++) {
      const person2 = second[i]!;
      if (person2.startTimestamp >= person1.endTimestamp) break;
      if (!windows && person1.year !== person2.year) continue;
      const startTimestamp = Math.max(person1.startTimestamp, person2.startTimestamp);
      const endTimestamp = Math.min(person1.endTimestamp, person2.endTimestamp);
      if (startTimestamp >= endTimestamp) continue;
      for (const part of withinSynastryWindows({ startTimestamp, endTimestamp }, windows)) {
        parts.push({ ...part, person1, person2, year: person1.year, key: part.startTimestamp, span: formatBeijingInterval(part) });
      }
    }
    return parts;
  });
}

export async function renderZiweiSynastryHoroscopeSection(
  data: ZiweiSynastryData,
  people: Record<ZiweiSynastryPersonId, string>,
  question: string,
  currentTime?: string,
  flows?: SynastryFlows,
): Promise<string> {
  if (data.horoscopeComparison) {
    const h1 = data.horoscopeComparison.person1;
    const h2 = data.horoscopeComparison.person2;
    const crossHits: string[] = [];
    const sel = data.selected;
    if (sel) {
      const p1ByBranch = new Map<string, string>(sel.natal.person1.palaces.map((p) => [p.earthlyBranch, p.name]));
      const p2ByBranch = new Map<string, string>(sel.natal.person2.palaces.map((p) => [p.earthlyBranch, p.name]));
      const scanSide = (fromLabel: string, toLabel: string, h: ZiweiSynastryPersonHoroscope, targetMap: Map<string, string>, partnerHoroscope: ZiweiSynastryPersonHoroscope) => {
        for (const [scopeName, placements] of [[periodName(h.decadalPeriod), h.decadal.mutagenPlacements], ['流年', h.yearly.mutagenPlacements]] as const) {
          for (const m of placements) {
            if (m.mutagen !== '禄' && m.mutagen !== '忌') continue;
            const hitPalace = targetMap.get(m.targetBranch);
            const oppBranch = LIUCHONG_MAP[m.targetBranch as keyof typeof LIUCHONG_MAP];
            const oppPalace = oppBranch ? targetMap.get(oppBranch) : undefined;
            if (hitPalace && isSynastryKeyPalace(hitPalace)) {
              crossHits.push(`${fromLabel}${scopeName}化${m.mutagen}${m.star}飞入${toLabel}本命${hitPalace}(${m.targetBranch})${m.mutagen === '忌' && oppPalace ? `·冲${oppPalace}` : ''}`);
            }
            if (m.mutagen === '忌' && m.targetBranch === partnerHoroscope.yearly.earthlyBranch) {
              crossHits.push(`${fromLabel}${scopeName}化忌${m.star}正落${toLabel}流年命宫(${m.targetBranch})`);
            }
          }
        }
      };
      scanSide(people.person1, people.person2, h1, p2ByBranch, h2);
      scanSide(people.person2, people.person1, h2, p1ByBranch, h1);
    }
    const crossSummary = crossHits.length ? `\n双方运限交叉碰撞：${[...new Set(crossHits)].join('；')}。` : '';
    const scopeNote = data.annualSync ? '' : '本节只取上述参考时刻，未附逐年同步盘，不据此推断其他年份。';
    const out = `【运限合参】\n参考时刻 ${data.horoscopeComparison.referenceTime}\n${formatHoroscopePerson(people.person1, h1, flows?.person1)}\n${formatHoroscopePerson(people.person2, h2, flows?.person2)}${crossSummary}\n${data.horoscopeComparison.limitation}${scopeNote}`;
    return isMinorZiweiSynastryCase(data, question, currentTime) ? sanitizeMinorRomanceWording(out.replace(/大夫|流夫/g, '互动位')) : out;
  }
  if (data.input.referenceTime) {
    return '【运限合参】\n尚未选定双方出生候选；全部候选比较不汇总运限合参，选定双方候选后可查看。';
  }
  const selected = data.selected;
  const anchorTs = parseIsoTimestamp(currentTime ?? '');
  if (!selected || !Number.isFinite(anchorTs)) return '';
  if (!flows) return '【运限合参】当前时刻未能确认双方均已出生或运限资料不足，不推当下运限。';

  const effectiveRel = resolveEffectiveZiweiSynastryRelationship(data.input.relationship, question);
  const isChildren = effectiveRel === 'children' || isMinorZiweiSynastryCase(data, question, currentTime);
  const isCareer = effectiveRel === 'career' || effectiveRel === 'workplace';
  const isMarriage = effectiveRel === 'marriage' && !isChildren;
  const palLabel = (name: string) => (isChildren && (name === '夫妻' || name === '夫妻宫') ? '人际互动位' : name);

  const anchorYear = getBeijingYear(anchorTs);
  const scope = inferFortuneScope(question, anchorYear, anchorTs);
  if (scope.calendarPeriods && !scope.calendarPeriods.ranges.length) return scope.calendarPeriods.note;
  const currentFlowYears = { person1: flows.person1.year, person2: flows.person2.year };
  const windows = synastryCivilWindows(scope);
  const requested = windows ? ziweiYearsForWindows(windows)
    : [...new Set(Object.values(currentFlowYears).flatMap(year => annualYearsForCivilScope(scope, year)))].sort((a, b) => a - b);
  const firstCommonYear = Math.max(flows.person1.firstFlowYear, flows.person2.firstFlowYear);
  // syncYears 的公历年可能没有交集，但同号干支流年仍可覆盖次年一月。
  const targetYears = windows ? requested : requested.filter(y => y >= firstCommonYear);
  const periods = await sharedYearPeriods(flows, targetYears, windows);
  const overlapNote = windows ? synastryCoverage(windows, periods)
    : requested.length > new Set(periods.map(p => p.year)).size ? '早于双方共同出生下界或无共同区间的年份不列流运。\n' : '';
  type YearFlowMeta = {
    gz: string; yDecStem?: string; yDecJi: string; yDecJiBranch?: string; yJi: string; yJiBranch?: string;
    yLu?: string; yLuBranch?: string; yQuan?: string; yQuanBranch?: string; yKe?: string; yKeBranch?: string;
    yTianBranch?: string; ySpouseBranch?: string; yDecSpouseBranch?: string;
    yGuanBranch?: string; yCaiBranch?: string; yDecGuanBranch?: string; yDecCaiBranch?: string;
  };
  const personFlowMeta: Record<ZiweiSynastryPersonId, {
    decBranch?: string;
    decPalName?: string;
    decJiStar?: string;
    decJiBranch?: string;
    decGuanBranch?: string;
    decCaiBranch?: string;
    decSpouseBranch?: string;
    palaces: typeof selected.natal.person1.palaces;
    starPalace: Map<string, { name: string; branch: string; idx: number }>;
    yearMeta: Map<number, YearFlowMeta>;
  }> = {
    person1: { palaces: selected.natal.person1.palaces, starPalace: new Map(), yearMeta: new Map() },
    person2: { palaces: selected.natal.person2.palaces, starPalace: new Map(), yearMeta: new Map() },
  };

  const summarizePersonFlow = (id: ZiweiSynastryPersonId) => {
    const flow = flows[id];
    const ch = data.charts[id];
    const palaces = selected.natal[id].palaces;
    const mutagenSchool = 'basis' in ch ? ch.basis.rules.mutagenSchool : (data.input[id].rules?.mutagenSchool ?? 'default');
    const starPalace = personFlowMeta[id].starPalace;
    for (const pal of palaces) {
      for (const s of [...pal.majorStars, ...pal.minorStars]) {
        starPalace.set(s.name, { name: pal.name, branch: pal.earthlyBranch, idx: pal.index });
      }
    }
    const nomAge = flow.nominalAge;
    const p = flow.kind === 'decadal' ? palaces.find(palace => palace.index === flow.decadal.index) : undefined;
    const ages = `${flow.exactAge}周岁，当前虚岁${nomAge}岁`;
    let decadalText = `童限·${palLabel(palaces[flow.decadal.index]!.name)}（${ages}）`;
    const decNames = p ? getPalaceNames(p.index) : [];
    const fmtStarPal = (sName?: string) => {
      const info = sName ? starPalace.get(sName) : undefined;
      return info ? `${sName}@${palLabel(info.name)}` : '';
    };
    const palTag = (pal?: (typeof palaces)[number]) => {
      if (!pal) return '';
      const ms = pal.majorStars.map((s) => `${s.name}${s.mutagen ? `·${s.mutagen}` : ''}`).join('·');
      const opp = ms ? '' : palaces[(pal.index + 6) % 12]?.majorStars.map((s) => s.name).join('·') ?? '';
      return `${palLabel(pal.name)}[${ms || (opp ? `空借${opp}` : '空')}]`;
    };
    const findFriendIdx = (names: readonly string[]) => {
      const pu = names.indexOf('仆役');
      return pu >= 0 ? pu : names.indexOf('交友');
    };
    if (p) {
      personFlowMeta[id].decBranch = p.earthlyBranch;
      personFlowMeta[id].decPalName = palLabel(p.name);
      const decSpouseIdx = decNames.indexOf('夫妻');
      const decGuanIdx = decNames.indexOf('官禄');
      const decCaiIdx = decNames.indexOf('财帛');
      const decTianIdx = decNames.indexOf('田宅');
      const decQianIdx = decNames.indexOf('迁移');
      const decParentIdx = decNames.indexOf('父母');
      const decChildIdx = decNames.indexOf('子女');
      const decFriendIdx = findFriendIdx(decNames);
      personFlowMeta[id].decSpouseBranch = decSpouseIdx >= 0 ? palaces[decSpouseIdx]?.earthlyBranch : undefined;
      personFlowMeta[id].decGuanBranch = decGuanIdx >= 0 ? palaces[decGuanIdx]?.earthlyBranch : undefined;
      personFlowMeta[id].decCaiBranch = decCaiIdx >= 0 ? palaces[decCaiIdx]?.earthlyBranch : undefined;
      const dMut = getMutagensByStem(p.heavenlyStem as HeavenlyStem, mutagenSchool);
      personFlowMeta[id].decJiStar = dMut[3] ?? '';
      personFlowMeta[id].decJiBranch = dMut[3] ? starPalace.get(dMut[3])?.branch : undefined;
      const dSihuaParts = [
        dMut[0] ? `禄${fmtStarPal(dMut[0])}` : '',
        dMut[1] ? `权${fmtStarPal(dMut[1])}` : '',
        dMut[2] ? `科${fmtStarPal(dMut[2])}` : '',
        dMut[3] ? `忌${fmtStarPal(dMut[3])}` : '',
      ].filter((x) => !x.endsWith('@') && x);
      const isBoundary = nomAge === flow.range[1] ? '·末年换限临界' : '';
      const dMap = [
        ...(isChildren
          ? [
              decParentIdx >= 0 ? `大父本${palTag(palaces[decParentIdx])}` : '',
              decChildIdx >= 0 ? `大子本${palTag(palaces[decChildIdx])}` : '',
              decFriendIdx >= 0 ? `大友本${palTag(palaces[decFriendIdx])}` : '',
            ]
          : [decSpouseIdx >= 0 ? `大夫本${palTag(palaces[decSpouseIdx])}` : '']),
        decGuanIdx >= 0 ? `大官本${palTag(palaces[decGuanIdx])}` : '',
        decCaiIdx >= 0 ? `大财本${palTag(palaces[decCaiIdx])}` : '',
        decQianIdx >= 0 ? `大迁本${palTag(palaces[decQianIdx])}` : '',
        decTianIdx >= 0 ? `大田本${palTag(palaces[decTianIdx])}` : '',
      ].filter(Boolean).join('·');
      const dFu = dMap ? `，${dMap}` : '';
      const dSihua = dSihuaParts.length ? `，大限${dSihuaParts.join('/')}` : '';
      decadalText = `${palLabel(p.name)}${p.heavenlyStem}${p.earthlyBranch}(${flow.range.join('–')}岁，${ages}${isBoundary}${dFu}${dSihua})`;
    }
    const yearsItems = periods.map(({ span, key, ...part }) => {
      const y = part[id].year;
      const gz = getYearSixtyCycle(y);
      const yPal = palaces.find((x) => x.earthlyBranch === gz[1]);
      if (!yPal) return `${y}${gz}${span}`;
      const limit = part[id];
      const limitPalace = palaces.find(p => p.index === limit.index);
      const yDecPal = limit.kind === 'decadal' ? limitPalace : undefined;
      const yDecNames = yDecPal ? getPalaceNames(yDecPal.index) : [];
      const yNames = getPalaceNames(yPal.index);
      const ySpouseIdx = yNames.indexOf('夫妻');
      const yGuanIdx = yNames.indexOf('官禄');
      const yCaiIdx = yNames.indexOf('财帛');
      const yQianIdx = yNames.indexOf('迁移');
      const yTianIdx = yNames.indexOf('田宅');
      const yParentIdx = yNames.indexOf('父母');
      const yChildIdx = yNames.indexOf('子女');
      const yFriendIdx = findFriendIdx(yNames);
      const yDecSpouseIdx = yDecNames.indexOf('夫妻');
      const yDecGuanIdx = yDecNames.indexOf('官禄');
      const yDecCaiIdx = yDecNames.indexOf('财帛');
      const ySpouseNatal = ySpouseIdx >= 0 ? palTag(palaces[ySpouseIdx]) : '';
      const yGuanNatal = yGuanIdx >= 0 ? palTag(palaces[yGuanIdx]) : '';
      const yCaiNatal = yCaiIdx >= 0 ? palTag(palaces[yCaiIdx]) : '';
      const yQianNatal = yQianIdx >= 0 ? palTag(palaces[yQianIdx]) : '';
      const yTianNatal = yTianIdx >= 0 ? palTag(palaces[yTianIdx]) : '';
      const yParentNatal = yParentIdx >= 0 ? palTag(palaces[yParentIdx]) : '';
      const yChildNatal = yChildIdx >= 0 ? palTag(palaces[yChildIdx]) : '';
      const yFriendNatal = yFriendIdx >= 0 ? palTag(palaces[yFriendIdx]) : '';
      const yMut = getMutagensByStem(gz[0] as HeavenlyStem, mutagenSchool);
      const [lu = '', quan = '', ke = '', ji = ''] = yMut;
      const luPos = starPalace.get(lu);
      const quanPos = starPalace.get(quan);
      const kePos = starPalace.get(ke);
      const jiPos = starPalace.get(ji);
      const oppJiIdx = jiPos ? (jiPos.idx + 6) % 12 : -1;
      const oppJiName = oppJiIdx >= 0 ? palLabel(palaces[oppJiIdx]?.name ?? '') : '';
      const fmtFlowPos = (pos: { idx: number; name: string }) => {
        const decPart = yDecNames[pos.idx] ? `/大${palLabel(yDecNames[pos.idx]!)}` : '';
        const flowPart = yNames[pos.idx] ? `/流${palLabel(yNames[pos.idx]!)}` : '';
        return `本${palLabel(pos.name)}${decPart}${flowPart}`;
      };
      const yDecMut = yDecPal ? getMutagensByStem(yDecPal.heavenlyStem as HeavenlyStem, mutagenSchool) : undefined;
      personFlowMeta[id].yearMeta.set(key, {
        gz,
        yDecStem: yDecPal?.heavenlyStem,
        yDecJi: yDecMut?.[3] ?? '',
        yDecJiBranch: yDecMut?.[3] ? starPalace.get(yDecMut[3])?.branch : undefined,
        yJi: ji,
        yJiBranch: jiPos?.branch,
        yLu: lu,
        yLuBranch: luPos?.branch,
        yQuan: quan,
        yQuanBranch: quanPos?.branch,
        yKe: ke,
        yKeBranch: kePos?.branch,
        yTianBranch: yTianIdx >= 0 ? palaces[yTianIdx]?.earthlyBranch : undefined,
        ySpouseBranch: ySpouseIdx >= 0 ? palaces[ySpouseIdx]?.earthlyBranch : undefined,
        yDecSpouseBranch: yDecSpouseIdx >= 0 ? palaces[yDecSpouseIdx]?.earthlyBranch : undefined,
        yGuanBranch: yGuanIdx >= 0 ? palaces[yGuanIdx]?.earthlyBranch : undefined,
        yCaiBranch: yCaiIdx >= 0 ? palaces[yCaiIdx]?.earthlyBranch : undefined,
        yDecGuanBranch: yDecGuanIdx >= 0 ? palaces[yDecGuanIdx]?.earthlyBranch : undefined,
        yDecCaiBranch: yDecCaiIdx >= 0 ? palaces[yDecCaiIdx]?.earthlyBranch : undefined,
      });
      const jiPalStars = jiPos ? [...(palaces[jiPos.idx]?.majorStars ?? []), ...(palaces[jiPos.idx]?.minorStars ?? [])] : [];
      const luPalStars = luPos ? [...(palaces[luPos.idx]?.majorStars ?? []), ...(palaces[luPos.idx]?.minorStars ?? [])] : [];
      const hasDoubleJi = Boolean(
        jiPos
        && (jiPalStars.some((s) => s.mutagen === '忌')
          || (yDecMut?.[3] && starPalace.get(yDecMut[3])?.idx === jiPos.idx)),
      );
      const jiLuBattle = Boolean(
        jiPos
        && (jiPalStars.some((s) => s.name === ji && s.mutagen === '禄') || yDecMut?.[0] === ji),
      )
        ? ji
        : (luPos && (luPalStars.some((s) => s.name === lu && s.mutagen === '忌') || yDecMut?.[3] === lu))
          ? lu
          : '';
      const jiOppFull = jiPos && oppJiName ? `·冲${fmtFlowPos({ idx: oppJiIdx, name: oppJiName })}` : '';
      const jiBattleTags = [
        hasDoubleJi ? '⚠️双忌叠冲' : '',
        jiLuBattle ? `⚠️${jiLuBattle}禄忌交战` : '',
      ].filter(Boolean).join('·');
      const ySihuaParts = [
        luPos ? `禄${lu}@${fmtFlowPos(luPos)}` : '',
        quanPos ? `权${quan}@${fmtFlowPos(quanPos)}` : '',
        kePos ? `科${ke}@${fmtFlowPos(kePos)}` : '',
        jiPos ? `忌${ji}@${fmtFlowPos(jiPos)}${jiOppFull}${jiBattleTags ? `·${jiBattleTags}` : ''}` : '',
      ].filter(Boolean);
      const sihua = ySihuaParts.length ? `·${ySihuaParts.join('/')}` : '';
      const decRole = yDecNames.length ? palLabel(yDecNames[yPal.index] ?? '') : '';
      const yRoles = [
        `流命本${palTag(yPal)}${decRole ? `/叠大${decRole}` : ''}`,
        ...(isChildren
          ? [
              yParentNatal ? `流父本${yParentNatal}` : '',
              yChildNatal ? `流子本${yChildNatal}` : '',
              yFriendNatal ? `流友本${yFriendNatal}` : '',
            ]
          : [ySpouseNatal ? `流夫本${ySpouseNatal}` : '']),
        ...(isCareer ? [yGuanNatal ? `流官本${yGuanNatal}` : '', yCaiNatal ? `流财本${yCaiNatal}` : ''] : []),
        yQianNatal ? `流迁本${yQianNatal}` : '',
        yTianNatal ? `流田本${yTianNatal}` : '',
      ].filter(Boolean).join('·');
      const limitText = limitPalace ? `${yDecPal ? '大限' : '童限'}叠本${palTag(limitPalace)}·` : '';
      return `${y}${gz}${span}(${limitText}${yRoles}${sihua})`;
    });
    const annual = yearsItems.length ? `\n  参考流年：\n${yearsItems.map((item) => `  - ${item}`).join('\n')}` : '';
    return `${people[id]}：${decadalText}${annual}`;
  };

  const p1Flow = summarizePersonFlow('person1');
  const p2Flow = summarizePersonFlow('person2');
  const uniqueFlowResonances = computeZiweiSynastryFlowResonances({
    selected,
    people,
    m1: personFlowMeta.person1,
    m2: personFlowMeta.person2,
    currentFlowYears,
    periods: periods.filter(p => p.person1.year === p.person2.year),
    currentYearJi: {
      person1: flows.person1.yearly.mutagenPlacements.find(p => p.mutagen === '忌'),
      person2: flows.person2.yearly.mutagenPlacements.find(p => p.mutagen === '忌'),
    },
    isCareer,
    isMarriage,
    palLabel,
  });
  const resonanceBlock = uniqueFlowResonances.length
    ? `\n  双方流运共振：\n${uniqueFlowResonances.map((r) => `  - ${r}`).join('\n')}`
    : '';
  const yearNote = Object.values(currentFlowYears).some(year => year !== anchorYear)
    ? `公历参考年${anchorYear}，当下流年按各自年界：${people.person1}${currentFlowYears.person1}${getYearSixtyCycle(currentFlowYears.person1)}、${people.person2}${currentFlowYears.person2}${getYearSixtyCycle(currentFlowYears.person2)}。\n`
    : '';
  const periodNote = windows ? `${scope.calendarPeriods?.note ?? ''}按北京时间截取问期内的运限与流年。\n` : '';
  const boundaries = (['person1', 'person2'] as const).map(id => `${people[id]}${yearDivideLabels[flows[id].chart.basis.rules.horoscopeDivide]}`).join('、');
  const ageNote = periods.length ? `流年依各自年界（${boundaries}），任一方换年或换限即分段。年界错开时各列本人流年，不合断同年共振。\n` : '';
  const label = flows.person1.kind === 'childhood' || flows.person2.kind === 'childhood' ? '运限' : '大限';
  const output = `【当前${label}参考（${anchorYear}年）】\n${periodNote}${yearNote}${ageNote}${overlapNote}${p1Flow}\n${p2Flow}${resonanceBlock}`;
  return isChildren ? sanitizeMinorRomanceWording(output.replace(/大夫|流夫/g, '互动位')) : output;
}

export function renderZiweiSynastryAnnualSync(
  data: ZiweiSynastryData,
  people: Record<ZiweiSynastryPersonId, string>,
  isMinor = false,
): string {
  const sync = data.annualSync;
  if (!sync) {
    return data.input.syncYears
      ? '【多年运限与流年同步】\n尚未选定双方出生候选；选定双方候选后可查看。'
      : '';
  }
  const hasChildhood = sync.years.some((item) => item.status !== 'no_overlap'
    && [item.person1, item.person2].some(({ decadalPeriod }) => decadalPeriod.kind === 'childhood'));
  const reference = data.horoscopeComparison;

  const out = [
    `【多年${hasChildhood ? '运限' : '大限'}与流年同步（${sync.startYear}–${sync.endYear}）】`,
    ...sync.years.map((item) => {
      if (item.status === 'no_overlap') return `${item.year}年：${item.reason}`;
      const { person1, person2, decadalOverlap, yearlyOverlap } = item;
      const overlap = `${people.person1}${periodName(person1.decadalPeriod)}入${people.person2}本命${decadalOverlap.person1DecadalOnPerson2Palace}，${people.person2}${periodName(person2.decadalPeriod)}入${people.person1}本命${decadalOverlap.person2DecadalOnPerson1Palace}`;
      const yearlyOverlapText = yearlyOverlap.sameBranch
        ? `太岁同临（${yearlyOverlap.yearlyBranch}）：${people.person1}本命${yearlyOverlap.person2YearlyOnPerson1Palace} / ${people.person2}本命${yearlyOverlap.person1YearlyOnPerson2Palace}`
        : `流年互落（${people.person1}${person1.yearly} / ${people.person2}${person2.yearly}）：${people.person2}流年入${people.person1}本命${yearlyOverlap.person2YearlyOnPerson1Palace} / ${people.person1}流年入${people.person2}本命${yearlyOverlap.person1YearlyOnPerson2Palace}`;
      const decadalWord = [person1, person2].every(({ decadalPeriod }) => decadalPeriod.kind === 'decadal') ? '大限' : '运限';
      // 公历同年未必同一个流年，换年点前后不能沿用另一时刻的四化。
      if (reference && (['person1', 'person2'] as const).every(id => {
        const layer = reference[id].yearly;
        return item[id].yearly === `${layer.heavenlyStem}${layer.earthlyBranch}(${layer.natalPalace})`
          && item[id].yearlyMutagen.join('/') === layer.mutagen.join('/');
      })) {
        const shortPerson = (person: typeof person1) => `${periodLabel(person.decadalPeriod)}${person.decadal}，流年${person.yearly}`;
        const resNote = 'resonances' in item && Array.isArray(item.resonances) && item.resonances.length
          ? `；共振：${item.resonances.join('、')}` : '';
        return `${item.year}年${item.span}：${people.person1}[${shortPerson(person1)}]；${people.person2}[${shortPerson(person2)}]（四化见上【运限合参】）；${decadalWord}互落：${overlap}${decadalOverlap.sameDecadalBranch ? '（同支叠合）' : ''}；${yearlyOverlapText}${resNote}。`;
      }
      const summarize = (person: typeof person1) => `${periodLabel(person.decadalPeriod)}${person.decadal}，流年${person.yearly}，四化${person.yearlyMutagen.join('、')}`;
      const resNote = 'resonances' in item && Array.isArray(item.resonances) && item.resonances.length
        ? `；共振：${item.resonances.join('、')}` : '';
      return `${item.year}年${item.span}：${people.person1}[${summarize(person1)}]；${people.person2}[${summarize(person2)}]；${decadalWord}互落：${overlap}${decadalOverlap.sameDecadalBranch ? '（同支叠合）' : ''}；${yearlyOverlapText}${resNote}。`;
    }),
    sync.limitation,
  ].join('\n');
  return (isMinor || data.input.relationship === 'children') ? sanitizeMinorRomanceWording(out) : out;
}
