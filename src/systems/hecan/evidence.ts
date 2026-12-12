import { formatZiweiPalaceSummaryFromRecords, indexAstrolabeNatal, indexQizhengNatal } from '../shared/natal-summary';
import { asArr, asRec, asStr, field, labelAt, names, records } from './read-chart';
import tables from './data/evidence-tables.json';
import { formatSections } from '../shared/declarative';
import { daysInGregorianMonth } from '../shared/fixed-offset-time';
import { civilYmdFromIso, type CivilYmd, type PartialBirthYmd } from '../minor-guard';
import { lunarBirthToCivilDate } from '../lunar-birth-date';
import type { QuestionTopic } from '../question-context';
import { resolveHecanIsMinor, sanitizeHecanMinorText } from './topic-focus';
import { HECAN_SYSTEM_MAP, type HecanComputedEntry, type HecanSystemId } from './meta';
import { compactList, extractVedicDepth, qimenPalaceNames } from './depth-extractors';
import { extractCompactTimingLine } from './timing-evidence';

export {
  extractHecanAnchor,
  extractHumanDesignDepth,
  extractMayaDepth,
  extractQizhengDepth,
  extractSuyaoDepth,
  extractVedicDepth,
  joinHecanAnchors,
  splitTopHeadingBlocks,
} from './depth-extractors';
export { buildEvidenceCard } from './evidence-cards';
export { buildMultiHecanTopicFocus, resolveHecanIsMinor, sanitizeHecanMinorText, SYSTEM_TERM_MAP } from './topic-focus';

export { extractCleanSystemPromptBody, extractNamedPromptBlock, extractCompactTimingLine } from './timing-evidence';

function indexRecords(records: ReadonlyArray<ReturnType<typeof asRec>>, field: string) {
  const entries = new Map<string, NonNullable<ReturnType<typeof asRec>>>();
  for (const record of records) {
    const key = record?.[field];
    if (record && typeof key === 'string' && !entries.has(key)) entries.set(key, record);
  }
  return entries;
}

type AxisId = 'personality' | 'career' | 'relationship' | 'timing';
type ExtraTopicId = 'guaishen' | 'travel' | 'litigation' | 'family' | 'social' | 'decision';
const matrixTitles: Record<AxisId, string> = tables.matrixTitles;
const EXTRA_TOPIC_SPECS: Record<ExtraTopicId, {
  title: string; zw: readonly string[]; qz: readonly string[]; astro: readonly number[];
  vHouse?: number; hdCenter?: [string, string]; qm?: readonly [string, string];
}> = {
  guaishen: { title: '身心调养（非医疗诊断）', zw: ['疾厄', '福德'], qz: ['疾厄'], astro: [6, 12], vHouse: 6, hdCenter: ['spleen', '直觉'], qm: ['health', '健康'] },
  travel: { title: '出行迁移', zw: ['迁移'], qz: ['迁移'], astro: [9], vHouse: 9, hdCenter: ['spleen', '直觉'], qm: ['relocation', '出行'] },
  litigation: { title: '官非是非', zw: ['官禄', '迁移'], qz: ['官禄', '疾厄'], astro: [7], vHouse: 6, hdCenter: ['throat', '喉咙'], qm: ['partnership', '交涉'] },
  family: { title: '家庭六亲', zw: ['父母', '子女'], qz: ['父母', '男女'], astro: [4], vHouse: 4, hdCenter: ['solarPlexus', '情绪'], qm: ['family', '家庭'] },
  social: { title: '人际协作', zw: ['交友', '兄弟'], qz: ['兄弟', '奴仆'], astro: [11], vHouse: 11, qm: ['partnership', '合作'] },
  decision: { title: '抉择取舍', zw: ['命宫', '福德'], qz: ['福德'], astro: [] },
};
type ComputedMap = Partial<Record<HecanSystemId, HecanComputedEntry>>;

function readYear(value: unknown): number | undefined {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 2200 ? year : undefined;
}

function readCivilYmd(value: unknown): CivilYmd | undefined {
  const date = asRec(value);
  const year = readYear(date?.year);
  const month = Number(date?.month), day = Number(date?.day);
  return year && Number.isInteger(month) && month >= 1 && month <= 12
    && Number.isInteger(day) && day >= 1 && day <= daysInGregorianMonth(year, month) ? { year, month, day } : undefined;
}

function referenceDateForYear(year: number): CivilYmd {
  return { year, month: 6, day: 15 };
}

export function resolveHecanReferenceDate(computedMap: ComputedMap, referenceTime?: string, flowYear?: number | null): CivilYmd {
  const explicit = civilYmdFromIso(referenceTime, false);
  if (explicit) return explicit;

  let fallbackYear = flowYear ?? undefined;
  let fallbackClock: CivilYmd | undefined;
  for (const entry of Object.values(computedMap)) {
    if (!entry) continue;
    const savedInput = field(entry.result.data, 'input');
    for (const input of [entry.payload, savedInput]) {
      const p = asRec(input);
      const date = civilYmdFromIso(asStr(p?.referenceTime), false)
        ?? civilYmdFromIso(asStr(field(p, 'flow', 'reference', 'at')), false)
        ?? civilYmdFromIso(asStr(field(p, 'flow', 'at')), false)
        ?? readCivilYmd(p?.targetDate)
        ?? readCivilYmd(field(p, 'flow', 'reference'))
        ?? readCivilYmd(p?.flow);
      if (date) return date;
      fallbackYear ??= readYear(field(p, 'flow', 'reference', 'year')) ?? readYear(field(p, 'flow', 'year'))
        ?? readYear(field(p, 'targetDate', 'year')) ?? readYear(p?.timelineYear);
      fallbackClock ??= civilYmdFromIso(asStr(p?.currentTime), false);
    }
    fallbackClock ??= civilYmdFromIso(entry.result.currentTime, false);
  }
  return fallbackYear ? referenceDateForYear(fallbackYear) : fallbackClock ?? civilYmdFromIso(undefined, true)!;
}

export function inferReferenceYearFromMap(computedMap: ComputedMap): number {
  return resolveHecanReferenceDate(computedMap).year;
}

export function readHecanBirth(value: unknown): PartialBirthYmd | undefined {
  const birth = asRec(value);
  const year = readYear(birth?.year);
  if (!year) return undefined;
  if (birth?.calendar !== 'lunar') return readCivilYmd(birth) ?? { year };
  try {
    return lunarBirthToCivilDate(year, Number(birth.month), Number(birth.day), birth.leapMonth === true || birth.isLeapMonth === true);
  } catch {
    return { year };
  }
}

export function inferHecanBirthFromMap(computedMap: ComputedMap): PartialBirthYmd | undefined {
  let fallback: PartialBirthYmd | undefined;
  for (const entry of Object.values(computedMap)) {
    if (!entry) continue;
    const d = entry.result.data;
    for (const input of [entry.payload, field(d, 'input')]) {
      const birth = readHecanBirth(field(input, 'birth') ?? field(input, 'person1'));
      if (birth?.month !== undefined) return birth;
      fallback ??= birth;
    }
    const date = civilYmdFromIso(asStr(field(d, 'chart', 'basis', 'birthDate')), false)
      ?? civilYmdFromIso(asStr(field(d, 'person1', 'solarDate')), false);
    if (date) return date;
    const year = readYear(asStr(field(d, 'basis', 'utcDateTime')).slice(0, 4))
      ?? readYear(asStr(field(d, 'basis', 'natalUtcIso')).slice(0, 4));
    if (year) fallback ??= { year };
  }
  return fallback;
}

export function buildCrossTopicMatrix(
  computedSystems: readonly HecanSystemId[],
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>,
  topic: QuestionTopic,
  isMinorParam?: boolean,
): string {
  if (computedSystems.length < 2) return '';
  const isMinor = isMinorParam ?? resolveHecanIsMinor({
    birth: inferHecanBirthFromMap(computedMap),
    referenceDate: resolveHecanReferenceDate(computedMap),
  });

  const baziData = asRec(computedMap.bazi?.result.data);
  const baziChart = asRec(baziData?.chart);
  const ziweiData = asRec(computedMap.ziwei?.result.data);
  const ziweiExact = ziweiData && !('unknown' in ziweiData) ? ziweiData : undefined;
  const astroData = asRec(computedMap.astrolabe?.result.data);
  const qizhengData = asRec(computedMap.qizheng?.result.data);
  const qimenData = asRec(computedMap['qimen-lifetime']?.result.data);
  const vedicData = asRec(computedMap.vedic?.result.data);
  const suyaoData = asRec(computedMap.suyao?.result.data);
  const hdData = asRec(computedMap['human-design']?.result.data);

  const ziweiPalaces = records(field(ziweiExact?.natal, 'palaces'));
  const getZiweiPalaceSummary = (name: string) => formatZiweiPalaceSummaryFromRecords(ziweiPalaces, name);

  const { points: astroPoints, pointById: astroPointById, angleById: astroAngleById, houseStars: astroHouseStars } = indexAstrolabeNatal(astroData);
  const { twelvePalaces: qzTwelve, palaceStars: qzPalaceStars } = indexQizhengNatal(qizhengData);

  const qimenBase = asRec(qimenData?.baseChart);
  const qimenGongMap = qimenPalaceNames(qimenBase);
  const qimenTopics = indexRecords(records(qimenData?.topicCandidates), 'topic');
  const qimenTopicPalaces = (t: string) =>
    asArr(qimenTopics.get(t)?.primaryPalaces).map((palace) =>
      typeof palace === 'number' ? qimenGongMap.get(palace) ?? `${palace}宫` : String(palace),
    ).join('/');
  const vDepth = extractVedicDepth(vedicData);
  const vLagna = asRec(vedicData?.lagna);
  const vGrahas = Object.values(asRec(vedicData?.grahas) ?? {}).map(asRec);
  const vHouses = records(vedicData?.houses);
  const vMoonNak = asRec(field(vedicData?.dashas, 'birthMoonNakshatra'));
  const syP1 = asRec(suyaoData?.person1);

  type NatalRow = readonly [string, string?, string?];
  const systems: Array<NatalRow | undefined> = [
    computedMap.bazi ? (() => {
      if (!baziChart) return ['八字[未知/区间时辰候选]'];
      const day = asRec(field(baziChart, 'pillars', 'day'));
      const fav = asArr(field(baziChart, 'usefulGod', 'favorableWuxing')).join('、') || '中和';
      const strength = labelAt(baziChart, 'strength', 'status');
      const pattern = labelAt(baziChart, 'patternOverview', 'pattern');
      const dayStem = asStr(day?.gan) + asStr(day?.stemElement);
      const hidden = records(day?.hiddenStems).map((item) => asStr(item?.stem) + asStr(item?.tenGod)).join('、');
      return [
        `八字[${dayStem}日主·${strength}·${pattern}·喜${fav}]`,
        `八字[月${labelAt(baziChart, 'pillars', 'month', 'tenGod')}/时${labelAt(baziChart, 'pillars', 'hour', 'tenGod')}·主用${labelAt(baziChart, 'usefulGod', 'useful')}]`,
        `八字[日支${asStr(day?.zhi)}(${hidden || '-'})]`,
      ];
    })() : undefined,
    computedMap.ziwei ? (() => {
      if (!ziweiExact) return ['紫微[多候选时辰]'];
      const natal = asRec(ziweiExact.natal);
      const patterns = names(asArr(natal?.patterns).slice(0, 2)).join('/');
      const soul = `命宫${asStr(natal?.soulBranch)}:${getZiweiPalaceSummary('命宫')}`;
      return [
        `紫微[${soul}·身宫${asStr(natal?.bodyBranch)}${patterns ? `·${patterns}` : ''}]`,
        `紫微[官(${getZiweiPalaceSummary('官禄')})/财(${getZiweiPalaceSummary('财帛')})]`,
        `紫微[${isMinor ? '人际互动位' : '夫妻'}(${getZiweiPalaceSummary('夫妻')})/福德(${getZiweiPalaceSummary('福德')})]`,
      ];
    })() : undefined,
    astroData ? (() => {
      const sun = asStr(astroPointById.get('sun')?.sign);
      const moon = asStr(astroPointById.get('moon')?.sign);
      const asc = asStr(astroAngleById.get('asc')?.sign);
      const mc = asStr(astroAngleById.get('mc')?.sign);
      const desc = asStr(astroAngleById.get('desc')?.sign);
      const venus = astroPointById.get('venus');
      const patterns = records(astroData.patterns).slice(0, 2)
        .map((item) => asStr(item?.label) || asStr(item?.name)).filter(Boolean).join('/');
      const houseTag = (house: number) => {
        const stars = astroHouseStars(house);
        return stars ? `·${house}宫(${stars})` : '';
      };
      return [
        `星盘[日${sun}·月${moon}·升${asc}${patterns ? `·${patterns}` : ''}]`,
        `星盘[天顶${mc}${houseTag(10)}${houseTag(2)}]`,
        `星盘[下降${desc}·金星${asStr(venus?.sign)}(${String(venus?.house ?? '?')}宫)${houseTag(7)}]`,
      ];
    })() : undefined,
    qizhengData ? (() => {
      const ming = asStr(qzTwelve.find((palace) => palace?.palace === '命宫')?.signBranch);
      const sect = labelAt(qizhengData, 'enNan', 'sect');
      const palaceStars = (name: string) => qzPalaceStars(name) || '无主星';
      return [
        `七政[命${ming}·命主${asStr(qizhengData.mingZhu)}·度主${labelAt(qizhengData, 'mingDu', 'duZhu')}${sect ? `·${sect}` : ''}]`,
        `七政[官(${palaceStars('官禄')})/财(${palaceStars('财帛')})]`,
        `七政[${isMinor ? '人际互动位' : '妻妾'}(${palaceStars('妻妾')})]`,
      ];
    })() : undefined,
    vedicData && vLagna ? (() => {
      const tenth = asRec(field(vedicData, 'dashamsha', 'tenthLord'));
      const tenthText = tenth ? `·D1十宫主${asStr(tenth.nameZh)}落D10第${String(tenth.d10House)}宫${asStr(tenth.d10SignZh)}` : '';
      const g10 = vGrahas.filter((graha) => Number(graha?.houseD1) === 10).map((graha) => asStr(graha?.zhName)).join('、');
      const h7 = vHouses.find((house) => Number(house?.house) === 7);
      const venus = asRec(field(vedicData, 'grahas', 'venus'));
      const lagna = `恒星升${asStr(vLagna.signZh)}·月宿${asStr(vMoonNak?.suyaoZh)}·D9 ${asStr(vLagna.d9SignZh)}`;
      return [
        `印占[${compactList([lagna, vDepth.shadbala, vDepth.vargottama], '·')}]`,
        `印占[D10升${asStr(vLagna.d10SignZh)}${tenthText}${g10 ? `·D1第10宫(${g10})` : ''}${vDepth.keyYogas ? `·重点格局 ${vDepth.keyYogas}` : ''}]`,
        `印占[D9升${asStr(vLagna.d9SignZh)}·7宫主${asStr(h7?.lordZh)}飞第${String(h7?.lordHouseD1 ?? '?')}宫·金星${asStr(venus?.signZh)}D1第${String(venus?.houseD1 ?? '?')}宫]`,
      ];
    })() : undefined,
    syP1 ? (() => {
      const lunarName = labelAt(syP1, 'lunarMansion', 'fullName');
      const category = labelAt(syP1, 'lunarMansion', 'category7');
      const sidereal = syP1.clockProvided === true ? labelAt(syP1, 'siderealMansion', 'fullName') : '';
      const yao = labelAt(syP1, 'weekday', 'yaoName');
      return [
        `宿曜[${compactList([`农历${lunarName}(${category})`, sidereal && `恒星${sidereal}`, yao], '·')}]`,
        undefined,
        `宿曜[农历${lunarName}·${category}性情基调]`,
      ] as const;
    })() : undefined,
    hdData ? (() => {
      const authority = labelAt(hdData, 'authority', 'nameZh');
      const channels = names(asArr(hdData.definedChannels).slice(0, 3), 'nameZh').join('、');
      const defined = asArr(hdData.definedCenters).filter((value) => typeof value === 'string');
      const open = asArr(hdData.undefinedCenters).filter((value) => typeof value === 'string');
      return [
        `人类图[${labelAt(hdData, 'type', 'nameZh')}·${labelAt(hdData, 'profile', 'code')}·${authority}·${labelAt(hdData, 'definition', 'nameZh')}]`,
        `人类图[${authority}决策·通道(${channels || '全开放反映者'})]`,
        `人类图[${defined.includes('solarPlexus') ? '情绪有定义' : '情绪开放'}·已定义${defined.length}/开放${open.length}中心]`,
      ];
    })() : undefined,
    qimenData ? (() => {
      const career = qimenTopicPalaces('career'), wealth = qimenTopicPalaces('wealth'), marriage = qimenTopicPalaces('marriage');
      return [
        qimenBase ? `奇门[${qimenBase.isYangDun ? '阳遁' : '阴遁'}${String(qimenBase.juShu ?? '')}局·符${asStr(qimenBase.zhiFu)}·使${asStr(qimenBase.zhiShi)}]` : '',
        career || wealth ? `奇门[事业${career || '-'}/资产${wealth || '-'}]` : '',
        marriage ? `奇门[${isMinor ? '同伴互动' : '婚恋'}${marriage}]` : '',
      ];
    })() : undefined,
  ];

  const extraSpec = (topic in EXTRA_TOPIC_SPECS ? EXTRA_TOPIC_SPECS[topic as ExtraTopicId] : undefined);
  const extraEntries = extraSpec ? (() => {
    const bP = (k: string) => asRec(field(baziChart, 'pillars', k));
    const bStr = labelAt(baziChart, 'strength', 'status'), bUse = labelAt(baziChart, 'usefulGod', 'useful');
    const bFav = asArr(field(baziChart, 'usefulGod', 'favorableWuxing')).join('、') || '中和';
    const bUnfav = asArr(field(baziChart, 'usefulGod', 'unfavorableWuxing')).join('、') || '无';
    const hdDef = asArr(hdData?.definedCenters).filter((v): v is string => typeof v === 'string');
    const hdAuth = labelAt(hdData, 'authority', 'nameZh');
    const baziCell = !computedMap.bazi ? '' : !baziChart ? '八字[候时辰定盘]'
      : topic === 'guaishen' ? `八字[月${asStr(bP('month')?.zhi)}·${bStr}·用${bUse}·忌${bUnfav}]`
      : topic === 'travel' ? `八字[年${asStr(bP('year')?.zhi)}/时${asStr(bP('hour')?.zhi)}·用${bUse}]`
      : topic === 'family' ? `八字[年${asStr(bP('year')?.tenGod)}/月${asStr(bP('month')?.tenGod)}/日支${asStr(bP('day')?.zhi)}]`
      : topic === 'decision' ? `八字[${bStr}·主用${bUse}·喜${bFav}]`
      : `八字[月${asStr(bP('month')?.tenGod)}/日${asStr(bP('day')?.tenGod)}·用${bUse}]`;
    const zwCell = computedMap.ziwei
      ? (ziweiExact ? `紫微[${extraSpec.zw.map((p) => `${p}(${getZiweiPalaceSummary(p)})`).join('/')}]` : `紫微[待定盘看${extraSpec.zw[0]}]`)
      : '';
    const astroCell = astroData ? (extraSpec.astro.length
      ? `星盘[${extraSpec.astro.map((h) => `${h}宫(${astroHouseStars(h) || '无'})`).join('/')}]`
      : `星盘[升${asStr(astroAngleById.get('asc')?.sign)}·日${asStr(astroPointById.get('sun')?.sign)}·月${asStr(astroPointById.get('moon')?.sign)}]`) : '';
    const qzCell = qizhengData ? `七政[${extraSpec.qz.map((p) => `${p}(${qzPalaceStars(p) || '无主星'})`).join('/')}]` : '';
    const vH = extraSpec.vHouse ? vHouses.find((h) => Number(h?.house) === extraSpec.vHouse) : undefined;
    const vedicCell = vedicData && vLagna
      ? (vH ? `印占[${extraSpec.vHouse}宫主${asStr(vH.lordZh)}飞${String(vH.lordHouseD1 ?? '?')}宫]`
        : `印占[升${asStr(vLagna.signZh)}·月宿${asStr(vMoonNak?.suyaoZh)}]`) : '';
    const syCell = syP1 ? `宿曜[${labelAt(syP1, 'lunarMansion', 'fullName')}(${labelAt(syP1, 'lunarMansion', 'category7')})]` : '';
    const hdCell = hdData ? (extraSpec.hdCenter
      ? `人类图[${extraSpec.hdCenter[1]}${hdDef.includes(extraSpec.hdCenter[0]) ? '定义' : '开放'}·${hdAuth}]`
      : `人类图[${hdAuth}·${labelAt(hdData, 'definition', 'nameZh')}]`) : '';
    const qmPal = extraSpec.qm ? qimenTopicPalaces(extraSpec.qm[0]) : '';
    const qmCell = qimenData ? (qmPal ? `奇门[${extraSpec.qm![1]}${qmPal}]`
      : (topic === 'decision' && qimenBase ? `奇门[符${asStr(qimenBase.zhiFu)}·使${asStr(qimenBase.zhiShi)}]` : '')) : '';
    return [baziCell, zwCell, astroCell, qzCell, vedicCell, syCell, hdCell, qmCell].filter(Boolean);
  })() : [];

  const tEntries: string[] = [];
  for (const id of computedSystems) {
    const entry = computedMap[id];
    if (!entry) continue;
    const line = extractCompactTimingLine(id, entry);
    if (line) {
      const short = HECAN_SYSTEM_MAP.get(id)?.shortLabel ?? id;
      tEntries.push(`${short}[${line}]`);
    }
  }

  const natalAxes = ['personality', 'career', 'relationship'] as const;
  const allRows = [
    ...natalAxes.map((id, index) => ({
      title: isMinor && id === 'relationship' ? '同伴人际' : matrixTitles[id],
      id, entries: systems.flatMap((row) => row?.[index] ? [row[index]!] : []),
    })),
    { id: 'timing' as const, title: matrixTitles.timing, entries: tEntries },
  ].filter(({ entries }) => entries.length >= 2);
  const preferredId = topic === 'shiye' || topic === 'caifu' ? 'career' : topic === 'ganqing' ? 'relationship' : 'personality';
  const orderedRows = [
    ...(extraSpec && extraEntries.length >= 2 ? [{ title: extraSpec.title, entries: extraEntries }] : []),
    ...allRows.filter((r) => r.id === preferredId), ...allRows.filter((r) => r.id !== preferredId),
  ];
  const lines = orderedRows.map((row) => isMinor ? sanitizeHecanMinorText(`- ${row.title}：${row.entries.join(' ｜ ')}`) : `- ${row.title}：${row.entries.join(' ｜ ')}`);
  return formatSections([{ title: '跨体系主题矩阵', lines }]);
}
