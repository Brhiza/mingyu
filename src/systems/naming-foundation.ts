import { inputError } from '../core/domain-error-base';
import tables from './data/naming-foundation.json';
import { getElementRelation, KE_MAP, SHENG_MAP } from './ganzhi-foundation';
import type { z } from 'zod';
import type { chineseNameInput } from '../schemas/index';
import type { CharacterDetail } from './characters';
import type { CharacterIndexLoader, CharacterShardLoader } from '../data/loaders/character-data';
import type { StaticDatasetLoader } from '../data/loaders/static-data';
import { characterDetails } from './characters';
import { formatBeijingWindow } from './prompt-format';
import { formatPromptInstant } from './shared/fixed-offset-time';
import numerology from './number-numerology.json';
import shuli81 from '../data/characters/shuli-81.json';
import sancaiData from '../data/characters/sancai.json';
import surnameReadings from '../data/characters/surname-readings.json';
import {
  allNameReadings,
  baseNameReading,
  detectToneCategory,
  evaluatePhoneticsAndForm,
  extractNamingDefinition,
  firstNameReading,
  nameReading,
  nameReadingTones,
} from './naming-phonetics';

export {
  allNameReadings,
  baseNameReading,
  detectToneCategory,
  evaluatePhoneticsAndForm,
  extractNamingDefinition,
  firstNameReading,
  nameReading,
  nameReadingTones,
} from './naming-phonetics';

const numerologyIndex = (value: number) => value > 81 ? (value - 2) % 80 + 1 : value - 1;

/** 多字测字辅助计算：总康熙笔画 81 数理、逐字五行生克链与同偏旁检测。 */
export function summarizeMultiCharNumerology(
  items: ReadonlyArray<{ char: string; kangxiStrokes: number; wuxing?: string | null; radical?: string | null }>,
): string {
  if (items.length < 2) return '';
  const totalStrokes = items.reduce((sum, item) => sum + item.kangxiStrokes, 0);
  const idx = numerologyIndex(totalStrokes) + 1;
  const entry = numeral[idx - 1] as { level?: string; title?: string; fortune?: string } | undefined;
  const shuliText = entry ? `总康熙笔画 ${totalStrokes} 画（81数理第${idx}数·${entry.level ?? entry.fortune ?? ''}${entry.title ? `「${entry.title}」` : ''}）` : `总康熙笔画 ${totalStrokes} 画`;
  const wxPairs: string[] = [];
  for (let i = 0; i < items.length - 1; i++) {
    const a = items[i]!;
    const b = items[i + 1]!;
    if (!a.wuxing || !b.wuxing) continue;
    const rel = a.wuxing === b.wuxing
      ? '比和'
      : generates[a.wuxing] === b.wuxing
        ? '相生'
        : generates[b.wuxing] === a.wuxing
          ? '被生'
          : controls[a.wuxing] === b.wuxing
            ? '相克'
            : controls[b.wuxing] === a.wuxing
              ? '被克'
              : '中和';
    wxPairs.push(`${a.char}(${a.wuxing})→${b.char}(${b.wuxing})[${rel}]`);
  }
  const radCounts = new Map<string, string[]>();
  for (const item of items) {
    if (!item.radical) continue;
    const list = radCounts.get(item.radical) ?? [];
    list.push(item.char);
    radCounts.set(item.radical, list);
  }
  const dupRadicals = [...radCounts.entries()].filter(([, cs]) => cs.length >= 2).map(([rad, cs]) => `${cs.join('')}同「${rad}」旁`);
  return [
    shuliText,
    wxPairs.length ? `逐字五行流转：${wxPairs.join('、')}` : '',
    dupRadicals.length ? `部首呼应：${dupRadicals.join('、')}` : '',
  ].filter(Boolean).join('；');
}

type Birth = z.infer<typeof chineseNameInput>['birth'];
type BirthRange = z.infer<typeof chineseNameInput>['birthRange'];
const elements = tables.elements;
const generates: Record<string, string> = SHENG_MAP;
const controls: Record<string, string> = KE_MAP;
const { overrides, ...number81 } = shuli81;
const namingNumerologyOverrides: Readonly<Record<number, { poem?: string; keywords?: string }>> = overrides;
const numeral = [...numerology.map((entry, index) => ({ ...entry, ...namingNumerologyOverrides[index + 1] })), number81];
const sancai = sancaiData as Record<string, { combo: string; tian_ren: string; ren_di: string; level: string; text: string }>;
const surnames = surnameReadings as Record<string, string>;
const compoundReadings: Record<string, string[]> = tables.compoundReadings;
export const COMPOUND_SURNAMES = Object.freeze(Object.keys(compoundReadings));
const compoundSurnameSet = new Set<string>(COMPOUND_SURNAMES);
const COMPOUND_SURNAME_TRAD_TO_SIMP: Record<string, string> = tables.COMPOUND_SURNAME_TRAD_TO_SIMP;

function normalizeSurname(chars: readonly string[]) {
  return chars.map((char) => COMPOUND_SURNAME_TRAD_TO_SIMP[char] ?? char).join('');
}

export function getSurnameReading(surname: readonly string[], index: number, simplifiedChar?: string) {
  const key = normalizeSurname(surname);
  return surname.length === 1 ? surnames[key] ?? surnames[simplifiedChar ?? key] : compoundReadings[key]?.[index];
}

/** Split a Chinese full name into surname and given name, auto-detecting compound surnames when length is omitted. */
export function splitSurname(fullName: string, explicitLength?: 1 | 2) {
  const chars = [...fullName.trim()];
  let surnameLength: 1 | 2 = explicitLength ?? 1;
  if (explicitLength === undefined && chars.length >= 3) {
    const prefix = normalizeSurname(chars.slice(0, 2));
    if (compoundSurnameSet.has(prefix)) surnameLength = 2;
  }
  return {
    chars,
    surnameLength,
    surname: chars.slice(0, surnameLength).join(''),
    given: chars.slice(surnameLength).join(''),
  };
}

const levelScores: Record<string, number> = tables.levelScores;

function fiveGridOperands(s: readonly number[], g: readonly number[]) {
  const waiOperands = [...(s.length === 1 ? [1] : s.slice(0, -1)), ...(g.length === 1 ? [1] : g.slice(1))];
  return [
    { key: 'tian', name: '天格', operands: s.length === 1 ? [s[0], 1] : s, rule: s.length === 1 ? '单姓笔画加一' : '复姓两字笔画相加' },
    { key: 'ren', name: '人格', operands: [s.at(-1)!, g[0]], rule: '姓氏末字与名字首字笔画相加' },
    { key: 'di', name: '地格', operands: g.length === 1 ? [g[0], 1] : g, rule: g.length === 1 ? '单字名笔画加一' : g.length === 2 ? '名字两字笔画相加' : '名字笔画相加' },
    { key: 'wai', name: '外格', operands: waiOperands, rule: s.length <= 2 && g.length <= 2 ? '取姓氏外侧与名字外侧笔画，单姓或单字名一侧以一补位' : '取总格减去人格后的外围笔画，单姓或单字名一侧以一补位' },
    { key: 'zong', name: '总格', operands: [...s, ...g], rule: '姓名全部汉字笔画相加' },
  ] as const;
}

const sumStrokes = (operands: readonly number[]) => operands.reduce((sum, n) => sum + n, 0);

const gridLevels = numeral.map(({ level }) => levelScores[level] ?? 0);
const gridScore = (num: number) => gridLevels[numerologyIndex(num)] ?? 0;
const sancaiScores = elements.map((tian) => elements.map((ren) =>
  elements.map((di) => (levelScores[sancai[tian + ren + di]?.level ?? ''] ?? 0) * 3)));

function scoreGrids(sancaiLayer: number[][], ren: number, di: number, wai: number, zong: number) {
  return (sancaiLayer?.[ren % 10]?.[di % 10] ?? 0) + gridScore(ren) * 2 + gridScore(di) * 2 + gridScore(zong) * 2 + gridScore(wai);
}

/** 以有序笔画组合缓存同一姓氏的评分。复姓、单字补位和外格都沿用正式出盘公式。 */
export function createSurnameStrokeScorer(s: readonly number[]) {
  const surname = [...s];
  const byFirst = new Map<number, Map<number | undefined, number>>();
  return (first: number, second?: number) => {
    let scores = byFirst.get(first);
    if (!scores) byFirst.set(first, scores = new Map());
    const cached = scores.get(second);
    if (cached !== undefined) return cached;
    const score = evaluateStrokeScore(surname, second === undefined ? [first] : [first, second]);
    scores.set(second, score);
    return score;
  };
}

/** Score Wuge and Sancai auspiciousness for a surname + given-name stroke combination. */
export function evaluateStrokeScore(s: readonly number[], g: readonly number[]): number {
  const [tian, ren, di, wai, zong] = fiveGridOperands(s, g).map(({ operands }) => sumStrokes(operands));
  return scoreGrids(sancaiScores[tian % 10], ren, di, wai, zong);
}

export async function birthForNaming(birth: Birth, range?: BirthRange, staticDataset?: StaticDatasetLoader, rules?: z.infer<typeof chineseNameInput>['baziRules']) {
  if (!birth && !range) return null;
  if (birth && range) throw inputError('出生资料与出生范围不能同时提供。', 'birthRange');
  const { calculateBaziIndependentData } = await import('./bazi/data');
  const data = await calculateBaziIndependentData({
    birth, birthRange: range, rules: { ...rules, includeExtraPalaces: false },
  }, staticDataset ? { staticDataset } : undefined);
  const positions = ['year', 'month', 'day', 'hour'] as const;
  const describe = (chart: Pick<NonNullable<typeof data.chart>, 'pillars' | 'strength' | 'patternOverview' | 'usefulBaseline' | 'usefulGod'>) => ({
    pillars: positions.map((key) => chart.pillars[key].ganZhi), strength: chart.strength.status,
    pattern: chart.patternOverview.pattern, favorable: chart.usefulBaseline.favorable,
    unfavorable: chart.usefulBaseline.unfavorable, rule: chart.usefulBaseline.rule,
    usefulGod: {
      status: chart.usefulGod.incrementStatus,
      primaryReason: chart.usefulGod.primaryReason,
      useful: chart.usefulGod.useful,
      avoid: chart.usefulGod.avoid,
      favorable: chart.usefulGod.favorableWuxing,
      unfavorable: chart.usefulGod.unfavorableWuxing,
    },
  });
  const segments = data.chart ? [{ ...describe(data.chart), timezone: data.chart.basis.timezone, start: null, end: null }]
    : data.unknown!.segments.map((segment) => ({ ...describe(segment), timezone: segment.timezone, start: new Date(segment.startTimestamp).toISOString(), end: new Date(segment.endTimestamp).toISOString() }));
  if (!segments.length) throw inputError('出生范围没有可用候选。', 'birthRange');
  const stable = segments[0].favorable.filter((element) => segments.every((segment) => segment.favorable.includes(element)));
  const conditional = [...new Set(segments.flatMap((segment) => segment.favorable))].filter((element) => !stable.includes(element));
  const stableUsefulGod = segments[0].usefulGod.favorable.filter((element) => segments.every((segment) => segment.usefulGod.favorable.includes(element)));
  const conditionalUsefulGod = [...new Set(segments.flatMap((segment) => segment.usefulGod.favorable))].filter((element) => !stableUsefulGod.includes(element));
  const timeBasis = data.chart ? { kind: 'exact' as const, ...data.chart.basis }
    : range ? { kind: 'window' as const, startTimestamp: data.unknown!.source.startTimestamp, endTimestamp: data.unknown!.source.endTimestamp, excludedSeconds: data.unknown!.source.excludedSeconds }
      : { kind: 'range' as const, solarDate: data.unknown!.source.solarDate, startTimestamp: data.unknown!.source.startTimestamp, endTimestamp: data.unknown!.source.endTimestamp, excludedSeconds: data.unknown!.source.excludedSeconds };
  return { input: birth ?? null, ...(range ? { rangeInput: range } : {}), precision: data.chart ? 'exact' as const : 'range' as const, timeBasis, segments, stableFavorable: stable, conditionalFavorable: conditional, stableUsefulGod, conditionalUsefulGod,
    limitation: '所列基础方向为旺衰和格局模型的基础取向，不等于最终喜用；另附综合调候与病药的用神裁定参考。未知时辰的各候选不得当作确定出生时间。' };
}

export function resolveNamingPreferences(explicit: string[] | undefined, birth: Awaited<ReturnType<typeof birthForNaming>>) {
  if (explicit?.length) {
    return { preference: { stable: [...explicit], conditional: [], source: '用户指定' }, manualOverride: true };
  }
  if (!birth) {
    return { preference: { stable: [], conditional: [], source: '未指定' }, manualOverride: false };
  }
  const hasUsefulGod = birth.stableUsefulGod.length > 0 || birth.conditionalUsefulGod.length > 0;
  const preference = hasUsefulGod
    ? { stable: birth.stableUsefulGod, conditional: birth.conditionalUsefulGod, source: '出生条件模型' }
    : { stable: birth.stableFavorable, conditional: birth.conditionalFavorable, source: '出生条件模型' };
  return { preference, manualOverride: false };
}

export function namingPreferences(explicit: string[] | undefined, birth: Awaited<ReturnType<typeof birthForNaming>>) {
  return resolveNamingPreferences(explicit, birth).preference;
}

export async function namingDetails(
  chars: string[],
  loadShard?: CharacterShardLoader,
  loadIndex?: CharacterIndexLoader,
) {
  const map = await characterDetails(chars, loadShard, loadIndex);
  const missing = chars.filter((char) => !map[char]);
  if (missing.length) throw inputError(`姓名用字暂未收录在字典中：${[...new Set(missing)].join('、')}。`, 'fullName');
  return map as Record<string, CharacterDetail>;
}

const gridRoles = tables.gridRoles;

export function nameStructure(surname: string, given: string, map: Record<string, CharacterDetail>, preferred: string[], conditional: string[]) {
  const surnameChars = [...surname], givenChars = [...given];
  const s = surnameChars.map((char) => map[char].kangxiStrokes), g = givenChars.map((char) => map[char].kangxiStrokes);
  const rawGrids = { tian: 0, ren: 0, di: 0, wai: 0, zong: 0 };
  const grids: Record<string, { num: number; wuxing: string; role: string } & Partial<typeof numeral[number]>> = {};
  const gridDerivations = fiveGridOperands(s, g).map((item) => {
    const value = sumStrokes(item.operands);
    rawGrids[item.key] = value;
    grids[item.key] = { num: value, wuxing: elements[value % 10], role: gridRoles[item.key], ...numeral[numerologyIndex(value)] };
    return { ...item, value, expression: `${item.operands.join(' + ')} = ${value}` };
  });
  const positions = (['tian', 'ren', 'di'] as const).map((key, index) => {
    const value = rawGrids[key], name = ['天格', '人格', '地格'][index], tail = value % 10, element = elements[tail];
    return { name, value, tail, element, explanation: `${name}${value}，尾数${tail}属${element}` };
  });
  const relation = (a: typeof positions[number], b: typeof positions[number]) => {
    const kind = a.element === b.element ? '同' : getElementRelation(a.element, b.element);
    const reverse = kind === '被生' || kind === '被克', from = reverse ? b : a, to = reverse ? a : b, verb = kind === '生' || kind === '被生' ? '生' : '克';
    return { left: a.name, right: b.name, relation: kind, explanation: kind === '同' ? `${a.name}与${b.name}同属${a.element}` : `${from.name}${from.element}${verb}${to.name}${to.element}` };
  };
  const combo = positions.map((item) => item.element).join('');
  const chars = surnameChars.map((char, index) => {
    const item = map[char];
    const surnameReading = getSurnameReading(surnameChars, index, item.simplified);
    return { ...item, char, isSurname: true, ...(surnameReading ? { surnameReading } : {}) };
  });
  chars.push(...givenChars.map((char) => ({ ...map[char], char, isSurname: false })));
  return { surname, given, chars,
    rawGrids, gridDerivations, grids, sancai: { ...sancai[combo] }, sancaiEvidence: { combo, positions, relations: [relation(positions[0], positions[1]), relation(positions[1], positions[2])], rule: '三才依次取天格、人格、地格；尾数一二属木、三四属火、五六属土、七八属金、九零属水。' },
    preferredElements: [...preferred], conditionalPreferredElements: [...conditional],
    elementMatches: givenChars.filter((char) => map[char].wuxing && preferred.includes(map[char].wuxing!)),
    conditionalElementMatches: givenChars.filter((char) => map[char].wuxing && conditional.includes(map[char].wuxing!)) };
}

export function nameCharacterFacts(
  item: ReturnType<typeof nameStructure>['chars'][number],
  options?: { concise?: boolean },
) {
  const reading = nameReading(item);
  const tone = new Set(allNameReadings(reading).map(detectToneCategory)).size > 1 ? `分读${nameReadingTones(item).join('；')}（平仄组合按首读暂计，姓名实际读音待核）` : detectToneCategory(reading);
  const rawFullDef = item.definition ? item.definition.replace(/^（[\u4e00-\u9fff]{1,4}）；\s*/u, '') : '';
  const defText = options?.concise
    ? extractNamingDefinition(item.definition, Boolean(item.isSurname))
    : (rawFullDef ? rawFullDef.split('；').slice(0, 4).join('；') : '待考').replace(/。；/g, '。');
  const strokeSummary = `${item.simplifiedStrokes == null ? '简体笔画待考' : '简' + item.simplifiedStrokes + '画'}/康熙${item.kangxiStrokes}画`;
  const glossPart = options?.concise && item.isSurname ? '' : `；义：${defText}`;
  return `${item.isSurname ? '姓' : '名'}字「${item.char}」：${item.pinyin ?? '读音待考'}${'surnameReading' in item && item.surnameReading ? `（姓氏读音${item.surnameReading}）` : ''}，${tone}，部首「${item.radical ?? '待考'}」，${item.structure ?? '待考'}，${strokeSummary}，五行${item.wuxing ?? '待考'}${glossPart}${item.readingNote ? `\n音义说明：${item.readingNote}` : ''}${item.strokeNote ? `\n笔画说明：${item.strokeNote}` : ''}`;
}
export function nameFacts(
  analysis: ReturnType<typeof nameStructure>,
  includeCharacters = true,
  options?: { seenSancai?: Set<string> },
) {
  const pf = evaluatePhoneticsAndForm(analysis.chars);
  const structures = analysis.chars.map((c) => c.structure ?? '待考').join('–');
  const gridsLine = includeCharacters
    ? analysis.gridDerivations.map((item) => { const grid = analysis.grids[item.key]; return `${item.name}：${grid.num}（${grid.role}·${grid.wuxing}·${grid.poem}·${grid.level}），${grid.keywords}。`; }).join('\n')
    : `康熙五格：${analysis.gridDerivations.map((item) => { const grid = analysis.grids[item.key]; return `${item.name}${grid.num}（${grid.wuxing}·${grid.level}）`; }).join('；')}。`;
  const hasAnyElementGoal = analysis.preferredElements.length > 0 || analysis.conditionalPreferredElements.length > 0 || analysis.elementMatches.length > 0 || analysis.conditionalElementMatches.length > 0;
  const elemMatchLine = hasAnyElementGoal
    ? `所选五行对应字：${analysis.elementMatches.join('、') || '无'}${analysis.conditionalPreferredElements.length || analysis.conditionalElementMatches.length ? `；条件方向对应字：${analysis.conditionalElementMatches.join('、') || '无'}` : ''}。`
    : '';
  const combo = analysis.sancaiEvidence.combo;
  const firstSancai = !options?.seenSancai || !options.seenSancai.has(combo);
  options?.seenSancai?.add(combo);
  const sancaiDesc = firstSancai ? `${analysis.sancai.level}：${analysis.sancai.text}` : `${analysis.sancai.level}·释义同前`;
  const soundTag = pf.soundWarnings.length ? pf.soundWarnings.join('/') : pf.toneLabel;
  const formTag = pf.formWarnings.length ? `·${pf.formWarnings.join('/')}` : '';
  return [includeCharacters ? `姓名：${analysis.surname}${analysis.given}` : `姓名：${analysis.surname}${analysis.given}（平仄${pf.tonePattern}·${soundTag}；${pf.simplifiedLabel}${formTag}；结构${structures}）。`,
    ...(includeCharacters ? analysis.chars.map((c) => nameCharacterFacts(c)) : []),
    gridsLine,
    `三才：${combo}（${sancaiDesc}）`,
    elemMatchLine].filter(Boolean).join('\n');
}

export function birthFacts(context: Awaited<ReturnType<typeof birthForNaming>>) {
  if (!context) return '未提供出生资料，不推断四柱或喜用。';
  const birth = context.input, range = context.rangeInput;
  const formatTz = (tz: number) => `UTC${tz >= 0 ? '+' : ''}${tz}`;
  const timeBasis = context.timeBasis.kind === 'exact' ? (() => {
    const clock = context.timeBasis.calculationClock, pad = (value: number) => String(value).padStart(2, '0');
    const corrected = `${clock.year}-${pad(clock.month)}-${pad(clock.day)} ${pad(clock.hour)}:${pad(clock.minute)}:${pad(clock.second)}`;
    const solar = context.timeBasis.trueSolar;
    const instantText = formatPromptInstant(new Date(context.timeBasis.utcTimestamp), { timezone: context.timeBasis.civilTimezone ?? birth?.timezone, timeZoneId: birth?.timeZoneId });
    const dst = context.timeBasis.usedChinaDstCorrection
      ? `；已扣中国历史夏令时，标准时 ${context.timeBasis.localDateTime.replace('T', ' ')}`
      : context.timeBasis.chinaDstWarning ? '；可能处于中国历史夏令时，未启用校正，须核对出生记录' : '';
    return solar
      ? `出生瞬时 ${instantText}${dst}；排盘钟表 ${corrected}（经度修正${solar.longitudeCorrectionMinutes.toFixed(2)}分钟，均时差修正${solar.equationOfTimeMinutes.toFixed(2)}分钟，合计${solar.totalCorrectionMinutes.toFixed(2)}分钟）。`
      : `出生瞬时 ${instantText}${dst}。`;
  })() : `${context.timeBasis.kind === 'range' ? `当地公历日 ${context.timeBasis.solarDate}；` : ''}真实范围 ${formatPromptInstant(new Date(context.timeBasis.startTimestamp), { timezone: birth?.timezone ?? range?.timezone, timeZoneId: birth?.timeZoneId ?? range?.timeZoneId })} 至 ${formatPromptInstant(new Date(context.timeBasis.endTimestamp), { timezone: birth?.timezone ?? range?.timezone, timeZoneId: birth?.timeZoneId ?? range?.timeZoneId })}（终点不含）；排除${context.timeBasis.excludedSeconds}秒。`;
  const clock = birth?.clock;
  const clockText = !clock ? '' : clock.kind === 'exact' ? `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}:${String(clock.second).padStart(2, '0')}` : clock.kind === 'shichen' ? `当地时辰（${clock.index}）` : '时辰未知';
  const rangeWindowLabel = range ? ((range.timeZoneId || (range.timezone ?? 8) !== 8)
    ? `${range.start} 至 ${range.end}`
    : formatBeijingWindow(range.start, range.end) ?? `${range.start} 至 ${range.end}`) : '';
  const record = birth ? `出生记录：${birth.calendar === 'lunar' ? `农历${birth.leapMonth ? '闰' : ''}` : '公历'}${birth.year}-${birth.month}-${birth.day} ${clockText}；${birth.timeZoneId ? `${birth.timeZoneId}${birth.timezone !== undefined ? `，${formatTz(birth.timezone)}` : ''}` : formatTz(context.timeBasis.kind === 'exact' ? context.timeBasis.civilTimezone ?? context.timeBasis.timezone : birth.timezone ?? 8)}；${birth.timeStandard === 'true-solar' ? `真太阳时，经度${birth.longitude}°` : '当地民用时'}。`
    : `出生范围：${rangeWindowLabel}（起点含、终点不含）；${range!.timeZoneId ? `时区 ${range!.timeZoneId}` : formatTz(range!.timezone ?? 8)}；${range!.timeStandard === 'true-solar' ? `真太阳时，经度${range!.longitude}°` : '当地民用时'}。${range!.pillars ? `四柱来源：${positionsForRange(range!.pillars)}；已核对所有分段。` : ''}`;
  const mergedSegments: Array<typeof context.segments[number] & { key: string; hourPillars: string[] }> = [];
  for (const item of context.segments) {
    const key = JSON.stringify([
      item.timezone,
      item.pillars.slice(0, 3),
      item.strength,
      item.pattern,
      item.favorable,
      item.rule,
      item.usefulGod.status,
      item.usefulGod.useful,
      item.usefulGod.favorable,
      item.usefulGod.unfavorable,
    ]);
    const prev = mergedSegments.at(-1);
    if (prev && prev.end && item.start && prev.end === item.start && prev.key === key) {
      prev.end = item.end;
      prev.hourPillars.push(item.pillars[3]!);
    } else {
      mergedSegments.push({ ...item, key, hourPillars: [item.pillars[3]!] });
    }
  }
  return [`${record}\n${timeBasis}`,
    `出生取向：${context.precision === 'exact' ? '精确出生' : '出生时段候选'}；共同方向${context.stableFavorable.join('、') || '随候选分化'}；仅部分候选方向${context.conditionalFavorable.join('、') || '无'}；用神裁定共同喜用${context.stableUsefulGod.join('、') || '随候选动态调衡'}${context.conditionalUsefulGod.length ? `，条件喜用${context.conditionalUsefulGod.join('、')}` : ''}。`,
    ...mergedSegments.map((item) => {
      const windowLabel = item.start && item.end
        ? `${formatBeijingWindow(item.start, item.end) ?? `${item.start} 至 ${item.end}`}（东八区，终点不含）`
        : '精确出生';
      const pillarLabel = item.hourPillars.length === 1
        ? item.pillars.join(' ')
        : `${item.pillars.slice(0, 3).join(' ')}（${item.hourPillars.length}个同质时辰：${item.hourPillars.join('、')}）`;
      return `${windowLabel}，${formatTz(item.timezone)}：${pillarLabel}；旺衰${item.strength}；格局${item.pattern}；基础方向${item.favorable.join('、') || '中和随运调衡'}（${item.rule}）；用神裁定${item.usefulGod.status}（主用${item.usefulGod.useful}、喜${item.usefulGod.favorable.join('、') || '中和平衡'}、忌${item.usefulGod.unfavorable.join('、') || '偏颇过盛'}）。`;
    })].join('\n');
}

function positionsForRange(pillars: NonNullable<NonNullable<BirthRange>['pillars']>) {
  return [pillars.year, pillars.month, pillars.day, pillars.hour].join(' ');
}

export function namingPromptSelection(options: { topicId?: 'general'; subtopicId?: string; scope?: 'natal' | 'event' | 'custom' } | undefined, method: 'naming' | 'name-analysis') {
  if (!options || (!options.topicId && !options.subtopicId && !options.scope)) return '';
  const scope = options.scope ?? 'natal';
  const focus = scope === 'event' ? '针对用户当前事项或使用场景说明；场景未给出时明确缺口。' : scope === 'custom' ? '按照用户问题限定分析范围，不补造使用背景。' : '围绕姓名本身与已提供的出生资料比较，不推断未提供的岁运。';
  return `【解读选择】\n通用；${method === 'naming' ? '起名方案' : '姓名解析'}；${{ natal: '姓名本身', event: '当前事项', custom: '自定义范围' }[scope]}。${focus}`;
}
