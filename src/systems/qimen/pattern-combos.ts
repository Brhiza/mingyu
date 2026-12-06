import catalog from './data/pattern-combos-catalog.json';
import namedRules from './data/combo-names.json';
import { stemPressureRules } from './data/combo-lookups.json';
import { matchRules } from '../shared/declarative';
import { pushBoardCombos } from './combo-board';
import { pushStrategicDirectionCombos, pushXingDeKaiHeCombo } from './combo-directions';
import { emit, type ComboRuleName } from './combo-matcher';
// 复合格局根据同一盘面和经典格局命中，不生成旧版内部评分。
import type { QimenBranchPalace, QimenJiuGongGe } from './types';
import type { ClassicPattern } from './classic-patterns';
import { getTianPanStems, inspectQimenPalaceObstructions } from './palace';
import { indexQimenPalaces, type QimenPalaceIndex } from './palace-index';

const auspiciousDoors = new Set(catalog.auspiciousDoors);
const difficultDoors = new Set(catalog.difficultDoors);
const supportiveGods = new Set(catalog.supportiveGods);
const difficultGods = new Set(catalog.difficultGods);

export interface QimenPatternCombo {
  key: string;
  name: string;
  tone: 'super-good' | 'super-bad' | 'mixed';
  summary: string;
  palace?: number;
  sources: string[];
}

export interface PatternComboContext {
  classicPatterns?: ClassicPattern[];
  patternTags?: string[];
  voidPalaces?: QimenBranchPalace[];
  horseStar?: QimenBranchPalace;
  activeGanZhi?: string;
  zhiFu?: string;
  zhiShi?: string;
  dayGanZhi?: string;
  yearBranch?: string;
  dayStem?: string;
  dayBranch?: string;
  monthBranch?: string;
  solarTerm?: string;
  actualSolarTerm?: string;
  epoch?: string;
  hourGanZhi?: string;
  hourStem?: string;
  hourBranch?: string;
  jiuGongGe: QimenJiuGongGe[];
}

export type BoardComboContext = PatternComboContext & { palaces: QimenPalaceIndex };
type IndexedComboContext = BoardComboContext & { patterns: ReturnType<typeof indexClassicPatterns> };

function hasTag(tags: string[], tag: string): boolean {
  return tags.some((item) => item === tag || item.includes(tag));
}

function getPalaceName(index: QimenPalaceIndex, palace: number): string {
  return index.byGong[palace]?.name || `${palace}宫`;
}

function getPalace(index: QimenPalaceIndex, palace?: number): QimenJiuGongGe | undefined {
  return palace ? index.byGong[palace] : undefined;
}

function hasDoorGodCombo(
  palace: QimenJiuGongGe | undefined,
  doors: ReadonlySet<string>,
  gods: ReadonlySet<string>,
): palace is QimenJiuGongGe {
  if (!palace) return false;
  return doors.has(palace.renPan.door) && gods.has(palace.shenPan.god);
}

function getDoorGodSource(palace: QimenJiuGongGe): string {
  return `${palace.renPan.door}、${palace.shenPan.god}`;
}

function isMenPoTagForPalace(tag: string, palace: QimenJiuGongGe): boolean {
  return tag.startsWith('门迫') && tag.includes(`（${palace.name}`);
}

function pushPalaceCombos(ctx: IndexedComboContext, out: QimenPatternCombo[]): void {
  const { byPalace } = ctx.patterns;
  const voidGongs = new Set(ctx.voidPalaces?.map((item) => item.palace));

  for (const [palace, list] of byPalace.entries()) {
    const palaceName = getPalaceName(ctx.palaces, palace);
    // 得使临吉门包含同宫的得使本格，聚气计数只取一次。
    const names = new Set(list.map((pattern) => pattern.name));
    const goodPatterns: ClassicPattern[] = [];
    const badPatterns: ClassicPattern[] = [];
    for (const pattern of list) {
      if (pattern.tone === 'bad') badPatterns.push(pattern);
      if (pattern.tone !== 'good') continue;
      if (pattern.key.startsWith('pattern:deShiPlusGoodDoor:') && names.has(pattern.name.replace('临吉门', ''))) continue;
      goodPatterns.push(pattern);
    }
    const palaceIsVoid = voidGongs.has(palace);

    if (palaceIsVoid && goodPatterns.length > 0 && badPatterns.length === 0) {
      out.push(emit("goodVoid", [palace, palaceName], goodPatterns.map((pattern) => pattern.name), { palace }));
    }

    if (list.length < 2) continue;

    if (goodPatterns.length >= 3 && badPatterns.length === 0 && !palaceIsVoid) {
      out.push(emit("triGood", [palace, palaceName, goodPatterns.length], goodPatterns.map((pattern) => pattern.name), { palace }));
    }

    if (badPatterns.length >= 3 && goodPatterns.length === 0) {
      out.push(emit("triBad", [palace, palaceName, badPatterns.length], badPatterns.map((pattern) => pattern.name), { palace }));
    }

    if (goodPatterns.length > 0 && badPatterns.length > 0) {
      out.push(emit("mixed", [palace, palaceName], [...goodPatterns, ...badPatterns].map((pattern) => pattern.name), { palace }));
    }
  }
}

type PatternGroups = Map<string, ClassicPattern[]>;
const nineEscapes = new Set(['天遁', '地遁', '人遁', '神遁', '鬼遁', '风遁', '云遁', '龙遁', '虎遁']);
const returnPatterns = new Set(catalog.returnPatterns);
const yunvPatterns = new Set(catalog.yunvPatterns);

function indexClassicPatterns(patterns: readonly ClassicPattern[]) {
  const names = new Set<string>();
  const byName: PatternGroups = new Map();
  const byPalace = new Map<number, ClassicPattern[]>();
  const badNames: string[] = [];
  const blockedQi: string[] = [];
  const dunAndReturn: string[] = [];
  const yunvAndDun: string[] = [];
  const deShi: ClassicPattern[] = [];
  let hasGoodDun = false;
  for (const pattern of patterns) {
    const { name, palace, tone } = pattern;
    names.add(name);
    const goodDun = nineEscapes.has(name) && tone === 'good';
    if (goodDun || returnPatterns.has(name)) dunAndReturn.push(name);
    if (goodDun) hasGoodDun = true;
    if (yunvPatterns.has(name)) yunvAndDun.push(name);
    if (name.endsWith('奇得使')) deShi.push(pattern);
    if (tone === 'bad') {
      badNames.push(name);
      if (name.includes('奇')) blockedQi.push(name);
    }
    if (!palace) continue;
    const matches = byName.get(name);
    if (matches) matches.push(pattern);
    else byName.set(name, [pattern]);
    const placements = byPalace.get(palace);
    if (placements) placements.push(pattern);
    else byPalace.set(palace, [pattern]);
  }
  return { names, byName, byPalace, badNames, blockedQi, dunAndReturn, yunvAndDun, deShi, hasGoodDun };
}

type NamedCondition = {
  id: ComboRuleName;
  all?: string[];
  any?: string[];
  tag?: string;
  requiresGoodDun?: boolean;
  requiresBad?: boolean;
  requiresHorse?: boolean;
  sources?: 'blockedQi' | 'dunAndReturn' | 'yunvAndDun' | 'badNames';
};

function compileNamedRules(rows: NamedCondition[]) {
  return rows.map(({ id, all, any, tag, requiresGoodDun, requiresBad, requiresHorse, sources }) => ({
    when: ({ patterns, patternTags, horseStar }: IndexedComboContext) =>
      (!all || all.every((name) => patterns.names.has(name))) &&
      (!any || any.some((name) => patterns.names.has(name))) &&
      (!tag || hasTag(patternTags ?? [], tag)) &&
      (!requiresGoodDun || patterns.hasGoodDun) &&
      (!requiresBad || patterns.badNames.length > 0) &&
      (!requiresHorse || Boolean(horseStar)),
    produce: ({ patterns }: IndexedComboContext) =>
      emit(id, [], sources && (tag ? [tag, ...patterns[sources]] : patterns[sources])),
  }));
}

const initialRules = compileNamedRules(namedRules.initial as NamedCondition[]);
const afterBaihu = compileNamedRules(namedRules.afterBaihu as NamedCondition[]);
const afterDingRen = compileNamedRules(namedRules.afterDingRen as NamedCondition[]);
const withHorse = compileNamedRules(namedRules.withHorse as NamedCondition[]);

function pushDoorCombos(
  patternName: keyof typeof namedRules.doors,
  { palaces, patterns }: IndexedComboContext,
  out: QimenPatternCombo[],
) {
  for (const pattern of patterns.byName.get(patternName) ?? []) {
    const palace = getPalace(palaces, pattern.palace);
    if (!palace) continue;
    const door = palace.renPan.door;
    const rule = namedRules.doors[patternName].find(({ doors }) => doors.includes(door));
    if (!rule) continue;
    out.push(emit("doorPattern",
               [rule.key, palace.gong, rule.name, palace.name, patternName, door, rule.detail],
               [patternName, palace.name + door],
               { palace: palace.gong },
             ));
  }
}

function pushNamedCombos(ctx: IndexedComboContext, out: QimenPatternCombo[]): void {
  const tags = ctx.patternTags ?? [];
  const { byName, deShi } = ctx.patterns;
  out.push(...matchRules(ctx, initialRules));

  const baihuPatterns = byName.get('白虎猖狂');
  const baihuBad = baihuPatterns?.find((pattern) =>
    hasDoorGodCombo(getPalace(ctx.palaces, pattern.palace), difficultDoors, difficultGods));
  if (baihuBad) {
    const palace = getPalace(ctx.palaces, baihuBad.palace);
    out.push(emit("baihuPlusKill", [palace?.name || ''], ['白虎猖狂', palace ? getDoorGodSource(palace) : '凶门凶神'], { palace: baihuBad.palace }));
  }

  pushDoorCombos('白虎猖狂', ctx, out);

  out.push(...matchRules(ctx, afterBaihu));
  pushDoorCombos('丁壬化木', ctx, out);
  out.push(...matchRules(ctx, afterDingRen));

  const menPoBadPalace = ctx.jiuGongGe.find(
    (palace) =>
      hasDoorGodCombo(palace, difficultDoors, difficultGods) &&
      tags.some((tag) => isMenPoTagForPalace(tag, palace)),
  );
  if (menPoBadPalace) {
    out.push(emit("menpoPlusBad", [menPoBadPalace.name], ['门迫', getDoorGodSource(menPoBadPalace)], { palace: menPoBadPalace.gong }));
  }

  const luckyQi = deShi.find((pattern) =>
    hasDoorGodCombo(getPalace(ctx.palaces, pattern.palace), auspiciousDoors, supportiveGods));
  if (luckyQi) {
    const palace = getPalace(ctx.palaces, luckyQi.palace);
    out.push(emit("luckPlusQi", [palace?.name || ''], [palace ? getDoorGodSource(palace) : '吉门吉神', luckyQi.name], { palace: luckyQi.palace }));
  }

  out.push(...matchRules(ctx, withHorse));

  const wu = ctx.palaces.byHeavenStem.戊;
  const ji = ctx.palaces.byHeavenStem.己;
  for (const [name, id, shengMenId] of namedRules.palacePatterns) {
    for (const pattern of byName.get(name) ?? []) {
      const palace = getPalace(ctx.palaces, pattern.palace);
      if (!palace) continue;
      const placement = { palace: palace.gong };
      const values = [palace.gong, palace.name];
      out.push(emit(id as ComboRuleName, values, undefined, placement));
      if (shengMenId && palace.renPan.door === '生门') {
        out.push(emit(shengMenId as ComboRuleName, values, undefined, placement));
      }
      if (id === 'tengsheYaoyaoHold' && wu && ji) {
        out.push(emit('tengsheMoveWuJi', [palace.gong, wu.gong, ji.gong, palace.name, wu.name, ji.name],
          undefined, placement));
      }
    }
  }
}

const stemPressureByName: Partial<Record<string, { palaces: number[] }>> = stemPressureRules;

function qualifyAuspiciousCombo(combo: QimenPatternCombo, ctx: IndexedComboContext): QimenPatternCombo {
  if (combo.tone !== 'super-good') return combo;
  const { byGong, byDoor, byGod, byStar } = ctx.palaces;
  const participants = combo.palace !== undefined ? [byGong[combo.palace]]
    : combo.key === 'combo:sanShengDi' ? [ctx.zhiFu ? byStar[ctx.zhiFu] : undefined, byGod.九天, byDoor.生门]
    : combo.sources.flatMap((name) => (ctx.patterns.byName.get(name) ?? []).map((pattern) => getPalace(ctx.palaces, pattern.palace)));

  const restraints: string[] = [];
  for (const palace of new Set(participants)) {
    if (!palace) continue;
    const { gong, name } = palace;
    const { doorPressure, punishments, tombs } = inspectQimenPalaceObstructions(palace);
    const facts = new Set((ctx.patterns.byPalace.get(gong) ?? []).filter(({ tone }) => tone === 'bad').map((pattern) => pattern.name));
    if (doorPressure || ctx.patternTags?.some((tag) => isMenPoTagForPalace(tag, palace))) facts.add('门迫');
    for (const stem of punishments) facts.add(`${stem}击刑`);
    for (const { stem } of tombs) {
      const label = stem === '乙' ? '日奇' : stem === '丙' ? '月奇' : stem === '丁' ? '星奇' : stem;
      facts.add(`${label}入墓`);
    }
    for (const stem of getTianPanStems(palace)) {
      if (stemPressureByName[stem]?.palaces.includes(gong)) facts.add(`奇仪受制（${stem}）`);
    }
    if (ctx.voidPalaces?.some((item) => item.palace === gong)) facts.add('旬空');
    if (facts.size) restraints.push(`${name}同宫见${[...facts].join('、')}`);
  }
  if (!restraints.length) return combo;
  return { ...combo, tone: 'mixed', summary: `${combo.summary}${restraints.join('；')}，叠加吉意受制。`,
    sources: [...combo.sources, ...restraints] };
}

export function detectQimenPatternCombos(context: PatternComboContext, palaces = indexQimenPalaces(context.jiuGongGe)): QimenPatternCombo[] {
  const ctx = { ...context, palaces, patterns: indexClassicPatterns(context.classicPatterns ?? []) };
  const out: QimenPatternCombo[] = [];
  pushPalaceCombos(ctx, out);
  pushNamedCombos(ctx, out);
  pushXingDeKaiHeCombo(ctx, out);
  pushBoardCombos(ctx, out);
  pushStrategicDirectionCombos(ctx, out);

  const seen = new Set<string>();
  return out.filter((combo) => {
    if (seen.has(combo.key)) return false;
    seen.add(combo.key);
    return true;
  }).map((combo) => qualifyAuspiciousCombo(combo, ctx));
}
