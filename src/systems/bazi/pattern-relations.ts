import { pillarPositions as POSITIONS, shortPillarLabels as LABELS } from './pillar-labels';
import tables from './data/pattern-relations-tables.json';
import conflicts from './data/pattern-conflicts.json';
import { kvLines, matchRules, type DeclarativeRule, fillTemplate } from '../shared/declarative';
/**
 * 八字格局组合、互制与成败救应关系引擎
 *
 * 将原本分散在主格局、普通格、化气、调候与病药中的信息，整合为清晰、事实性的结构化格局关系图谱：
 * 1. 主格与兼带组合（格局协同关系：伤官佩印、伤官生财、杀印相生、食神制杀、财旺生官、官印相生、专旺泄秀、合杀留官等）
 * 2. 破格因子与救应链（具体病灶干支 → 所需救应机制 → 原局是否已救成）
 * 3. 格局、调候与旺衰扶抑之间的层级优先级关系
 */
import { ordinaryPatternRuleFromLabel, type OrdinaryPatternRule } from './pattern';
import type { BaziPillar, PillarName } from './pillars';
import { detectBaziSpecialPatterns, type SpecialPatternMatch } from './special-patterns';
import type { buildDayMasterStrength } from './strength';
import type { UsefulGodResult } from './useful-god';

type Pillars = Record<PillarName, BaziPillar>;
type Strength = ReturnType<typeof buildDayMasterStrength>;

const STEM_COMBINE_PAIR: Record<string, string> = tables.STEM_COMBINE_PAIR;

export interface PatternSynergy {
  name: string;
  relation: '成格协同' | '兼格互济' | '取清救应';
  evidence: string;
  condition: string;
}

export interface PatternConflictChain {
  conflict: string;
  target: string;
  remedyNeeded: string;
  rescueStatus: '原局明透已救' | '地支暗藏待引' | '原局无救（破格待运补药）';
  evidence: string;
}

export interface PatternRelationsResult {
  primaryPattern: string;
  primarySource: string;
  synergies: PatternSynergy[];
  conflictChains: PatternConflictChain[];
  specialPatterns: SpecialPatternMatch[];
  layerPriority: string;
}

interface GodOccurrence {
  pos: PillarName;
  stem: string;
  tenGod: string;
  visible: boolean;
}

function collectGods(pillars: Pillars): GodOccurrence[] {
  const list: GodOccurrence[] = [];
  for (const pos of POSITIONS) {
    const p = pillars[pos];
    if (pos !== 'day') {
      list.push({ pos, stem: p.gan, tenGod: p.tenGod, visible: true });
    }
    for (const h of p.hiddenStems) {
      list.push({ pos, stem: h.stem, tenGod: h.tenGod, visible: false });
    }
  }
  return list;
}

function fmtOcc(items: GodOccurrence[], max = 3): string {
  return items
    .slice(0, max)
    .map((x) => `${LABELS[x.pos]}${x.visible ? '干' : '支藏'}${x.stem}(${x.tenGod})`)
    .join('、');
}

const synergyCopy = tables.synergies;
function synergy(id: keyof typeof synergyCopy, values: Record<string, string>, overrides?: Partial<PatternSynergy>): PatternSynergy {
  const copy = synergyCopy[id];
  return {
    name: overrides?.name ?? fillTemplate(copy.name, values),
    relation: overrides?.relation ?? copy.relation as PatternSynergy['relation'],
    evidence: fillTemplate(copy.evidence, values),
    condition: fillTemplate(overrides?.condition ?? copy.condition, values),
  };
}

interface SynergyContext {
  primary: string;
  ordinary: string;
  isStrong: boolean;
  hasHurt: boolean;
  hasFood: boolean;
  hasKiller: boolean;
  hasOfficer: boolean;
  hasWealthPattern: boolean;
  hasOutput: boolean;
  exposedHurt: boolean;
  exposedXiao: boolean;
  wealth: string;
  seal: string;
  exposedSeal: string;
  hurt: string;
  food: string;
  killer: string;
  officer: string;
  output: string;
}
const synergyRules: readonly DeclarativeRule<SynergyContext, PatternSynergy>[] = [
  { when: ({ primary, hasOutput }) => /曲直格|炎上格|稼穑格|从革格|润下格|专旺格/.test(primary) && hasOutput,
    produce: ({ primary, output }) => synergy('output', { primary, output }) },
  { when: ({ hasHurt, seal }) => hasHurt && Boolean(seal),
    produce: ({ ordinary, hurt, seal, wealth }) => synergy('hurtingResource', { hurt, seal, wealth }, {
      relation: ordinary.includes(synergyCopy.hurtingResource.primaryGod) ? '成格协同' : '兼格互济',
      condition: wealth ? synergyCopy.hurtingResource.withWealth : undefined,
    }) },
  { when: ({ ordinary, hasOutput, wealth }) => Boolean(wealth) && (hasOutput || ordinary.includes('伤官') || ordinary.includes('食神')),
    produce: ({ ordinary, exposedHurt, output, wealth, isStrong }) => synergy('outputWealth', { output, wealth }, {
      name: exposedHurt || ordinary.includes('伤官') ? synergyCopy.outputWealth.nameWithHurt : undefined,
      condition: isStrong ? synergyCopy.outputWealth.strong : undefined,
    }) },
  { when: ({ hasKiller, seal }) => hasKiller && Boolean(seal),
    produce: ({ ordinary, killer, seal, wealth }) => synergy('killerResource', { killer, seal, wealth }, {
      relation: ordinary.includes(synergyCopy.killerResource.primaryGod) ? '成格协同' : '兼格互济',
      condition: wealth ? synergyCopy.killerResource.withWealth : undefined,
    }) },
  { when: ({ hasKiller, hasFood }) => hasKiller && hasFood,
    produce: ({ food, killer, exposedXiao }) => synergy('foodControlsKiller', { food, killer }, {
      condition: exposedXiao ? synergyCopy.foodControlsKiller.withXiao : undefined,
    }) },
  { when: ({ hasOfficer, hasWealthPattern, wealth }) => hasOfficer && (hasWealthPattern || Boolean(wealth)),
    produce: ({ ordinary, wealth, officer, exposedHurt, isStrong }) => synergy('wealthOfficer', {
      wealth: wealth || ordinary, officer,
    }, { condition: exposedHurt ? synergyCopy.wealthOfficer.withHurt : isStrong ? synergyCopy.wealthOfficer.strong : undefined }) },
  { when: ({ hasOfficer, exposedSeal }) => hasOfficer && Boolean(exposedSeal),
    produce: ({ officer, exposedSeal, wealth }) => synergy('officerResource', { officer, seal: exposedSeal }, {
      condition: wealth ? synergyCopy.officerResource.withWealth : undefined,
    }) },
];

export function buildPatternRelations(input: {
  pillars: Pillars;
  strength: Strength;
  patternOverview: { pattern: string; source: string };
  ordinaryPattern: { candidate: string; rule?: OrdinaryPatternRule; companionPatterns?: Array<{ pattern: string; stem: string; isCommander: boolean }> };
  usefulGod: UsefulGodResult;
}): PatternRelationsResult {
  const { pillars, strength, patternOverview, ordinaryPattern, usefulGod } = input;
  const all = collectGods(pillars);
  const visible = all.filter((x) => x.visible);
  const byGod = (names: string[], onlyVisible = false) =>
    (onlyVisible ? visible : all).filter((x) => names.includes(x.tenGod));

  const mainPat = patternOverview.pattern;
  const ordPat = ordinaryPattern.candidate;
  const ordinaryRule = ordinaryPattern.rule ?? ordinaryPatternRuleFromLabel(ordPat);
  const isSpecial = patternOverview.source !== '普通月令取格候选';
  const isStrong = ['身强', '偏强', '极强'].includes(strength.status);

  const synergies: PatternSynergy[] = [];
  const conflictChains: PatternConflictChain[] = [];

  const visSeal = byGod(['正印', '偏印'], true);
  const allSeal = byGod(['正印', '偏印']);
  const visWealth = byGod(['正财', '偏财'], true);
  const allWealth = byGod(['正财', '偏财']);
  const visOfficer = byGod(['正官'], true);
  const visKiller = byGod(['七杀'], true);
  const visFood = byGod(['食神'], true);
  const visHurt = byGod(['伤官'], true);
  const visOutput = byGod(['食神', '伤官'], true);
  const allOutput = byGod(['食神', '伤官']);
  const visComp = byGod(['比肩', '劫财'], true);
  const visXiao = byGod(['偏印'], true);

  const officer = fmtOcc(visOfficer) || '月令正官';
  const killer = fmtOcc(visKiller) || '月令七杀';
  const food = fmtOcc(visFood) || '月令食神';
  const hurt = fmtOcc(visHurt) || '月令伤官';
  const hasOfficer = visOfficer.length > 0 || ordPat.includes('正官');
  const hasKiller = visKiller.length > 0 || ordPat.includes('七杀');
  const hasFood = visFood.length > 0 || ordPat.includes('食神');
  const hasHurt = visHurt.length > 0 || ordPat.includes('伤官');
  const dayStem = pillars.day.hiddenStems[0];
  const seal = fmtOcc(visSeal) || (dayStem && ['正印', '偏印'].includes(dayStem.tenGod)
    ? `日支${pillars.day.zhi}藏${dayStem.stem}(${dayStem.tenGod})` : '');
  const addConflict = (rule: keyof typeof conflicts, target: string, exposed: boolean, hidden: boolean, evidence: string) => {
    const { conflict, remedyNeeded } = conflicts[rule];
    const rescueStatus = exposed ? '原局明透已救' : hidden ? '地支暗藏待引' : '原局无救（破格待运补药）';
    conflictChains.push({ conflict, target, remedyNeeded, rescueStatus, evidence });
  };

  if (!isSpecial && mainPat === ordPat) {
    for (const { pattern, stem, isCommander } of ordinaryPattern.companionPatterns ?? []) {
      synergies.push(synergy('companion', { pattern, stem, commander: isCommander ? '且司权' : '' }));
    }
  }
  synergies.push(...matchRules({
    primary: mainPat, ordinary: ordPat, isStrong, hasHurt, hasFood, hasKiller, hasOfficer,
    hasWealthPattern: ordinaryRule === '正财' || ordinaryRule === '偏财',
    hasOutput: visOutput.length > 0, exposedHurt: visHurt.length > 0, exposedXiao: visXiao.length > 0,
    wealth: fmtOcc(visWealth), seal, exposedSeal: fmtOcc(visSeal), hurt, food, killer, officer,
    output: visOutput.length ? fmtOcc(visOutput) : ordPat,
  }, synergyRules));

  if (!isSpecial && hasOfficer && hasKiller) {
    const targetGroups = { killer: visKiller, officer: visOfficer };
    let cleared = false;
    for (const { targets, partners, label } of tables.clearing) {
      for (const target of targetGroups[targets as keyof typeof targetGroups]) {
        const partner = visible.find((occurrence) => occurrence.pos !== target.pos
          && STEM_COMBINE_PAIR[occurrence.stem] === target.stem && partners.includes(occurrence.tenGod));
        if (!partner) continue;
        synergies.push(synergy('clear', { label, partner: fmtOcc([partner]), target: fmtOcc([target]) }));
        cleared = true;
        break;
      }
      if (cleared) break;
    }
    if (!cleared) addConflict('mixedOfficers', fmtOcc([...visOfficer, ...visKiller]) || '正官与七杀并见',
      Boolean(visSeal.length || visFood.length), allSeal.length > 0 || byGod(['食神']).length > 0,
      visSeal.length ? `明透${fmtOcc(visSeal)}化官杀` : visFood.length ? `明透${fmtOcc(visFood)}制杀` : '原局未见明透合清或化杀之字');
  }

  const monthGod = pillars.month.hiddenStems[0]?.tenGod;
  if (!isSpecial && (visXiao.length || monthGod === '偏印') && hasFood) {
    addConflict('unseatingFood', `${fmtOcc(visXiao) || '月令偏印'}克制${food}`, visWealth.length > 0, allWealth.length > 0,
      visWealth.length ? `明透${fmtOcc(visWealth)}制枭护食`
        : allWealth.length ? `仅${fmtOcc(allWealth, 2)}暗藏未透，救应力弱` : '全盘无财星制枭');
  }
  const metalWaterShangGuanExempt = pillars.day.stemElement === '金' && pillars.month.branchElement === '水';
  if (!isSpecial && !metalWaterShangGuanExempt && hasHurt && hasOfficer) {
    addConflict('hurtingOfficer', `${hurt}直克${officer}`, Boolean(visWealth.length || visSeal.length),
      Boolean(allWealth.length || allSeal.length),
      visWealth.length ? `明透${fmtOcc(visWealth)}通关` : visSeal.length ? `明透${fmtOcc(visSeal)}制伤护官` : '原局缺明透财印解救');
  }
  if (!isSpecial && isStrong && visSeal.length >= 2 && (monthGod === '正印' || monthGod === '偏印')) {
    addConflict('excessResource', `${fmtOcc(visSeal)}叠透兼月令印星当权，印重反晦日主`,
      Boolean(visWealth.length || visOutput.length), Boolean(allWealth.length || allOutput.length),
      visWealth.length ? `明透${fmtOcc(visWealth)}疏印` : visOutput.length ? `明透${fmtOcc(visOutput)}泄秀`
        : `仅支藏${fmtOcc([...allWealth, ...allOutput], 2) || '极微'}待岁运引透`);
  }
  if (!isSpecial && !isStrong && visWealth.length && allSeal.length && (visSeal.length || ordPat.includes('印'))) {
    addConflict('wealthResource', `${fmtOcc(visWealth)}克损${fmtOcc(visSeal) || '印根'}`,
      Boolean(visComp.length || visOfficer.length || visKiller.length), byGod(['比肩', '劫财', '正官', '七杀']).length > 0,
      visComp.length ? `明透${fmtOcc(visComp)}护印`
        : visOfficer.length ? `明透${fmtOcc(visOfficer)}通关`
          : visKiller.length ? `明透${fmtOcc(visKiller)}通关`
            : '原局缺明透比劫或官杀护印');
  }

  const priority = mainPat === '金神格' && patternOverview.source === '外格优先条件模型' ? 'jinShen'
    : isSpecial ? 'special' : usefulGod.tradeoffAnalysis?.synthesis?.includes('冬夏急候先顾调候') ? 'climate'
    : conflictChains.some((chain) => chain.rescueStatus !== '原局明透已救') ? 'unrescued' : 'ordinary';
  const layerPriority = fillTemplate(tables.priority[priority], {
    main: mainPat, ordinary: ordPat, favorable: usefulGod.favorableWuxing.join('、'), strength: strength.status,
  });

  const specialPatterns = detectBaziSpecialPatterns(pillars, strength);

  return {
    primaryPattern: mainPat,
    primarySource: patternOverview.source,
    synergies,
    conflictChains,
    specialPatterns,
    layerPriority,
  };
}

export function formatPatternRelations(
  res: PatternRelationsResult,
  options?: { compact?: boolean },
): string {
  const synergies = res.synergies.map(({ name, relation, evidence, condition }) =>
    `「${name}」[${relation}]（${evidence}；成立/维持条件：${condition}）`);
  const specials = res.specialPatterns.map(({ name, breakingFactors, status, basis, guidance }) => {
    const broken = breakingFactors.length ? `，破格：${breakingFactors.join('、')}` : '';
    return options?.compact ? `${name}（${status}${broken}）` : `${name}（${status}；${basis}${broken}；要点：${guidance}）`;
  });
  const chains = res.conflictChains.map(({ conflict, target, remedyNeeded, rescueStatus, evidence }) =>
    `「${conflict}」→ 病灶：${target}｜需药：${remedyNeeded}｜状态：${rescueStatus}（${evidence}）`);
  const details = kvLines([
    ['格局协同与兼带关系', synergies.length ? synergies.join('；') : options?.compact ? undefined : '以单一主格清纯运作，未见显著兼格叠加。'],
    ['兼带外象与特格核验', specials.length ? `${specials.join('；')}。` : undefined],
    ['破格因子与救应链', chains.length ? chains.join('；') : options?.compact ? undefined : '原局未见显著破格交战链条，格局气机相对清顺。'],
  ]);
  return [`主格定位：${res.primaryPattern}（来源：${res.primarySource}）`, `层级优先级：${res.layerPriority}`, ...details].join('\n');
}
