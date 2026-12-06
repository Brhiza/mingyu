import { pillarPositions, shortPillarLabels as pillarLabels } from '../bazi/pillar-labels';
import { asArr, asNum, asRec, asStr, field, labelAt, names, records } from './read-chart';
import tables from './data/evidence-tables.json';
import copy from './data/evidence-copy.json';
import { indexBy } from '../shared/declarative';
import { ASTRO_HOUSE_SYSTEM_LABELS } from '../prompt-format';
import type { HecanComputedEntry, HecanSystemId } from './meta';
import {
  VEDIC_KEY_YOGAS,
  compactMajorStars,
  extractHumanDesignDepth,
  extractQizhengDepth,
  extractSuyaoDepth,
  extractVedicDepth,
  formatZiweiStarCompact,
  namedBlock,
  oppositePalace,
  qimenPalaceNames,
  splitTopHeadingBlocks,
} from './depth-extractors';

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

const KEY_SHENSHA_RE = new RegExp(tables.KEY_SHENSHA_RE);
const CORE_ZIWEI_MINOR_SET = new Set(copy.coreZiweiMinorStars);
const MAIN_ASTRO_POINT_IDS = new Set(copy.astrolabePointIds);
const validAspectIds = new Set([...MAIN_ASTRO_POINT_IDS, 'asc', 'mc']);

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

  const clockProvided = p1.clockProvided === true;
  const lines = [
    `历法基准：公历 ${asStr(p1.solarDate)}｜农历${lunarDate?.isLeapMonth ? '闰' : ''}${String(lunarDate?.effectiveMonth ?? '?')}月${String(lunarDate?.day ?? '?')}日`,
    `农历查表宿（《宿曜经》卷下主流）：${asStr(lunarMan?.fullName)}（${asStr(lunarMan?.quadrant)} · ${asStr(lunarMan?.category7)} · 象「${asStr(lunarMan?.imageMetaphor)}」）`,
    clockProvided
      ? `天文恒星月亮真宿（Lahiri）：${asStr(siderealMan?.fullName)}（${asStr(siderealMan?.nakshatraSanskrit)} Pada ${String(siderealMan?.pada ?? '?')}，黄经 ${asNum(siderealMan?.moonSiderealLon)?.toFixed(2) ?? '?'}°）`
      : '天文恒星月亮真宿（Lahiri）：未提供准确出生时间，恒星真宿需精确出生时刻定位月亮黄经。',
    `七曜与值日宿：${asStr(weekday?.yaoName)}（${asStr(weekday?.planetZh)}）｜二十八宿值日「${asStr(dutyMan?.name28)}」（归并 ${asStr(dutyMan?.mergedName27)}）${specialTags.length ? `｜${specialTags.join('、')}` : ''}`,
    clockProvided
      ? `▸ 双口径校验：${asStr(p1.mismatchReason) || '农历查表宿与天文恒星月亮真宿完全重合。'}`
      : '▸ 双口径校验：未提供准确出生时间，仅按农历查表宿定宿，暂不与恒星真宿比对。',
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

function buildQimenEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const prompt = promptEvidence('qimen', entry.result.prompt?.text ?? '');
  if (!data) return '';

  const base = asRec(data.baseChart);
  if (!base) return '';
  const dun = `${base.isYangDun ? '阳遁' : '阴遁'}${String(base.juShu ?? '')}局`;
  const zhiFu = asStr(base.zhiFu);
  const zhiShi = asStr(base.zhiShi);
  const horseRec = asRec(base.horseStar);
  const horse = horseRec
    ? asStr(horseRec.name) || asStr(horseRec.palaceName) || (horseRec.palace !== undefined ? `${String(horseRec.palace)}宫` : '')
    : asStr(base.horseStar);
  const voidPalaces = asArr(base.voidPalaces)
    .map((v) => {
      const rec = asRec(v);
      return rec ? asStr(rec.name) || asStr(rec.palaceName) || `${String(rec.palace)}宫` : String(v);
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
