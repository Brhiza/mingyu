import { formatCappedList } from '../shared/list-format';
import { siderealDisplayLongitude } from '../vedic/nakshatra';
import { asArr, asNum, asRec, asStr, field, labelAt, records } from './read-chart';
import copy from './data/evidence-copy.json';
import { indexBy } from '../shared/declarative';
import { ASTRO_HOUSE_SYSTEM_LABELS } from '../prompt-format';
import { formatZodiacDegree } from '../astronomy/circle-math';
import { MAJOR_ASPECT_TYPES } from '../astrology/natal-aspects';
import { formatDispositorChain } from '../astrology/dignities';
import { CENTERS_META, type CenterId, type CircuitGroupId } from '../human-design/constants';
import { CIRCUIT_GROUP_LABELS, SUBCIRCUIT_LABELS } from '../human-design/circuitry';
import type { HecanComputedEntry } from './meta';
import {
  VEDIC_KEY_YOGAS,
  extractHumanDesignDepth,
  extractQizhengDepth,
  extractSuyaoDepth,
  extractVedicDepth,
} from './depth-extractors';

const MAIN_ASTRO_POINT_IDS = new Set(copy.astrolabePointIds);
const validAspectIds = new Set([...MAIN_ASTRO_POINT_IDS, 'asc', 'mc']);

function stripAsciiParens(text: string): string {
  return text.replace(/\s*[（(][A-Za-z][^）)]*[）)]/g, '').trim();
}

function hdCenterLabel(id: string): string {
  const name = CENTERS_META[id as CenterId]?.nameZh;
  return name ? name.replace(/（.*）/, '') : id;
}

function hdCircuitLabel(group: string): string {
  if (group === 'integration') return SUBCIRCUIT_LABELS.integration;
  return CIRCUIT_GROUP_LABELS[group as Exclude<CircuitGroupId, 'integration'>] ?? group;
}

export function buildAstrolabeEvidenceCard(
  entry: HecanComputedEntry,
  prompt: (key: string) => string,
): string {
  const data = asRec(entry.result.data);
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
    .map((a) => `${asStr(a?.name)}${asStr(a?.sign)}${formatZodiacDegree(Number(a?.degreeInSign ?? 0), 0)}°`)
    .join('、');

  const pointText = points
    .filter((p) => MAIN_ASTRO_POINT_IDS.has(asStr(p?.id)))
    .map((p) => {
      const deg = formatZodiacDegree(Number(p?.degreeInSign ?? 0), 0);
      const retro = p?.retrograde ? '逆' : '';
      const dig = asArr(p?.dignities).filter((x): x is string => typeof x === 'string').join('');
      const suffix = [retro, dig].filter(Boolean).join('·');
      return `${asStr(p?.name)}:${asStr(p?.sign)}${deg}°(${String(p?.house ?? '?')}宫${suffix ? `·${suffix}` : ''})`;
    })
    .join('；');

  const aspectsAll = records(data.aspects)
    .filter((a) => MAJOR_ASPECT_TYPES.has(asStr(a?.type)) && validAspectIds.has(asStr(a?.first)) && validAspectIds.has(asStr(a?.second)))
    .sort((a, b) => Number(a?.deviation ?? 99) - Number(b?.deviation ?? 99));
  const aspectsText = formatCappedList(aspectsAll, 12, {
    sep: '；',
    unit: '条',
    render: (aspect) => `${pointName(aspect?.first)}${asStr(aspect?.name)}${pointName(aspect?.second)}(${Number(aspect?.deviation ?? 0).toFixed(1)}°)`,
  });

  const dispositorPoints = points
    .filter((p) => p && typeof p.id === 'string' && typeof p.signIndex === 'number')
    .map((p) => ({ id: String(p!.id), signIndex: Number(p!.signIndex) }));
  const dispositorLine = formatDispositorChain(
    dispositorPoints,
    Object.fromEntries(namedPoints.map((pt) => [asStr(pt?.id), asStr(pt?.name)])),
  );
  return [
    `宫位制：${hsLabel || '普拉西度'}｜四轴：${angleText}`,
    `星体落宫：${pointText}`,
    dispositorLine,
    aspectsText ? `▸ 紧密主相位：${aspectsText}` : '',
    prompt('pattern'),
    prompt('timing'),
    asStr(asRec(asRec(data.flow)?.firdaria)?.summaryText),
    prompt('transits'),
  ].filter(Boolean).join('\n');
}

export function buildQizhengEvidenceCard(
  entry: HecanComputedEntry,
  prompt: (key: string) => string,
): string {
  const data = asRec(entry.result.data);
  if (!data) return '';

  const twelve = records(data.twelvePalaces);
  const mingBranch = asStr(twelve.find((p) => p?.palace === '命宫')?.signBranch);
  const shenGong = asNum(data.shenGong);
  const shenBranch = asStr(
    (shenGong !== undefined ? twelve.find((p) => p?.signIndex === shenGong) : undefined)?.signBranch
    ?? twelve.find((p) => p?.palace === '身宫')?.signBranch,
  );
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

  const aspectsAll = records(data.aspects)
    .sort((a, b) => Number(a?.orb ?? 99) - Number(b?.orb ?? 99));
  const aspectsText = formatCappedList(aspectsAll, 8, {
    sep: '；',
    unit: '条',
    render: (a) => `${asStr(a?.star1)}与${asStr(a?.star2)}${asStr(a?.type)}(${Number(a?.orb ?? 0).toFixed(1)}°)`,
  });

  const enNanLine = enNan
    ? `${asStr(enNan.sect)}（${asStr(enNan.sectSummary)}）｜恩:${asArr(enNan.enStars).join('、')}｜用:${asArr(enNan.yongStars).join('、')}｜仇:${asArr(enNan.chouStars).join('、')}｜难:${asArr(enNan.nanStars).join('、')}`
    : '';

  const { limit, patterns } = extractQizhengDepth(data);
  const timingExcerpt = prompt('timing');

  return [
    `命度：命宫${mingBranch}、身宫${shenBranch}、命主${asStr(data.mingZhu)}、度主${asStr(mingDu?.duZhu)}${asStr(mingDu?.xiu) ? `（${asStr(mingDu?.xiu)}宿）` : ''}`,
    enNanLine ? `恩难仇用：${enNanLine}` : '',
    `十一星落宫：${stars}`,
    aspectsText ? `▸ 紧密吊照：${aspectsText}` : '',
    prompt('pattern'),
    patterns,
    timingExcerpt || limit,
  ].filter(Boolean).join('\n');
}

export function buildVedicEvidenceCard(entry: HecanComputedEntry): string {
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
  const panchanga = asRec(data.panchanga);
  const verifiedYogasAll = records(field(data.yogas, 'verifiedList'))
    .filter((y) => y?.present === true && y.cancelled !== true && !VEDIC_KEY_YOGAS.has(asStr(y.category)))
    .filter((y) => y?.id !== 'kemadruma' || (
      !asStr(y.zhName).includes('已破格') &&
      !asArr(y.counterevidence).some((note) => asRec(note)?.code === 'kemadruma_cancellation')
    ));
  const verifiedYogasText = formatCappedList(verifiedYogasAll, 6, {
    sep: '；',
    unit: '条',
    render: (y) => `${asStr(y?.zhName)}（${asStr(y?.evidence)}）`,
  });

  const grahaLine = grahas
    .map((g) => {
      const tags = [g?.retrograde ? '逆' : '', g?.isCombust ? '灼' : '', g?.isVargottama ? '同九分' : '']
        .filter(Boolean)
        .join('·');
      return `${asStr(g?.zhName)}:D1第${String(g?.houseD1 ?? '?')}宫${asStr(g?.signZh)}${asNum(g?.signDeg)?.toFixed(0) ?? ''}°(${asStr(g?.dignityZh)}${tags ? `·${tags}` : ''})｜D9 ${asStr(g?.d9SignZh)}`;
    })
    .join('；');
  const { sav, dosha, transit, shadbala, yogas, vargottama } = extractVedicDepth(data);

  const rawAyanamsa = asStr(basis?.ayanamsaLabel).replace(/^Lahiri\s*/i, '拉希里');
  const vimLevels = [activeVim?.maha, activeVim?.antar, activeVim?.pratyantar, activeVim?.sookshma].map(asStr).filter(Boolean);
  const panchangaLine = panchanga
    ? [
        asStr(field(panchanga, 'vara', 'zh') ?? field(panchanga, 'vara', 'zhName')),
        (() => {
          const pk = asStr(field(panchanga, 'tithi', 'pakshaZh'));
          const pd = field(panchanga, 'tithi', 'pakshaDay');
          const tSans = asStr(field(panchanga, 'tithi', 'sanskrit') ?? field(panchanga, 'tithi', 'name'));
          if (pk && pd !== undefined) return `${pk}第${String(pd)}日${tSans ? `(${tSans})` : ''}`;
          return asStr(field(panchanga, 'tithi', 'zh') ?? tSans);
        })(),
        asStr(field(panchanga, 'nityaYoga', 'zh') ?? field(panchanga, 'nityaYoga', 'sanskrit') ?? field(panchanga, 'yoga', 'zhName')),
        asStr(field(panchanga, 'karana', 'zh') ?? field(panchanga, 'karana', 'sanskrit') ?? field(panchanga, 'karana', 'name')),
      ].filter(Boolean).join(' · ')
    : '';
  return [
    `岁差与宫位制：${rawAyanamsa || '拉希里恒星黄道'} · 整宫制（与回归黄道差约 24°）`,
    lagna
      ? `上升：${asStr(lagna.signZh)} ${asNum(lagna.signDeg)?.toFixed(2) ?? ''}°（${labelAt(lagna.nakshatra, 'suyaoZh')} 第${String(asRec(lagna.nakshatra)?.pada ?? '?')}足）｜D9 ${asStr(lagna.d9SignZh)}｜D10 ${asStr(lagna.d10SignZh)}${lagna.isVargottama ? '【同九分】' : ''}`
      : '',
    panchangaLine ? `五要素（Panchanga）：${panchangaLine}` : '',
    grahaLine ? `九曜落宫（D1/D9）：${grahaLine}` : '',
    atma ? `灵魂星：${asStr(atma.zhName)}（${asStr(atma.signZh)}·D1第${String(atma.houseD1 ?? '?')}宫·D9 ${asStr(atma.d9SignZh)}）${asStr(yogaKaraka?.explanation) ? `｜${asStr(yogaKaraka?.explanation)}` : ''}` : '',
    shadbala,
    vargottama,
    yogas ? `▸ 关键古典格局：${yogas}` : '',
    verifiedYogasText ? `▸ 其他古典格局：${verifiedYogasText}` : '',
    birthMoon || activeVim
      ? `▸ 大运与月宿：出生月宿${asStr(birthMoon?.suyaoZh)} 第${String(birthMoon?.pada ?? '?')}足${vimLevels.length ? `｜当前大运：${vimLevels.join(' / ')}` : ''}${activeYog?.maha ? `（辅运：${asStr(activeYog.maha)}/${asStr(activeYog.antar)}）` : ''}`
      : '',
    sav,
    dosha,
    transit,
  ].filter(Boolean).join('\n');
}

export function buildSuyaoEvidenceCard(entry: HecanComputedEntry): string {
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

  const clockProvided = p1.clockProvided === true;
  return [
    `历法基准：公历 ${asStr(p1.solarDate)}｜农历${lunarDate?.isLeapMonth ? '闰' : ''}${String(lunarDate?.effectiveMonth ?? '?')}月${String(lunarDate?.day ?? '?')}日`,
    `农历查表宿（《宿曜经》卷下主流）：${asStr(lunarMan?.fullName)}（${asStr(lunarMan?.quadrant)} · ${asStr(lunarMan?.category7)} · 象「${asStr(lunarMan?.imageMetaphor)}」）`,
    clockProvided
      ? `天文恒星月亮真宿：${asStr(siderealMan?.fullName)}（${asStr(siderealMan?.nakshatraSanskrit)} 第${String(siderealMan?.pada ?? '?')}足，黄经 ${siderealDisplayLongitude(asNum(siderealMan?.moonSiderealLon), 2)}°）`
      : '天文恒星月亮真宿：未提供准确出生时间，恒星真宿需精确出生时刻定位月亮黄经。',
    `七曜与值日宿：${asStr(weekday?.yaoName)}（${asStr(weekday?.planetZh)}）｜二十八宿值日「${asStr(dutyMan?.name28)}」（归并 ${asStr(dutyMan?.mergedName27)}）${specialTags.length ? `｜${specialTags.join('、')}` : ''}`,
    clockProvided
      ? `▸ 双口径校验：${asStr(p1.mismatchReason) || '农历查表宿与天文恒星月亮真宿完全重合。'}`
      : '▸ 双口径校验：未提供准确出生时间，仅按农历查表宿定宿，暂不与恒星真宿比对。',
    natal,
    timing,
  ].filter(Boolean).join('\n');
}

export function buildHumanDesignEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  if (!data) return '';
  const type = asRec(data.type);
  const auth = asRec(data.authority);
  const def = asRec(data.definition);
  const prof = asRec(data.profile);
  const cross = asRec(data.incarnationCross);
  const vars = asRec(data.variables);
  const defCenters = asArr(data.definedCenters).filter((x): x is string => typeof x === 'string').map(hdCenterLabel);
  const undefCenters = asArr(data.undefinedCenters).filter((x): x is string => typeof x === 'string').map(hdCenterLabel);
  const channels = records(data.definedChannels)
    .map((c) => `${asStr(c?.id)} ${asStr(c?.nameZh)}（${hdCircuitLabel(asStr(c?.circuitGroup))}）`);
  const pers = records(data.personality);
  const design = records(data.design);
  const pSun = pers.find((p) => asStr(p?.body) === 'sun');
  const dSun = design.find((p) => asStr(p?.body) === 'sun');
  const pEarth = pers.find((p) => asStr(p?.body) === 'earth');
  const dEarth = design.find((p) => asStr(p?.body) === 'earth');
  const { returns, transit } = extractHumanDesignDepth(data);

  return [
    `机械架构：${asStr(type?.nameZh)}（策略：${stripAsciiParens(asStr(type?.strategyZh))}｜正念${stripAsciiParens(asStr(type?.signatureZh))} / 非我${stripAsciiParens(asStr(type?.notSelfZh))}）`,
    `权威与角色：${asStr(auth?.nameZh)}（${stripAsciiParens(asStr(auth?.guidanceZh))}）｜人生角色 ${asStr(prof?.code)} ${asStr(prof?.nameZh)}｜${asStr(def?.nameZh)}（连通区 ${String(def?.componentCount ?? '?')} 块）`,
    `轮回交叉与四箭头：${asStr(cross?.summary)} · ${asStr(cross?.quarterZh)}｜变量 ${asStr(vars?.code)}`,
    `太阳/地球四支柱：黑太阳 ${asStr(pSun?.gateLine)} / 黑地球 ${asStr(pEarth?.gateLine)} ｜ 红太阳 ${asStr(dSun?.gateLine)} / 红地球 ${asStr(dEarth?.gateLine)}`,
    `中心分布：已定义 ${defCenters.length}/9（${defCenters.join('、') || '无'}）｜开放 ${undefCenters.length}/9（${undefCenters.join('、') || '无'}）`,
    channels.length
      ? `▸ 已定义通道（${channels.length}条）：${channels.join('；')}`
      : '▸ 已定义通道：无（全开放反映者结构）',
    returns,
    transit,
  ].filter(Boolean).join('\n');
}
