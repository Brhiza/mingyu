import yogasData from './yogas-tables.json';
import { normalizeDegrees, shortestArcDegrees as angularDistance } from '../astronomy/circle-math';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet as Planet } from './ashtakavarga';
import { DEEP_COMBUSTION_DEG, classifyVedicCombustion } from './adjudication';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, KENDRAS, RASHIS } from './constants';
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

const MAHAPURUSHA = yogasData.MAHAPURUSHA as readonly { planet: Planet; zh: string; sanskrit: string }[];
const TRIKONAS = [1, 5, 9] as const;
const DUSTHANAS = [6, 8, 12] as const;
const VIPARITA = [[6, 'Harsha'], [8, 'Sarala'], [12, 'Vimala']] as const;

const RELATION_LABEL: Record<Relation, string> = yogasData.RELATION_LABEL as Record<Relation, string>;

type YogaMetadata = Pick<VedicYogaItem, 'zhName' | 'sanskritName' | 'category' | 'type'>;
const metadata = yogasData.metadata as Record<keyof typeof yogasData.metadata, YogaMetadata>;

function buildYoga(id: string, definition: YogaMetadata,
  triggers: Trigger[], absentEvidence: string, interpretation: string,
): VedicYogaItem {
  const present = triggers.some((trigger) => !trigger.suppressed);
  const counterevidence = triggers.flatMap((trigger) => trigger.counterevidence)
    .filter((item, index, all) => all.findIndex((other) => other.code === item.code && other.planet === item.planet && other.text === item.text) === index);
  const status = present ? counterevidence.length ? 'weakened' : 'active' : triggers.length ? 'suppressed' : 'absent';
  return {
    id, ...definition, present, status, triggers, counterevidence,
    evidence: triggers.length ? triggers.map((trigger) => trigger.evidence).join('；') : absentEvidence,
    interpretation,
  };
}

function yoga(id: keyof typeof metadata, triggers: Trigger[], absentEvidence?: string) {
  const note: { interpretation: string; absent?: string } = yogasData.notes[id];
  return buildYoga(id, metadata[id], triggers, absentEvidence ?? note.absent ?? '', note.interpretation);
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

export function evaluateClassicalYogas(ascSign: number, chart: Chart,
  phase?: { waxing: boolean; mercuryBenefic: boolean }) {
  const moonSign = chart.moon.signIndex;
  const house = (p: GrahaKey) => relativeHouse(chart[p].signIndex, ascSign);
  const moonHouse = (p: GrahaKey) => relativeHouse(chart[p].signIndex, moonSign);
  const lord = (h: number) => RASHIS[(ascSign + h - 1) % 12].lord;
  const name = (p: GrahaKey) => GRAHA_NAMES[p].zh;
  const position = (p: GrahaKey) => `${name(p)}D1第${house(p)}宫${RASHIS[chart[p].signIndex].zhCN}`;
  const fallen = (p: GrahaKey) => chart[p].signIndex === GRAHA_DIGNITY_RULES[p].debilitation.sign;
  const deepCombust = (p: GrahaKey) => p !== 'sun' && classifyVedicCombustion(chart[p].lon, chart.sun.lon).isDeep;
  const afflictions = (p: GrahaKey): Counterevidence[] => {
    const result: Counterevidence[] = [];
    if (fallen(p)) result.push({ code: 'debilitation', planet: p, text: `${name(p)}D1落陷` });
    if (chart[p].isCombust) {
      const { sep, isDeep, isMild } = classifyVedicCombustion(chart[p].lon, chart.sun.lon);
      const text = isDeep
        ? `${name(p)}深度日灼（距日≤${DEEP_COMBUSTION_DEG}°）`
        : isMild
          ? `${name(p)}轻度日光(${sep.toFixed(1)}°>5°)`
          : `${name(p)}受日灼`;
      result.push({ code: isDeep ? 'deep_combustion' : 'combustion', planet: p, text });
    }
    return result;
  };
  const navamshaFall = (p: GrahaKey): Counterevidence[] =>
    chart[p].d9SignIndex === GRAHA_DIGNITY_RULES[p].debilitation.sign
      ? [{ code: 'navamsha_debilitation', planet: p, text: `${name(p)}D9落陷` }] : [];

  const items = MAHAPURUSHA.map(({ planet: p, zh, sanskrit }) => {
    const rule = GRAHA_DIGNITY_RULES[p];
    const exalted = chart[p].signIndex === rule.exaltation.sign
      && (rule.exaltation.maxDeg === undefined || (chart[p].lon % 30) < rule.exaltation.maxDeg);
    const dignified = exalted || rule.ownSigns.includes(chart[p].signIndex);
    const byLagna = isKendra(house(p));
    const byMoon = isKendra(moonHouse(p));
    const angular = byLagna || byMoon;
    const placement = `${position(p)}，月亮起第${moonHouse(p)}宫`;
    const nodeAff: Counterevidence[] = (['rahu', 'ketu'] as const)
      .filter((node) => chart[node].signIndex === chart[p].signIndex)
      .map((node) => ({ code: 'node_conjunction' as const, planet: p, text: `${name(p)}D1同宫会${name(node)}` }));
    return buildYoga(`mahapurusha_${p}`, { zhName: zh, sanskritName: sanskrit, category: 'mahapurusha', type: '吉' }, dignified && angular ? [{
      rule: exalted ? 'exalted_kendra' : 'own_sign_kendra', planets: [p], houses: [house(p)], fromMoon: moonHouse(p),
      evidence: `${placement}，${exalted ? '曜升' : '入本垣'}${!byLagna && byMoon ? `仅月亮起四正成格（上升起第${house(p)}宫非四正，成色弱于上升四正）` : '成四正'}`,
      counterevidence: [...afflictions(p), ...navamshaFall(p), ...nodeAff],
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
  items.push(yoga('raja_yoga', raja));
  items.push(yoga('dhana_yoga', combinations([2, 11], TRIKONAS, false)));

  const jupiterAfflictions = afflictions('jupiter');
  const closeNode = (['rahu', 'ketu'] as const).find((node) => angularDistance(chart[node].lon, chart.jupiter.lon) <= 3);
  if (closeNode) jupiterAfflictions.push({
    code: 'node_conjunction', planet: 'jupiter', text: `木星近合${name(closeNode)}（≤3°）`,
  });
  const jupiterFallen = fallen('jupiter');
  const jupiterCombust = chart.jupiter.isCombust;
  const jupiterPosition = `${position('jupiter')}，月亮起第${moonHouse('jupiter')}宫`;
  const byLagna = isKendra(house('jupiter'));
  const byMoon = isKendra(moonHouse('jupiter'));
  const jupiterKendra = byLagna || byMoon;
  const baseJupiterTrigger = {
    rule: 'jupiter_kendra', planets: ['jupiter', 'moon'] as GrahaKey[], houses: [house('jupiter'), house('moon')], fromMoon: moonHouse('jupiter'),
    evidence: jupiterPosition, counterevidence: jupiterAfflictions,
  };
  const noKendra = `${jupiterPosition}，从上升及月亮起均非四正`;
  const jupiterSign = chart.jupiter.signIndex, signLord = RASHIS[jupiterSign].lord;
  const enemySign = signLord === 'mercury' || signLord === 'venus';
  if (enemySign) jupiterAfflictions.push({ code: 'enemy_sign', planet: 'jupiter', text: `木星在${name(signLord)}所主的敌座` });
  if (!closeNode) {
    const sameSignNode = (['rahu', 'ketu'] as const).find((node) => chart[node].signIndex === jupiterSign);
    if (sameSignNode) {
      jupiterAfflictions.push({ code: 'node_conjunction', planet: 'jupiter', text: `木星同宫会${name(sameSignNode)}` });
    }
  }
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
  const triggers = jupiterKendra && contacts.length ? [{
    ...baseJupiterTrigger, planets: [...new Set<GrahaKey>(['jupiter', 'moon', ...contacts.map(({ planet }) => planet)])],
    evidence: [jupiterPosition, ...contacts.map(({ text }) => text)].join('；'),
    suppressed: jupiterFallen || jupiterCombust || enemySign,
  }] : [];
  const kendraPosLabel = byLagna && byMoon
    ? '（上升与月亮同入四正成基）'
    : byLagna
      ? `（仅上升第${house('jupiter')}宫四正）`
      : `（仅月亮第${moonHouse('jupiter')}宫四正；上升${house('jupiter')}宫非四正）`;
  const result = yoga('gajakesari', triggers,
    jupiterKendra ? `${jupiterPosition}${kendraPosLabel}` : noKendra);
  if (jupiterKendra && !contacts.length) result.counterevidence = [
    ...jupiterAfflictions, { code: 'no_benefic_support', planet: 'jupiter', text: missingSupport },
  ];
  items.push(result);

  const mercSunSep = angularDistance(chart.mercury.lon, chart.sun.lon);
  items.push(yoga('budha_aditya',
    chart.sun.signIndex === chart.mercury.signIndex ? [{
      rule: 'same_sign', planets: ['sun', 'mercury'], houses: [house('mercury')],
      evidence: `太阳与${position('mercury')}同座，距日${mercSunSep.toFixed(2)}°`,
      counterevidence: mercSunSep > 5 && !deepCombust('mercury')
        ? afflictions('mercury').map((c) => c.code === 'combustion'
          ? { ...c, text: `${name('mercury')}轻度日光(${mercSunSep.toFixed(1)}°>5°)` }
          : c)
        : afflictions('mercury'),
    }] : []));

  const viparita: Trigger[] = [];
  for (const [h, subtype] of VIPARITA) {
    const p = lord(h);
    const placement = house(p);
    if ((DUSTHANAS as readonly number[]).includes(placement)) {
      const locNote = placement === h ? '本宫归位' : `落第${placement}凶宫`;
      viparita.push({
        rule: subtype.toLowerCase(), planets: [p], houses: [placement], lordships: [h],
        evidence: `${subtype}，第${h}宫主${position(p)}（${locNote}）`, counterevidence: afflictions(p),
      });
    }
  }
  items.push(yoga('viparita_raja', viparita, '未见第6、8、12宫主落入凶宫'));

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
    // Jātaka Pārijāta 7.13 includes the ruler of the fallen planet's exaltation sign.
    const exaltationLord = RASHIS[GRAHA_DIGNITY_RULES[p].exaltation.sign].lord;
    if (exaltationLord !== p) {
      const existingRole = candidates.get(exaltationLord);
      candidates.set(exaltationLord, existingRole ? `${existingRole}兼曜升座主` : '落陷星的曜升座主');
    }
    const residual = afflictions(p).filter(({ code }) => code !== 'debilitation');
    const first = rescues.length;
    const pushRescuerTrigger = (q: Planet, rule: string, evidence: string, fromMoon?: number) => {
      const rawAfflictionsOfRescuer = [...afflictions(q), ...navamshaFall(q)];
      const qStrongOwnOrExalted = GRAHA_DIGNITY_RULES[q].ownSigns.includes(chart[q].signIndex)
        || GRAHA_DIGNITY_RULES[q].exaltation.sign === chart[q].signIndex;
      const nonBlockingMercMildCombust = (c: Counterevidence) =>
        c.planet === 'mercury' && c.code === 'combustion' && !deepCombust('mercury') && qStrongOwnOrExalted;
      const afflictionsOfRescuer = rawAfflictionsOfRescuer.filter((c) => !nonBlockingMercMildCombust(c));
      const isSuppressed = afflictionsOfRescuer.length > 0 || residual.length > 0;
      rescues.push({
        rule, planets: [p, q], houses: [house(p), house(q)], ...(fromMoon !== undefined ? { fromMoon } : {}),
        evidence,
        suppressed: isSuppressed,
        counterevidence: [...residual, ...rawAfflictionsOfRescuer.map((item): Counterevidence => ({
          ...item, code: 'afflicted_rescuer', text: nonBlockingMercMildCombust(item) ? `轻度日光注记（${item.text}）` : `解救星仍有减力（${item.text}）`,
        }))],
      });
    };
    const kendraRescuers = new Set<Planet>();
    for (const [q, role] of candidates) {
      const byLagna = isKendra(house(q));
      const byMoon = isKendra(moonHouse(q));
      if (!byLagna && !byMoon) continue;
      kendraRescuers.add(q);
      const qAfflicted = [...afflictions(q), ...navamshaFall(q)].some((c) =>
        !(c.planet === 'mercury' && c.code === 'combustion' && !deepCombust('mercury')
          && (GRAHA_DIGNITY_RULES[q].ownSigns.includes(chart[q].signIndex) || GRAHA_DIGNITY_RULES[q].exaltation.sign === chart[q].signIndex)));
      const kendraNote = qAfflicted || residual.length > 0
        ? `（${byLagna && byMoon ? '上升与月亮起同入四正' : byLagna ? `上升起第${house(q)}宫入四正` : `月亮起第${moonHouse(q)}宫入四正`}，但因${qAfflicted ? '解救星受克' : '落陷星兼受日灼'}，仅成局部条件缓解）`
        : byLagna && byMoon
          ? '（上升与月亮起同成四正；四正解救成立）'
          : byLagna
            ? `（仅上升起第${house(q)}宫成四正；月亮起第${moonHouse(q)}宫非四正，满足其一即成四正解救）`
            : `（仅月亮起第${moonHouse(q)}宫成四正；上升起第${house(q)}宫非四正，满足其一即成四正解救）`;
      pushRescuerTrigger(q, 'rescuer_in_kendra', `${position(p)}落陷，${role}${position(q)}${kendraNote}`, moonHouse(q));
    }
    const debilityLord = RASHIS[sign].lord;
    if (debilityLord !== p && !kendraRescuers.has(debilityLord)) {
      const lordSign = chart[debilityLord].signIndex;
      const inExchange = RASHIS[lordSign].lord === p;
      if (inExchange) {
        pushRescuerTrigger(debilityLord, 'debility_exchange', `${position(p)}落陷，与落陷座主${position(debilityLord)}互容成解救（Parivartana）`);
      } else if (lordSign === sign || fullAspect(debilityLord, lordSign, sign)) {
        const contactDesc = lordSign === sign ? '同宫会合' : `第${relativeHouse(sign, lordSign)}位全照`;
        pushRescuerTrigger(debilityLord, 'debility_lord_aspect', `${position(p)}落陷，落陷座主${position(debilityLord)}${contactDesc}落陷星`);
      }
    }
    for (const q of ASHTAKAVARGA_PLANETS) {
      if (q === p || q === debilityLord || kendraRescuers.has(q)) continue;
      if (GRAHA_DIGNITY_RULES[q].exaltation.sign === sign && chart[q].signIndex === sign) {
        pushRescuerTrigger(q, 'exalted_conjunction', `${position(p)}落陷，与同座曜升星${position(q)}同宫会合`);
      }
    }
    if (chart[p].d9SignIndex === GRAHA_DIGNITY_RULES[p].exaltation.sign) {
      rescues.push({
        rule: 'navamsha_exaltation', planets: [p], houses: [house(p)], evidence: `${position(p)}落陷，D9于${RASHIS[chart[p].d9SignIndex].zhCN}曜升`,
        suppressed: residual.length > 0,
        counterevidence: residual,
      });
    }
    if (chart[p].d9SignIndex === sign) {
      rescues.push({
        rule: 'vargottama', planets: [p], houses: [house(p)], evidence: `${position(p)}落陷，D1/D9 同座（Vargottama）`,
        suppressed: true,
        counterevidence: [...residual, { code: 'vargottama_debilitation', planet: p,
          text: `${name(p)}D9同样落陷，同座仅作条件性缓解${'证据'}` }],
      });
    }
    if (rescues.length === first) unrescued.push(position(p));
  }
  const neechabhanga = yoga('neechabhanga_raja', rescues);
  if (!neechabhanga.present && rescues.length) {
    neechabhanga.status = 'weakened';
    neechabhanga.evidence += rescues.some(({ rule }) => rule !== 'vargottama')
      ? '；已有古典解救条件成立（因解救星受克或同受损耗而按条件缓解减凶论，非完全未成立）'
      : '；落陷同座强化且暂无四正解救（以本宫自持与大运缓解论，勿直接作全凶断）';
  }
  if (unrescued.length) {
    const evidence = `${unrescued.join('、')}落陷且未命中解救条件`;
    neechabhanga.evidence = rescues.length ? `${neechabhanga.evidence}；${evidence}` : evidence;
  }
  items.push(neechabhanga);

  const marsFromMoon = moonHouse('mars');
  items.push(yoga('chandra_mangala',
    marsFromMoon === 1 || marsFromMoon === 7 ? [{
      rule: marsFromMoon === 1 ? 'conjunction' : 'opposition', planets: ['moon', 'mars'], houses: [house('moon'), house('mars')],
      fromMoon: marsFromMoon, evidence: `${position('mars')}在月亮起第${marsFromMoon}宫`,
      counterevidence: [...afflictions('moon'), ...afflictions('mars')],
    }] : [], `火星在月亮起第${marsFromMoon}宫`));
  const isolated = MAHAPURUSHA.every(({ planet: p }) => ![1, 2, 12].includes(moonHouse(p)));
  const cancelled = isKendra(house('moon'))
    || MAHAPURUSHA.some(({ planet: p }) => isKendra(house(p)) || isKendra(moonHouse(p)));
  const kemadruma = yoga('kemadruma',
    isolated ? [{
      rule: 'empty_lunar_flanks', planets: ['moon'], houses: [house('moon')],
      evidence: '月亮同宫及前后邻宫均无火木土金水五曜',
      suppressed: cancelled,
      counterevidence: cancelled ? [{ code: 'kemadruma_cancellation', planet: 'moon', text: '月亮或火木土金水五曜之一在上升四正，或五曜之一在月亮四正' }] : [],
    }] : []);
  if (isolated && cancelled) kemadruma.zhName += '（已破格）';
  items.push({ ...kemadruma, cancelled: isolated && cancelled });
  items.push(yoga('yogakaraka',
    raja.filter((trigger) => trigger.rule === 'yogakaraka')));
  return items;
}
