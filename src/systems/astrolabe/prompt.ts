import copy from './astrolabe-interpretation.json';
import astrolabeDataTables from './astrolabe-tables.json';
import astrolabeData from '../classics/data/astrolabe.json';
import { ASTROLOGY_TOPIC_LABELS } from '../situation-digest/astrology-topic-labels';
import { formatPromptInstant } from '../shared/fixed-offset-time';
import { formatSections, indexBy, kvLines, fillTemplate } from '../shared/declarative';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { WESTERN_PLANETS, astroDignityLabels as dignityLabels } from '../astrology/constants';
import { astroEventLabels, astroEventDirections, astroEclipseLabels } from '../astrology/event-labels';
import { natalAspectRules } from '../astrology/natal-aspects';
import { CLASSICAL_DIGNITY_SCORING, CLASSICAL_PLANETS, calculateClassicalReceptions } from '../astrology/dignities';
import { buildMethodSituationDigest } from '../situation-digest';
import { formatClassicExcerpts, type ClassicExcerpt } from '../classics/index';
import { evaluateAstrolabeSchoolAlgorithms, formatSchoolAlgorithmSection } from '../school-algorithms';
import {
  formatAstroChartWarnings,
  formatAstroHouseSystem,
  formatAstroReferenceKind,
} from '../prompt-format';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../../schemas/index';
import type { AstrolabeIndependentData, AstrolabeClassicalDignities } from '../astrolabe';
import { buildAstrolabeCompactProfection, classicalRulers, formatPointDignityAndSolar, houseDomains } from './compact-fortune';

type Input = z.infer<typeof astrolabeIndependentInput>;
type Data = AstrolabeIndependentData;
type ClassicalDignities = AstrolabeClassicalDignities;

const WESTERN_ASTROLOGY_CLASSICS: readonly ClassicExcerpt[] = astrolabeData as readonly ClassicExcerpt[];

export function formatAstrolabeClassics(
  include?: boolean,
  data?: Pick<Data, 'basis' | 'aspects' | 'flow' | 'distributions'> & { classicalDignities?: ClassicalDignities },
  schools?: readonly string[],
): string {
  if (!include) return '';
  if (!data) {
    return formatClassicExcerpts(WESTERN_ASTROLOGY_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
  }
  const hasReceptions = Boolean(data.classicalDignities?.receptions.length);
  const hasMaleficRetro = data.distributions.retrograde.some((p) => p.id === 'mars' || p.id === 'saturn');
  const hasFlow = Boolean(data.flow);
  const wantHellenistic = schools?.includes('hellenistic');
  const wantTraditional = schools?.includes('traditional');
  const picked = WESTERN_ASTROLOGY_CLASSICS.filter((entry) => {
    const title = entry.title ?? '';
    if (title.includes('昼夜盘')) return true;
    if (title.includes('守护接纳')) return hasReceptions || data.aspects.length > 0;
    if (title.includes('埃及界与托勒密界')) return Boolean(wantHellenistic || wantTraditional);
    if (title.includes('福点昼夜翻转')) return !data.basis.dayChart || Boolean(wantHellenistic);
    if (title.includes('时期主星')) return hasFlow || Boolean(schools?.includes('timing') || wantHellenistic);
    if (title.includes('三分主星')) return Boolean(wantHellenistic || wantTraditional);
    if (title.includes('无接纳吉相位')) return hasMaleficRetro || Boolean(wantTraditional);
    if (title.includes('Lilly 尊贵总分')) return Boolean(wantTraditional || data.classicalDignities);
    return false;
  }).slice(0, 5);
  return formatClassicExcerpts(picked.length ? picked : WESTERN_ASTROLOGY_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
}

function classicalPlacements(data: Data) {
  const points = new Map<string, Data['points'][number]>();
  for (const point of data.points) {
    if (!points.has(point.id)) points.set(point.id, point);
  }
  return CLASSICAL_PLANETS.map((id) => ({ id, longitude: points.get(id)!.longitude }));
}

const elementHouses: Record<string, readonly number[]> = astrolabeDataTables.elementHouses;
const aspectNames = new Map<string, string>(natalAspectRules.map(([type, label]) => [type, label]));
const mainSet = new Set<string>(WESTERN_PLANETS);
const softTypes = new Set(['trine', 'sextile']);
const hardTypes = new Set(['square', 'opposition']);
const personalIds = new Set(copy.personalPlanets);
const pairKey = (first: string, second: string) => first < second ? `${first}:${second}` : `${second}:${first}`;

function buildHouseRulerLines(houses: Data['houses'], byId: ReadonlyMap<string, Data['points'][number]>): string {
  const items = houses.map((h) => {
    const rule = classicalRulers[h.signIndex];
    const rulerPt = byId.get(rule.id);
    const classicalPlacement = rulerPt ? `${rule.name}飞第${rulerPt.house}宫（${rulerPt.sign}）` : rule.name;
    const modernPt = rule.modernId ? byId.get(rule.modernId) : undefined;
    const modernPlacement = modernPt ? `，现代共管${rule.modernName}飞第${modernPt.house}宫（${modernPt.sign}）` : '';
    return `第${h.house}宫（${houseDomains[h.house - 1].split('/')[0]}·${h.sign}）：${classicalPlacement}${modernPlacement}`;
  });
  return [items.slice(0, 6).join('；'), items.slice(6, 12).join('；')].filter(Boolean).join('\n');
}

function formatClassicalDignities(
  names: Record<string, string>,
  dignities: ClassicalDignities,
  detailed: boolean,
  birthBasis?: { timezone?: number; timeZoneId?: string },
) {
  const { planets, receptions, syzygy, almutenFiguris } = dignities;
  const planetsText = planets.map(({ planet, score, details }) => {
    const breakdown = detailed ? `（${details.map(({ kind, points }) => `${dignityLabels[kind]}${points > 0 ? '+' : ''}${points}`).join('、')}）` : '';
    return `${names[planet]}${score}分${breakdown}`;
  }).join('；');
  const almuten = `命盘总主星（Almuten Figuris）：${almutenFiguris.winners.map((planet) => names[planet]).join('、')}（${almutenFiguris.score}分${almutenFiguris.winners.length > 1 ? '，并列' : ''}）。`;
  const lines = ['【古典先天尊贵】', planetsText, almuten];
  if (detailed) {
    const { weights, almutenDayWeight, almutenHourWeight } = CLASSICAL_DIGNITY_SCORING;
    lines.push(`采用多罗修昼夜三分主、埃及界与迦勒底十度面。Lilly 式分值为入庙 +${weights.domicile}、曜升 +${weights.exaltation}、三分 +${weights.triplicity}、界 +${weights.term}、面 +${weights.face}、失势 ${weights.detriment}、落陷 ${weights.fall}、游离 ${weights.peregrine}，分值可叠加。Ibn Ezra 式总主星五点只计正向尊贵。`);
    lines.push('昼夜盘以太阳中心几何高度划分，行星日时以上缘地平线（含标准折射与太阳半径）划分。');
    const rulers = almutenFiguris.planetaryRulers;
    lines.push(`五点投票含出生前最近${syzygy.kind === 'new' ? '新月' : '满月'}（${formatPromptInstant(syzygy.utcDateTime, birthBasis)}，月亮黄经 ${syzygy.longitude.toFixed(2)}°）。${rulers ? `行星日主 ${names[rulers.dayRuler]} +${almutenDayWeight}，行星时主 ${names[rulers.ruler]} +${almutenHourWeight}。` : '当地日出日落不足以确定行星日时权重。'}`);
  }
  for (const reception of receptions) {
    if (!detailed && !reception.mutual) continue;
    const pair = reception.mutual
      ? `${names[reception.first]}与${names[reception.second]}${reception.mutualTypes.map((type) => dignityLabels[type]).join('／')}互容`
      : reception.directions.map(({ host, guest, by }) => `${names[host]}以${by.map((type) => dignityLabels[type]).join('／')}接纳${names[guest]}`).join('；');
    const aspect = reception.aspect && aspectNames.get(reception.aspect);
    lines.push(`${pair}（${aspect || '无主要相位'}）`);
  }
  return lines.join('\n');
}

function buildAstrolabePatternRelations(
  data: Data, receptions: ClassicalDignities['receptions'],
  names: Record<string, string>, byId: ReadonlyMap<string, Data['points'][number]>,
): string {
  const softPairs = new Set<string>();
  const hardAspects: Data['aspects'] = [];
  type Contact = { other: string; aspect: Data['aspects'][number] };
  const softByBody = new Map<string, Contact[]>();
  const hardByBody = new Map<string, Contact[]>();
  for (const aspect of data.aspects) {
    const { first, second, type } = aspect;
    if (!mainSet.has(first) || !mainSet.has(second)) continue;
    const soft = softTypes.has(type);
    if (!soft && !hardTypes.has(type)) continue;
    if (soft) softPairs.add(pairKey(first, second));
    else hardAspects.push(aspect);
    const index = soft ? softByBody : hardByBody;
    for (const [body, other] of first === second ? [[first, second]] : [[first, second], [second, first]]) {
      const contacts = index.get(body) ?? [];
      contacts.push({ other, aspect });
      index.set(body, contacts);
    }
  }

  const outlets = (body: string, exclude: ReadonlySet<string>, soft = true) =>
    ((soft ? softByBody : hardByBody).get(body) ?? []).flatMap(({ other, aspect }) =>
      exclude.has(other) ? [] : [`${names[other]}（${aspect.name}${soft ? `，偏差${aspect.deviation.toFixed(2)}°` : ''}）`]);
  const receptionsByPair = indexBy(receptions, ({ first, second }) => pairKey(first, second));
  const hasReceptionBetween = (first: string, second: string) => {
    const reception = receptionsByPair.get(pairKey(first, second));
    if (!reception) return null;
    if (reception.mutual) return '双方互溶缓冲';
    const [{ host, guest }] = reception.directions;
    return `${names[host]}接纳${names[guest]}`;
  };

  // 1. 相位格局的张力与出口
  const geometricPatterns = data.patterns.filter((p) => !['stellium_sign', 'stellium_house'].includes(p.type));
  const patNotes = geometricPatterns.map((pattern) => {
    const memberIds = new Set(pattern.members.map((m) => m.id));
    const { type, apex, label } = pattern;
    const members = pattern.members.map((m) => m.name).join('、');
    const templates = copy.patterns;
    if ((type === 't_square' || type === 'yod') && apex) {
      const { template, fallback } = templates[type];
      return fillTemplate(template, {
        members, apex: apex.name, house: byId.get(apex.id)?.house ?? '?',
        outlets: outlets(apex.id, memberIds).join('、') || fallback,
      });
    }
    if (type === 'grand_cross' || type === 'grand_trine') {
      const { template, fallback } = templates[type];
      const outside = pattern.members.flatMap(({ id, name }) => outlets(id, memberIds, type === 'grand_cross').map((item) => `${name}→${item}`));
      return fillTemplate(template, { members, outlets: outside.slice(0, 6).join('、') || fallback });
    }
    if (type === 'kite') {
      const opp = pattern.aspects.find((a) => a.type === 'opposition');
      const axis = opp ? `对冲中轴${names[opp.first]}–${names[opp.second]}` : '对冲中轴';
      return fillTemplate(templates.kite, { members, axis });
    }
    return type === 'mystic_rectangle' ? fillTemplate(templates.mystic_rectangle, { members }) : `${label}（${members}）`;
  });
  const personalCount = ({ first, second }: Data['aspects'][number]) => Number(personalIds.has(first)) + Number(personalIds.has(second));
  const strongestHardAspects = hardAspects.sort((a, b) => personalCount(b) - personalCount(a) || a.deviation - b.deviation).slice(0, 6);

  const hardNotes = strongestHardAspects.map((ha) => {
    const mediators = WESTERN_PLANETS.filter((cid) => {
      if (cid === ha.first || cid === ha.second) return false;
      return softPairs.has(pairKey(cid, ha.first)) && softPairs.has(pairKey(cid, ha.second));
    });
    const rec = hasReceptionBetween(ha.first, ha.second);
    const excludePair = new Set([ha.first, ha.second]);
    const singleOutlets = mediators.length
      ? []
      : [...outlets(ha.first, excludePair).slice(0, 1).map((o) => `${names[ha.first]}→${o}`), ...outlets(ha.second, excludePair).slice(0, 1).map((o) => `${names[ha.second]}→${o}`)];
    const bufferText = [
      mediators.length ? `第三方调解星（拱/六合双联）：${mediators.map((id) => names[id]).join('、')}` : '',
      rec ?? '',
      !mediators.length && singleOutlets.length ? `单边和谐出口：${singleOutlets.join('、')}` : '',
    ].filter(Boolean).join('；') || '无直接和谐出口或接纳缓冲';
    return `${names[ha.first]}${ha.name}${names[ha.second]}（偏差${ha.deviation.toFixed(2)}°）→${bufferText}`;
  });
  const elemParts = kvLines([
    ['主导元素', data.distributions.elements.filter(({ members }) => members.length >= 4)
      .map(({ label, members }) => `${label}（${members.length}星：${members.map(({ name }) => name).join('、')}）`).join('；')],
    ['缺失/薄弱元素', data.distributions.elements.filter(({ members }) => members.length <= 1).map(({ label, members }) => {
      const houses = elementHouses[label];
      const stars = data.points.filter((p) => mainSet.has(p.id) && houses.includes(p.house))
        .map(({ name, house }) => `${name}（第${house}宫）`);
      return `${label}（${members.length}星${members.length ? `：${members[0].name}` : ''}；同元素对应${houses.join('/')}宫落星补位：${stars.join('、') || '无'}）`;
    }).join('；')],
    ['主导模式', data.distributions.modalities.filter(({ members }) => members.length >= 5)
      .map(({ label, members }) => `${label}（${members.length}星）`).join('、')],
    ['缺失模式', data.distributions.modalities.filter(({ members }) => members.length === 0)
      .map(({ label }) => `${label}（0星）`).join('、')],
  ]);
  return [
    patNotes.length ? `相位格局制衡：${patNotes.join('；')}。` : astrolabeDataTables.noGeometricPatterns,
    hardNotes.length ? `核心困难相位与出口：${hardNotes.join('；')}。` : astrolabeDataTables.noHardAspects,
    `元素与模式制衡：${elemParts.join('；') || '四元素与三模式分布相对均衡，无极端缺失或过载'}。`,
  ].join('\n');
}

export function renderAstrolabeIndependentData(
  data: Data & { classicalDignities?: ClassicalDignities },
  question: string,
  options?: Input['prompt'],
  renderOptions?: { includePeriod?: boolean; includeQuestion?: boolean; timingMode?: FortuneTimingMode; referenceTime?: string },
) {
  const sunLon = data.points.find((p) => p.id === 'sun')?.longitude ?? 0;
  const location = (item: { name: string; sign: string; degreeInSign: number; house: number }) => `${item.name}${item.sign}${item.degreeInSign.toFixed(2)}°，第${item.house}宫`;
  const pointLocation = (item: Data['points'][number]) => `${location(item)}${formatPointDignityAndSolar(item, sunLon)}`;
  const names = Object.fromEntries(data.points.map((item) => [item.id, item.name]));
  const aspectText = data.aspects.map((a) => `${names[a.first]}与${names[a.second]}${a.name}（偏差${a.deviation.toFixed(2)}°${a.applying === null ? '' : a.applying ? '，入相' : '，出相'}）`).join('；');
  const distribution = (items: Array<{ label: string; members: Array<{ name: string }> }>) => items.map((item) => `${item.label}（${item.members.length}）：${item.members.map((member) => member.name).join('、') || '无'}`).join('；');
  const dignities = data.classicalDignities;
  const receptions = dignities?.receptions ?? calculateClassicalReceptions(classicalPlacements(data), data.aspects);
  const patternLines = [
    ...data.patterns.map((pattern) => `${pattern.label}：${pattern.members.map((member) => member.name).join('、')}${pattern.sign ? `，${pattern.sign}座` : ''}${pattern.house ? `，第${pattern.house}宫` : ''}${pattern.apex ? `，焦点${pattern.apex.name}` : ''}${pattern.aspects.length ? `；${pattern.aspects.map((a) => `${names[a.first]}与${names[a.second]}${a.name}（偏差${a.deviation.toFixed(2)}°）`).join('、')}` : '；同座或同宫，不要求各星体形成合相'}`),
    ...(!dignities ? receptions.filter(({ mutual }) => mutual).map(({ first, second, mutualTypes }) =>
      `互溶结构：${names[first]}与${names[second]}${mutualTypes.map((type) => dignityLabels[type]).join('／')}互溶`) : []),
  ];
  const patternText = patternLines.join('\n');
  const byId = indexBy(data.points, (point) => point.id);
  const houseRulerText = buildHouseRulerLines(data.houses, byId);
  const schools = options?.schools?.map((school) => ({ modern: '现代占星：结合星体、星座、宫位和相位讨论心理与生活议题。', traditional: '传统占星：结合昼夜盘与已列尊贵状态，不补造未计算的主星规则。', hellenistic: '希腊古典：结合昼夜星体阵营、整宫主星及福点等阿拉伯点定位论断。', timing: data.flow ? '时机：依据已列参考瞬时推运，不能将快照当作整个周期。' : '时机：本盘未计算运限，不能据此断定具体时间。' })[school]).join('\n');
  const flowText = data.flow ? (() => {
    const flow = data.flow;
    const formatAspects = (items: Array<{ movingName: string; natalName: string; label: string; deviation: number }>, target = '本命') => items.map((item) => `${item.movingName}与${target}${item.natalName}${item.label}（偏差${item.deviation.toFixed(2)}°）`).join('；') || '无符合当前容许度的相位';
    const transit = flow.transit ? `【行运快照】\n${flow.transit.points.map((p) => `${p.name}黄经${p.longitude.toFixed(2)}°，落本命第${p.natalHouse}宫${p.retrograde ? '，逆行' : ''}`).join('；')}\n${formatAspects(flow.transit.aspects)}` : '';
    const secondary = flow.secondary ? flow.secondary.status === 'calculated' ? `【次限】\n推进瞬时 ${flow.secondary.progressedUtcDateTime}；${flow.secondary.points.map((p) => `${p.name}${p.longitude.toFixed(2)}°`).join('；')}\n${formatAspects(flow.secondary.aspects)}` : `【次限】\n${flow.secondary.reason}` : '';
    const arc = flow.solarArc ? flow.solarArc.status === 'calculated' ? `【太阳弧】\n推进弧${flow.solarArc.arcDegrees.toFixed(4)}°；${flow.solarArc.points.map((p) => `${p.name}${p.longitude.toFixed(2)}°`).join('；')}\n${formatAspects(flow.solarArc.aspects)}` : `【太阳弧】\n${flow.solarArc.reason}` : '';
    const returns = flow.solarReturn ? flow.solarReturn.status === 'calculated' ? `【太阳返照】\n当前周期起点 ${flow.solarReturn.previousUtcDateTime ?? '出生时点附近未找到上一返照'}，下次 ${flow.solarReturn.nextUtcDateTime ?? '未找到'}；地点为${flow.solarReturn.location.meaning}（纬度${flow.solarReturn.location.latitude}°，经度${flow.solarReturn.location.longitude}°）。\n${flow.solarReturn.charts.map((c) => { const w = formatAstroChartWarnings(c.warnings); return `返照 ${c.utcDateTime}：${c.houseSystem ? `${formatAstroHouseSystem(c.houseSystem)}宫位${c.houseFallbackReason ? `（${c.houseFallbackReason}）` : ''}` : c.axisDegeneracyReason}；${c.points.map((p) => `${p.name}${p.longitude.toFixed(2)}°${p.house === undefined ? '' : `第${p.house}宫`}`).join('；')}\n四轴：${c.angles.map((p) => `${p.name}${p.longitude.toFixed(2)}°`).join('；')}\n盘内主要相位：${formatAspects(c.internalAspects, '')}\n返照对本命：${formatAspects(c.natalAspects)}${w.length ? `；星历提醒：${w.join('；')}` : ''}`; }).join('\n')}` : `【太阳返照】\n${flow.solarReturn.reason}` : '';
    const allPeriodEvents = flow.period?.events ?? [];
    const shownPeriodEvents = options?.eventDetail === 'summary' ? allPeriodEvents.slice(0, 20) : allPeriodEvents;
    const period = flow.period && renderOptions?.includePeriod !== false ? `【周期事件】\nUTC ${flow.period.page.start} 至 ${flow.period.page.end}（不含终点）；${flow.period.page.nextCursor ? `后续游标 ${flow.period.page.nextCursor}` : '本次范围已扫描完毕'}；共 ${allPeriodEvents.length} 项，列出 ${shownPeriodEvents.length} 项。\n${shownPeriodEvents.map((e) => `${e.localDateTime} UTC${e.timezone >= 0 ? '+' : ''}${e.timezone} ${astroEventLabels[e.kind]} ${e.movingName ?? ''}${e.targetName ? `→${e.kind === 'transit_aspect' ? '本命' : ''}${e.targetName}` : ''}${e.aspectName ?? ''}${e.sign ? `进入${e.sign}` : ''}${e.house ? `进入第${e.house}宫` : ''}${e.direction ? `（${astroEventDirections[e.direction] ?? e.direction}）` : ''}${e.phase ?? ''}${e.eclipse ? astroEclipseLabels[e.eclipse] ?? e.eclipse : ''}${e.touches?.length ? `；触及本命${e.touches.map((t) => `${t.pointName}${t.aspect}（偏差${t.deviation.toFixed(2)}°）`).join('、')}` : ''}`).join('\n') || '本页无所选事件。'}\n${flow.period.limitations.join('\n')}` : '';
    const { firdaria } = flow;
    const firdariaText = firdaria ? `【古典法达星限】\n${firdaria.summaryText}。` : '';
    const profectionText = flow.profection
      ? flow.profection.status === 'calculated'
        ? `【年月小限（Profections）】\n${flow.profection.summaryText}`
        : `【年月小限（Profections）】\n${flow.profection.reason}`
      : '';
    const zrText = flow.zodiacalReleasing
      ? flow.zodiacalReleasing.status === 'calculated'
        ? `【黄道释放（Zodiacal Releasing）】\n${flow.zodiacalReleasing.summaryText}${flow.zodiacalReleasing.spirit.peakSummary.length ? `\n精神点巅峰：${flow.zodiacalReleasing.spirit.peakSummary.join('；')}` : ''}${flow.zodiacalReleasing.fortune.peakSummary.length ? `\n福点巅峰：${flow.zodiacalReleasing.fortune.peakSummary.join('；')}` : ''}${flow.zodiacalReleasing.spirit.loosingOfBondEvents.length ? `\n精神点解绑转折（LB）：${flow.zodiacalReleasing.spirit.loosingOfBondEvents.slice(0, 3).map((e) => `${e.lbJumpDate}（${e.l1SignZh}运中由${e.jumpFromSignZh}跃至${e.jumpToSignZh}）`).join('；')}` : ''}`
        : `【黄道释放（Zodiacal Releasing）】\n${flow.zodiacalReleasing.reason}`
      : '';
    const acgText = flow.astrocartography
      ? `【星图地理（Astrocartography）】\n${flow.astrocartography.summaryText}\n各星天顶/天底经度：${flow.astrocartography.bodyLines.map((b) => `${b.bodyZh}(MC ${b.mcLonEast}°/IC ${b.icLonEast}°)`).join('；')}`
      : '';
    return [`【推运参考】\n${formatAstroReferenceKind(flow.reference.kind)}，${formatPromptInstant(flow.reference.utcDateTime, { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId })}${flow.reference.localDateTime ? `，当地 ${flow.reference.localDateTime}` : ''}。`, firdariaText, profectionText, zrText, transit, returns, secondary, arc, acgText, period, `【推运限制】\n${flow.limitations.join('\n')}`].filter(Boolean).join('\n\n');
  })() : '';
  const pointItems = [...data.points.map(pointLocation), ...data.derived.map(location)];
  const birthMeta = [
    data.input.birth.name?.trim() ? `称谓：${data.input.birth.name.trim()}` : '',
    data.input.birth.gender === 'male' ? '性别：男' : data.input.birth.gender === 'female' ? '性别：女' : '',
    data.input.birth.locationName?.trim() ? `出生地：${data.input.birth.locationName.trim()}` : '',
  ].filter(Boolean);
  const digestLines = buildMethodSituationDigest('astrolabe', data, question);
  const natalWarnings = formatAstroChartWarnings(data.warnings);
  const technicalLimitationNotices = data.limitations.filter((line) => /已改用整宫|高纬|强度 >=|容许度|真太阳时/u.test(line));
  const allAstroNotices = [...natalWarnings, ...technicalLimitationNotices];
  const evidence = formatSections([
    { title: '本命相位', lines: [aspectText || '未发现符合阈值的相位。'] },
    { title: '十大星体分布', lines: [
      `元素：${distribution(data.distributions.elements)}`,
      `模式：${distribution(data.distributions.modalities)}`,
      `逆行：${data.distributions.retrograde.map((item) => item.name).join('、') || '无'}`,
    ] },
    ...(patternText ? [{ title: '十大星体格局', lines: [patternText] }] : []),
  ]);
  const nonDefaultModes = [
    data.input.options?.termsMode === 'ptolemaic' ? '托勒密界' : '',
    data.input.options?.lotOfFortuneMode === 'ptolemy-constant' ? '恒定昼式福点' : '',
  ].filter(Boolean).join('；');
  const text = [`【西洋星盘本命】\n${birthMeta.length ? `${birthMeta.join('；')}；` : ''}出生 ${formatPromptInstant(data.basis.utcDateTime, { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId })}；${formatAstroHouseSystem(data.basis.houseSystem)}宫位制；${data.basis.dayChart ? '昼盘' : '夜盘'}${nonDefaultModes ? `；${nonDefaultModes}` : ''}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【星体与计算点】\n${pointItems.join('；')}`,
    dignities ? formatClassicalDignities(names, dignities, options?.schools?.some((school) => school === 'traditional' || school === 'hellenistic') ?? false, { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId }) : '',
    `【四轴与宫首】\n${data.angles.map(location).join('；')}\n${data.houses.map((item) => `${item.house}宫${item.sign}${item.degreeInSign.toFixed(2)}°`).join('；')}`,
    `【十二宫宫主星与飞宫】\n${houseRulerText}`,
    evidence,
    `【相位格局与能量制衡关系】\n${buildAstrolabePatternRelations(data, receptions, names, byId)}`,
    (() => {
      const prof = buildAstrolabeCompactProfection(data, question, renderOptions?.referenceTime, renderOptions?.timingMode);
      return prof ? `【小限与年运窗口（压平精要）】\n${prof}` : '';
    })(),
    flowText,
    formatSchoolAlgorithmSection(evaluateAstrolabeSchoolAlgorithms(data, options?.schools)),
    schools ? `【解读口径】\n${schools}` : '', options?.topic ? `【主题】\n${ASTROLOGY_TOPIC_LABELS[options.topic]}` : '',
    formatAstrolabeClassics(options?.includeClassics, { ...data, classicalDignities: dignities }, options?.schools),
    allAstroNotices.length ? `【星历提醒】\n${allAstroNotices.join('；')}` : '',
    renderOptions?.includeQuestion !== false ? `【问题】\n${question}` : ''].filter(Boolean).join('\n\n');
  return { text };
}
