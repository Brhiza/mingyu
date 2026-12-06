import { formatZiweiPalaceSummaryFromRecords, indexAstrolabeNatal, indexQizhengNatal } from '../shared/natal-summary';
import { asArr, asRec, asStr, field, labelAt, names, records } from './read-chart';
import tables from './data/evidence-tables.json';
import copy from './data/evidence-copy.json';
import { formatSections } from '../shared/declarative';
import type { locateBaziFortune } from '../bazi/fortune';
import type { QuestionTopic } from '../question-context';
import { HECAN_SYSTEM_MAP, type HecanComputedEntry, type HecanSystemId } from './meta';
import {
  compactList,
  compactMajorStars,
  compileHeaders,
  extractHumanDesignDepth,
  extractQizhengDepth,
  extractSuyaoDepth,
  extractVedicDepth,
  joinHecanAnchors,
  namedBlock,
  oppositePalace,
  qimenPalaceNames,
  splitTopHeadingBlocks,
} from './depth-extractors';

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

const WRAPPER_HEADER_RE = new RegExp(tables.WRAPPER_HEADER_RE, 'u');
const SYSTEM_ROOT_REMAP: Record<HecanSystemId, RegExp> = compileHeaders(tables.SYSTEM_ROOT_REMAP);
const SYSTEM_ROOT_LABEL: Record<HecanSystemId, string> = tables.SYSTEM_ROOT_LABEL;
const timingHeadings: Readonly<Partial<Record<HecanSystemId, RegExp>>> = compileHeaders(tables.timingHeadings);

export function extractCleanSystemPromptBody(
  systemId: HecanSystemId,
  rawPromptText: string,
): string {
  if (!rawPromptText.trim()) return '';
  const blocks = splitTopHeadingBlocks(rawPromptText);
  const rootRe = SYSTEM_ROOT_REMAP[systemId];
  const rootLabel = SYSTEM_ROOT_LABEL[systemId];
  const outParts: string[] = [];

  for (const block of blocks) {
    const header = block.header;
    const body = block.body;

    if (!header) {
      if (body) outParts.push(body);
      continue;
    }
    if (WRAPPER_HEADER_RE.test(header)) continue;

    if (rootRe.test(header)) {
      if (body) outParts.push(`${rootLabel}${body}`);
      continue;
    }

    if (!body) continue;
    const innerTitle = header.startsWith('【') && header.endsWith('】') ? header.slice(1, -1).trim() : header.trim();
    outParts.push(`▸ ${innerTitle}：\n${body}`);
  }

  return outParts.join('\n\n').trim();
}

export function extractNamedPromptBlock(rawPromptText: string, headerRe: RegExp): string {
  return rawPromptText ? namedBlock(splitTopHeadingBlocks(rawPromptText), headerRe) : '';
}

function compactTimingFromPrompt(systemId: HecanSystemId, text: string) {
  const heading = timingHeadings[systemId];
  const block = heading && extractNamedPromptBlock(text, heading);
  return block ? block.split('\n').slice(0, 2).join('｜') : null;
}

export function extractCompactTimingLine(
  systemId: HecanSystemId,
  entry: HecanComputedEntry,
): string | null {
  const data = asRec(entry.result.data);
  const promptTiming = () => compactTimingFromPrompt(systemId, entry.result.prompt?.text ?? '');

  if (systemId === 'bazi') {
    const located = asRec(data?.located) as ReturnType<typeof locateBaziFortune> | undefined;
    if (!located) return null;
    const { cycle, year } = located;
    const cycleLabel = cycle ? `大运${cycle.ganZhi}（${cycle.pillar.tenGod}）` : '童限';
    return `${cycleLabel} · 流年${year.ganZhi}（${year.tenGod}）`;
  }

  if (systemId === 'ziwei') {
    const ref = asRec(data?.reference);
    const layers = asRec(ref?.layers);
    if (!layers) return null;
    return ([['大限', layers.decadal], ['流年', layers.yearly]] as const).flatMap(([label, value]) => {
      const layer = asRec(value);
      if (!layer) return [];
      const mutations = records(layer.mutagenPlacements)
        .map((m) => `${asStr(m?.star)}化${asStr(m?.mutagen)}→${asStr(m?.natalPalace)}`).join('、');
      return [`${label}${asStr(layer.heavenlyStem)}${asStr(layer.earthlyBranch)}（${mutations || '四化见下'}）`];
    }).join('；') || null;
  }

  if (systemId === 'qizheng') return extractQizhengDepth(data).limit || promptTiming();

  if (systemId === 'vedic') {
    const active = asRec(field(data?.dashas, 'active'));
    const vim = asRec(active?.vimshottari);
    const dasha = [vim?.maha, vim?.antar, vim?.pratyantar].map(asStr).filter(Boolean).join(' / ');
    const { transit } = extractVedicDepth(data);
    if (dasha || transit) return joinHecanAnchors(dasha && `Vimshottari ${dasha}`, transit);
    return promptTiming();
  }

  if (systemId === 'suyao') return extractSuyaoDepth(data).timing || null;
  if (systemId === 'human-design') {
    const { returns, transit } = extractHumanDesignDepth(data);
    return (transit || returns) || null;
  }

  return promptTiming();
}

function indexRecords(records: ReadonlyArray<ReturnType<typeof asRec>>, field: string) {
  const entries = new Map<string, NonNullable<ReturnType<typeof asRec>>>();
  for (const record of records) {
    const key = record?.[field];
    if (record && typeof key === 'string' && !entries.has(key)) entries.set(key, record);
  }
  return entries;
}

type AxisId = 'personality' | 'career' | 'relationship' | 'timing';
const matrixTitles: Record<AxisId, string> = tables.matrixTitles;

export function buildCrossTopicMatrix(
  computedSystems: readonly HecanSystemId[],
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>,
  topic: QuestionTopic,
): string {
  if (computedSystems.length < 2) return '';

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
        `紫微[夫妻(${getZiweiPalaceSummary('夫妻')})/福德(${getZiweiPalaceSummary('福德')})]`,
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
        `七政[妻妾(${palaceStars('妻妾')})]`,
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
        `人类图[${defined.includes('solar_plexus') ? '情绪有定义' : '情绪开放'}·已定义${defined.length}/开放${open.length}中心]`,
      ];
    })() : undefined,
    qimenData ? (() => {
      const career = qimenTopicPalaces('career'), wealth = qimenTopicPalaces('wealth'), marriage = qimenTopicPalaces('marriage');
      return [
        qimenBase ? `奇门[${qimenBase.isYangDun ? '阳遁' : '阴遁'}${String(qimenBase.juShu ?? '')}局·符${asStr(qimenBase.zhiFu)}·使${asStr(qimenBase.zhiShi)}]` : '',
        career || wealth ? `奇门[事业${career || '-'}/资产${wealth || '-'}]` : '',
        marriage ? `奇门[婚恋${marriage}]` : '',
      ];
    })() : undefined,
  ];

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
    ...natalAxes.map((id, index) => ({ id, entries: systems.flatMap((row) => row?.[index] ? [row[index]!] : []) })),
    { id: 'timing' as const, entries: tEntries },
  ].filter(({ entries }) => entries.length >= 2);
  const preferredId = topic === 'shiye' || topic === 'caifu' ? 'career'
    : topic === 'ganqing' ? 'relationship' : 'personality';
  const orderedRows = [
    ...allRows.filter((r) => r.id === preferredId),
    ...allRows.filter((r) => r.id !== preferredId),
  ];

  return formatSections([{ title: '跨体系主题矩阵', lines: orderedRows.map((row) => `- ${matrixTitles[row.id]}：${row.entries.join(' ｜ ')}`) }]);
}

export const SYSTEM_TERM_MAP: Record<HecanSystemId, string> = copy.systemTerms;

interface TopicFocus {
  template: string;
  hints?: Partial<Record<HecanSystemId, string>>;
  fallback?: string;
}
const topicFocus: Partial<Record<QuestionTopic, TopicFocus>> = copy.topicFocus;

export function buildMultiHecanTopicFocus(topic: QuestionTopic, computedSystems: readonly HecanSystemId[],
  hasAnyCorroboration: boolean, hasUnpairedSystems: boolean): string {
  const focus = topicFocus[topic];
  if (!focus) return '';
  const hints = Object.entries(focus.hints ?? {}).filter(([id]) => computedSystems.includes(id as HecanSystemId))
    .map(([, hint]) => hint);
  const evidenceGate = hasAnyCorroboration
    ? copy.evidenceGate + (hasUnpairedSystems ? copy.unpairedGate : '') + '。' : copy.noEvidenceGate;
  return focus.template.replace('{hints}', hints.join('、') || focus.fallback || '') + evidenceGate;
}
