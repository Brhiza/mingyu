import { pillarPositions } from '../bazi/pillar-labels';
import { asArr, asNum, asRec, asStr, field, labelAt, names, records } from './read-chart';
import tables from './data/evidence-tables.json';
import { QIZHENG_PALACE_RULERS, qizhengStarName } from '../qizheng/tradition';
import { SAV_GRADE_LABELS } from '../vedic/ashtakavarga';
import { GRAHA_NAMES, type GrahaKey } from '../vedic/constants';
import {
  DHAIYA_LABELS, KALA_SARPA_STATUS_LABELS, MANGALIK_SEVERITY_LABELS, SADE_SATI_LABELS, TRANSIT_OUTLOOK_LABELS,
} from '../vedic/dosha';
import type { HecanSystemId } from './meta';
import { parsePromptBlocks } from '../../prompt/prompt-blocks';
import { splitPromptQuestion } from '../../prompt/prompt-question';
import { formatBeijingTimestamp } from '../prompt-format';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';

function formatHecanTime(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(trimmed)) return trimmed;
  const local = /^\d{4}-\d{2}-\d{2}T.*Z$/i.test(trimmed) ? formatBeijingTimestamp(trimmed) : trimmed;
  return local.replace(/\.\d+$/, '').replace(/:00$/, '');
}
import { indexAstrolabeNatal } from '../shared/natal-summary';

export function lookupLabel(labels: Readonly<Record<string, string>>, key: unknown): string {
  return typeof key === 'string' && Object.hasOwn(labels, key) ? labels[key] : '';
}

export function joinHecanAnchors(...values: Array<string | null | undefined>): string {
  return values.filter(Boolean).join('｜');
}

export function extractQizhengDepth(data: unknown) {
  const chart = asRec(data);
  const current = asRec(field(chart?.timeLords, 'currentMajorLimit'));
  const branch = asStr(current?.signBranch);
  const palace = asStr(current?.palace);
  const limitRuler = lookupLabel(QIZHENG_PALACE_RULERS, branch);
  const xiu = asStr(current?.limitXiu);
  const degree = asNum(current?.limitXiuDegree);
  const degreeRuler = asStr(current?.limitDuZhu);
  const referenceTime = formatHecanTime(labelAt(chart?.flowing, 'time', 'utcDateTime'));
  const patterns = asArr(chart?.patterns).map((item) => labelAt(item, 'name')).filter(Boolean);
  return {
    referenceTime,
    limit: branch && palace ? joinHecanAnchors(
      `实测洞微大限（${referenceTime || '出生基准'}）${branch}宫${palace}`,
      limitRuler && `限主${qizhengStarName(limitRuler) ?? limitRuler}`,
      xiu && `限度${xiu}宿${degree === undefined ? '' : `${degree.toFixed(2)}°`}`,
      degreeRuler && `限度主星${qizhengStarName(degreeRuler) ?? degreeRuler}`,
    ) : '',
    patterns: patterns.length ? `古典格局：${patterns.join('、')}` : '',
  };
}

export const VEDIC_KEY_YOGAS = new Set(tables.VEDIC_KEY_YOGAS);

function vedicYogaLabel(yoga: ReturnType<typeof asRec>): string {
  const name = asStr(yoga?.zhName);
  const sanskrit = asStr(yoga?.sanskritName);
  return name && sanskrit ? `${name}（${sanskrit}）` : name || sanskrit;
}

export function extractVedicDepth(data: unknown) {
  const chart = asRec(data);
  const av = asRec(chart?.ashtakavarga);
  const grades = asArr(av?.savGradesByHouse);
  const houses = asArr(av?.savByHouse).flatMap((value, i) => {
    const score = asNum(value);
    const grade = asStr(grades[i]);
    const label = lookupLabel(SAV_GRADE_LABELS, grade);
    return score === undefined ? [] : [{ house: i + 1, grade, text: `第${i + 1}宫${score}点${label ? `（${label}）` : ''}` }];
  });
  const strong = houses.filter(({ grade }) => grade === 'strong' || grade === 'very_strong');
  const weak = houses.filter(({ grade }) => grade === 'weak');
  const sav = (selected: typeof houses) => selected.length ? `八分盘强度：${selected.map(({ text }) => text).join('、')}` : '';

  const gochara = asRec(chart?.gochara);
  const referenceTime = formatHecanTime(asStr(gochara?.referenceTime));
  const saturn = asRec(gochara?.saturn);
  const jupiter = asRec(gochara?.jupiter);
  const sade = lookupLabel(SADE_SATI_LABELS, saturn?.sadeSatiPhase);
  const dhaiya = lookupLabel(DHAIYA_LABELS, saturn?.dhaiyaType);
  const jupiterHouse = asNum(jupiter?.houseFromMoon);
  const outlook = lookupLabel(TRANSIT_OUTLOOK_LABELS, jupiter?.effectiveOutlook ?? jupiter?.outlook);
  const transit = joinHecanAnchors(
    sade ? `土星萨迪七年半（${sade}）` : dhaiya ? `土星小滞运（${dhaiya}）` :
      saturn?.sadeSatiPhase === null && saturn.dhaiyaType === null ? '土星未处萨迪或小滞运' : '',
    jupiterHouse !== undefined ? `木星过境月亮起第${jupiterHouse}宫${outlook ? `（${outlook}${jupiter?.vedhaActive === true ? '、受阻' : ''}）` : ''}` : '',
  );

  const doshas = asRec(chart?.doshas);
  const manglik = lookupLabel(MANGALIK_SEVERITY_LABELS, asRec(doshas?.manglik)?.effectiveSeverity);
  const kalaSarpa = asRec(doshas?.kalaSarpa);
  const kalaStatus = lookupLabel(KALA_SARPA_STATUS_LABELS, kalaSarpa?.status);
  const strengthData = asRec(chart?.shadbala);
  const ranking = asArr(strengthData?.ranking);
  const strength = (value: unknown) => {
    const entry = asRec(value);
    const key = entry?.key;
    const name = typeof key === 'string' && Object.hasOwn(GRAHA_NAMES, key) ? GRAHA_NAMES[key as GrahaKey].zh : '';
    const total = asNum(entry?.totalVirupas);
    const minimum = asNum(entry?.minimumVirupas);
    return name && total !== undefined && minimum !== undefined
      ? `${name} ${total.toFixed(1)}/${minimum}${entry?.meetsMinimum === true ? '达标' : '未达'}` : '';
  };
  const strongest = strength(ranking[0]);
  const weakest = strength(ranking.at(-1));
  const tribhagaBasis = asRec(strengthData?.tribhaga)?.basis;
  const tribhaga = tribhagaBasis === 'apparent-sunrise-sunset-arc' ? '昼夜按实际日出日落分三段'
    : tribhagaBasis === 'fixed-apparent-solar-06-18-fallback' ? '日出日落弧未判定，三分力用固定昼夜近似' : '';
  const bhavaRanking = asArr(strengthData?.bhavaBalaRanking);
  const topBhava = asRec(bhavaRanking[0]);
  const bhavaNote = topBhava && asNum(topBhava.house) !== undefined
    ? `；宫力最强第${String(topBhava.house)}宫` : '';
  const shadbala = strongest && weakest
    ? `六力最强 ${strongest}、最弱 ${weakest}${bhavaNote}${tribhaga ? `（${tribhaga}）` : ''}` : '';
  const yogaEntries = records(field(chart?.yogas, 'verifiedList')).filter((item) =>
    (item?.present === true && VEDIC_KEY_YOGAS.has(asStr(item.category))) ||
    (item?.present === false && item.category === 'neechabhanga' && item.status === 'weakened'));
  const yogaLabel = (item: ReturnType<typeof asRec>) =>
    item?.present === false ? `${vedicYogaLabel(item)}（完整解救未成立）` : vedicYogaLabel(item);
  const yogas = yogaEntries.map((item) => {
    const notes = asArr(item?.counterevidence).map((note) => labelAt(note, 'text')).filter(Boolean);
    return joinHecanAnchors(yogaLabel(item), asStr(item?.evidence), notes.length ? `反证 ${notes.join('、')}` : '');
  }).join('；');
  const keyYogas = yogaEntries.map(yogaLabel).filter(Boolean).join('、');
  const sameSigns = asArr(field(chart?.vargottama, 'matches')).map((placement) => {
    const entry = asRec(placement);
    const name = entry?.key === 'lagna' ? '上升' : asStr(entry?.zhName);
    const sign = asStr(entry?.signZh);
    return name && sign ? `${name}${sign}${entry?.dignityState === 'debilitated' ? '（同座仍落陷）' : ''}` : '';
  }).filter(Boolean);

  return {
    shadbala,
    yogas,
    keyYogas,
    vargottama: sameSigns.length ? `本命与九分盘同座 ${sameSigns.join('、')}` : '',
    referenceTime,
    sav: sav([...strong, ...weak]) || sav(houses),
    career: sav(houses.filter(({ house }) => [2, 10, 11].includes(house))),
    relationship: sav(houses.filter(({ house }) => house === 7)),
    transit: transit ? `行运过境${referenceTime ? `（${referenceTime}）` : ''}：${transit}` : '',
    dosha: joinHecanAnchors(manglik && `火星煞${manglik}`, kalaStatus && `时蛇煞${kalaStatus}${asStr(kalaSarpa?.typeNameZh) ? `（${asStr(kalaSarpa?.typeNameZh)}）` : ''}`),
  };
}

export function extractSuyaoDepth(data: unknown) {
  const chart = asRec(data);
  const natal28 = asRec(field(chart?.mansions28, 'person1', 'duty'));
  const duty = asStr(natal28?.fullName);
  const timing = asRec(chart?.timing);
  const date = asRec(timing?.referenceDate);
  const ymd = [asNum(date?.year), asNum(date?.month), asNum(date?.day)];
  const referenceDate = ymd.every((part) => part !== undefined)
    ? ymd.map((part, i) => String(part).padStart(i === 0 ? 4 : 2, '0')).join('-') : '';
  const year = asRec(timing?.year);
  const yearMansion = labelAt(year?.mansion, 'fullName');
  const yearRelation = labelAt(year?.relation, 'relation');
  const lunarYear = asNum(year?.lunarYear);
  const month = asRec(timing?.month);
  const ryohan = asRec(month?.ryohan);
  const start = asNum(ryohan?.startLunarDay);
  const end = asNum(ryohan?.endLunarDay);
  const day = asRec(timing?.day);
  const rokugai = labelAt(day?.relation, 'rokugai');
  const window = start !== undefined && end !== undefined
    ? `凌犯：农历${start}–${end}日${day?.isRyohan === true ? '，参考日处于凌犯' : day?.isRyohan === false ? '，参考日在期外' : ''}`
    : month?.ryohan === null ? '本月无凌犯期间' : '';
  const timingText = joinHecanAnchors(
    yearMansion && `${lunarYear === undefined ? '' : `农历${lunarYear}年`}流年宿${yearMansion}${yearRelation ? `（${yearRelation}）` : ''}`,
    window,
    rokugai && `六害宿：${rokugai}`,
  );
  return {
    natal: duty ? `二十八宿演禽本命值日宿${duty}` : '',
    timing: timingText ? `${referenceDate ? `${referenceDate}：` : ''}${timingText}` : '',
  };
}

export function extractHumanDesignDepth(data: unknown) {
  const chart = asRec(data);
  const life = asRec(chart?.lifeReturns);
  const solar = asRec(life?.solarReturn);
  const saturn = asArr(life?.saturnReturns);
  const transit = asRec(chart?.transitOverlay);
  const referenceTime = formatHecanTime(asStr(transit?.referenceTimeUtc));
  const refMs = parseIsoTimestamp(asStr(transit?.referenceTimeUtc));
  const nearestReturn = (label: string, ...events: unknown[]) => {
    const dates = events.flatMap((event) => {
      const item = asRec(event);
      return [item?.primaryPass, ...asArr(item?.passes)].map((pass) => labelAt(pass, 'exactTimeUtc'));
    }).filter((date) => Number.isFinite(parseIsoTimestamp(date)));
    const nearest = dates.reduce((best, date) =>
      !best || (Number.isFinite(refMs) && Math.abs(parseIsoTimestamp(date) - refMs) < Math.abs(parseIsoTimestamp(best) - refMs)) ? date : best, '');
    return nearest ? `${label}${formatHecanTime(nearest)}` : '';
  };
  const shifts = asStr(transit?.shiftSummary);
  const electromagnetic = Array.isArray(transit?.electromagneticChannels) ? transit.electromagneticChannels.length : undefined;
  const pureTransit = Array.isArray(transit?.pureTransitChannels) ? transit.pureTransitChannels.length : undefined;
  const overlay = joinHecanAnchors(
    shifts,
    electromagnetic === undefined ? '' : `电磁接通${electromagnetic}条`,
    pureTransit === undefined ? '' : `纯过境通道${pureTransit}条`,
  );
  return {
    returns: joinHecanAnchors(
      nearestReturn('太阳回归', solar?.personalityReturn),
      nearestReturn('土星回归', ...saturn),
      nearestReturn('天王星对分', life?.uranusOpposition),
      nearestReturn('凯龙星回归', life?.chironReturn),
    ),
    transit: transit?.status === 'ok' && overlay
      ? `过境叠盘${referenceTime ? `（${referenceTime}）` : ''}：${overlay}`
      : transit?.status === 'out_of_range' && referenceTime ? `过境叠盘（${referenceTime}）超出星历范围` : '',
  };
}

export function extractMayaDepth(data: unknown) {
  const annual = asRec(field(data, 'personalYear'));
  const kin = asNum(annual?.personalYearKin);
  const name = labelAt(annual?.node, 'fullName');
  const anchorYear = asNum(annual?.anchorYear);
  const cycle = asRec(annual?.cycle);
  const castle = asStr(cycle?.castleName);
  const castleYear = asNum(cycle?.yearInWavespell13);
  return {
    annual: kin === undefined ? '' : `${anchorYear === undefined ? '' : `${anchorYear}年生日换年，`}个人流年 Kin ${kin}${name ? ` ${name}` : ''}`,
    castle: castle ? `52年四城堡：${castle}${castleYear === undefined ? '' : `第${castleYear}/13年`}${cycle?.isGalacticReturnYear === true ? '（银河回归年）' : ''}` : '',
  };
}

export function formatZiweiStarCompact(star: unknown): string {
  const s = asRec(star);
  if (!s) return '';
  const name = asStr(s.name);
  if (!name) return '';
  const br = asStr(s.brightness);
  const mut = asStr(s.mutagen);
  const mutPart = mut ? `·化${mut}` : '';
  return `${name}${br}${mutPart}`;
}

export const compactList = (items: readonly (string | false | undefined)[], separator = ' · ') =>
  items.filter(Boolean).join(separator);
const withLabel = (label: string, value: string) => value ? label + value : '';

export const compactMajorStars = (palace: ReturnType<typeof asRec>) =>
  compactList(asArr(palace?.majorStars).map(formatZiweiStarCompact), '、');

export function qimenPalaceNames(base: ReturnType<typeof asRec>) {
  const result = new Map<number, string>();
  for (const palace of records(base?.jiuGongGe)) {
    const number = asNum(palace?.gong) ?? asNum(palace?.palace);
    const name = asStr(palace?.name) || asStr(palace?.palaceName);
    if (number !== undefined && name) result.set(number, name);
  }
  return result;
}

export function splitTopHeadingBlocks(rawText: string) {
  // 子盘末尾的问题可以含有与典籍、岁运相同的标题，只提取引擎生成的正文。
  return parsePromptBlocks(splitPromptQuestion(rawText).body, {
    maxInlineHeaderLength: 22,
    inlineRootHeaderPattern: /^【(?:七政四余本命|西洋星盘本命|八字命盘|紫微斗数|奇门终身局基础盘|印度占星|宿曜占星|人类图)/,
  });
}

export function namedBlock(blocks: ReturnType<typeof splitTopHeadingBlocks>, headerRe: RegExp): string {
  for (const block of blocks) {
    if (block.header && headerRe.test(block.header)) {
      return block.body;
    }
  }
  return '';
}

export function compileHeaders<K extends string>(patterns: Record<K, string>): Record<K, RegExp> {
  const entries = Object.entries<string>(patterns).map(([key, pattern]) => [key, new RegExp(pattern, 'u')]);
  return Object.fromEntries(entries) as Record<K, RegExp>;
}

const anchors: Record<HecanSystemId, (data: Record<string, unknown>) => string> = {
  bazi: (data) => {
    const chart = asRec(data.chart);
    if (chart) return compactList([
      compactList(pillarPositions.map((position) => labelAt(chart, 'pillars', position, 'ganZhi')), ' '),
      labelAt(chart, 'strength', 'status'), labelAt(chart, 'patternOverview', 'pattern'),
      withLabel('喜', asArr(field(chart, 'usefulGod', 'favorableWuxing')).filter((value) => typeof value === 'string').join('')),
    ]);
    const segments = asArr(field(data, 'unknown', 'segments'));
    const days = asArr(field(data, 'unknown', 'possible', 'day')).filter((value) => typeof value === 'string').join('/');
    return compactList([segments.length ? `候选 ${segments.length} 段` : '', withLabel('日柱 ', days)]) || '不确定时辰候选';
  },
  ziwei: (data) => {
    if ('unknown' in data) {
      const count = asArr(field(data, 'unknown', 'candidates')).length;
      return count ? `候选 ${count} 段` : '不确定时辰候选';
    }
    const natal = asRec(data.natal);
    const ming = records(natal?.palaces).find((palace) => palace?.name === '命宫');
    const branch = asStr(natal?.soulBranch);
    return compactList([
      branch && `命宫${branch}（${names(ming?.majorStars).join('、') || '无主星'}）`,
      withLabel('身宫', asStr(natal?.bodyBranch)), asStr(natal?.fiveElementsClass),
    ]);
  },
  astrolabe: (data) => {
    const { pointById, angleById } = indexAstrolabeNatal(data);
    return compactList([
      withLabel('日', asStr(pointById.get('sun')?.sign)),
      withLabel('月', asStr(pointById.get('moon')?.sign)),
      withLabel('升', asStr(angleById.get('asc')?.sign)),
    ]);
  },
  qizheng: (data) => compactList([
    withLabel('命宫', asStr(records(data.twelvePalaces).find((palace) => palace?.palace === '命宫')?.signBranch)),
    withLabel('命主', asStr(data.mingZhu)), withLabel('度主', labelAt(data, 'mingDu', 'duZhu')),
  ]),
  vedic: (data) => {
    const lagna = asRec(data.lagna);
    const moon = asRec(field(data, 'dashas', 'birthMoonNakshatra'));
    const dasha = asRec(field(data, 'dashas', 'active', 'vimshottari'));
    return compactList([
      lagna ? `升${asStr(lagna.signZh)}` : '', moon ? `月宿${asStr(moon.suyaoZh)}` : '',
      dasha ? `${asStr(dasha.maha)}/${asStr(dasha.antar)}` : '',
    ]);
  },
  suyao: (data) => {
    const p1 = asRec(data.person1);
    const lunar = labelAt(p1, 'lunarMansion', 'fullName');
    const sidereal = p1?.clockProvided === true ? labelAt(p1, 'siderealMansion', 'fullName') : '';
    return compactList([withLabel('农历宿', lunar), Boolean(sidereal) && sidereal !== lunar && withLabel('恒星', sidereal),
      labelAt(p1, 'weekday', 'yaoName')]);
  },
  'human-design': (data) => compactList([
    labelAt(data, 'type', 'nameZh'), labelAt(data, 'profile', 'code'), labelAt(data, 'authority', 'nameZh'),
  ]),
  'qimen-lifetime': (data) => {
    const base = asRec(data.baseChart);
    return base ? compactList([`${base.isYangDun ? '阳遁' : '阴遁'}${String(base.juShu ?? '')}局`,
      withLabel('值符', asStr(base.zhiFu)), withLabel('值使', asStr(base.zhiShi))]) : '';
  },
};

export function extractHecanAnchor(systemId: HecanSystemId, data: unknown): string {
  const record = asRec(data);
  return (record && anchors[systemId]?.(record)) || '已排盘';
}
