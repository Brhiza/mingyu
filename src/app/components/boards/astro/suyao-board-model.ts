import { computeSanjiuRelation, SUYAO_27_MANSIONS } from '../../../../systems/suyao';
import { TRADITIONAL_MANSIONS_28 } from '../../../../systems/suyao/mansions28';
import { formatPersonalBoardTitle } from '../shared/types';

import type { decodeSuyaoBoard, SuyaoData, SuyaoPerson, SuyaoSynastry, SuyaoTargetDay } from './suyao-board-decode';

export function formatSuyaoCycleRelation({ relation, distanceTier }: SuyaoData['timing']['year']['relation']) {
  return relation + (distanceTier ? `（${distanceTier}）` : '');
}

export const QUADRANT_CLASS: Record<string, string> = {
  东方苍龙: 'east', 东方青龙: 'east', 北方玄武: 'north', 西方白虎: 'west', 南方朱雀: 'south',
};

function quadrantRanges(mansions: ReadonlyArray<{ quadrant: string }>) {
  const ranges: Array<{ cls: string; startIdx: number; endIdx: number }> = [];
  mansions.forEach(({ quadrant }, index) => {
    const cls = QUADRANT_CLASS[quadrant];
    const last = ranges.at(-1);
    if (last?.cls === cls) last.endIdx = index;
    else ranges.push({ cls, startIdx: index, endIdx: index });
  });
  return ranges;
}

const QUADRANT_RANGES = quadrantRanges(SUYAO_27_MANSIONS);
const QUADRANT28_RANGES = quadrantRanges(TRADITIONAL_MANSIONS_28);

export function describeSanjiuStep(fromIndex27: number, targetIndex27: number): {
  shortChar: string;
  fullLabel: string;
} {
  const { relationType, distance, aSeesB } = computeSanjiuRelation(fromIndex27, targetIndex27);
  if (relationType === '命之星') return { shortChar: '命', fullLabel: '本命星（同宿）' };
  return { shortChar: aSeesB, fullLabel: `${distance ? `${distance} · ` : ''}${relationType}（${aSeesB}宿）` };
}

type Marker = { cls: string; index?: number; text: string; detail?: string };
type Mansion = { name: string; fullName: string; quadrant: string };
type WheelDetail = { subtitle: string; text: string; luck?: string };

export interface MansionWheelSpec {
  ariaLabel: string;
  mansions: readonly Mansion[];
  quadrants: typeof QUADRANT_RANGES;
  selectedIndex: number;
  partnerIndex?: number;
  isTraditional?: boolean;
  center: readonly [string, string, string];
  markers: Marker[];
  role: (index: number) => string;
  detail: (index: number) => WheelDetail;
}

function getSuyaoWheel(
  person1: SuyaoPerson,
  person2?: SuyaoPerson | null,
  synastry?: SuyaoSynastry | null,
  targetDay?: SuyaoTargetDay | null,
): MansionWheelSpec | undefined {
  const lunar = person1.lunarMansion;
  const natal = lunar?.index27;
  if (typeof natal !== 'number' || !SUYAO_27_MANSIONS[natal]) return;
  const sidereal = person1.siderealMansion?.index27;
  const spouse = person2?.lunarMansion;
  const partner = spouse?.index27;
  const birthDuty = person1.dutyMansion;
  const duty = targetDay?.dutyMansion;
  const activeDuty = duty?.mergedIndex27 ?? birthDuty?.mergedIndex27;
  const relation = person2 ? synastry?.lunarRelation : undefined;
  const name1 = person1.name;
  const name2 = person2?.name ?? '命主二';
  const dutyLabel = targetDay ? '目标值日宿' : '出生值日宿';
  const weekday = person1.weekday?.yaoName ?? '';

  return {
    ariaLabel: '宿曜二十七宿三九星宿盘', mansions: SUYAO_27_MANSIONS, quadrants: QUADRANT_RANGES,
    selectedIndex: natal, partnerIndex: partner,
    center: [
      relation ? relation.relationType ?? '关系' : lunar.fullName ?? '',
      relation ? relation.distance ?? '三九关系' : `${lunar.quadrant ?? ''} · ${lunar.category7 ?? ''}`,
      person2 ? `${lunar.name ?? ''}宿 ↔ ${spouse?.name ?? ''}宿`
        : `${weekday}${birthDuty?.name28 ? ` · 值日${birthDuty.name28}` : ''}`,
    ],
    markers: [
      { index: natal, cls: 'is-natal', text: `${person2 ? name1 ?? '命主一' : '本命'}农历宿`, detail: `${name1 ?? '命主'}农历命宿` },
      { index: partner, cls: 'is-partner', text: `${name2}宿`, detail: `${name2}农历命宿` },
      { index: person2 ? undefined : sidereal, cls: 'is-sidereal', text: sidereal === natal ? '' : '恒星对照宿', detail: '恒星真宿' },
      { index: activeDuty, cls: 'is-duty', text: dutyLabel },
    ],
    role: (index) => describeSanjiuStep(natal, index).shortChar,
    detail: (index) => {
      const info = SUYAO_27_MANSIONS[index];
      return {
        subtitle: `${info.quadrant} · ${info.category7}宿 · 象意「${info.imageMetaphor}」`,
        text: `${person2 ? `相对${name1 ?? '命主一'}` : '三九秘法'}：${describeSanjiuStep(natal, index).fullLabel} · 印占对照 ${info.nakshatraSanskrit}`,
      };
    },
  };
}

function getMansions28Wheel(data: SuyaoData['mansions28'], people: Array<SuyaoPerson | null | undefined>, dateLabel?: string): MansionWheelSpec {
  const pair = data.pair, duty = data.person1.duty, partner = data.person2?.duty.index28;
  const { sun, moon } = data.person1.astronomical;
  const name1 = people[0]?.name ?? (people[1] ? '甲方' : '命主');
  const name2 = people[1]?.name ?? '乙方';
  return {
    ariaLabel: '中国传统二十八星宿演禽盘', mansions: TRADITIONAL_MANSIONS_28, quadrants: QUADRANT28_RANGES,
    selectedIndex: duty.index28, partnerIndex: partner, isTraditional: true,
    center: [
      pair ? pair.quadrantRelation : duty.fullName,
      pair ? `禽${pair.animalRelation} · 七曜${pair.yaoRelation}` : `${duty.quadrant} · ${duty.luck}`,
      pair ? `${pair.person1.name}宿 ↔ ${pair.person2.name}宿` : `${duty.yaoName}${duty.planet} · 禽属${duty.animalElement}`,
    ],
    markers: [
      { index: duty.index28, cls: 'is-natal', text: `${people[1] ? name1 : '出生'}值日宿`, detail: `${name1}出生值日` },
      { index: partner, cls: 'is-partner', text: `${name2}值日宿`, detail: `${name2}出生值日` },
      ...([['is-sun', '太阳', sun], ['is-moon', '月亮', moon]] as const).map(([cls, name, point]) => ({
        index: partner === undefined ? point.mansion.index28 : undefined,
        cls: String(cls),
        text: `${name}距星宿`,
        detail: `${name}距星（${point.degreeInMansion.toFixed(1)}°）`,
      })),
      { index: data.targetDuty.index28, cls: 'is-duty', text: dateLabel ? `${dateLabel}值日` : '参考日值日' },
    ],
    role: (index) => TRADITIONAL_MANSIONS_28[index].animal,
    detail: (index) => {
      const m = TRADITIONAL_MANSIONS_28[index];
      return { subtitle: `${m.quadrant} · ${m.yaoName}${m.planet} · 禽${m.animal}属${m.animalElement}`,
        text: `择日象意：${m.dateSelectionImage}`, luck: m.luck };
    },
  };
}

export function buildSuyaoBoardModel(chart: NonNullable<ReturnType<typeof decodeSuyaoBoard>>, personName?: string) {
  const { person1, person2, synastry, cycles, traditional, targetDay, targetDetails, referenceDate: ref } = chart;
  const resolvedName1 = person1.name?.trim() || personName?.trim() || undefined;
  const resolvedPerson1 = resolvedName1 && resolvedName1 !== person1.name ? { ...person1, name: resolvedName1 } : person1;
  const resolvedName2 = person2?.name?.trim() || undefined;
  const lunar = synastry?.lunarRelation;
  const sidereal = synastry?.siderealRelation;
  const estimated = person1.clockProvided === false || person2?.clockProvided === false;
  const relation = lunar?.relationType;
  const term = relation && ['荣亲', '安坏', '危成', '友衰'].includes(relation) ? `${relation}关系`
    : relation && ['业', '胎', '业胎'].includes(relation) ? '胎关系' : undefined;
  const wheel = getSuyaoWheel(resolvedPerson1, person2, synastry, targetDay);
  const date = ref && [ref.year, ref.month, ref.day].every(Number.isInteger) ? `${ref.year}年${ref.month}月${ref.day}日` : undefined;
  const people = [resolvedPerson1, person2];
  const suyaoTitle = person2
    ? (resolvedName1 && resolvedName2 ? `${resolvedName1} × ${resolvedName2} 的宿曜合盘`
      : resolvedName1 || resolvedName2 ? `${resolvedName1 ?? resolvedName2} 的宿曜合盘` : '宿曜占星')
    : formatPersonalBoardTitle('宿曜占星', resolvedName1);

  const heading = {
    title: suyaoTitle,
    subtitle: person2 ? '双人三九关系' : '二十七宿本命',
    badges: [
      { text: lunar ? `农历：${lunar.distance ?? ''}${relation ?? ''}` : '', tone: 'accent' as const },
      { text: sidereal ? `${estimated ? '恒星正午示例' : '恒星'}：${sidereal.distance ?? ''}${sidereal.relationType ?? ''}` : '', tone: 'good' as const },
    ],
  };
  const relationshipFacts = lunar && sidereal ? [
    ['农历口径判定', lunar.directionSummary],
    [estimated ? '恒星口径（正午示例）' : '恒星口径判定', sidereal.directionSummary],
    ['农历关系基调', lunar.classicalNote],
  ] as const : undefined;
  const targetFacts = targetDetails ? [
    [`目标日（${targetDetails.date ?? ''}）`, `${targetDetails.weekday ?? ''} · ${targetDetails.dutyMansion ?? ''}`],
    ['当日吉凶象', targetDetails.specialTags.length ? targetDetails.specialTags.join('、') : undefined],
    ['对农历本命宿（演禽）', targetDetails.lunarRelation],
    [estimated ? '对恒星本命宿（正午示例）' : '对恒星本命宿（演禽）', targetDetails.siderealRelation],
    ['对农历本命宿（27历表）', targetDetails.calendarRelation],
    ['乙方对农历本命宿', targetDetails.partnerLunarRelation],
    ['乙方对恒星本命宿', targetDetails.partnerSiderealRelation],
  ] as const : undefined;
  const terms = ['本命宿', ...(term ? [term] : ['荣亲关系', '安坏关系', '危成关系', '友衰关系']), '凌犯期间'];
  const common = { ruleSummary: chart.ruleSummary, clockNotes: chart.clockNotes, heading, wheel, people, relationshipFacts, targetFacts, terms, cycles };
  return traditional
    ? { ...common, kind: 'dual' as const, traditional: { chart: traditional, wheel: getMansions28Wheel(traditional, people, date), date } }
    : { ...common, kind: 'suyao' as const };
}
