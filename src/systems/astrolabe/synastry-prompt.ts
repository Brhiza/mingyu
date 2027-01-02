import { formatOrb } from '../astronomy/circle-math';
import { axisSelectionNote } from './synastry-axes';
import { promptSynastryNames } from '../../prompt/prompt-question';
import { formatZodiacDegree } from '../astronomy/circle-math';
import { kvLines } from '../shared/declarative';
import { formatDerivedInstant, formatSkyInstant, jointSkyInstant } from '../shared/sky-clock';
import type { z } from 'zod';
import type { astrolabeSynastryIndependentInput } from '../../schemas/index';
import { formatAstrolabeClassics } from '../astrolabe';
import { CLASSICAL_PLANETS, type ClassicalPlanet, WESTERN_PLANETS } from '../astrology/constants';
import { classicalRulersAt, scoreClassicalDignity } from '../astrology/dignities';
import { natalEvidence } from '../astrology/natal-evidence';
import { formatCappedList } from '../shared/list-format';
import { classicalRulers } from './compact-fortune';
import { parseQuestionContext } from '../question-context';
import { resolveNatalMinor } from '../shared/natal-age';
import { digestAstrolabeSynastry } from '../situation-digest/synastry-astrolabe';
import type { DigestRecord } from '../situation-digest/types';
import type { SynastryRelationship } from '../focus-presets';
import { formatAstroChartWarnings, formatAstroHouseSystem } from '../prompt-format';
import { synastrySchoolEvidence } from './synastry-school-evidence';
import { annualContactLabel, annualWindowText, selectAnnualSyncAspects } from './annual-sync';
import { forecastClockNote } from '../astrology/western-clock';
import { buildAstrolabeSynastryTopicBlock } from './synastry-topic';
import {
  getSynastrySelectedPoints,
  type AstrolabeChart,
  type AstrolabeSynastryData,
} from '../astrolabe-synastry';

type Input = z.infer<typeof astrolabeSynastryIndependentInput>;

const CLASSICAL_AND_ANGLES = new Set([
  'sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'asc', 'desc', 'mc',
]);
const PERSONAL_AND_ANGLES = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'asc', 'desc', 'mc']);
const CORE_POINT_PRIORITY = new Set([
  'sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'asc', 'desc', 'mc', 'ic',
]);

function formatAnnualAspects(
  aspects: NonNullable<AstrolabeSynastryData['annualSync']>['years'][number]['toPerson1'],
  sharedBodies: string[],
  total = aspects.length,
) {
  const shown = selectAnnualSyncAspects(aspects, sharedBodies, 4);
  const counts = shown.length === total ? '' : `（全量${total}、返回${aspects.length}、列${shown.length}）`;
  return (shown.map(annualContactLabel).join('、') || '无紧密相位') + counts;
}

export function buildSynastryPatternRelations(data: AstrolabeSynastryData, label1: string, label2: string): string {
  const coreIds = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'asc', 'desc', 'mc', 'ic']);
  const pressureIds = new Set(['saturn', 'mars', 'pluto', 'uranus', 'neptune']);
  const conjunctions = data.aspects.filter((a) => a.type === 'conjunction');
  const softAspects = data.aspects.filter((a) => a.type === 'trine' || a.type === 'sextile');
  const hardAspects = data.aspects.filter((a) => a.type === 'square' || a.type === 'opposition');
  const lines: string[] = [];

  const synScores = data.scores;
  lines.push(
    `跨盘相位总览：全部命中 ${data.aspects.length} 条相位中，合相（能量聚焦）${conjunctions.length} 条、和谐相位（拱/六合吸引力）${softAspects.length} 条、困难相位（刑/冲磨合点）${hardAspects.length} 条。`,
    `量化契合度评估：综合 ${synScores.overall}/100（情感共鸣 ${synScores.emotion}｜沟通默契 ${synScores.communication}｜长期稳定 ${synScores.stability}）。采用全部 ${data.counts.matchedAspects} 条跨盘相位及互容加权，属规则评分，不代表现实概率。`,
    axisSelectionNote,
  );

  // 1. 专属合相（避免被拱/六合比值挤出展示）
  const topConjunctions = [...conjunctions]
    .filter((a) => coreIds.has(a.person1Point) || coreIds.has(a.person2Point))
    .sort((a, b) => {
      const aBoth = (CLASSICAL_AND_ANGLES.has(a.person1Point) && CLASSICAL_AND_ANGLES.has(a.person2Point)) ? 1 : 0;
      const bBoth = (CLASSICAL_AND_ANGLES.has(b.person1Point) && CLASSICAL_AND_ANGLES.has(b.person2Point)) ? 1 : 0;
      return bBoth - aBoth || a.orbRatio - b.orbRatio;
    })
    .slice(0, 5);
  const conjunctionList = topConjunctions.map((a) => `${label1}${a.person1Name}${a.label}${label2}${a.person2Name}（偏差${formatOrb(a.deviation, 2)}°）`);
  lines.push(
    conjunctionList.length > 3
      ? `合相能量聚焦：${conjunctionList[0]}\n${conjunctionList.slice(1).map((item) => `- ${item}`).join('\n')}`
      : `合相能量聚焦：${conjunctionList.join('；') || '全部命中相位中未见核心星体/四轴合相'}。`,
  );

  // 2. 和谐相位（拱/六合，保底预留最多 2 条土星长期稳定拱/六合）
  const eligibleSoft = softAspects.filter((a) => coreIds.has(a.person1Point) || coreIds.has(a.person2Point));
  const saturnSoft = eligibleSoft
    .filter((a) => (a.person1Point === 'saturn' || a.person2Point === 'saturn')
      && CLASSICAL_AND_ANGLES.has(a.person1Point)
      && CLASSICAL_AND_ANGLES.has(a.person2Point))
    .sort((a, b) => a.deviation - b.deviation)
    .slice(0, 2);
  const saturnSoftSet = new Set(saturnSoft);
  const restSoft = [...eligibleSoft]
    .filter((a) => !saturnSoftSet.has(a))
    .sort((a, b) => {
      const aBoth = (PERSONAL_AND_ANGLES.has(a.person1Point) && PERSONAL_AND_ANGLES.has(a.person2Point)) ? 1 : 0;
      const bBoth = (PERSONAL_AND_ANGLES.has(b.person1Point) && PERSONAL_AND_ANGLES.has(b.person2Point)) ? 1 : 0;
      return bBoth - aBoth || a.orbRatio - b.orbRatio;
    })
    .slice(0, Math.max(0, 6 - saturnSoft.length));
  const attractive = [...saturnSoft, ...restSoft].sort((a, b) => a.orbRatio - b.orbRatio);
  const attractiveList = attractive.map((a) => `${label1}${a.person1Name}${a.label}${label2}${a.person2Name}（偏差${formatOrb(a.deviation, 2)}°）`);
  lines.push(
    attractiveList.length > 3
      ? `和谐相位吸引力与共振轴：${attractiveList[0]}\n${attractiveList.slice(1).map((item) => `- ${item}`).join('\n')}`
      : `和谐相位吸引力与共振轴：${attractiveList.join('；') || '全部命中相位中未见核心星体/四轴的拱或六合共振'}。`,
  );

  // 3. 困难相位磨合点与缓冲制衡
  const receptionMap = new Set<string>();
  for (const r of data.receptions) {
    receptionMap.add(`${r.person1Point}:${r.person2Point}`);
  }
  const frictions = hardAspects
    .filter((a) => coreIds.has(a.person1Point) || coreIds.has(a.person2Point))
    .sort((a, b) => {
      const aBothClassical = (CLASSICAL_AND_ANGLES.has(a.person1Point) && CLASSICAL_AND_ANGLES.has(a.person2Point)) ? 1 : 0;
      const bBothClassical = (CLASSICAL_AND_ANGLES.has(b.person1Point) && CLASSICAL_AND_ANGLES.has(b.person2Point)) ? 1 : 0;
      const aPress = (pressureIds.has(a.person1Point) || pressureIds.has(a.person2Point)) ? 1 : 0;
      const bPress = (pressureIds.has(b.person1Point) || pressureIds.has(b.person2Point)) ? 1 : 0;
      return bBothClassical - aBothClassical || bPress - aPress || a.orbRatio - b.orbRatio;
    })
    .slice(0, 6);
  const outletBodies = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']);
  if (frictions.length) {
    const frictionNotes = frictions.map((a) => {
      const hasRec = receptionMap.has(`${a.person1Point}:${a.person2Point}`);
      const p1Soft = softAspects.find(
        (s) => s.person1Point === a.person1Point && s.person2Point !== a.person2Point && outletBodies.has(s.person2Point),
      );
      const p2Soft = softAspects.find(
        (s) => s.person2Point === a.person2Point && s.person1Point !== a.person1Point && outletBodies.has(s.person1Point),
      );
      const buffers = [
        hasRec ? '有传统接纳/互容缓和' : '',
        p1Soft ? `${label1}${a.person1Name}另与${label2}${p1Soft.person2Name}成${p1Soft.label}出口` : '',
        p2Soft ? `${label2}${a.person2Name}另与${label1}${p2Soft.person1Name}成${p2Soft.label}出口` : '',
      ].filter(Boolean);
      return `${label1}${a.person1Name}${a.label}${label2}${a.person2Name}（偏差${formatOrb(a.deviation, 2)}°${buffers.length ? `；缓冲：${buffers.join('，')}` : '；全部命中相位中未见和谐出口或接纳缓冲'}）`;
    });
    lines.push(`困难相位磨合点与缓冲：\n${frictionNotes.map((note) => `- ${note}`).join('\n')}`);
  } else {
    lines.push('困难相位磨合点与缓冲：全部命中相位中未见核心星体/四轴的刑相或冲相。');
  }

  // 4. 双方十大星体元素互补与同频制衡
  const e1 = data.charts.person1.distributions.elements;
  const e2 = data.charts.person2.distributions.elements;
  const complements: string[] = [];
  const resonances: string[] = [];
  for (let i = 0; i < e1.length; i++) {
    const c1 = e1[i].members.length;
    const c2 = e2[i].members.length;
    const elem = e1[i].label;
    if (c1 >= 3 && c2 >= 3) resonances.push(`${elem}象同频（${label1} ${c1}星 / ${label2} ${c2}星）`);
    else if (c1 <= 1 && c2 >= 3) complements.push(`${label1}${elem}象薄弱（${c1}星）由${label2}${elem}象（${c2}星）互补`);
    else if (c2 <= 1 && c1 >= 3) complements.push(`${label2}${elem}象薄弱（${c2}星）由${label1}${elem}象（${c1}星）互补`);
  }
  lines.push(
    `双方元素制衡：${[...resonances, ...complements].join('；') || '双方四元素分布均较平缓，无极端同频或单边互补'}。`,
  );

  return lines.join('\n');
}

export function renderAstrolabeSynastryPrompt(
  data: AstrolabeSynastryData, question: string, options: Input['prompt'], evidence: AstrolabeSynastryData, now?: string,
) {
  const referenceTime = data.input.referenceTime ?? now;
  const isFull = Boolean(options?.schools?.some((s) => s === 'traditional' || s === 'hellenistic'));
  const { person1: name1, person2: name2 } = promptSynastryNames(data.input);
  const label1 = name1 === name2 ? `第一人${name1}` : name1;
  const label2 = name1 === name2 ? `第二人${name2}` : name2;

  const shownAspects = isFull || data.aspects.length <= 12
    ? data.aspects
    : (() => {
        const saturnQuota = data.aspects
          .filter((a) => (a.person1Point === 'saturn' || a.person2Point === 'saturn')
            && CLASSICAL_AND_ANGLES.has(a.person1Point)
            && CLASSICAL_AND_ANGLES.has(a.person2Point)
            && a.deviation <= 4.5)
          .sort((a, b) => a.deviation - b.deviation)
          .slice(0, 4);
        const quotaSet = new Set(saturnQuota);
        const remaining = [...data.aspects]
          .filter((a) => !quotaSet.has(a))
          .sort((a, b) => {
            const aBothCl = Number(CLASSICAL_AND_ANGLES.has(a.person1Point) && CLASSICAL_AND_ANGLES.has(a.person2Point));
            const bBothCl = Number(CLASSICAL_AND_ANGLES.has(b.person1Point) && CLASSICAL_AND_ANGLES.has(b.person2Point));
            if (bBothCl !== aBothCl) return bBothCl - aBothCl;
            const aBothPe = Number(PERSONAL_AND_ANGLES.has(a.person1Point) && PERSONAL_AND_ANGLES.has(a.person2Point));
            const bBothPe = Number(PERSONAL_AND_ANGLES.has(b.person1Point) && PERSONAL_AND_ANGLES.has(b.person2Point));
            if (bBothPe !== aBothPe) return bBothPe - aBothPe;
            const aClCount = Number(CLASSICAL_AND_ANGLES.has(a.person1Point)) + Number(CLASSICAL_AND_ANGLES.has(a.person2Point));
            const bClCount = Number(CLASSICAL_AND_ANGLES.has(b.person1Point)) + Number(CLASSICAL_AND_ANGLES.has(b.person2Point));
            return bClCount - aClCount || a.orbRatio - b.orbRatio;
          })
          .slice(0, Math.max(0, 12 - saturnQuota.length));
        return [...saturnQuota.sort((a, b) => a.orbRatio - b.orbRatio), ...remaining.sort((a, b) => a.orbRatio - b.orbRatio)];
      })();

  const patternText = buildSynastryPatternRelations(evidence, label1, label2);
  const renderedPointIds = new Set<string>(CLASSICAL_AND_ANGLES);
  for (const a of shownAspects) {
    renderedPointIds.add(a.person1Point);
    renderedPointIds.add(a.person2Point);
  }
  const aspectItems = shownAspects.map((a) => `${label1}${a.person1Name}与${label2}${a.person2Name}${a.label}（偏差${formatOrb(a.deviation, 2)}°）`);
  const aspectTail = data.counts.omittedAspects || options?.schools?.includes('modern')
    ? `（全量${data.counts.matchedAspects}条，返回${data.aspects.length}条，本段列${shownAspects.length}条）`
    : !isFull && data.aspects.length > shownAspects.length ? `（共${data.aspects.length}条，列核心${shownAspects.length}条）` : '';
  const aspects = aspectItems.length > 4
    ? `${aspectItems.map((item) => `- ${item}`).join('\n')}${aspectTail ? `\n${aspectTail}` : ''}`
    : `${aspectItems.join('；')}${aspectTail}`;

  const fallsIn = (visitor: 'person1' | 'person2') => {
    const allForVisitor = data.overlays.filter((o) => o.visitor === visitor);
    const shown = allForVisitor.filter((o) => isFull || data.overlays.length <= 16 || renderedPointIds.has(o.point) || CORE_POINT_PRIORITY.has(o.point));
    const list = shown.map(({ pointName, house }) => `${pointName}${house}宫`).join('、');
    return shown.length < allForVisitor.length ? `${list}（${shown.length}/${allForVisitor.length}）` : list;
  };
  const overlays = kvLines([[`${label1}落${label2}宫位`, fallsIn('person1')], [`${label2}落${label1}宫位`, fallsIn('person2')]]).join('\n');

  const termsMode = data.input.options?.termsMode ?? 'egyptian';
  const receptionWeaknessNote = (receiver: 'person1' | 'person2', pointId: string) => {
    const chart = receiver === 'person1' ? data.charts.person1 : data.charts.person2;
    const pt = chart.points.find((p) => p.id === pointId);
    if (!pt || !['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'].includes(pointId)) return '';
    const dig = scoreClassicalDignity(pointId as ClassicalPlanet, pt.longitude, chart.basis.dayChart, termsMode);
    return dig.score <= -4 ? '（接纳方自身弱势，缓冲有限）' : '';
  };
  const minorTermReceptions = (!isFull && !data.input.options?.termsMode) ? '' : (() => {
    const c1 = data.charts.person1;
    const c2 = data.charts.person2;
    const cl1 = c1.points.filter((p) => (CLASSICAL_PLANETS as readonly string[]).includes(p.id));
    const cl2 = c2.points.filter((p) => (CLASSICAL_PLANETS as readonly string[]).includes(p.id));
    const labelMap: Record<string, string> = { triplicity: '三分', term: termsMode === 'ptolemaic' ? '托勒密界' : '埃及界', face: '面' };
    const hits: string[] = [];
    for (const a of cl1) {
      const rA = classicalRulersAt(a.longitude, c1.basis.dayChart, termsMode);
      for (const b of cl2) {
        if (a.id === b.id) continue;
        const rB = classicalRulersAt(b.longitude, c2.basis.dayChart, termsMode);
        const aHosts = (['triplicity', 'term', 'face'] as const).filter((k) => rB[k] === a.id);
        const bHosts = (['triplicity', 'term', 'face'] as const).filter((k) => rA[k] === b.id);
        if (aHosts.length && bHosts.length) {
          hits.push(`${label1}${a.name}(${bHosts.map((k) => labelMap[k]).join('/')})↔${label2}${b.name}(${aHosts.map((k) => labelMap[k]).join('/')})`);
        }
      }
    }
    return hits.length
      ? `\n次级互容：${formatCappedList(hits, isFull ? 6 : 3, { sep: '；', unit: '组' })}`
      : '';
  })();
  const receptions = data.receptions.map((r) => r.type === 'mutual'
    ? `${label1}${r.person1Name}落${r.sign1}，${label2}${r.person2Name}落${r.sign2}：${r.mutualType === 'exaltation' ? '曜升互容' : r.mutualType === 'mixed' ? '庙旺混合互容' : '守护互容'}`
    : (() => {
        const hostSide = r.receiver === 'person1' ? 'person1' : 'person2';
        const hostId = r.receiver === 'person1' ? r.person1Point : r.person2Point;
        const hostLabel = r.receiver === 'person1' ? label1 + r.person1Name : label2 + r.person2Name;
        const guestLabel = r.receiver === 'person1' ? label2 + r.person2Name : label1 + r.person1Name;
        return `${hostLabel}以${r.dignity?.join('、')}接纳${guestLabel}，伴随${r.aspect}${receptionWeaknessNote(hostSide, hostId)}`;
      })()).join('\n') + minorTermReceptions;

  const chunkSyn = (items: string[], size = 5) => {
    const rows: string[] = [];
    for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size).join('；'));
    return rows.join('\n');
  };
  const compShownAspects = data.composite
    ? (isFull ? data.composite.aspects : data.composite.aspects.slice(0, 10))
    : [];
  const compAspectLines = compShownAspects.map((a) => `- ${a.point1Name}与${a.point2Name}${a.label}（偏差${formatOrb(a.deviation, 2)}°）`).join('\n');
  const compositeText = data.composite
    ? `【组合中点盘】\n中点上升：${data.composite.ascendant.sign}${formatZodiacDegree(data.composite.ascendant.degreeInSign, 2)}°（${data.composite.model}）${(() => {
        const compPts = data.composite.points;
        const hasAllMain = WESTERN_PLANETS.every((id) => compPts.some((p) => p.id === id));
        const compPatterns = hasAllMain
          ? (() => {
              const allAsp = (evidence.composite ?? data.composite).aspects.map((a) => ({
                first: a.point1, second: a.point2, type: a.type, name: a.label,
                deviation: a.deviation, allowedOrb: a.allowedOrb, strength: Math.max(0, 100 - a.orbRatio * 70),
              }));
              const ev = natalEvidence(
                compPts.map((p) => ({ id: p.id, name: p.name, longitude: p.longitude, sign: p.sign, signIndex: p.signIndex, house: p.house, retrograde: false })),
                allAsp,
              );
              const fullLabels = ev.patterns.map((pat) => `${pat.label}(${pat.members.map((m) => m.name).join('/')}${pat.apex ? `·顶点${pat.apex.name}` : ''})`);
              return [...new Set([...data.composite.patterns, ...fullLabels])];
            })()
          : data.composite.patterns;
        return compPatterns.length ? `\n组合盘核心格局：${compPatterns.join('；')}。` : '';
      })()}\n中点星位：\n${chunkSyn(data.composite.points.map((pt) => `${pt.name}${pt.sign}${formatZodiacDegree(pt.degreeInSign, 2)}°（第${pt.house}宫）`), 4)}\n组合盘内部相位（前 ${compShownAspects.length}/${data.composite.totalAspects} 条）：\n${compAspectLines || '无命中相位'}`
    : '';
  const formatDerivedBlock = (heading: string, chart: NonNullable<AstrolabeSynastryData['davison']>, total = chart.tightAspects.length) => {
    const ptLines = chunkSyn(chart.points.map((pt) => `${pt.name}${pt.sign}${formatZodiacDegree(pt.degreeInSign, 2)}°${pt.house === undefined ? '' : `(第${pt.house}宫)`}${pt.retrograde ? '逆' : ''}`), 4);
    const tightLines = chart.tightAspects.slice(0, 8).map((a) => `- ${a.point1Name}与${a.point2Name}${a.label}(${formatOrb(a.deviation, 2)}°)`);
    const tightBlock = tightLines.length > 3 ? `\n${tightLines.join('\n')}` : tightLines.map((l) => l.slice(2)).join('；') || '无';
    return `【${heading}】\n时空点：${formatDerivedInstant(chart.utcDateTime)}，坐标(${Number(chart.coordinates.latitude).toFixed(2)}°, ${Number(chart.coordinates.longitude).toFixed(2)}°)${chart.coordinates.warning ? `（${chart.coordinates.warning}）` : ''}${chart.ascendant && chart.mc && chart.houseSystem ? `；${formatAstroHouseSystem(chart.houseSystem)}宫位${chart.houseSystemFallbackReason ? `（${chart.houseSystemFallbackReason}）` : ''}，ASC ${chart.ascendant.sign}${formatZodiacDegree(chart.ascendant.degreeInSign, 2)}°｜MC ${chart.mc.sign}${formatZodiacDegree(chart.mc.degreeInSign, 2)}°` : `；${chart.axisDegeneracyReason}`}\n落座与宫位：\n${ptLines}\n紧密相位（不计三王星彼此相位，全量${total}条，返回${chart.tightAspects.length}条，本段列${tightLines.length}条）：${tightBlock}`;
  };
  const davisonText = data.davison ? formatDerivedBlock('时空盘（Davison）', data.davison, evidence.davison?.tightAspects.length) : '';
  const marksText = data.marks
    ? `${formatDerivedBlock(`马克思盘（${label1}对${label2}）`, data.marks.person1ToPerson2, evidence.marks?.person1ToPerson2.tightAspects.length)}\n\n${formatDerivedBlock(`马克思盘（${label2}对${label1}）`, data.marks.person2ToPerson1, evidence.marks?.person2ToPerson1.tightAspects.length)}`
    : '';
  const fmtTransitList = (items: NonNullable<AstrolabeSynastryData['transits']>['toPerson1'], total = items.length) =>
    items.length
      ? `${items.length < total ? `（全量${total}条，返回并列前${items.length}条）` : ''}\n${items.map((t) => `- 流年${t.transitName}${t.label}本命${t.natalName}（偏差${formatOrb(t.deviation, 2)}°）`).join('\n')}`
      : '无紧密相位';
  const transitText = data.transits
    ? `【双人行运合参（Transit）】\n参考时刻：${jointSkyInstant(data.transits.referenceTime, data.input.person1, data.input.person2, [label1, label2])}（容许度 ${data.transits.transitOrb}°）\n流年对${label1}本命：${fmtTransitList(data.transits.toPerson1, evidence.transits?.toPerson1.length)}\n流年对${label2}本命：${fmtTransitList(data.transits.toPerson2, evidence.transits?.toPerson2.length)}`
    : '';
  const formatSeventhRuler = (chart: AstrolabeChart) => {
    const h7 = chart.houses[6];
    if (!h7) return '';
    const r7 = classicalRulers[h7.signIndex];
    const pt = chart.points.find((p) => p.id === r7.id);
    return `；第7宫${h7.sign}${formatZodiacDegree(h7.degreeInSign, 1)}°(主${r7.name}→${pt ? `${pt.house}宫${pt.sign}` : ''})`;
  };
  const natal = (chart: AstrolabeChart) => {
    const pts = getSynastrySelectedPoints(chart, data.settings.points)
      .filter((pt) => isFull || data.settings.points.length <= 10 || renderedPointIds.has(pt.id))
      .map((point) => `${point.name}${point.sign}${formatZodiacDegree(point.degreeInSign, 1)}°(${point.house}宫)`)
      .join('；');
    return `${pts}${formatSeventhRuler(chart)}`;
  };

  const astroScenarioMap: Record<SynastryRelationship, { label: string; focus: string }> = {
    general: {
      label: '通用综合',
      focus: '不限具体关系标签，综合考察双方太阳、月亮、水星、金星、火星及上升/中天轴线的跨盘相位、互容与落宫，全面呈现性格吸引力、思维沟通与日常摩擦重点。',
    },
    marriage: {
      label: '恋爱合婚',
      focus: '优先考察双方金星、火星、月亮、太阳与第七宫/第五宫的互容落点与合拱刑冲，评估情感吸引力、情绪共振与长久磨合点。',
    },
    career: {
      label: '事业合伙',
      focus: '优先考察双方水星、木星、土星、中天（MC）与第十宫/第二宫/第十一宫的相位与落宫，分析沟通协作、信用稳固度与资源分工边界。',
    },
    workplace: {
      label: '上下级/同事',
      focus: '优先考察双方水星、火星、土星与第六宫/第十宫/第十一宫互动，分析工作节奏、职责配合、权威压力与汇报默契。',
    },
    friendship: {
      label: '友人知己',
      focus: '优先考察水星、金星、木星与第十一宫/第三宫互动，评估三观交流频率与互相支持感。',
    },
    children: {
      label: '亲子育儿',
      focus: '优先考察月亮、太阳、水星与第五宫/第四宫互动及土星课题，理解情绪安全感表达与教养沟通节奏。',
    },
    parents: {
      label: '父母长辈',
      focus: '优先考察月亮、土星与第四宫/第十宫落点，区分代际习惯、界限尊重与照顾沟通方式。',
    },
    siblings: {
      label: '同胞手足',
      focus: '优先考察水星、月亮与第三宫/第四宫互动，评估日常沟通风格与协作默契。',
    },
    mentor: {
      label: '师生导学',
      focus: '优先考察木星、土星、水星与第九宫/第十宫互动，评估知识传承契合度、指引吸收与严松尺度。',
    },
    inlaws: {
      label: '姻亲长辈',
      focus: '优先考察月亮、土星、金星与第四宫/第七宫/第十宫互动，识别家庭观念差异与长幼边界感。',
    },
  };
  let rel = parseQuestionContext(question).synastryRelationship ?? 'general';
  const isMinorSyn = resolveNatalMinor([data.input.person1, data.input.person2], referenceTime, question);
  if (isMinorSyn && rel === 'marriage') rel = 'children';
  const scenario = astroScenarioMap[rel];
  const syncText = data.annualSync
    ? [
        `【多年外行星行运同步（${data.annualSync.startYear}–${data.annualSync.endYear}，北京时间）】`,
        ...data.annualSync.years.map((item, i) => item.validFrom === null ? `${item.year}年：双方尚未均出生，不计算同步。` :
          `${item.year}年（同引动：${item.sharedBodies.join('、') || '无'}）：对${label1}[${formatAnnualAspects(item.toPerson1, item.sharedBodies, evidence.annualSync?.years[i]?.toPerson1.length)}]；对${label2}[${formatAnnualAspects(item.toPerson2, item.sharedBodies, evidence.annualSync?.years[i]?.toPerson2.length)}]。`
          + annualWindowText(item.windows, isFull || Boolean(options?.schools?.includes('timing')))
        ),
        data.annualSync.limitation,
      ].join('\n')
    : '';
  const situationLines = digestAstrolabeSynastry({
    ...data, input: { ...data.input, referenceTime },
  } as unknown as DigestRecord, parseQuestionContext(question));
  const g1 = data.input.person1.gender === 'male' ? '（男）' : data.input.person1.gender === 'female' ? '（女）' : '';
  const g2 = data.input.person2.gender === 'male' ? '（男）' : data.input.person2.gender === 'female' ? '（女）' : '';
  const w1 = formatAstroChartWarnings(data.charts.person1.warnings);
  const w2 = formatAstroChartWarnings(data.charts.person2.warnings);
  w1.push(...data.charts.person1.basis.solarProjection ?? []);
  w2.push(...data.charts.person2.basis.solarProjection ?? []);
  const modeSuffix = [
    data.input.options?.termsMode === 'ptolemaic' ? '托勒密界' : '',
    data.input.options?.lotOfFortuneMode === 'ptolemy-constant' ? '恒定昼式福点' : '',
  ].filter(Boolean).join('；');
  const text = [
    `【西洋星盘双人合盘】\n${label1}${g1} ${formatSkyInstant(data.charts.person1.basis.utcDateTime, { timezone: data.charts.person1.basis.timezone, timeZoneId: data.input.person1.timeZoneId })}，${formatAstroHouseSystem(data.charts.person1.basis.houseSystem)}宫位；${label2}${g2} ${formatSkyInstant(data.charts.person2.basis.utcDateTime, { timezone: data.charts.person2.basis.timezone, timeZoneId: data.input.person2.timeZoneId })}，${formatAstroHouseSystem(data.charts.person2.basis.houseSystem)}宫位${modeSuffix ? `（${modeSuffix}）` : ''}。`,
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    `【双方本命计算点】\n${label1}：${natal(data.charts.person1)}\n${label2}：${natal(data.charts.person2)}`,
    `【跨盘相位】\n${aspects || '未命中所选主要相位。'}`,
    data.settings.includeHouseOverlays ? `【双向落宫】\n${overlays || '没有可用落宫。'}` : '',
    `【传统接纳与互容】\n${receptions || '未见所列接纳与互容。'}`,
    `【相位格局与能量制衡关系】\n${patternText}`,
    buildAstrolabeSynastryTopicBlock(evidence, rel === 'marriage' ? undefined : rel, question, referenceTime),
    compositeText,
    davisonText,
    marksText,
    transitText,
    syncText,
    synastrySchoolEvidence(evidence, [label1, label2], options?.schools),
    formatAstrolabeClassics(options?.includeClassics),
    rel !== 'general' ? `【${scenario.label}重点】\n${scenario.focus}` : '',
    ['【星历提醒】', forecastClockNote, w1.length ? `${label1}：${w1.join('；')}` : '',
      w2.length ? `${label2}：${w2.join('；')}` : ''].filter(Boolean).join('\n'),
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text };
}
