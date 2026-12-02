import type { locateBaziFortune } from '../bazi/fortune';
import { ASTRO_HOUSE_SYSTEM_LABELS } from '../prompt-format';
import type { QuestionTopic } from '../question-context';
import { QIZHENG_PALACE_RULERS, qizhengStarName } from '../qizheng/tradition';
import { SAV_GRADE_LABELS } from '../vedic/ashtakavarga';
import { GRAHA_NAMES, type GrahaKey } from '../vedic/constants';
import { DHAIYA_LABELS, KALA_SARPA_STATUS_LABELS, MANGALIK_SEVERITY_LABELS, SADE_SATI_LABELS, TRANSIT_OUTLOOK_LABELS } from '../vedic/dosha';
import { HECAN_SYSTEM_MAP, type HecanComputedEntry, type HecanSystemId } from './meta';

function asRec(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function asNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function lookupLabel(labels: Readonly<Record<string, string>>, key: unknown): string {
  return typeof key === 'string' && Object.hasOwn(labels, key) ? labels[key] : '';
}

export function joinHecanAnchors(...values: Array<string | null | undefined>): string {
  return values.filter(Boolean).join('｜');
}

export function extractQizhengDepth(data: unknown) {
  const chart = asRec(data);
  const current = asRec(asRec(chart?.timeLords)?.currentMajorLimit);
  const branch = asStr(current?.signBranch);
  const palace = asStr(current?.palace);
  const limitRuler = lookupLabel(QIZHENG_PALACE_RULERS, branch);
  const xiu = asStr(current?.limitXiu);
  const degree = asNum(current?.limitXiuDegree);
  const degreeRuler = asStr(current?.limitDuZhu);
  const referenceTime = asStr(asRec(asRec(chart?.flowing)?.time)?.utcDateTime);
  const patterns = asArr(chart?.patterns).map((item) => asStr(asRec(item)?.name)).filter(Boolean);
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

const VEDIC_KEY_YOGAS = new Set(['raja', 'mahapurusha', 'neechabhanga']);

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
  const yogaEntries = asArr(asRec(chart?.yogas)?.verifiedList).map(asRec).filter((item) =>
    (item?.present === true && VEDIC_KEY_YOGAS.has(asStr(item.category))) ||
    (item?.present === false && item.category === 'neechabhanga' && item.status === 'weakened'));
  const yogaLabel = (item: ReturnType<typeof asRec>) =>
    item?.present === false ? `${vedicYogaLabel(item)}（完整解救未成立）` : vedicYogaLabel(item);
  const yogas = yogaEntries.map((item) => {
    const notes = asArr(item?.counterevidence).map((note) => asStr(asRec(note)?.text)).filter(Boolean);
    return joinHecanAnchors(yogaLabel(item), asStr(item?.evidence), notes.length ? `反证 ${notes.join('、')}` : '');
  }).join('；');
  const keyYogas = yogaEntries.map(yogaLabel).filter(Boolean).join('、');
  const sameSigns = asArr(asRec(chart?.vargottama)?.matches).map((placement) => {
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
  const natal28 = asRec(asRec(asRec(chart?.mansions28)?.person1)?.duty);
  const duty = asStr(natal28?.fullName);
  const timing = asRec(chart?.timing);
  const date = asRec(timing?.referenceDate);
  const ymd = [asNum(date?.year), asNum(date?.month), asNum(date?.day)];
  const referenceDate = ymd.every((part) => part !== undefined)
    ? ymd.map((part, i) => String(part).padStart(i === 0 ? 4 : 2, '0')).join('-') : '';
  const year = asRec(timing?.year);
  const yearMansion = asStr(asRec(year?.mansion)?.fullName);
  const yearRelation = asStr(asRec(year?.relation)?.relation);
  const lunarYear = asNum(year?.lunarYear);
  const month = asRec(timing?.month);
  const ryohan = asRec(month?.ryohan);
  const start = asNum(ryohan?.startLunarDay);
  const end = asNum(ryohan?.endLunarDay);
  const day = asRec(timing?.day);
  const rokugai = asStr(asRec(day?.relation)?.rokugai);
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
      return [item?.primaryPass, ...asArr(item?.passes)].map((pass) => asStr(asRec(pass)?.exactTimeUtc));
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
  const annual = asRec(asRec(data)?.personalYear);
  const kin = asNum(annual?.personalYearKin);
  const name = asStr(asRec(annual?.node)?.fullName);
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

export function extractHecanAnchor(systemId: HecanSystemId, data: unknown): string {
  const d = asRec(data);
  if (!d) return '已排盘';

  if (systemId === 'bazi') {
    const chart = asRec(d.chart);
    if (chart) {
      const pillars = asRec(chart.pillars);
      const gz = ['year', 'month', 'day', 'hour']
        .map((k) => asStr(asRec(pillars?.[k])?.ganZhi))
        .filter(Boolean)
        .join(' ');
      const strength = asStr(asRec(chart.strength)?.status);
      const pattern = asStr(asRec(chart.patternOverview)?.pattern);
      const fav = asArr(asRec(chart.usefulGod)?.favorableWuxing)
        .filter((x): x is string => typeof x === 'string')
        .join('');
      return [gz, strength, pattern, fav ? `喜${fav}` : ''].filter(Boolean).join(' · ') || '已排盘';
    }
    const unknown = asRec(d.unknown);
    const segments = asArr(unknown?.segments);
    const dayPossible = asArr(asRec(unknown?.possible)?.day)
      .filter((x): x is string => typeof x === 'string')
      .join('/');
    return (
      [
        segments.length ? `候选 ${segments.length} 段` : '',
        dayPossible ? `日柱 ${dayPossible}` : '',
      ]
        .filter(Boolean)
        .join(' · ') || '不确定时辰候选'
    );
  }

  if (systemId === 'ziwei') {
    if ('unknown' in d) {
      const candidates = asArr(asRec(d.unknown)?.candidates);
      return candidates.length ? `候选 ${candidates.length} 段` : '不确定时辰候选';
    }
    const natal = asRec(d.natal);
    if (natal) {
      const soulBranch = asStr(natal.soulBranch);
      const bodyBranch = asStr(natal.bodyBranch);
      const fiveClass = asStr(natal.fiveElementsClass);
      const palaces = asArr(natal.palaces).map(asRec);
      const mingPalace = palaces.find((p) => p?.name === '命宫');
      const majorStars = asArr(mingPalace?.majorStars)
        .map((s) => asStr(asRec(s)?.name))
        .filter(Boolean)
        .join('、');
      return (
        [
          soulBranch ? `命宫${soulBranch}（${majorStars || '无主星'}）` : '',
          bodyBranch ? `身宫${bodyBranch}` : '',
          fiveClass,
        ]
          .filter(Boolean)
          .join(' · ') || '已排盘'
      );
    }
  }

  if (systemId === 'astrolabe') {
    const points = asArr(d.points).map(asRec);
    const angles = asArr(d.angles).map(asRec);
    const sun = asStr(points.find((p) => p?.id === 'sun')?.sign);
    const moon = asStr(points.find((p) => p?.id === 'moon')?.sign);
    const asc = asStr(angles.find((a) => a?.id === 'asc')?.sign);
    return (
      [sun ? `日${sun}` : '', moon ? `月${moon}` : '', asc ? `升${asc}` : '']
        .filter(Boolean)
        .join(' · ') || '已排盘'
    );
  }

  if (systemId === 'qizheng') {
    const twelve = asArr(d.twelvePalaces).map(asRec);
    const mingBranch = asStr(twelve.find((p) => p?.palace === '命宫')?.signBranch);
    const mingZhu = asStr(d.mingZhu);
    const duZhu = asStr(asRec(d.mingDu)?.duZhu);
    return (
      [
        mingBranch ? `命宫${mingBranch}` : '',
        mingZhu ? `命主${mingZhu}` : '',
        duZhu ? `度主${duZhu}` : '',
      ]
        .filter(Boolean)
        .join(' · ') || '已排盘'
    );
  }

  if (systemId === 'vedic') {
    const lagna = asRec(d.lagna);
    const moonNak = asRec(asRec(d.dashas)?.birthMoonNakshatra);
    const activeVim = asRec(asRec(asRec(d.dashas)?.active)?.vimshottari);
    return (
      [
        lagna ? `升${asStr(lagna.signZh)}` : '',
        moonNak ? `月宿${asStr(moonNak.suyaoZh)}` : '',
        activeVim ? `${asStr(activeVim.maha)}/${asStr(activeVim.antar)}` : '',
      ]
        .filter(Boolean)
        .join(' · ') || '已排盘'
    );
  }

  if (systemId === 'suyao') {
    const p1 = asRec(d.person1);
    const lunar = asStr(asRec(p1?.lunarMansion)?.fullName);
    const sidereal = asStr(asRec(p1?.siderealMansion)?.fullName);
    const yao = asStr(asRec(p1?.weekday)?.yaoName);
    return (
      [
        lunar ? `农历宿${lunar}` : '',
        sidereal && sidereal !== lunar ? `恒星${sidereal}` : '',
        yao,
      ]
        .filter(Boolean)
        .join(' · ') || '已排盘'
    );
  }

  if (systemId === 'human-design') {
    const type = asStr(asRec(d.type)?.nameZh);
    const profile = asStr(asRec(d.profile)?.code);
    const auth = asStr(asRec(d.authority)?.nameZh);
    return [type, profile, auth].filter(Boolean).join(' · ') || '已排盘';
  }

  if (systemId === 'qimen-lifetime') {
    const base = asRec(d.baseChart);
    if (base) {
      const dun = `${base.isYangDun ? '阳遁' : '阴遁'}${String(base.juShu ?? '')}局`;
      const zhiFu = asStr(base.zhiFu);
      const zhiShi = asStr(base.zhiShi);
      return [dun, zhiFu ? `值符${zhiFu}` : '', zhiShi ? `值使${zhiShi}` : '']
        .filter(Boolean)
        .join(' · ');
    }
  }

  return '已排盘';
}

const WRAPPER_HEADER_RE =
  /^【(?:顶部任务锚点|解读与交付契约|AI 报告输出规范|局势要点|任务|任务与限制|限制与任务|限制|合参任务|问题|提示词参考时间|计算口径|资料口径|模型口径|口径|传统语境|适用边界|计算限制|传统依据|解读选择|主题：综合|主题与任务|典籍片段|典籍参考|经典依据|经典资料摘要)】/u;

const SYSTEM_ROOT_REMAP: Record<HecanSystemId, RegExp> = {
  bazi: /^【八字命盘】\s*/u,
  ziwei: /^【紫微斗数】\s*/u,
  astrolabe: /^【西洋星盘本命】\s*/u,
  qizheng: /^【七政四余本命】\s*/u,
  vedic: /^【印度占星（Jyotish）命盘】\s*/u,
  suyao: /^【宿曜占星（《宿曜经》二十七宿）】\s*/u,
  'human-design': /^【人类图（Human Design）机械图谱】\s*/u,
  'qimen-lifetime': /^【奇门终身局基础盘】\s*/u,
};

const SYSTEM_ROOT_LABEL: Record<HecanSystemId, string> = {
  bazi: '八字概况：',
  ziwei: '紫微概况：',
  astrolabe: '西洋星盘概况：',
  qizheng: '七政四余概况：',
  vedic: '印度占星概况：',
  suyao: '宿曜占星概况：',
  'human-design': '人类图概况：',
  'qimen-lifetime': '奇门终身局概况：',
};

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
  if (!rawPromptText) return '';
  const blocks = splitTopHeadingBlocks(rawPromptText);
  for (const block of blocks) {
    if (block.header && headerRe.test(block.header)) {
      return block.lines.join('\n').trim();
    }
  }
  return '';
}

export function extractCompactTimingLine(
  systemId: HecanSystemId,
  entry: HecanComputedEntry,
): string | null {
  const data = asRec(entry.result.data);
  const promptText = entry.result.prompt?.text ?? '';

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
    const dec = asRec(layers.decadal);
    const yr = asRec(layers.yearly);
    const fmtMut = (layer: Record<string, unknown> | undefined) => {
      const muts = asArr(layer?.mutagenPlacements).map(asRec);
      return muts
        .map((m) => `${asStr(m?.star)}化${asStr(m?.mutagen)}→${asStr(m?.natalPalace)}`)
        .filter(Boolean)
        .join('、');
    };
    const decText = dec
      ? `大限${asStr(dec.heavenlyStem)}${asStr(dec.earthlyBranch)}（${fmtMut(dec) || '四化见下'}）`
      : '';
    const yrText = yr
      ? `流年${asStr(yr.heavenlyStem)}${asStr(yr.earthlyBranch)}（${fmtMut(yr) || '四化见下'}）`
      : '';
    return [decText, yrText].filter(Boolean).join('；') || null;
  }

  if (systemId === 'astrolabe') {
    const block = extractNamedPromptBlock(promptText, /^【小限与年运窗口（压平精要）】$/u);
    if (!block) return null;
    return block.split('\n').slice(0, 2).join('｜');
  }

  if (systemId === 'qizheng') {
    const { limit } = extractQizhengDepth(data);
    if (limit) return limit;
    const block = extractNamedPromptBlock(promptText, /^【行限与流年小限（压平精要）】$/u);
    if (!block) return null;
    return block.split('\n').slice(0, 2).join('｜');
  }

  if (systemId === 'vedic') {
    const active = asRec(asRec(data?.dashas)?.active);
    const vim = asRec(active?.vimshottari);
    const dasha = [vim?.maha, vim?.antar, vim?.pratyantar].map(asStr).filter(Boolean).join(' / ');
    const { transit } = extractVedicDepth(data);
    if (dasha || transit) return joinHecanAnchors(dasha && `Vimshottari ${dasha}`, transit);
    const block = extractNamedPromptBlock(promptText, /^【Vimshottari 120年大运时间线】$/u);
    if (!block) return null;
    return block.split('\n').slice(0, 2).join('｜');
  }

  if (systemId === 'suyao') return extractSuyaoDepth(data).timing || null;
  if (systemId === 'human-design') {
    const { returns, transit } = extractHumanDesignDepth(data);
    return (transit || returns) || null;
  }

  if (systemId === 'qimen-lifetime') {
    const block = extractNamedPromptBlock(promptText, /^【阶段运限与流年落宫（压平精要）】$/u);
    if (!block) return null;
    return block.split('\n').slice(0, 2).join('｜');
  }

  return null;
}

const KEY_SHENSHA_RE =
  /天乙贵人|太极贵人|文昌贵人|天德贵人|月德贵人|福星贵人|禄神|羊刃|驿马|桃花|咸池|华盖|将星|孤辰|寡宿|红鸾|天喜|空亡|天罗地网|金舆|国印/;

function buildBaziEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const promptText = entry.result.prompt?.text ?? '';
  const chart = asRec(data?.chart);

  if (!chart) {
    const unknown = asRec(data?.unknown);
    const segments = asArr(unknown?.segments).map(asRec);
    const segLines = segments.slice(0, 6).map((seg, idx) => {
      const p = asRec(seg?.pillars);
      const gz = ['year', 'month', 'day', 'hour']
        .map((k) => asStr(asRec(p?.[k])?.ganZhi))
        .filter(Boolean)
        .join(' ');
      const strength = asStr(asRec(seg?.strength)?.status);
      const pattern = asStr(asRec(seg?.patternOverview)?.pattern);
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
  const posLabels: Array<[string, string]> = [
    ['year', '年'],
    ['month', '月'],
    ['day', '日'],
    ['hour', '时'],
  ];
  const pillarStr = posLabels
    .map(([k, lbl]) => {
      const p = asRec(pillars?.[k]);
      const hidden = asArr(p?.hiddenStems)
        .map((h) => `${asStr(asRec(h)?.stem)}${asStr(asRec(h)?.tenGod)}`)
        .filter(Boolean)
        .join('/');
      return `${lbl}${asStr(p?.ganZhi)}(${asStr(p?.tenGod)}${hidden ? `·藏${hidden}` : ''})`;
    })
    .join('｜');

  const strength = asStr(asRec(chart.strength)?.status);
  const pattern = asStr(asRec(chart.patternOverview)?.pattern);
  const ordPattern = asStr(asRec(chart.ordinaryPattern)?.candidate);
  const ug = asRec(chart.usefulGod);
  const usefulMain = asStr(ug?.useful);
  const fav = asArr(ug?.favorableWuxing).join('、');
  const unfav = asArr(ug?.unfavorableWuxing).join('、');
  const climateFav = asArr(asRec(chart.climateDecision)?.favorable).join('、');

  const shenshaEntries = asArr(asRec(chart.shensha)?.entries).map(asRec);
  const posCn: Record<string, string> = { year: '年', month: '月', day: '日', hour: '时' };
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

  const patternRelBlock = extractNamedPromptBlock(promptText, /^【格局组合与互制关系】$/u);
  const compactFortuneBlock = extractNamedPromptBlock(
    promptText,
    /^【岁运动态与格局引动（压平精要）】$/u,
  );

  const lines = [
    `四柱：${pillarStr}`,
    `格局与用神：${strength} · 主格「${pattern || ordPattern}」；主用${usefulMain || '待定'}，喜[${fav || '中和'}]，忌[${unfav || '偏颇'}]${climateFav ? `（调候参考：${climateFav}）` : ''}`,
    keyShensha.length > 0 ? `▸ 核心神煞（精选）：${keyShensha.join('、')}` : '',
    patternRelBlock ? `▸ 格局互制：\n${patternRelBlock}` : '',
    compactFortuneBlock ? `▸ 岁运精要：\n${compactFortuneBlock}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

const CORE_ZIWEI_MINOR_SET = new Set([
  '左辅',
  '右弼',
  '文昌',
  '文曲',
  '天魁',
  '天钺',
  '禄存',
  '天马',
  '擎羊',
  '陀罗',
  '火星',
  '铃星',
  '地空',
  '地劫',
]);

function buildZiweiEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const promptText = entry.result.prompt?.text ?? '';
  if (!data) return '';

  if ('unknown' in data) {
    const candidates = asArr(asRec(data.unknown)?.candidates).map(asRec);
    const rows = candidates.slice(0, 6).map((c, idx) => {
      const natal = asRec(asRec(c?.chart)?.natal);
      const palaces = asArr(natal?.palaces).map(asRec);
      const ming = palaces.find((p) => p?.name === '命宫');
      const majors = asArr(ming?.majorStars).map(formatZiweiStarCompact).filter(Boolean).join('、');
      return `候选${idx + 1}：命宫${asStr(natal?.soulBranch)}（${majors || '空宫'}）· 身宫${asStr(natal?.bodyBranch)} · ${asStr(natal?.fiveElementsClass)}`;
    });
    return [`未知时辰紫微候选（共 ${candidates.length} 盘）：`, ...rows].join('\n');
  }

  const natal = asRec(data.natal);
  if (!natal) return '';
  const palaces = asArr(natal.palaces).map(asRec);
  const formatPalaceLine = (p: Record<string, unknown> | undefined) => {
    if (!p) return '';
    const majors = asArr(p.majorStars).map(formatZiweiStarCompact).filter(Boolean);
    const minors = asArr(p.minorStars)
      .filter((s) => CORE_ZIWEI_MINOR_SET.has(asStr(asRec(s)?.name)))
      .map(formatZiweiStarCompact)
      .filter(Boolean);
    let majorStr = majors.join('、');
    if (!majorStr) {
      const idx = typeof p.index === 'number' ? p.index : -1;
      const opp = idx >= 0 ? palaces[(idx + 6) % 12] : undefined;
      const oppMajors = asArr(opp?.majorStars).map(formatZiweiStarCompact).filter(Boolean).join('、');
      majorStr = oppMajors ? `空宫(借${asStr(opp?.name)}:${oppMajors})` : '空宫';
    }
    const bodyTag = p.isBodyPalace ? '·身' : '';
    const minorStr = minors.length ? `｜辅煞:${minors.join('、')}` : '';
    return `${asStr(p.name)}(${asStr(p.heavenlyStem)}${asStr(p.earthlyBranch)}${bodyTag})：${majorStr}${minorStr}`;
  };

  const palaceLines = palaces.map(formatPalaceLine).filter(Boolean);
  const patterns = asArr(natal.patterns)
    .map((pt) => asStr(asRec(pt)?.name))
    .filter(Boolean);
  const patternBalance = extractNamedPromptBlock(promptText, /^【格局叠合与成败制衡关系】$/u);
  const flowCompact = extractNamedPromptBlock(
    promptText,
    /^【运限动态与流年四化（压平精要）】$/u,
  );
  const stackMutagens = extractNamedPromptBlock(
    promptText,
    /^【三代四化叠宫引动（本命×大限×流年）】$/u,
  );

  const lines = [
    `命身局：命宫${asStr(natal.soulBranch)}、身宫${asStr(natal.bodyBranch)}、命主${asStr(natal.soul)}、身主${asStr(natal.body)}、${asStr(natal.fiveElementsClass)}`,
    patterns.length ? `命中格局：${patterns.slice(0, 8).join('、')}` : '',
    `▸ 十二宫核心星曜（主星+六吉六煞禄马）：\n${palaceLines.join('\n')}`,
    patternBalance ? `▸ 格局制衡：\n${patternBalance}` : '',
    flowCompact ? `▸ 运限精要：\n${flowCompact}` : '',
    stackMutagens
      ? `▸ 三代四化叠宫：\n${stackMutagens.split('\n').slice(0, 5).join('\n')}`
      : '',
  ];
  return lines.filter(Boolean).join('\n');
}

const MAIN_ASTRO_POINT_IDS = new Set([
  'sun',
  'moon',
  'mercury',
  'venus',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
  'true_node',
  'chiron',
]);

function buildAstrolabeEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const promptText = entry.result.prompt?.text ?? '';
  if (!data) return '';

  const basis = asRec(data.basis);
  const hsKey = asStr(basis?.houseSystem);
  const hsLabel = ASTRO_HOUSE_SYSTEM_LABELS[hsKey.toLowerCase()] ?? hsKey;

  const points = asArr(data.points).map(asRec);
  const angles = asArr(data.angles).map(asRec);
  const idToName = new Map<string, string>();
  for (const p of points) {
    if (asStr(p?.id) && asStr(p?.name)) idToName.set(asStr(p?.id), asStr(p?.name));
  }
  for (const a of angles) {
    if (asStr(a?.id) && asStr(a?.name)) idToName.set(asStr(a?.id), asStr(a?.name));
  }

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

  const validAspectIds = new Set([...MAIN_ASTRO_POINT_IDS, 'asc', 'mc']);
  const aspects = asArr(data.aspects)
    .map(asRec)
    .filter((a) => validAspectIds.has(asStr(a?.first)) && validAspectIds.has(asStr(a?.second)))
    .sort((a, b) => Number(a?.deviation ?? 99) - Number(b?.deviation ?? 99))
    .slice(0, 12)
    .map((a) => {
      const n1 = idToName.get(asStr(a?.first)) ?? asStr(a?.first);
      const n2 = idToName.get(asStr(a?.second)) ?? asStr(a?.second);
      const dev = Number(a?.deviation ?? 0).toFixed(1);
      return `${n1}${asStr(a?.name)}${n2}(${dev}°)`;
    });

  const patternBalance = extractNamedPromptBlock(promptText, /^【相位格局与能量制衡关系】$/u);
  const compactProfection = extractNamedPromptBlock(
    promptText,
    /^【小限与年运窗口（压平精要）】$/u,
  );
  const flowBlock = extractNamedPromptBlock(promptText, /^【推运|【行运/u);

  const lines = [
    `宫位制：${hsLabel || '普拉西度'}｜四轴：${angleText}`,
    `星体落宫：${pointText}`,
    aspects.length ? `▸ 紧密主相位（前${aspects.length}条）：${aspects.join('；')}` : '',
    patternBalance ? `▸ 相位格局与制衡：\n${patternBalance}` : '',
    compactProfection ? `▸ 小限与年运精要：\n${compactProfection}` : '',
    flowBlock ? `▸ 流年推运切片：\n${flowBlock.split('\n').slice(0, 4).join('\n')}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

function buildQizhengEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const promptText = entry.result.prompt?.text ?? '';
  if (!data) return '';

  const twelve = asArr(data.twelvePalaces).map(asRec);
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

  const aspects = asArr(data.aspects)
    .map(asRec)
    .sort((a, b) => Number(a?.orb ?? 99) - Number(b?.orb ?? 99))
    .slice(0, 8)
    .map((a) => `${asStr(a?.star1)}与${asStr(a?.star2)}${asStr(a?.type)}(${Number(a?.orb ?? 0).toFixed(1)}°)`);

  const enNanLine = enNan
    ? `${asStr(enNan.sect)}（${asStr(enNan.sectSummary)}）｜恩:${asArr(enNan.enStars).join('、')}｜用:${asArr(enNan.yongStars).join('、')}｜仇:${asArr(enNan.chouStars).join('、')}｜难:${asArr(enNan.nanStars).join('、')}`
    : '';

  const enNanBalance = extractNamedPromptBlock(promptText, /^【恩用仇难与星曜制衡关系】$/u);
  const compactLimits = extractNamedPromptBlock(promptText, /^【行限与流年小限（压平精要）】$/u);
  const { limit, patterns } = extractQizhengDepth(data);

  const lines = [
    `命度：命宫${mingBranch}、身宫${shenBranch}、命主${asStr(data.mingZhu)}、度主${asStr(mingDu?.duZhu)}${asStr(mingDu?.xiu) ? `（${asStr(mingDu?.xiu)}宿）` : ''}`,
    enNanLine ? `恩难仇用：${enNanLine}` : '',
    `十一星落宫：${stars}`,
    aspects.length ? `▸ 紧密吊照：${aspects.join('；')}` : '',
    enNanBalance ? `▸ 星曜制衡：\n${enNanBalance}` : '',
    patterns,
    limit,
    compactLimits ? `▸ 行限与小限精要：\n${compactLimits}` : '',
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
  const activeVim = asRec(asRec(dashas?.active)?.vimshottari);
  const activeYog = asRec(asRec(dashas?.active)?.yogini);
  const atma = asRec(data.atmakaraka);
  const yogaKaraka = asRec(data.yogakarakas);
  const verifiedYogas = asArr(asRec(data.yogas)?.verifiedList)
    .map(asRec)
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
      ? `上升 Lagna：${asStr(lagna.signZh)} ${asNum(lagna.signDeg)?.toFixed(2) ?? ''}°（${asStr(asRec(lagna.nakshatra)?.suyaoZh)} Pada ${String(asRec(lagna.nakshatra)?.pada ?? '?')}）｜D9 ${asStr(lagna.d9SignZh)}｜D10 ${asStr(lagna.d10SignZh)}${lagna.isVargottama ? '【Vargottama】' : ''}`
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
  const channels = asArr(data.definedChannels)
    .map(asRec)
    .map((c) => `${asStr(c?.id)} ${asStr(c?.nameZh)}（${asStr(c?.circuitGroup)}）`);
  const pers = asArr(data.personality).map(asRec);
  const design = asArr(data.design).map(asRec);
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

function buildQimenEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const promptText = entry.result.prompt?.text ?? '';
  if (!data) return '';

  const base = asRec(data.baseChart);
  if (!base) return '';
  const dun = `${base.isYangDun ? '阳遁' : '阴遁'}${String(base.juShu ?? '')}局`;
  const zhiFu = asStr(base.zhiFu);
  const zhiShi = asStr(base.zhiShi);
  const horse = asStr(asRec(base.horseStar)?.palaceName) || asStr(base.horseStar);
  const voidPalaces = asArr(base.voidPalaces)
    .map((v) => {
      const rec = asRec(v);
      return rec ? asStr(rec.palaceName) || `${String(rec.palace)}宫` : String(v);
    })
    .join('、');
  const jiuGong = asArr(base.jiuGongGe).map(asRec);
  const gongNameByNum = new Map<number, string>();
  for (const g of jiuGong) {
    const num = asNum(g?.gong) ?? asNum(g?.palace);
    const name = asStr(g?.name) || asStr(g?.palaceName);
    if (num !== undefined && name) gongNameByNum.set(num, name);
  }

  const markers = asArr(data.personalMarkers)
    .map(asRec)
    .map((m) => `${asStr(m?.palaceName)}（${asStr(m?.value)}）：${asStr(m?.traditionalSignificance)}`)
    .slice(0, 6);

  const topics = asArr(data.topicCandidates)
    .map(asRec)
    .slice(0, 5)
    .map((t) => {
      const pNames = asArr(t?.primaryPalaces)
        .map((n) => (typeof n === 'number' ? gongNameByNum.get(n) ?? `${n}宫` : String(n)))
        .join('、');
      return `${asStr(t?.topicName) || asStr(t?.topic)}→主宫[${pNames}]`;
    });

  const patternBalance = extractNamedPromptBlock(
    promptText,
    /^【格局叠加与吉凶制衡关系】$/u,
  );
  const compactStages = extractNamedPromptBlock(
    promptText,
    /^【阶段运限与流年落宫（压平精要）】$/u,
  );

  const lines = [
    `局象：${dun} · 值符${zhiFu} · 值使${zhiShi}${horse ? ` · 马星${horse}` : ''}${voidPalaces ? ` · 空亡${voidPalaces}` : ''}`,
    markers.length ? `▸ 个人标记：\n${markers.join('\n')}` : '',
    topics.length ? `▸ 事项用神落宫：${topics.join('｜')}` : '',
    patternBalance ? `▸ 格局与制衡：\n${patternBalance}` : '',
    compactStages ? `▸ 阶段运限精要：\n${compactStages}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

export function buildEvidenceCard(
  id: HecanSystemId,
  entry: HecanComputedEntry,
): string {
  switch (id) {
    case 'bazi':
      return buildBaziEvidenceCard(entry);
    case 'ziwei':
      return buildZiweiEvidenceCard(entry);
    case 'qimen-lifetime':
      return buildQimenEvidenceCard(entry);
    case 'astrolabe':
      return buildAstrolabeEvidenceCard(entry);
    case 'qizheng':
      return buildQizhengEvidenceCard(entry);
    case 'vedic':
      return buildVedicEvidenceCard(entry);
    case 'suyao':
      return buildSuyaoEvidenceCard(entry);
    case 'human-design':
      return buildHumanDesignEvidenceCard(entry);
  }
}

interface AxisRow {
  id: 'personality' | 'career' | 'relationship' | 'timing';
  title: string;
  entries: string[];
}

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

  const ziweiPalaces = asArr(asRec(ziweiExact?.natal)?.palaces).map(asRec);
  const getZiweiPalaceSummary = (name: string) => {
    const p = ziweiPalaces.find((x) => x?.name === name);
    if (!p) return '';
    const majors = asArr(p.majorStars).map(formatZiweiStarCompact).filter(Boolean);
    if (majors.length > 0) return majors.join('、');
    const idx = typeof p.index === 'number' ? p.index : -1;
    const opp = idx >= 0 ? ziweiPalaces[(idx + 6) % 12] : undefined;
    const oppMajors = asArr(opp?.majorStars).map(formatZiweiStarCompact).filter(Boolean);
    return oppMajors.length ? `空宫借${asStr(opp?.name)}[${oppMajors.join('、')}]` : '空宫';
  };

  const astroPoints = asArr(astroData?.points).map(asRec);
  const astroAngles = asArr(astroData?.angles).map(asRec);
  const qzTwelve = asArr(qizhengData?.twelvePalaces).map(asRec);
  const qzStars = (asArr(qizhengData?.stars).length
    ? asArr(qizhengData?.stars)
    : asArr(qizhengData?.starPlacements)
  ).map(asRec);
  const qimenBase = asRec(qimenData?.baseChart);
  const qimenGongMap = new Map<number, string>();
  for (const g of asArr(qimenBase?.jiuGongGe).map(asRec)) {
    const num = asNum(g?.gong) ?? asNum(g?.palace);
    const name = asStr(g?.name) || asStr(g?.palaceName);
    if (num !== undefined && name) qimenGongMap.set(num, name);
  }
  const qimenTopics = asArr(qimenData?.topicCandidates).map(asRec);
  const vDepth = extractVedicDepth(vedicData);
  const vLagna = asRec(vedicData?.lagna);
  const vGrahas = Object.values(asRec(vedicData?.grahas) ?? {}).map(asRec);
  const vHouses = asArr(vedicData?.houses).map(asRec);
  const vMoonNak = asRec(asRec(vedicData?.dashas)?.birthMoonNakshatra);
  const syP1 = asRec(suyaoData?.person1);

  // 1. 本命底色
  const pEntries: string[] = [];
  if (computedMap.bazi) {
    if (baziChart) {
      const day = asRec(asRec(baziChart.pillars)?.day);
      const fav = asArr(asRec(baziChart.usefulGod)?.favorableWuxing).join('、') || '中和';
      pEntries.push(
        `八字[${asStr(day?.gan)}${asStr(day?.stemElement)}日主·${asStr(asRec(baziChart.strength)?.status)}·${asStr(asRec(baziChart.patternOverview)?.pattern)}·喜${fav}]`,
      );
    } else {
      pEntries.push('八字[未知/区间时辰候选]');
    }
  }
  if (computedMap.ziwei) {
    if (ziweiExact) {
      const natal = asRec(ziweiExact.natal);
      const pts = asArr(natal?.patterns).slice(0, 2).map((pt) => asStr(asRec(pt)?.name)).filter(Boolean);
      pEntries.push(
        `紫微[命宫${asStr(natal?.soulBranch)}:${getZiweiPalaceSummary('命宫')}·身宫${asStr(natal?.bodyBranch)}${pts.length ? `·${pts.join('/')}` : ''}]`,
      );
    } else {
      pEntries.push('紫微[多候选时辰]');
    }
  }
  if (astroData) {
    const sun = asStr(astroPoints.find((p) => p?.id === 'sun')?.sign);
    const moon = asStr(astroPoints.find((p) => p?.id === 'moon')?.sign);
    const asc = asStr(astroAngles.find((a) => a?.id === 'asc')?.sign);
    const ptLabels = asArr(astroData.patterns)
      .slice(0, 2)
      .map((pt) => asStr(asRec(pt)?.label) || asStr(asRec(pt)?.name))
      .filter(Boolean);
    pEntries.push(`星盘[日${sun}·月${moon}·升${asc}${ptLabels.length ? `·${ptLabels.join('/')}` : ''}]`);
  }
  if (qizhengData) {
    const mingBr = asStr(qzTwelve.find((p) => p?.palace === '命宫')?.signBranch);
    const enNan = asRec(qizhengData.enNan);
    pEntries.push(
      `七政[命${mingBr}·命主${asStr(qizhengData.mingZhu)}·度主${asStr(asRec(qizhengData.mingDu)?.duZhu)}${asStr(enNan?.sect) ? `·${asStr(enNan?.sect)}` : ''}]`,
    );
  }
  if (vedicData && vLagna) {
    pEntries.push(
      `印占[恒星升${asStr(vLagna.signZh)}·月宿${asStr(vMoonNak?.suyaoZh)}·D9 ${asStr(vLagna.d9SignZh)}${vDepth.shadbala ? `·${vDepth.shadbala}` : ''}${vDepth.vargottama ? `·${vDepth.vargottama}` : ''}]`,
    );
  }
  if (syP1) {
    const lMan = asRec(syP1.lunarMansion);
    const sMan = asRec(syP1.siderealMansion);
    pEntries.push(
      `宿曜[农历${asStr(lMan?.fullName)}(${asStr(lMan?.category7)})·恒星${asStr(sMan?.fullName)}·${asStr(asRec(syP1.weekday)?.yaoName)}]`,
    );
  }
  if (hdData) {
    pEntries.push(
      `人类图[${asStr(asRec(hdData.type)?.nameZh)}·${asStr(asRec(hdData.profile)?.code)}·${asStr(asRec(hdData.authority)?.nameZh)}·${asStr(asRec(hdData.definition)?.nameZh)}]`,
    );
  }
  if (qimenBase) {
    pEntries.push(
      `奇门[${qimenBase.isYangDun ? '阳遁' : '阴遁'}${String(qimenBase.juShu ?? '')}局·符${asStr(qimenBase.zhiFu)}·使${asStr(qimenBase.zhiShi)}]`,
    );
  }

  // 2. 事业与财富
  const cEntries: string[] = [];
  if (computedMap.bazi && baziChart) {
    const pillars = asRec(baziChart.pillars);
    cEntries.push(
      `八字[月${asStr(asRec(pillars?.month)?.tenGod)}/时${asStr(asRec(pillars?.hour)?.tenGod)}·主用${asStr(asRec(baziChart.usefulGod)?.useful)}]`,
    );
  }
  if (ziweiExact) {
    cEntries.push(`紫微[官(${getZiweiPalaceSummary('官禄')})/财(${getZiweiPalaceSummary('财帛')})]`);
  }
  if (astroData) {
    const mc = asStr(astroAngles.find((a) => a?.id === 'mc')?.sign);
    const p10 = astroPoints.filter((p) => p?.house === 10).map((p) => asStr(p?.name)).filter(Boolean).join('、');
    const p2 = astroPoints.filter((p) => p?.house === 2).map((p) => asStr(p?.name)).filter(Boolean).join('、');
    cEntries.push(`星盘[天顶${mc}${p10 ? `·10宫(${p10})` : ''}${p2 ? `·2宫(${p2})` : ''}]`);
  }
  if (qizhengData) {
    const gStars = qzStars.filter((s) => s?.palace === '官禄').map((s) => `${asStr(s?.name)}(${asStr(s?.dignity)})`).join('、');
    const cStars = qzStars.filter((s) => s?.palace === '财帛').map((s) => `${asStr(s?.name)}(${asStr(s?.dignity)})`).join('、');
    cEntries.push(`七政[官(${gStars || '无主星'})/财(${cStars || '无主星'})]`);
  }
  if (vedicData && vLagna) {
    const tenthLord = asRec(asRec(vedicData.dashamsha)?.tenthLord);
    const g10 = vGrahas.filter((g) => Number(g?.houseD1) === 10).map((g) => asStr(g?.zhName)).join('、');
    cEntries.push(
      `印占[D10升${asStr(vLagna.d10SignZh)}${tenthLord ? `·D1十宫主${asStr(tenthLord.nameZh)}落D10第${String(tenthLord.d10House)}宫${asStr(tenthLord.d10SignZh)}` : ''}${g10 ? `·D1第10宫(${g10})` : ''}${vDepth.keyYogas ? `·重点格局 ${vDepth.keyYogas}` : ''}]`,
    );
  }
  if (hdData) {
    const channels = asArr(hdData.definedChannels).slice(0, 3).map((c) => asStr(asRec(c)?.nameZh)).filter(Boolean).join('、');
    cEntries.push(
      `人类图[${asStr(asRec(hdData.authority)?.nameZh)}决策·通道(${channels || '全开放反映者'})]`,
    );
  }
  if (qimenData) {
    const careerTc = qimenTopics.find((t) => t?.topic === 'career');
    const wealthTc = qimenTopics.find((t) => t?.topic === 'wealth');
    const cPal = asArr(careerTc?.primaryPalaces).map((n) => (typeof n === 'number' ? qimenGongMap.get(n) ?? `${n}宫` : String(n))).join('/');
    const wPal = asArr(wealthTc?.primaryPalaces).map((n) => (typeof n === 'number' ? qimenGongMap.get(n) ?? `${n}宫` : String(n))).join('/');
    if (cPal || wPal) cEntries.push(`奇门[事业${cPal || '-'}/资产${wPal || '-'}]`);
  }

  // 3. 感情与人际
  const rEntries: string[] = [];
  if (computedMap.bazi && baziChart) {
    const day = asRec(asRec(baziChart.pillars)?.day);
    const hidden = asArr(day?.hiddenStems).map((h) => `${asStr(asRec(h)?.stem)}${asStr(asRec(h)?.tenGod)}`).join('、');
    rEntries.push(`八字[日支${asStr(day?.zhi)}(${hidden || '-'})]`);
  }
  if (ziweiExact) {
    rEntries.push(`紫微[夫妻(${getZiweiPalaceSummary('夫妻')})/福德(${getZiweiPalaceSummary('福德')})]`);
  }
  if (astroData) {
    const desc = asStr(astroAngles.find((a) => a?.id === 'desc')?.sign);
    const venus = astroPoints.find((p) => p?.id === 'venus');
    const p7 = astroPoints.filter((p) => p?.house === 7).map((p) => asStr(p?.name)).filter(Boolean).join('、');
    rEntries.push(
      `星盘[下降${desc}·金星${asStr(venus?.sign)}(${String(venus?.house ?? '?')}宫)${p7 ? `·7宫(${p7})` : ''}]`,
    );
  }
  if (qizhengData) {
    const qStars = qzStars.filter((s) => s?.palace === '妻妾').map((s) => `${asStr(s?.name)}(${asStr(s?.dignity)})`).join('、');
    rEntries.push(`七政[妻妾(${qStars || '无主星'})]`);
  }
  if (vedicData && vLagna) {
    const h7 = vHouses.find((h) => Number(h?.house) === 7);
    const venusV = asRec(asRec(vedicData.grahas)?.venus);
    rEntries.push(
      `印占[D9升${asStr(vLagna.d9SignZh)}·7宫主${asStr(h7?.lordZh)}飞第${String(h7?.lordHouseD1 ?? '?')}宫·金星${asStr(venusV?.signZh)}D1第${String(venusV?.houseD1 ?? '?')}宫]`,
    );
  }
  if (syP1) {
    const lMan = asRec(syP1.lunarMansion);
    rEntries.push(`宿曜[农历${asStr(lMan?.fullName)}·${asStr(lMan?.category7)}性情基调]`);
  }
  if (hdData) {
    const defCenters = asArr(hdData.definedCenters).filter((x): x is string => typeof x === 'string');
    const undefCenters = asArr(hdData.undefinedCenters).filter((x): x is string => typeof x === 'string');
    rEntries.push(
      `人类图[${defCenters.includes('solar_plexus') ? '情绪有定义' : '情绪开放'}·已定义${defCenters.length}/开放${undefCenters.length}中心]`,
    );
  }
  if (qimenData) {
    const mTc = qimenTopics.find((t) => t?.topic === 'marriage');
    const mPal = asArr(mTc?.primaryPalaces).map((n) => (typeof n === 'number' ? qimenGongMap.get(n) ?? `${n}宫` : String(n))).join('/');
    if (mPal) rEntries.push(`奇门[婚恋${mPal}]`);
  }

  // 4. 岁运与阶段节奏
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

  const rawRows: AxisRow[] = [
    { id: 'personality', title: '本命底色', entries: pEntries },
    { id: 'career', title: '事业财富', entries: cEntries },
    { id: 'relationship', title: '感情人际', entries: rEntries },
    { id: 'timing', title: '岁运节奏', entries: tEntries },
  ];
  const allRows = rawRows.filter((row) => row.entries.length >= 2);

  if (allRows.length === 0) return '';

  const preferredId: AxisRow['id'] =
    topic === 'shiye' || topic === 'caifu'
      ? 'career'
      : topic === 'ganqing'
        ? 'relationship'
        : 'personality';
  const orderedRows = [
    ...allRows.filter((r) => r.id === preferredId),
    ...allRows.filter((r) => r.id !== preferredId),
  ];

  return `【跨体系主题矩阵】\n${orderedRows.map((r) => `- ${r.title}：${r.entries.join(' ｜ ')}`).join('\n')}`;
}

export const SYSTEM_TERM_MAP: Record<HecanSystemId, string> = {
  bazi: '八字（干支十神喜忌与岁运）',
  ziwei: '紫微（宫位星曜四化与运限）',
  'qimen-lifetime': '奇门终身局（九宫门星神与阶段）',
  astrolabe: '西洋星盘（回归星座宫位相位与行运）',
  qizheng: '七政四余（星宿恩难与行限）',
  vedic: '印度占星（恒星黄道 D1/D9/D10 与 Vimshottari 大运）',
  suyao: '宿曜占星（二十七宿农历查表、恒星真宿与七曜）',
  'human-design': '人类图（类型策略、内在权威、中心通道与变量）',
};

export function buildMultiHecanTopicFocus(
  topic: QuestionTopic,
  computedSystems: readonly HecanSystemId[],
  hasAnyCorroboration: boolean,
  hasUnpairedSystems: boolean,
): string {
  if (topic === 'general') return '';
  const has = (id: HecanSystemId) => computedSystems.includes(id);
  const hints: string[] = [];
  const evidenceGate = hasAnyCorroboration
    ? `须先按已选体系分别列出本体系盘面事实、规则命中、适用阶段与缺失输入；禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数，仅可复述上方已真实提供的结构化同源互证条目及其边界${hasUnpairedSystems ? '；未配对体系或未提供结构化证据项一律明确“无法比较/依据不足”并分别陈述' : ''}。`
    : '须先按已选体系分别列出本体系盘面事实、规则命中、适用阶段与缺失输入；禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数；本次未随提示词提供结构化跨体系互证对象，跨体系维度一律明确“无法比较/依据不足”并分别陈述，不得以同对象、同时间或同口径为由自创映射或硬凑共识。';

  switch (topic) {
    case 'shiye':
      if (has('bazi')) hints.push('八字月令格局与官印食伤');
      if (has('ziwei')) hints.push('紫微官禄/命宫三方四正');
      if (has('astrolabe')) hints.push('星盘天顶与10宫星象');
      if (has('qizheng')) hints.push('七政官禄宫与恩用星');
      if (has('vedic')) hints.push('印占D10与10宫主状态');
      if (has('human-design')) hints.push('人类图内在权威与通道能量方向');
      if (has('qimen-lifetime')) hints.push('奇门开门与事业候选宫');
      return `事业焦点：围绕${hints.join('、') || '各已选体系事业主轴'}分别说明各自提示的适配方向、发力窗口与阻力；${evidenceGate}`;
    case 'caifu':
      if (has('bazi')) hints.push('八字财星食伤与用忌');
      if (has('ziwei')) hints.push('紫微财帛/田宅与禄忌');
      if (has('astrolabe')) hints.push('星盘2宫/8宫与木土金相位');
      if (has('qizheng')) hints.push('七政财帛宫与恩难制衡');
      if (has('vedic')) hints.push('印占D1第2/11宫与财帛Yoga');
      if (has('human-design')) hints.push('人类图策略决策与意志/荐骨边界');
      if (has('qimen-lifetime')) hints.push('奇门生门与资产候选宫');
      return `财运焦点：围绕${hints.join('、') || '各已选体系资源主轴'}分别说明各自提示的生财通道、守财短板与风控边界；${evidenceGate}`;
    case 'ganqing':
      if (has('bazi')) hints.push('八字日支夫妻宫与配偶星');
      if (has('ziwei')) hints.push('紫微夫妻/福德宫星曜四化');
      if (has('astrolabe')) hints.push('星盘下降点/金火月与7宫');
      if (has('qizheng')) hints.push('七政妻妾宫与恩难交会');
      if (has('vedic')) hints.push('印占D9与7宫主落宫');
      if (has('suyao')) hints.push('宿曜本命宿性情与七类属性');
      if (has('human-design')) hints.push('人类图情绪与开放中心互动边界');
      if (has('qimen-lifetime')) hints.push('奇门婚恋候选宫');
      return `感情焦点：围绕${hints.join('、') || '各已选体系关系主轴'}分别说明各自提示的关系底色、磨合卡点与改善关键；${evidenceGate}`;
    case 'guaishen':
      return `身心焦点：按已选体系分别说明体质偏枯、压力源与作息情绪调养节点（仅作生活参考，不替代就医）；${evidenceGate}`;
    case 'house':
      return `居所置业焦点：按已选体系分别说明安居稳定度、搬迁时机与空间方位取舍；${evidenceGate}`;
    case 'academic':
      return `学业考运焦点：按已选体系分别说明思维表达、专注力与阶段考运发力点；${evidenceGate}`;
    default:
      return '';
  }
}
