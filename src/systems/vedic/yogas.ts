import { normalizeDegrees } from '../astronomy/circle-math';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet as Planet } from './ashtakavarga';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, RASHIS } from './constants';
import type { GrahaKey } from './constants';
import { relativeHouse } from './dosha';

export interface YogaPlacement {
  lon: number;
  signIndex: number;
  d9SignIndex: number;
  isCombust: boolean;
}
type Chart = Readonly<Record<GrahaKey, YogaPlacement>>;
type Relation = 'conjunction' | 'exchange' | 'mutual_full_aspect' | 'dual_lordship';
type Condition = 'debilitation' | 'combustion' | 'deep_combustion' | 'node_conjunction' | 'navamsha_debilitation' |
  'enemy_sign' | 'no_benefic_support' | 'afflicted_rescuer' | 'vargottama_debilitation' | 'kemadruma_cancellation';

interface Counterevidence {
  code: Condition;
  planet: GrahaKey;
  text: string;
}

interface Trigger {
  rule: string;
  planets: GrahaKey[];
  houses: number[];
  fromMoon?: number;
  lordships?: number[];
  evidence: string;
  counterevidence: Counterevidence[];
  suppressed?: boolean;
}

type Category = 'mahapurusha' | 'lunar' | 'solar' | 'raja' | 'dhana' | 'yogakaraka' | 'viparita' | 'neechabhanga';

export interface VedicYogaItem {
  id: string;
  zhName: string;
  sanskritName: string;
  category: Category;
  type: '吉' | '凶' | '转化';
  present: boolean;
  cancelled?: boolean;
  status: 'active' | 'weakened' | 'suppressed' | 'absent';
  triggers: Trigger[];
  counterevidence: Counterevidence[];
  evidence: string;
  interpretation: string;
}

const MAHAPURUSHA = [
  ['mars', '勇武伟人格', 'Ruchaka Yoga'],
  ['mercury', '智贤伟人格', 'Bhadra Yoga'],
  ['jupiter', '天鹅伟人格', 'Hamsa Yoga'],
  ['venus', '美慧伟人格', 'Malavya Yoga'],
  ['saturn', '统御伟人格', 'Sasa Yoga'],
] as const;
const KENDRAS = [1, 4, 7, 10] as const;
const TRIKONAS = [1, 5, 9] as const;
const DUSTHANAS = [6, 8, 12] as const;
const VIPARITA = [[6, 'Harsha'], [8, 'Sarala'], [12, 'Vimala']] as const;
const DEEP_COMBUSTION_DEG = 3;

const RELATION_LABEL: Record<Relation, string> = {
  conjunction: '同宫', exchange: '互容', mutual_full_aspect: '互相全照', dual_lordship: '兼管',
};

function angularDistance(a: number, b: number): number {
  const delta = Math.abs(a - b) % 360;
  return Math.min(delta, 360 - delta);
}

function yoga(
  id: string, zhName: string, sanskritName: string, category: Category, type: VedicYogaItem['type'],
  triggers: Trigger[], absentEvidence: string, interpretation: string,
): VedicYogaItem {
  const present = triggers.some((trigger) => !trigger.suppressed);
  const counterevidence = triggers.flatMap((trigger) => trigger.counterevidence)
    .filter((item, index, all) => all.findIndex((other) => other.code === item.code && other.planet === item.planet && other.text === item.text) === index);
  const status = present ? counterevidence.length ? 'weakened' : 'active' : triggers.length ? 'suppressed' : 'absent';
  return {
    id, zhName, sanskritName, category, type, present, status, triggers, counterevidence,
    evidence: triggers.length ? triggers.map((trigger) => trigger.evidence).join('；') : absentEvidence,
    interpretation,
  };
}

function fullAspect(from: Planet, fromSign: number, toSign: number): boolean {
  const house = relativeHouse(toSign, fromSign);
  return house === 7 || GRAHA_DIGNITY_RULES[from].specialAspects.includes(house);
}

function relation(chart: Chart, a: Planet, b: Planet): Relation | undefined {
  if (a === b) return 'dual_lordship';
  const aSign = chart[a].signIndex;
  const bSign = chart[b].signIndex;
  if (aSign === bSign) return 'conjunction';
  if (RASHIS[bSign].lord === a && RASHIS[aSign].lord === b) return 'exchange';
  if (fullAspect(a, aSign, bSign) && fullAspect(b, bSign, aSign)) return 'mutual_full_aspect';
  return undefined;
}

function isKendra(house: number): boolean {
  return (house - 1) % 3 === 0;
}

export function evaluateClassicalYogas(ascSign: number, chart: Chart, legacyDepth = false,
  phase?: { waxing: boolean; mercuryBenefic: boolean }) {
  const moonSign = chart.moon.signIndex;
  const house = (p: GrahaKey) => relativeHouse(chart[p].signIndex, ascSign);
  const moonHouse = (p: GrahaKey) => relativeHouse(chart[p].signIndex, moonSign);
  const lord = (h: number) => RASHIS[(ascSign + h - 1) % 12].lord;
  const name = (p: GrahaKey) => GRAHA_NAMES[p].zh;
  const position = (p: GrahaKey) => `${name(p)}D1第${house(p)}宫${RASHIS[chart[p].signIndex].zhCN}`;
  const fallen = (p: GrahaKey) => chart[p].signIndex === GRAHA_DIGNITY_RULES[p].debilitation.sign;
  const deepCombust = (p: GrahaKey) => p !== 'sun' && angularDistance(chart[p].lon, chart.sun.lon) <= DEEP_COMBUSTION_DEG;
  const afflictions = (p: GrahaKey): Counterevidence[] => {
    const result: Counterevidence[] = [];
    if (fallen(p)) result.push({ code: 'debilitation', planet: p, text: `${name(p)}D1落陷` });
    if (chart[p].isCombust) {
      const deep = deepCombust(p);
      result.push({ code: deep ? 'deep_combustion' : 'combustion', planet: p, text: deep ? `${name(p)}深度日灼（距日≤3°）` : `${name(p)}受日灼` });
    }
    return result;
  };
  const navamshaFall = (p: GrahaKey): Counterevidence[] =>
    chart[p].d9SignIndex === GRAHA_DIGNITY_RULES[p].debilitation.sign
      ? [{ code: 'navamsha_debilitation', planet: p, text: `${name(p)}D9落陷` }] : [];

  const items = MAHAPURUSHA.map(([p, zh, sa]) => {
    const rule = GRAHA_DIGNITY_RULES[p];
    const exalted = chart[p].signIndex === rule.exaltation.sign;
    const dignified = exalted || rule.ownSigns.includes(chart[p].signIndex);
    const angular = isKendra(house(p)) || isKendra(moonHouse(p));
    const placement = `${position(p)}，月亮起第${moonHouse(p)}宫`;
    return yoga(`mahapurusha_${p}`, zh, sa, 'mahapurusha', '吉', dignified && angular ? [{
      rule: exalted ? 'exalted_kendra' : 'own_sign_kendra', planets: [p], houses: [house(p)], fromMoon: moonHouse(p),
      evidence: `${placement}，${exalted ? '曜升' : '入本垣'}成四正`,
      counterevidence: [...afflictions(p), ...navamshaFall(p)],
    }] : [], `${placement}，未同时满足本垣或曜升与四正`, '结合起算点及减力条件判断伟人格。');
  });

  const combinations = (first: readonly number[], second: readonly number[], raja: boolean) => {
    const triggers: Trigger[] = [];
    for (const h1 of first) {
      for (const h2 of second) {
        if (h1 === h2 || (h2 < h1 && first.includes(h2) && second.includes(h1))) continue;
        const a = lord(h1);
        const b = lord(h2);
        const match = relation(chart, a, b);
        // Yogakaraka requires a distinct angular and trinal lordship beyond Lagna.
        if (!match || (raja && match === 'dual_lordship' && (h1 === 1 || h2 === 1))) continue;
        const planets = a === b ? [a] : [a, b];
        triggers.push({
          rule: match === 'dual_lordship' && raja ? 'yogakaraka' : match, planets, houses: planets.map(house), lordships: [h1, h2],
          evidence: a === b
            ? `${position(a)}兼管第${h1}、${h2}宫`
            : `第${h1}、${h2}宫主${RELATION_LABEL[match]}（${position(a)}、${position(b)}）`,
          counterevidence: planets.flatMap(afflictions),
        });
      }
    }
    return triggers;
  };
  const raja = combinations(KENDRAS, TRIKONAS, true);
  items.push(yoga('raja_yoga', '王侯格', 'Raja Yoga', 'raja', '吉', raja,
    '未见四正宫主与三方宫主直接联结', '以宫主联结和星曜状态核对职务与资源主题。'));
  items.push(yoga('dhana_yoga', '财富格', 'Dhana Yoga', 'dhana', '吉', combinations([2, 11], TRIKONAS, false),
    '未见第2或11宫主与第1、5、9宫主联结', '以财宫主星强弱及大运核对资源主题。'));

  const jupiterAfflictions = afflictions('jupiter');
  const closeNode = (['rahu', 'ketu'] as const).find((node) => angularDistance(chart[node].lon, chart.jupiter.lon) <= 3);
  if (closeNode) jupiterAfflictions.push({
    code: 'node_conjunction', planet: 'jupiter', text: `木星近合${name(closeNode)}（≤3°）`,
  });
  const jupiterFallen = fallen('jupiter');
  const jupiterCombust = chart.jupiter.isCombust;
  const heavilyAfflicted = (jupiterCombust && (deepCombust('jupiter') || jupiterFallen)) ||
    (closeNode !== undefined && (jupiterFallen || jupiterCombust));
  const jupiterPosition = `${position('jupiter')}，月亮起第${moonHouse('jupiter')}宫`;
  const jupiterKendra = isKendra(house('jupiter')) || isKendra(moonHouse('jupiter'));
  const baseJupiterTrigger = {
    rule: 'jupiter_kendra', planets: ['jupiter', 'moon'] as GrahaKey[], houses: [house('jupiter'), house('moon')], fromMoon: moonHouse('jupiter'),
    evidence: jupiterPosition, counterevidence: jupiterAfflictions, suppressed: heavilyAfflicted,
  };
  const noKendra = `${jupiterPosition}，从上升及月亮起均非四正`;
  if (legacyDepth) {
    items.push(yoga('gajakesari', '象狮格', 'Gajakesari Yoga', 'lunar', '吉',
      jupiterKendra ? [baseJupiterTrigger] : [], noKendra, '核对木星的四正位置及落陷、日灼和交点合相。'));
  } else {
    const jupiterSign = chart.jupiter.signIndex, signLord = RASHIS[jupiterSign].lord;
    const enemySign = signLord === 'mercury' || signLord === 'venus';
    if (enemySign) jupiterAfflictions.push({ code: 'enemy_sign', planet: 'jupiter', text: `木星在${name(signLord)}所主的敌座` });
    const elongation = normalizeDegrees(chart.moon.lon - chart.sun.lon);
    const waxing = phase?.waxing ?? (elongation > 0 && elongation <= 180);
    const mercuryMalefics: GrahaKey[] = waxing ? ['sun', 'mars', 'saturn'] : ['sun', 'mars', 'saturn', 'moon'];
    const mercuryBenefic = phase?.mercuryBenefic ?? !mercuryMalefics.some((key) => chart[key].signIndex === chart.mercury.signIndex);
    const benefics: Planet[] = ['venus'];
    if (waxing) benefics.push('moon');
    if (mercuryBenefic) benefics.push('mercury');
    const contacts = benefics.flatMap((planet) => {
      const sign = chart[planet].signIndex;
      if (sign === jupiterSign) return [{ planet, text: `${name(planet)}与木星同座` }];
      if (fullAspect(planet, sign, jupiterSign)) return [{ planet, text: `${name(planet)}向木星投射第${relativeHouse(jupiterSign, sign)}宫全相位` }];
      return [];
    });
    const missingSupport = '木星未受吉曜同座或有向全相位支持';
    const interpretation = '依 BPHS 36.3 核对木星的四正位置、吉曜支持、落陷、日灼与敌座。';
    const triggers = jupiterKendra && contacts.length ? [{
      ...baseJupiterTrigger, planets: [...new Set<GrahaKey>(['jupiter', 'moon', ...contacts.map(({ planet }) => planet)])],
      evidence: [jupiterPosition, ...contacts.map(({ text }) => text)].join('；'),
      suppressed: jupiterFallen || jupiterCombust || enemySign,
    }] : [];
    const result = yoga('gajakesari', '象狮格', 'Gajakesari Yoga', 'lunar', '吉', triggers,
      jupiterKendra ? `${jupiterPosition}，${missingSupport}` : noKendra, interpretation);
    if (jupiterKendra && !contacts.length) result.counterevidence = [
      ...jupiterAfflictions, { code: 'no_benefic_support', planet: 'jupiter', text: missingSupport },
    ];
    items.push(result);
  }

  items.push(yoga('budha_aditya', '水日合智格', 'Budhaditya Yoga', 'solar', '吉',
    chart.sun.signIndex === chart.mercury.signIndex ? [{
      rule: 'same_sign', planets: ['sun', 'mercury'], houses: [house('mercury')],
      evidence: `太阳与${position('mercury')}同座，距日${angularDistance(chart.mercury.lon, chart.sun.lon).toFixed(2)}°`,
      counterevidence: afflictions('mercury'),
    }] : [], '水星与太阳分居不同星座', '日水联结按水星日灼与尊贵状态复核。'));

  const viparita: Trigger[] = [];
  for (const [h, subtype] of VIPARITA) {
    const p = lord(h);
    const placement = house(p);
    if (DUSTHANAS.some((target) => target === placement && target !== h)) {
      viparita.push({
        rule: subtype.toLowerCase(), planets: [p], houses: [placement], lordships: [h],
        evidence: `${subtype}，第${h}宫主${position(p)}`, counterevidence: afflictions(p),
      });
    }
  }
  items.push(yoga('viparita_raja', '逆转王侯格', 'Viparita Raja Yoga', 'viparita', '转化', viparita,
    '未见第6、8、12宫主落入另一凶宫', '按凶宫主转入的宫位及本身状态评估逆转条件。'));

  const rescues: Trigger[] = [];
  const unrescued: string[] = [];
  for (const p of ASHTAKAVARGA_PLANETS) {
    if (!fallen(p)) continue;
    const sign = chart[p].signIndex;
    const candidates = new Map<Planet, string>([[RASHIS[sign].lord, '落陷座主']]);
    for (const q of ASHTAKAVARGA_PLANETS) {
      if (GRAHA_DIGNITY_RULES[q].exaltation.sign === sign) {
        candidates.set(q, candidates.has(q) ? '落陷座主兼该座曜升星' : '该座曜升星');
      }
    }
    const residual = afflictions(p).filter(({ code }) => code !== 'debilitation');
    const first = rescues.length;
    for (const [q, role] of candidates) {
      if (!isKendra(house(q)) && !isKendra(moonHouse(q))) continue;
      const afflictionsOfRescuer = legacyDepth ? afflictions(q) : [...afflictions(q), ...navamshaFall(q)];
      rescues.push({
        rule: 'rescuer_in_kendra', planets: [p, q], houses: [house(p), house(q)], fromMoon: moonHouse(q),
        evidence: `${position(p)}落陷，${role}${position(q)}、月亮起第${moonHouse(q)}宫成四正`,
        suppressed: legacyDepth ? undefined : afflictionsOfRescuer.length > 0 || residual.length > 0,
        counterevidence: [...residual, ...afflictionsOfRescuer.map((item): Counterevidence => ({
          ...item, code: 'afflicted_rescuer', text: `解救星仍有减力（${item.text}）`,
        }))],
      });
    }
    if (chart[p].d9SignIndex === GRAHA_DIGNITY_RULES[p].exaltation.sign) {
      rescues.push({
        rule: 'navamsha_exaltation', planets: [p], houses: [house(p)], evidence: `${position(p)}落陷，D9于${RASHIS[chart[p].d9SignIndex].zhCN}曜升`,
        suppressed: legacyDepth ? undefined : residual.length > 0,
        counterevidence: residual,
      });
    }
    if (chart[p].d9SignIndex === sign) {
      rescues.push({
        rule: 'vargottama', planets: [p], houses: [house(p)], evidence: `${position(p)}落陷，D1/D9 同座（Vargottama）`,
        suppressed: legacyDepth ? undefined : true,
        counterevidence: [...residual, { code: 'vargottama_debilitation', planet: p,
          text: `${name(p)}D9同样落陷，同座仅作条件性缓解${legacyDepth ? '' : '证据'}` }],
      });
    }
    if (rescues.length === first) unrescued.push(position(p));
  }
  const neechabhanga = yoga('neechabhanga_raja', '落陷解救王侯格', 'Neechabhanga Raja Yoga', 'neechabhanga', '转化', rescues,
    '七曜无落陷', '逐星核查解救来源与剩余减力。');
  if (!neechabhanga.present && rescues.length) {
    neechabhanga.status = 'weakened';
    neechabhanga.evidence += rescues.some(({ rule }) => rule !== 'vargottama')
      ? '；仅见条件缓解，完整解救未成立' : '；无有效解救路径';
  }
  if (unrescued.length) {
    const evidence = `${unrescued.join('、')}落陷且未命中解救条件`;
    neechabhanga.evidence = rescues.length ? `${neechabhanga.evidence}；${evidence}` : evidence;
  }
  items.push(neechabhanga);

  const marsFromMoon = moonHouse('mars');
  items.push(yoga('chandra_mangala', '月火合（财勇格）', 'Chandra-Mangala Yoga', 'lunar', '吉',
    marsFromMoon === 1 || marsFromMoon === 7 ? [{
      rule: marsFromMoon === 1 ? 'conjunction' : 'opposition', planets: ['moon', 'mars'], houses: [house('moon'), house('mars')],
      fromMoon: marsFromMoon, evidence: `${position('mars')}在月亮起第${marsFromMoon}宫`,
      counterevidence: [...afflictions('moon'), ...afflictions('mars')],
    }] : [], `火星在月亮起第${marsFromMoon}宫`, '结合月火状态评估行动力与情绪压力。'));
  const isolated = MAHAPURUSHA.every(([p]) => ![1, 2, 12].includes(moonHouse(p)));
  const cancelled = isKendra(house('moon')) || isKendra(moonHouse('jupiter')) || isKendra(moonHouse('venus'));
  const kemadruma = yoga('kemadruma', cancelled && isolated ? '月亮孤立格（已破格）' : '月亮孤立格', 'Kemadruma Yoga', 'lunar', '凶',
    isolated ? [{
      rule: 'empty_lunar_flanks', planets: ['moon'], houses: [house('moon')],
      evidence: '月亮同宫及前后邻宫均无火木土金水五曜',
      suppressed: legacyDepth ? undefined : cancelled,
      counterevidence: cancelled ? [{ code: 'kemadruma_cancellation', planet: 'moon', text: '月亮在上升四正或木、金在月亮四正' }] : [],
    }] : [], '月亮同宫或邻宫有五曜', '检查月亮的同宫和邻宫支撑及四正解救。');
  items.push({ ...kemadruma, cancelled: legacyDepth ? undefined : isolated && cancelled });
  items.push(yoga('yogakaraka', '全吉主星', 'Yogakaraka', 'yogakaraka', '吉',
    raja.filter((trigger) => trigger.rule === 'yogakaraka'), '此上升无单一全吉主星', '同时掌管四正与三方的星体可作为大运核对线索。'));
  return items;
}
