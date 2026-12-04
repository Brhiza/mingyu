import { pillarPositions, shortPillarLabels as pillarLabels } from '../bazi/pillar-labels';
import { asArr, asNum, asRec, asStr, field, labelAt, names, records } from './read-chart';
import tables from './data/evidence-tables.json';
import copy from './data/evidence-copy.json';
import { formatSections, indexBy } from '../shared/declarative';
import type { locateBaziFortune } from '../bazi/fortune';
import { ASTRO_HOUSE_SYSTEM_LABELS } from '../prompt-format';
import type { QuestionTopic } from '../question-context';
import { QIZHENG_PALACE_RULERS, qizhengStarName } from '../qizheng/tradition';
import { SAV_GRADE_LABELS } from '../vedic/ashtakavarga';
import { GRAHA_NAMES, type GrahaKey } from '../vedic/constants';
import { DHAIYA_LABELS, KALA_SARPA_STATUS_LABELS, MANGALIK_SEVERITY_LABELS, SADE_SATI_LABELS, TRANSIT_OUTLOOK_LABELS } from '../vedic/dosha';
import { HECAN_SYSTEM_MAP, type HecanComputedEntry, type HecanSystemId } from './meta';

function lookupLabel(labels: Readonly<Record<string, string>>, key: unknown): string {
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
  const referenceTime = labelAt(chart?.flowing, 'time', 'utcDateTime');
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

const VEDIC_KEY_YOGAS = new Set(tables.VEDIC_KEY_YOGAS);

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
  const sav = (selected: typeof houses) => selected.length ? `八分盘（Ashtakavarga）${selected.map(({ text }) => text).join('、')}` : '';

  const gochara = asRec(chart?.gochara);
  const referenceTime = asStr(gochara?.referenceTime);
  const saturn = asRec(gochara?.saturn);
  const jupiter = asRec(gochara?.jupiter);
  const sade = lookupLabel(SADE_SATI_LABELS, saturn?.sadeSatiPhase);
  const dhaiya = lookupLabel(DHAIYA_LABELS, saturn?.dhaiyaType);
  const jupiterHouse = asNum(jupiter?.houseFromMoon);
  const outlook = lookupLabel(TRANSIT_OUTLOOK_LABELS, jupiter?.effectiveOutlook ?? jupiter?.outlook);
  const transit = joinHecanAnchors(
    sade ? `Sade Sati ${sade}` : dhaiya ? `Dhaiya ${dhaiya}` :
      saturn?.sadeSatiPhase === null && saturn.dhaiyaType === null ? '土星未处于 Sade Sati 或 Dhaiya' : '',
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
  const version = asStr(strengthData?.shadbalaVersion) || '旧版口径';
  const tribhagaBasis = asRec(strengthData?.tribhaga)?.basis;
  const tribhaga = tribhagaBasis === 'apparent-sunrise-sunset-arc' ? '昼夜按实际日出日落分三段'
    : tribhagaBasis === 'fixed-apparent-solar-06-18-fallback' ? '日出日落弧未判定，三分力用固定昼夜近似' : '';
  const shadbala = strongest && weakest
    ? `Shadbala 六力最强 ${strongest}、最弱 ${weakest}（Virupas 模型估算/门槛，${version}${tribhaga ? `，${tribhaga}` : ''}）` : '';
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
    vargottama: sameSigns.length ? `Vargottama D1/D9 同座 ${sameSigns.join('、')}` : '',
    referenceTime,
    sav: sav([...strong, ...weak]) || sav(houses),
    career: sav(houses.filter(({ house }) => [2, 10, 11].includes(house))),
    relationship: sav(houses.filter(({ house }) => house === 7)),
    transit: transit ? `Gochara${referenceTime ? `（${referenceTime}）` : ''}：${transit}` : '',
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
  const referenceTime = asStr(transit?.referenceTimeUtc);
  const refMs = Date.parse(referenceTime);
  const nearestReturn = (label: string, ...events: unknown[]) => {
    const dates = events.flatMap((event) => {
      const item = asRec(event);
      return [item?.primaryPass, ...asArr(item?.passes)].map((pass) => labelAt(pass, 'exactTimeUtc'));
    }).filter((date) => Number.isFinite(Date.parse(date)));
    const nearest = dates.reduce((best, date) =>
      !best || (Number.isFinite(refMs) && Math.abs(Date.parse(date) - refMs) < Math.abs(Date.parse(best) - refMs)) ? date : best, '');
    return nearest ? `${label}${nearest}` : '';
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

function formatZiweiStarCompact(star: unknown): string {
  const s = asRec(star);
  if (!s) return '';
  const name = asStr(s.name);
  if (!name) return '';
  const br = asStr(s.brightness);
  const mut = asStr(s.mutagen);
  const mutPart = mut ? `·化${mut}` : '';
  return `${name}${br}${mutPart}`;
}

const compactList = (items: readonly (string | false | undefined)[], separator = ' · ') =>
  items.filter(Boolean).join(separator);
const withLabel = (label: string, value: string) => value ? label + value : '';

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
    const points = records(data.points);
    return compactList([
      withLabel('日', asStr(points.find((point) => point?.id === 'sun')?.sign)),
      withLabel('月', asStr(points.find((point) => point?.id === 'moon')?.sign)),
      withLabel('升', asStr(records(data.angles).find((angle) => angle?.id === 'asc')?.sign)),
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
    const lunar = labelAt(data, 'person1', 'lunarMansion', 'fullName');
    const sidereal = labelAt(data, 'person1', 'siderealMansion', 'fullName');
    return compactList([withLabel('农历宿', lunar), sidereal !== lunar && withLabel('恒星', sidereal),
      labelAt(data, 'person1', 'weekday', 'yaoName')]);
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

const WRAPPER_HEADER_RE =
  new RegExp(tables.WRAPPER_HEADER_RE, 'u');

function compileHeaders<K extends string>(patterns: Record<K, string>): Record<K, RegExp> {
  const entries = Object.entries<string>(patterns).map(([key, pattern]) => [key, new RegExp(pattern, 'u')]);
  return Object.fromEntries(entries) as Record<K, RegExp>;
}

const SYSTEM_ROOT_REMAP: Record<HecanSystemId, RegExp> = compileHeaders(tables.SYSTEM_ROOT_REMAP);

const SYSTEM_ROOT_LABEL: Record<HecanSystemId, string> = tables.SYSTEM_ROOT_LABEL;

export function splitTopHeadingBlocks(rawText: string): Array<{ header: string; lines: string[] }> {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const blocks: Array<{ header: string; lines: string[] }> = [];

  for (const line of normalized.split('\n')) {
    const trimmed = line.trim();
    const standalone = /^(【[^】\n]+】)\s*$/.exec(trimmed);
    const inlineHeading = !standalone ? /^(【[^】\n]{1,22}】)(.+)$/.exec(trimmed) : null;
    if (standalone) {
      blocks.push({ header: standalone[1]!, lines: [] });
    } else if (
      inlineHeading &&
      !/^[，。；：、）】》]/.test(inlineHeading[2]!.trim()) &&
      (blocks.length === 0 ||
        blocks[blocks.length - 1]!.lines.length === 0 ||
        /^【(?:七政四余本命|西洋星盘本命|八字命盘|紫微斗数|奇门终身局基础盘|印度占星|宿曜占星|人类图)/.test(
          inlineHeading[1]!,
        ))
    ) {
      blocks.push({ header: inlineHeading[1]!, lines: [inlineHeading[2]!.trim()] });
    } else if (blocks.length === 0) {
      blocks.push({ header: '', lines: [line] });
    } else {
      blocks[blocks.length - 1]!.lines.push(line);
    }
  }
  return blocks;
}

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
    const body = block.lines.join('\n').trim();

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
    const innerTitle = header.replace(/^【|】$/g, '').trim();
    outParts.push(`▸ ${innerTitle}：\n${body}`);
  }

  return outParts.join('\n\n').trim();
}

export function extractNamedPromptBlock(rawPromptText: string, headerRe: RegExp): string {
  return rawPromptText ? namedBlock(splitTopHeadingBlocks(rawPromptText), headerRe) : '';
}

function namedBlock(blocks: ReturnType<typeof splitTopHeadingBlocks>, headerRe: RegExp): string {
  for (const block of blocks) {
    if (block.header && headerRe.test(block.header)) {
      return block.lines.join('\n').trim();
    }
  }
  return '';
}

const timingHeadings: Readonly<Partial<Record<HecanSystemId, RegExp>>> = compileHeaders(tables.timingHeadings);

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

type Excerpt = { title: string; pattern: string; maxLines?: number };
type CardId = keyof typeof tables.promptExcerpts;
const excerpts = Object.fromEntries(Object.entries(tables.promptExcerpts).map(([id, specs]) => [id,
  Object.fromEntries(Object.entries(specs).map(([key, spec]: [string, Excerpt]) =>
    [key, { ...spec, heading: new RegExp(spec.pattern, 'u') }])),
])) as Record<CardId, Record<string, Excerpt & { heading: RegExp }>>;

function promptEvidence(id: CardId, text: string) {
  let blocks: ReturnType<typeof splitTopHeadingBlocks> | undefined;
  return (key: string) => {
    const { title, heading, maxLines } = excerpts[id][key];
    const block = namedBlock(blocks ??= splitTopHeadingBlocks(text), heading);
    const body = maxLines === undefined ? block : block.split('\n').slice(0, maxLines).join('\n');
    return block ? `▸ ${title}：\n${body}` : '';
  };
}

const KEY_SHENSHA_RE =
  new RegExp(tables.KEY_SHENSHA_RE);

function buildBaziEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const prompt = promptEvidence('bazi', entry.result.prompt?.text ?? '');
  const chart = asRec(data?.chart);

  if (!chart) {
    const unknown = asRec(data?.unknown);
    const segments = records(unknown?.segments);
    const segLines = segments.slice(0, 6).map((seg, idx) => {
      const p = asRec(seg?.pillars);
      const gz = pillarPositions
        .map((k) => labelAt(p?.[k], 'ganZhi'))
        .filter(Boolean)
        .join(' ');
      const strength = labelAt(seg?.strength, 'status');
      const pattern = labelAt(seg?.patternOverview, 'pattern');
      const ug = asRec(seg?.usefulGod);
      const fav = asArr(ug?.favorableWuxing).join('、');
      return `候选${idx + 1}：${gz}｜${strength}｜${pattern}｜喜[${fav || '中和'}]`;
    });
    return [
      `未知/区间时辰（共 ${segments.length} 个候选时段）：`,
      ...segLines,
      segments.length > 6 ? `（其余 ${segments.length - 6} 段请先用过往大事定盘核准时辰）` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const pillars = asRec(chart.pillars);
  const pillarStr = pillarPositions.map((k) => {
      const lbl = pillarLabels[k];
      const p = asRec(pillars?.[k]);
      const hidden = asArr(p?.hiddenStems)
        .map((h) => `${labelAt(h, 'stem')}${labelAt(h, 'tenGod')}`)
        .filter(Boolean)
        .join('/');
      return `${lbl}${asStr(p?.ganZhi)}(${asStr(p?.tenGod)}${hidden ? `·藏${hidden}` : ''})`;
    })
    .join('｜');

  const strength = labelAt(chart.strength, 'status');
  const pattern = labelAt(chart.patternOverview, 'pattern');
  const ordPattern = labelAt(chart.ordinaryPattern, 'candidate');
  const ug = asRec(chart.usefulGod);
  const usefulMain = asStr(ug?.useful);
  const fav = asArr(ug?.favorableWuxing).join('、');
  const unfav = asArr(ug?.unfavorableWuxing).join('、');
  const climateFav = asArr(field(chart.climateDecision, 'favorable')).join('、');

  const shenshaEntries = records(field(chart.shensha, 'entries'));
  const posCn: Record<string, string> = pillarLabels;
  const keyShensha: string[] = [];
  const seenSs = new Set<string>();
  for (const s of shenshaEntries) {
    const name = asStr(s?.name);
    if (!name || !KEY_SHENSHA_RE.test(name)) continue;
    const pos = posCn[asStr(s?.position)] ?? asStr(s?.position);
    const key = `${name}(${pos})`;
    if (seenSs.has(key)) continue;
    seenSs.add(key);
    keyShensha.push(key);
    if (keyShensha.length >= 8) break;
  }


  const lines = [
    `四柱：${pillarStr}`,
    `格局与用神：${strength} · 主格「${pattern || ordPattern}」；主用${usefulMain || '待定'}，喜[${fav || '中和'}]，忌[${unfav || '偏颇'}]${climateFav ? `（调候参考：${climateFav}）` : ''}`,
    keyShensha.length > 0 ? `▸ 核心神煞（精选）：${keyShensha.join('、')}` : '',
    prompt('pattern'),
    prompt('timing'),
  ];
  return lines.filter(Boolean).join('\n');
}

const compactMajorStars = (palace: ReturnType<typeof asRec>) =>
  compactList(asArr(palace?.majorStars).map(formatZiweiStarCompact), '、');

function oppositePalace(palace: ReturnType<typeof asRec>, palaces: ReturnType<typeof records>) {
  const index = palace?.index;
  return typeof index === 'number' && index >= 0 ? palaces[(index + 6) % 12] : undefined;
}

const CORE_ZIWEI_MINOR_SET = new Set(copy.coreZiweiMinorStars);

function buildZiweiEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const prompt = promptEvidence('ziwei', entry.result.prompt?.text ?? '');
  if (!data) return '';

  if ('unknown' in data) {
    const candidates = records(field(data.unknown, 'candidates'));
    const rows = candidates.slice(0, 6).map((c, idx) => {
      const natal = asRec(field(c?.chart, 'natal'));
      const palaces = records(natal?.palaces);
      const ming = palaces.find((p) => p?.name === '命宫');
      const majors = compactMajorStars(ming);
      return `候选${idx + 1}：命宫${asStr(natal?.soulBranch)}（${majors || '空宫'}）· 身宫${asStr(natal?.bodyBranch)} · ${asStr(natal?.fiveElementsClass)}`;
    });
    return [`未知时辰紫微候选（共 ${candidates.length} 盘）：`, ...rows].join('\n');
  }

  const natal = asRec(data.natal);
  if (!natal) return '';
  const palaces = records(natal.palaces);
  const formatPalaceLine = (p: Record<string, unknown> | undefined) => {
    if (!p) return '';
    const minors = asArr(p.minorStars)
      .filter((s) => CORE_ZIWEI_MINOR_SET.has(labelAt(s, 'name')))
      .map(formatZiweiStarCompact)
      .filter(Boolean);
    let majorStr = compactMajorStars(p);
    if (!majorStr) {
      const opposite = oppositePalace(p, palaces);
      const borrowed = compactMajorStars(opposite);
      majorStr = borrowed ? `空宫(借${asStr(opposite?.name)}:${borrowed})` : '空宫';
    }
    const bodyTag = p.isBodyPalace ? '·身' : '';
    const minorStr = minors.length ? `｜辅煞:${minors.join('、')}` : '';
    return `${asStr(p.name)}(${asStr(p.heavenlyStem)}${asStr(p.earthlyBranch)}${bodyTag})：${majorStr}${minorStr}`;
  };

  const palaceLines = palaces.map(formatPalaceLine).filter(Boolean);
  const patterns = names(natal.patterns);

  const lines = [
    `命身局：命宫${asStr(natal.soulBranch)}、身宫${asStr(natal.bodyBranch)}、命主${asStr(natal.soul)}、身主${asStr(natal.body)}、${asStr(natal.fiveElementsClass)}`,
    patterns.length ? `命中格局：${patterns.slice(0, 8).join('、')}` : '',
    `▸ 十二宫核心星曜（主星+六吉六煞禄马）：\n${palaceLines.join('\n')}`,
    prompt('pattern'),
    prompt('timing'),
    prompt('mutagens'),
  ];
  return lines.filter(Boolean).join('\n');
}

const MAIN_ASTRO_POINT_IDS = new Set(copy.astrolabePointIds);
const validAspectIds = new Set([...MAIN_ASTRO_POINT_IDS, 'asc', 'mc']);

function buildAstrolabeEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const prompt = promptEvidence('astrolabe', entry.result.prompt?.text ?? '');
  if (!data) return '';

  const basis = asRec(data.basis);
  const hsKey = asStr(basis?.houseSystem);
  const hsLabel = ASTRO_HOUSE_SYSTEM_LABELS[hsKey.toLowerCase()] ?? hsKey;

  const points = records(data.points);
  const angles = records(data.angles);
  const namedPoints = [...points, ...angles].filter((point) => asStr(point?.id) && asStr(point?.name));
  const byId = indexBy(namedPoints, (point) => asStr(point?.id));
  const pointName = (id: unknown) => asStr(byId.get(asStr(id))?.name) || asStr(id);

  const angleText = angles
    .filter((a) => ['asc', 'mc', 'desc', 'ic'].includes(asStr(a?.id)))
    .map((a) => `${asStr(a?.name)}${asStr(a?.sign)}${Math.round(Number(a?.degreeInSign ?? 0))}°`)
    .join('、');

  const pointText = points
    .filter((p) => MAIN_ASTRO_POINT_IDS.has(asStr(p?.id)))
    .map((p) => {
      const deg = Math.round(Number(p?.degreeInSign ?? 0));
      const retro = p?.retrograde ? '逆' : '';
      const dig = asArr(p?.dignities).filter((x): x is string => typeof x === 'string').join('');
      const suffix = [retro, dig].filter(Boolean).join('·');
      return `${asStr(p?.name)}:${asStr(p?.sign)}${deg}°(${String(p?.house ?? '?')}宫${suffix ? `·${suffix}` : ''})`;
    })
    .join('；');

  const aspects = records(data.aspects)
    .filter((a) => validAspectIds.has(asStr(a?.first)) && validAspectIds.has(asStr(a?.second)))
    .sort((a, b) => Number(a?.deviation ?? 99) - Number(b?.deviation ?? 99))
    .slice(0, 12)
    .map((aspect) => `${pointName(aspect?.first)}${asStr(aspect?.name)}${pointName(aspect?.second)}(${Number(aspect?.deviation ?? 0).toFixed(1)}°)`);


  const lines = [
    `宫位制：${hsLabel || '普拉西度'}｜四轴：${angleText}`,
    `星体落宫：${pointText}`,
    aspects.length ? `▸ 紧密主相位（前${aspects.length}条）：${aspects.join('；')}` : '',
    prompt('pattern'),
    prompt('timing'),
    prompt('transits'),
  ];
  return lines.filter(Boolean).join('\n');
}

function buildQizhengEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const prompt = promptEvidence('qizheng', entry.result.prompt?.text ?? '');
  if (!data) return '';

  const twelve = records(data.twelvePalaces);
  const mingBranch = asStr(twelve.find((p) => p?.palace === '命宫')?.signBranch);
  const shenBranch = asStr(twelve.find((p) => p?.palace === '身宫')?.signBranch);
  const mingDu = asRec(data.mingDu);
  const enNan = asRec(data.enNan);

  const starsList = asArr(data.stars).length ? asArr(data.stars) : asArr(data.starPlacements);
  const stars = starsList
    .map(asRec)
    .map((s) => {
      const retro = s?.retrograde ? '·逆' : '';
      return `${asStr(s?.name)}:${asStr(s?.xiu) ? `${asStr(s?.xiu)}宿·` : ''}${asStr(s?.signBranch)}${asStr(s?.palace)}(${asStr(s?.dignity)}${retro})`;
    })
    .join('；');

  const aspects = records(data.aspects)
    .sort((a, b) => Number(a?.orb ?? 99) - Number(b?.orb ?? 99))
    .slice(0, 8)
    .map((a) => `${asStr(a?.star1)}与${asStr(a?.star2)}${asStr(a?.type)}(${Number(a?.orb ?? 0).toFixed(1)}°)`);

  const enNanLine = enNan
    ? `${asStr(enNan.sect)}（${asStr(enNan.sectSummary)}）｜恩:${asArr(enNan.enStars).join('、')}｜用:${asArr(enNan.yongStars).join('、')}｜仇:${asArr(enNan.chouStars).join('、')}｜难:${asArr(enNan.nanStars).join('、')}`
    : '';

  const { limit, patterns } = extractQizhengDepth(data);

  const lines = [
    `命度：命宫${mingBranch}、身宫${shenBranch}、命主${asStr(data.mingZhu)}、度主${asStr(mingDu?.duZhu)}${asStr(mingDu?.xiu) ? `（${asStr(mingDu?.xiu)}宿）` : ''}`,
    enNanLine ? `恩难仇用：${enNanLine}` : '',
    `十一星落宫：${stars}`,
    aspects.length ? `▸ 紧密吊照：${aspects.join('；')}` : '',
    prompt('pattern'),
    patterns,
    limit,
    prompt('timing'),
  ];
  return lines.filter(Boolean).join('\n');
}

function buildVedicEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  if (!data) return '';

  const basis = asRec(data.basis);
  const lagna = asRec(data.lagna);
  const grahas = Object.values(asRec(data.grahas) ?? {}).map(asRec);
  const dashas = asRec(data.dashas);
  const birthMoon = asRec(dashas?.birthMoonNakshatra);
  const activeVim = asRec(field(dashas?.active, 'vimshottari'));
  const activeYog = asRec(field(dashas?.active, 'yogini'));
  const atma = asRec(data.atmakaraka);
  const yogaKaraka = asRec(data.yogakarakas);
  const verifiedYogas = records(field(data.yogas, 'verifiedList'))
    .filter((y) => y?.present === true && y.cancelled !== true && !VEDIC_KEY_YOGAS.has(asStr(y.category)))
    .filter((y) => y?.id !== 'kemadruma' || (
      !asStr(y.zhName).includes('已破格') &&
      !asArr(y.counterevidence).some((note) => asRec(note)?.code === 'kemadruma_cancellation')
    ))
    .slice(0, 6)
    .map((y) => `${asStr(y?.zhName)}（${asStr(y?.evidence)}）`);

  const grahaLine = grahas
    .map((g) => {
      const tags = [g?.retrograde ? '逆' : '', g?.isCombust ? '灼' : '', g?.isVargottama ? 'Vargottama' : '']
        .filter(Boolean)
        .join('·');
      return `${asStr(g?.zhName)}:D1第${String(g?.houseD1 ?? '?')}宫${asStr(g?.signZh)}${asNum(g?.signDeg)?.toFixed(0) ?? ''}°(${asStr(g?.dignityZh)}${tags ? `·${tags}` : ''})｜D9 ${asStr(g?.d9SignZh)}`;
    })
    .join('；');
  const { sav, dosha, transit, shadbala, yogas, vargottama } = extractVedicDepth(data);

  const lines = [
    `岁差与宫位制：${asStr(basis?.ayanamsaLabel) || 'Lahiri 恒星黄道'} · 整宫制（与回归黄道差约 24°）`,
    lagna
      ? `上升 Lagna：${asStr(lagna.signZh)} ${asNum(lagna.signDeg)?.toFixed(2) ?? ''}°（${labelAt(lagna.nakshatra, 'suyaoZh')} Pada ${String(asRec(lagna.nakshatra)?.pada ?? '?')}）｜D9 ${asStr(lagna.d9SignZh)}｜D10 ${asStr(lagna.d10SignZh)}${lagna.isVargottama ? '【Vargottama】' : ''}`
      : '',
    grahaLine ? `九曜落宫（D1/D9）：${grahaLine}` : '',
    atma ? `灵魂星 Atmakaraka：${asStr(atma.zhName)}（${asStr(atma.signZh)}·D1第${String(atma.houseD1 ?? '?')}宫·D9 ${asStr(atma.d9SignZh)}）${asStr(yogaKaraka?.explanation) ? `｜${asStr(yogaKaraka?.explanation)}` : ''}` : '',
    shadbala,
    vargottama,
    yogas ? `▸ 关键古典格局：${yogas}` : '',
    verifiedYogas.length ? `▸ 其他古典格局：${verifiedYogas.join('；')}` : '',
    birthMoon || activeVim
      ? `▸ 大运与月宿：出生月宿${asStr(birthMoon?.suyaoZh)}/${asStr(birthMoon?.sanskrit)} Pada ${String(birthMoon?.pada ?? '?')}${activeVim ? `｜当前 Vimshottari：${asStr(activeVim.maha)} / ${asStr(activeVim.antar)} / ${asStr(activeVim.pratyantar)}` : ''}${activeYog?.maha ? `（Yogini：${asStr(activeYog.maha)}/${asStr(activeYog.antar)}）` : ''}`
      : '',
    sav,
    dosha,
    transit,
  ];
  return lines.filter(Boolean).join('\n');
}

function buildSuyaoEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  if (!data) return '';
  const p1 = asRec(data.person1);
  if (!p1) return '';

  const lunarDate = asRec(p1.lunarDate);
  const lunarMan = asRec(p1.lunarMansion);
  const siderealMan = asRec(p1.siderealMansion);
  const weekday = asRec(p1.weekday);
  const dutyMan = asRec(p1.dutyMansion);
  const specialTags = asArr(p1.specialDayTags).filter((x): x is string => typeof x === 'string');
  const { natal, timing } = extractSuyaoDepth(data);

  const lines = [
    `历法基准：公历 ${asStr(p1.solarDate)}｜农历${lunarDate?.isLeapMonth ? '闰' : ''}${String(lunarDate?.effectiveMonth ?? '?')}月${String(lunarDate?.day ?? '?')}日`,
    `农历查表宿（《宿曜经》卷下主流）：${asStr(lunarMan?.fullName)}（${asStr(lunarMan?.quadrant)} · ${asStr(lunarMan?.category7)} · 象「${asStr(lunarMan?.imageMetaphor)}」）`,
    `天文恒星月亮真宿（Lahiri）：${asStr(siderealMan?.fullName)}（${asStr(siderealMan?.nakshatraSanskrit)} Pada ${String(siderealMan?.pada ?? '?')}，黄经 ${asNum(siderealMan?.moonSiderealLon)?.toFixed(2) ?? '?'}°）`,
    `七曜与值日宿：${asStr(weekday?.yaoName)}（${asStr(weekday?.planetZh)}）｜二十八宿值日「${asStr(dutyMan?.name28)}」（归并 ${asStr(dutyMan?.mergedName27)}）${specialTags.length ? `｜${specialTags.join('、')}` : ''}`,
    `▸ 双口径校验：${asStr(p1.mismatchReason) || '农历查表宿与天文恒星月亮真宿完全重合。'}`,
    natal,
    timing,
  ];
  return lines.filter(Boolean).join('\n');
}

function buildHumanDesignEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  if (!data) return '';
  const basis = asRec(data.basis);
  const type = asRec(data.type);
  const auth = asRec(data.authority);
  const def = asRec(data.definition);
  const prof = asRec(data.profile);
  const cross = asRec(data.incarnationCross);
  const vars = asRec(data.variables);
  const defCenters = asArr(data.definedCenters).filter((x): x is string => typeof x === 'string');
  const undefCenters = asArr(data.undefinedCenters).filter((x): x is string => typeof x === 'string');
  const channels = records(data.definedChannels)
    .map((c) => `${asStr(c?.id)} ${asStr(c?.nameZh)}（${asStr(c?.circuitGroup)}）`);
  const pers = records(data.personality);
  const design = records(data.design);
  const pSun = pers.find((p) => asStr(p?.body) === 'sun');
  const dSun = design.find((p) => asStr(p?.body) === 'sun');
  const pEarth = pers.find((p) => asStr(p?.body) === 'earth');
  const dEarth = design.find((p) => asStr(p?.body) === 'earth');
  const { returns, transit } = extractHumanDesignDepth(data);

  const lines = [
    `机械架构：${asStr(type?.nameZh)}（策略：${asStr(type?.strategyZh)}｜正念${asStr(type?.signatureZh)} / 非我${asStr(type?.notSelfZh)}）`,
    `权威与角色：${asStr(auth?.nameZh)}（${asStr(auth?.guidanceZh)}）｜人生角色 ${asStr(prof?.code)} ${asStr(prof?.nameZh)}｜${asStr(def?.nameZh)}（连通区 ${String(def?.componentCount ?? '?')} 块）`,
    `轮回交叉与四箭头：${asStr(cross?.summary)} · ${asStr(cross?.quarterZh)}｜变量 ${asStr(vars?.code)}`,
    `太阳/地球四支柱：黑太阳 ${asStr(pSun?.gateLine)} / 黑地球 ${asStr(pEarth?.gateLine)} ｜ 红太阳 ${asStr(dSun?.gateLine)} / 红地球 ${asStr(dEarth?.gateLine)}（设计时刻太阳 -88.0° 回溯 ${String(basis?.rollbackDays ?? '?')} 天）`,
    `中心分布：已定义 ${defCenters.length}/9（${defCenters.join('、') || '无'}）｜开放 ${undefCenters.length}/9（${undefCenters.join('、') || '无'}）`,
    channels.length
      ? `▸ 已定义通道（${channels.length}条）：${channels.join('；')}`
      : '▸ 已定义通道：无（全开放反映者结构）',
    returns,
    transit,
  ];
  return lines.filter(Boolean).join('\n');
}

function qimenPalaceNames(base: ReturnType<typeof asRec>) {
  const names = new Map<number, string>();
  for (const palace of records(base?.jiuGongGe)) {
    const number = asNum(palace?.gong) ?? asNum(palace?.palace);
    const name = asStr(palace?.name) || asStr(palace?.palaceName);
    if (number !== undefined && name) names.set(number, name);
  }
  return names;
}

function buildQimenEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const prompt = promptEvidence('qimen', entry.result.prompt?.text ?? '');
  if (!data) return '';

  const base = asRec(data.baseChart);
  if (!base) return '';
  const dun = `${base.isYangDun ? '阳遁' : '阴遁'}${String(base.juShu ?? '')}局`;
  const zhiFu = asStr(base.zhiFu);
  const zhiShi = asStr(base.zhiShi);
  const horse = labelAt(base.horseStar, 'palaceName') || asStr(base.horseStar);
  const voidPalaces = asArr(base.voidPalaces)
    .map((v) => {
      const rec = asRec(v);
      return rec ? asStr(rec.palaceName) || `${String(rec.palace)}宫` : String(v);
    })
    .join('、');
  const gongNameByNum = qimenPalaceNames(base);

  const markers = records(data.personalMarkers)
    .map((m) => `${asStr(m?.palaceName)}（${asStr(m?.value)}）：${asStr(m?.traditionalSignificance)}`)
    .slice(0, 6);

  const topics = records(data.topicCandidates)
    .slice(0, 5)
    .map((t) => {
      const pNames = asArr(t?.primaryPalaces)
        .map((n) => (typeof n === 'number' ? gongNameByNum.get(n) ?? `${n}宫` : String(n)))
        .join('、');
      return `${asStr(t?.topicName) || asStr(t?.topic)}→主宫[${pNames}]`;
    });


  const lines = [
    `局象：${dun} · 值符${zhiFu} · 值使${zhiShi}${horse ? ` · 马星${horse}` : ''}${voidPalaces ? ` · 空亡${voidPalaces}` : ''}`,
    markers.length ? `▸ 个人标记：\n${markers.join('\n')}` : '',
    topics.length ? `▸ 事项用神落宫：${topics.join('｜')}` : '',
    prompt('pattern'),
    prompt('timing'),
  ];
  return lines.filter(Boolean).join('\n');
}

const evidenceCards: Record<HecanSystemId, (entry: HecanComputedEntry) => string> = {
  bazi: buildBaziEvidenceCard,
  ziwei: buildZiweiEvidenceCard,
  'qimen-lifetime': buildQimenEvidenceCard,
  astrolabe: buildAstrolabeEvidenceCard,
  qizheng: buildQizhengEvidenceCard,
  vedic: buildVedicEvidenceCard,
  suyao: buildSuyaoEvidenceCard,
  'human-design': buildHumanDesignEvidenceCard,
};

export function buildEvidenceCard(id: HecanSystemId, entry: HecanComputedEntry): string {
  return evidenceCards[id](entry);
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
  const ziweiByName = indexRecords(ziweiPalaces, 'name');
  const getZiweiPalaceSummary = (name: string) => {
    const palace = ziweiByName.get(name);
    if (!palace) return '';
    const majorStars = compactMajorStars(palace);
    if (majorStars) return majorStars;
    const opposite = oppositePalace(palace, ziweiPalaces);
    const oppositeStars = compactMajorStars(opposite);
    return oppositeStars ? `空宫借${asStr(opposite?.name)}[${oppositeStars}]` : '空宫';
  };

  const astroPoints = records(astroData?.points);
  const astroPointById = indexRecords(astroPoints, 'id');
  const astroAngleById = indexRecords(records(astroData?.angles), 'id');
  const astroHouseStars = (house: number) => astroPoints.filter((point) => point?.house === house)
    .map((point) => asStr(point?.name)).filter(Boolean).join('、');
  const qzTwelve = records(qizhengData?.twelvePalaces);
  const qzStars = asArr(qizhengData?.stars);
  const qzPlacements = (qzStars.length ? qzStars : asArr(qizhengData?.starPlacements)).map(asRec);
  const qzPalaceStars = (palace: string) => qzPlacements.filter((star) => star?.palace === palace)
    .map((star) => `${asStr(star?.name)}(${asStr(star?.dignity)})`).join('、');

  const qimenBase = asRec(qimenData?.baseChart);
  const qimenGongMap = qimenPalaceNames(qimenBase);
  const qimenTopics = indexRecords(records(qimenData?.topicCandidates), 'topic');
  const qimenTopicPalaces = (topic: string) =>
    asArr(qimenTopics.get(topic)?.primaryPalaces).map((palace) =>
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
    syP1 ? [
      `宿曜[农历${labelAt(syP1, 'lunarMansion', 'fullName')}(${labelAt(syP1, 'lunarMansion', 'category7')})·恒星${labelAt(syP1, 'siderealMansion', 'fullName')}·${labelAt(syP1, 'weekday', 'yaoName')}]`,
      undefined,
      `宿曜[农历${labelAt(syP1, 'lunarMansion', 'fullName')}·${labelAt(syP1, 'lunarMansion', 'category7')}性情基调]`,
    ] : undefined,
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
