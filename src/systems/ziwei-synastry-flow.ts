import { inferFortuneScope } from '../router-model/fortune-scope';
import { annualYearsForCivilScope } from './bazi/fortune-compact';
import { getYearSixtyCycle, LIUCHONG_MAP } from './ganzhi-foundation';
import { getLunarDayAt, getLunarDayForSolarDate } from './lunar-calendar';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS, getCivilDateTimeAtFixedOffset, parseIsoTimestamp } from './shared/civil-time';
import { formatScopeMutagens } from './ziwei-flying';
import { getMutagensByStem, getPalaceNames, type EarthlyBranch, type HeavenlyStem } from './ziwei/index';
import { computeZiweiSynastryFlowResonances } from './ziwei-synastry-flow-resonance';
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

function formatHoroscopePerson(label: string, h: ZiweiSynastryPersonHoroscope) {
  return `${label}（当地 ${h.localDateTime}，UTC${h.timezone >= 0 ? '+' : ''}${h.timezone}）：\n`
    + `  ${periodName(h.decadalPeriod)}：${h.decadal.heavenlyStem}${h.decadal.earthlyBranch}（本命${h.decadal.natalPalace}，${h.decadalPeriod.range.join('–')}岁）；${formatScopeMutagens(h.decadal.mutagenPlacements)}\n`
    + `  流年：${h.yearly.heavenlyStem}${h.yearly.earthlyBranch}（本命${h.yearly.natalPalace}）；${formatScopeMutagens(h.yearly.mutagenPlacements)}`;
}

export function renderZiweiSynastryHoroscopeSection(
  data: ZiweiSynastryData,
  people: Record<ZiweiSynastryPersonId, string>,
  question: string,
  currentTime?: string,
): string {
  if (data.horoscopeComparison) {
    const h1 = data.horoscopeComparison.person1;
    const h2 = data.horoscopeComparison.person2;
    const crossHits: string[] = [];
    const sel = data.selected;
    if (sel) {
      const p1ByBranch = new Map<string, string>(sel.natal.person1.palaces.map((p) => [p.earthlyBranch, p.name]));
      const p2ByBranch = new Map<string, string>(sel.natal.person2.palaces.map((p) => [p.earthlyBranch, p.name]));
      const scanSide = (fromLabel: string, toLabel: string, h: ZiweiSynastryPersonHoroscope, targetMap: Map<string, string>, partnerHoroscope: ZiweiSynastryPersonHoroscope) => {
        for (const [scopeName, placements] of [['大限', h.decadal.mutagenPlacements], ['流年', h.yearly.mutagenPlacements]] as const) {
          for (const m of placements) {
            if (m.mutagen !== '禄' && m.mutagen !== '忌') continue;
            const hitPalace = targetMap.get(m.targetBranch);
            const oppBranch = LIUCHONG_MAP[m.targetBranch as keyof typeof LIUCHONG_MAP];
            const oppPalace = oppBranch ? targetMap.get(oppBranch) : undefined;
            if (hitPalace && /^(命宫|夫妻|官禄|财帛|福德|迁徙)/.test(hitPalace)) {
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
    const crossSummary = crossHits.length ? `\n双方运限交叉碰撞：${[...new Set(crossHits)].slice(0, 8).join('；')}。` : '';
    const out = `【运限合参】\n参考时刻 ${data.horoscopeComparison.referenceTime}\n${formatHoroscopePerson(people.person1, h1)}\n${formatHoroscopePerson(people.person2, h2)}${crossSummary}\n${data.horoscopeComparison.limitation}`;
    return isMinorZiweiSynastryCase(data, question) ? sanitizeMinorRomanceWording(out) : out;
  }
  if (data.input.referenceTime) {
    return '【运限合参】\n尚未选定双方出生候选；全部候选比较不汇总运限合参，选定双方候选后可查看。';
  }
  const selected = data.selected;
  const anchorTs = parseIsoTimestamp(currentTime ?? '');
  if (!selected || !Number.isFinite(anchorTs)) return '';

  const effectiveRel = resolveEffectiveZiweiSynastryRelationship(data.input.relationship, question);
  const isChildren = effectiveRel === 'children' || isMinorZiweiSynastryCase(data, question);
  const isCareer = effectiveRel === 'career' || effectiveRel === 'workplace';
  const isMarriage = effectiveRel === 'marriage' && !isChildren;
  const palLabel = (name: string) => (isChildren && (name === '夫妻' || name === '夫妻宫') ? '人际互动位' : name);

  const anchorYear = new Date(anchorTs + BEIJING_TIMEZONE_HOURS * HOUR_MS).getUTCFullYear();
  const scope = inferFortuneScope(question, anchorYear, anchorTs);
  const targetYears = annualYearsForCivilScope(scope, anchorYear).slice(0, 4);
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
    const birth = data.input[id].birth;
    const ch = data.charts[id];
    const ageDivide = 'basis' in ch ? ch.basis.rules.ageDivide : (data.input[id].rules?.ageDivide ?? 'normal');
    const effParts = 'basis' in ch
      ? ch.basis.effectiveDate.split('-').map(Number)
      : [birth.year, birth.month, birth.day];
    const effYear = effParts[0] || birth.year;
    const effMonth = effParts[1] || birth.month;
    const effDay = effParts[2] || birth.day;
    const birthLunarYear = 'basis' in ch
      ? getLunarDayAt(parseIsoTimestamp(ch.basis.utcDateTime), ch.basis.timezone).getYear()
      : (birth.calendar === 'lunar' ? birth.year : getLunarDayForSolarDate({ year: birth.year, month: birth.month, day: birth.day }).getYear());
    const birthYear = ageDivide === 'birthday' ? effYear : birthLunarYear;
    const palaces = selected.natal[id].palaces;
    const mutagenSchool = 'basis' in ch ? ch.basis.rules.mutagenSchool : (data.input[id].rules?.mutagenSchool ?? 'default');
    const starPalace = personFlowMeta[id].starPalace;
    for (const pal of palaces) {
      for (const s of [...pal.majorStars, ...pal.minorStars]) {
        starPalace.set(s.name, { name: pal.name, branch: pal.earthlyBranch, idx: pal.index });
      }
    }
    const anchorParts = getCivilDateTimeAtFixedOffset(new Date(anchorTs), 'basis' in ch ? ch.basis.timezone : BEIJING_TIMEZONE_HOURS);
    const nomAge = ageDivide === 'birthday'
      ? Math.max(1, anchorParts.year - effYear + (anchorParts.month < effMonth || (anchorParts.month === effMonth && anchorParts.day < effDay) ? 0 : 1))
      : Math.max(1, getLunarDayAt(anchorTs).getYear() - birthLunarYear + 1);
    const p = palaces.find((x) => x.decadal?.range?.length === 2 && nomAge >= x.decadal.range[0] && nomAge <= x.decadal.range[1]);
    let decadalText = `虚岁${nomAge}岁未落成人大限`;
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
      const isBoundary = nomAge === p.decadal.range[1] ? '·末年换限临界' : '';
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
      decadalText = `${palLabel(p.name)}${p.heavenlyStem}${p.earthlyBranch}(${p.decadal.range.join('–')}岁，当前虚岁${nomAge}岁${isBoundary}${dFu}${dSihua})`;
    }
    const yearsItems = targetYears.map((y) => {
      const gz = getYearSixtyCycle(y);
      const yPal = palaces.find((x) => x.earthlyBranch === gz[1]);
      if (!yPal) return `${y}${gz}`;
      const yNomAge = y === anchorYear ? nomAge : Math.max(1, y - birthYear + 1);
      const yDecPal = palaces.find((x) => x.decadal?.range?.length === 2 && yNomAge >= x.decadal.range[0] && yNomAge <= x.decadal.range[1]) ?? p;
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
      personFlowMeta[id].yearMeta.set(y, {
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
      return `${y}${gz}(${yRoles}${sihua})`;
    });
    return `${people[id]}：${decadalText}\n  参考流年：\n${yearsItems.map((item) => `  - ${item}`).join('\n')}`;
  };

  const p1Flow = summarizePersonFlow('person1');
  const p2Flow = summarizePersonFlow('person2');
  const uniqueFlowResonances = computeZiweiSynastryFlowResonances({
    selected,
    people,
    m1: personFlowMeta.person1,
    m2: personFlowMeta.person2,
    anchorYear,
    targetYears,
    isCareer,
    isMarriage,
    palLabel,
  });
  const resonanceBlock = uniqueFlowResonances.length
    ? `\n  双方流运共振：\n${uniqueFlowResonances.map((r) => `  - ${r}`).join('\n')}`
    : '';
  const output = `【当前大限参考（${anchorYear}年）】\n${p1Flow}\n${p2Flow}${resonanceBlock}`;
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
  const horoscopeYear = data.horoscopeComparison
    ? Number(data.horoscopeComparison.person1.localDateTime.slice(0, 4))
    : NaN;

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
      if (item.year === horoscopeYear) {
        const shortPerson = (person: typeof person1) => `${periodLabel(person.decadalPeriod)}${person.decadal}，流年${person.yearly}`;
        return `${item.year}年：${people.person1}[${shortPerson(person1)}]；${people.person2}[${shortPerson(person2)}]（四化见上【运限合参】）；${decadalWord}互落：${overlap}${decadalOverlap.sameDecadalBranch ? '（同支叠合）' : ''}；${yearlyOverlapText}。`;
      }
      const summarize = (person: typeof person1) => `${periodLabel(person.decadalPeriod)}${person.decadal}，流年${person.yearly}，四化${person.yearlyMutagen.join('、')}`;
      return `${item.year}年：${people.person1}[${summarize(person1)}]；${people.person2}[${summarize(person2)}]；${decadalWord}互落：${overlap}${decadalOverlap.sameDecadalBranch ? '（同支叠合）' : ''}；${yearlyOverlapText}。`;
    }),
    `${sync.limitation}（口径边界：按公历年区间取样，农历正月初一/立春换年前仍参上年干支，不以元旦零点直接换年）`,
  ].join('\n');
  return (isMinor || data.input.relationship === 'children') ? sanitizeMinorRomanceWording(out) : out;
}
