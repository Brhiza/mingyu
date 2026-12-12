import catalog from './data/patterns-catalog.json';
import descriptors from './data/pattern-details.json';
import { fillText } from './rule-text';
import { kvLines, matchRules, type DeclarativeRule } from '../shared/declarative';
import { indexQimenPalaces } from './palace-index';
import type { QimenData, QimenJiuGongGe } from './types';
import { isKe, isSheng } from '../calendar';
import { STEM_WUXING, type HeavenlyStem } from '../ganzhi-foundation';
import { getNamedStemPairPattern } from './stem-pairs';
import { QIMEN_PUNISHMENTS, QIMEN_PALACE_ELEMENTS, doorPalaces, getDoorElement, getOppositePalace, getTianPanStemForStar, getTianPanStems, hasTianPanStar, palaceStars, stemTombs } from './palace';

const qiNames: Record<string, string> = catalog.qiNames;
const qiStemHeads: Record<string, string> = catalog.qiStemHeads;
const qiInstruments: Record<string, { stems: string; heads: string }> = catalog.qiInstruments;
const qiRoaming: Record<string, Record<string, string[]>> = catalog.qiRoaming;
const goodDoors = new Set(catalog.goodDoors);
const badDoors = new Set(catalog.badDoors);
const goodGods = new Set(catalog.goodGods);
const badGods = new Set(catalog.badGods);

interface PatternParams {
  zhiFu: string; zhiShi: string; zhiFuLandingPalace: number; zhiShiLandingPalace: number;
  jiuGongGe: QimenJiuGongGe[]; activeGanForFind: string; activeGanLabel: string;
  horsePalace?: number; horsePalaceName?: string;
}

/** 只根据当前九宫已出现的门、星、干与马星生成基础格局。 */
export function getQimenPatternTags({ zhiFu, zhiShi, zhiShiLandingPalace, jiuGongGe, activeGanForFind: activeStem, activeGanLabel: label, horsePalace, horsePalaceName }: PatternParams, index = indexQimenPalaces(jiuGongGe)): string[] {
  const tags: string[] = [];
  if (!palaceStars.includes(zhiFu)) throw new Error(`值符星 "${zhiFu}" 无法识别。`);
  const placements = palaceStars.map((star, position) => {
    const palace = index.byStar[star];
    const companionHostHome =
      star === '天禽' && palace?.tianPan.companionStar === star
        ? palaceStars.indexOf(palace.tianPan.star) + 1
        : 0;
    return { home: companionHostHome > 0 ? companionHostHome : position + 1, landing: palace?.gong };
  });
  if (placements.every((item) => item.landing === item.home)) tags.push('星伏吟');
  else if (placements.every((item) => item.landing === (getOppositePalace(item.home) ?? item.home))) tags.push('星反吟');
  const doorHome = zhiShi === '中门' ? 5 : doorPalaces[zhiShi];
  if (!doorHome) throw new Error(`值使门 "${zhiShi}" 无法识别。`);
  if (jiuGongGe.some((palace) => palace.renPan.door === '中门')) {
    const doorPlacements = jiuGongGe.map(({ gong, renPan }) => ({
      home: renPan.door === '中门' ? 5 : doorPalaces[renPan.door],
      landing: gong,
    }));
    if (doorPlacements.every(({ home, landing }) => landing === home)) tags.push('门伏吟');
    else if (doorPlacements.every(({ home, landing }) => landing === (getOppositePalace(home) ?? home))) tags.push('门反吟');
  } else if (zhiShiLandingPalace === doorHome) tags.push('门伏吟');
  else if (zhiShiLandingPalace === getOppositePalace(doorHome)) tags.push('门反吟');
  for (const palace of jiuGongGe) if (palace.renPan.door && isKe(getDoorElement(palace.renPan.door), palace.element)) tags.push(`门迫（${palace.name}${palace.renPan.door}）`);
  const firstStemPalace = index.byHeavenStem[activeStem];
  for (const palace of firstStemPalace ? [firstStemPalace, ...(index.repeatedHeavenStems[activeStem] ?? [])] : []) {
    if (QIMEN_PUNISHMENTS[activeStem] === palace.gong) tags.push(`击刑（${label}${activeStem}落${palace.name}）`);
    if (stemTombs[activeStem]?.palace === palace.gong) tags.push(`入墓（${label}${activeStem}落${palace.name}）`);
  }
  for (const palace of jiuGongGe) {
    if (!goodDoors.has(palace.renPan.door)) continue;
    for (const stem of getTianPanStems(palace)) {
      if (qiNames[stem]) tags.push(`三奇得吉门（${qiNames[stem]}合${palace.renPan.door}于${palace.name}）`);
    }
  }
  if (goodDoors.has(zhiShi)) {
    const first = index.byDoor[zhiShi];
    const palace = first && qiNames[first.diPan.stem] ? first
      : index.repeatedDoors[zhiShi]?.find((item) => qiNames[item.diPan.stem]);
    if (palace) tags.push(`宝鉴三奇得使（值使${zhiShi}加地盘${qiNames[palace.diPan.stem]}于${palace.name}）`);
  }
  const fu = index.byStar[zhiFu];
  const shi = index.byDoor[zhiShi];
  if (fu && shi && fu.gong === shi.gong) tags.push(`符使同宫（值符${zhiFu}与值使${zhiShi}同落${fu.name}）`);
  for (const palace of jiuGongGe) for (const stem of getTianPanStems(palace)) {
    const config = qiInstruments[stem];
    const diStem = palace.diPan.stem;
    const namedPair = diStem ? getNamedStemPairPattern(stem, diStem) : undefined;
    if (config && config.stems.includes(diStem) && namedPair?.type !== 'bad') {
      const exactHead = qiStemHeads[diStem] ?? config.heads;
      tags.push(`三奇得使（${qiNames[stem]}加${exactHead}所遁${diStem}于${palace.name}）`);
    }
  }
  if (fu) {
    const qi = fu.diPan.stem, stem = getTianPanStemForStar(fu, zhiFu) || '';
    const config = qiRoaming[qi]?.[stem];
    const clashPair = stem && qi ? getNamedStemPairPattern(stem, qi) : undefined;
    const isInstrumentClashQi = Boolean(
      clashPair?.type === 'bad'
      && stem in STEM_WUXING
      && qi in STEM_WUXING
      && isKe(STEM_WUXING[stem as HeavenlyStem], STEM_WUXING[qi as HeavenlyStem]),
    );
    if (config && !isInstrumentClashQi) {
      tags.push(`三奇游六仪（${config[0]}${stem}值符加${qiNames[qi] || `${qi}奇`}于${fu.name}，游于${config[0]}${stem}）`);
    }
  }
  if (horsePalace !== undefined) {
    const palace = index.byGong[horsePalace];
    if (palace) tags.push(`马星（驿马落${horsePalaceName || palace.name}）`);
  }
  return tags;
}

const exactDetails: Record<string, string> = descriptors.exact;
export function buildPatternDetails(tags: string[]) {
  return tags.map((tag) => {
    const template = exactDetails[tag] ?? descriptors.details.find(({ prefixes }) =>
      prefixes.some((prefix) => tag.startsWith(prefix)))?.summary ?? '需结合全局继续参看。';
    const label = tag.match(/^[击刑入墓]+（(年干|月干|日干|时干)/u)?.[1] ?? '主动干';
    return { tag, summary: fillText(template, [label]) };
  });
}

type Insight = { gong: number; name: string; level: '有利' | '风险' | '关注'; summary: string };
type InsightInput = { palace: QimenJiuGongGe; values: Record<string, string[] | undefined> };
const insightRules: DeclarativeRule<InsightInput, Insight>[] = catalog.insightTemplates.map(({ key, level, text }) => ({
  when: ({ values }) => values[key] !== undefined,
  produce: ({ palace: { gong, name }, values }) => ({
    gong, name, level: level as Insight['level'], summary: fillText(text, values[key]!),
  }),
}));

export function buildPalaceInsights({ jiuGongGe, zhiFu, zhiShi, patternTags }: {
  jiuGongGe: QimenJiuGongGe[]; zhiFu: string; zhiShi: string; patternTags: string[];
}) {
  const riskTags = patternTags.filter((tag) => ['门迫', '击刑', '入墓'].some((prefix) => tag.startsWith(prefix)));
  return jiuGongGe.flatMap((palace) => {
    const { name, renPan: { door }, shenPan: { god } } = palace;
    const related = riskTags.filter((tag) => tag.includes(`（${name}`) || tag.includes(`落${name}`)).join('、');
    const pair = (doors: Set<string>, gods: Set<string>) =>
      [doors.has(door) && door, gods.has(god) && god].filter(Boolean).join('、');
    const difficult = pair(badDoors, badGods);
    const supportive = pair(goodDoors, goodGods);
    return matchRules({ palace, values: {
      tags: related ? [related] : undefined,
      difficult: difficult ? [difficult] : undefined,
      zhiFu: hasTianPanStar(palace, zhiFu) ? [name] : undefined,
      zhiShi: door === zhiShi ? [zhiShi, name] : undefined,
      supportive: supportive ? [supportive] : undefined,
    } }, insightRules);
  });
}

export interface QimenDamagedGoodPalace {
  gong: number;
  palaceName: string;
  goodPatterns: string[];
  negativeFactors: string[];
  verdict: '吉格逢空（待填实/冲空）' | '吉格折损' | '吉格折损/反凶';
}

export interface QimenBadRescuePalace {
  gong: number;
  palaceName: string;
  badPatterns: string[];
  rescueFactors: string[];
  hasRescue: boolean;
}

export interface QimenPatternRelations {
  damagedGoodPalaces: QimenDamagedGoodPalace[];
  badRescuePalaces: QimenBadRescuePalace[];
  globalConstraints: string[];
}

const QIMEN_HARM_DOORS = new Set(catalog.QIMEN_HARM_DOORS);
const QIMEN_TOP_GOOD_PATTERNS = new Set(catalog.QIMEN_TOP_GOOD_PATTERNS);
const QIMEN_PASSIVE_GOOD_NAMES = new Set(catalog.QIMEN_PASSIVE_GOOD_NAMES);
const QIMEN_SAN_QI = new Set(catalog.QIMEN_SAN_QI);

function uniqueStrings(items: readonly string[]): string[] {
  return [...new Set(items.filter(Boolean))];
}

const FIVE_JIA_INTRINSIC_DOORS: Record<string, string> = {
  鬼假: '死门',
  神假: '伤门',
  人假: '惊门',
};

const QI_CONTROL_PALACES: Record<string, readonly number[]> = { 乙: [6, 7], 丙: [1], 丁: [1] };
const QI_HARM_PATTERN_NAMES: Record<string, ReadonlySet<string>> = {
  乙: new Set(['日奇受制', '日奇入墓', '日奇入雾', '青龙逃走', '白虎猖狂', '日奇伏刑', '日奇受刑', '万事皆屯', '日入天网', '墓入不明', '乙击刑', '乙入墓']),
  丙: new Set(['月奇受制', '月奇入墓', '荧入太白', '太白入荧', '月奇勃格', '勃格', '格勃', '岁干勃格', '月干勃格', '日干勃格', '时干勃格', '火孛入刑', '孛乱来临', '华盖孛师', '干合荧惑']),
  丁: new Set(['星奇受制', '星奇入墓', '朱雀投江', '螣蛇夭矫', '奇入墓', '火入勾神', '织女寻牛', '朱雀入狱']),
};

function canSanQiRescuePalace(
  qi: string,
  gong: number,
  bad: ReadonlyArray<{ name: string; summary: string }>,
  badPatterns: readonly string[],
  isMenPo: boolean,
): boolean {
  if (QI_CONTROL_PALACES[qi]?.includes(gong) || stemTombs[qi]?.palace === gong) return false;
  if (bad.some((item) =>
    item.summary.includes(`天盘${qi}`)
    || item.summary.includes(`${qi}加`)
    || item.summary.includes(`${qi}奇`)
    || (qi === '丙' && item.name.includes('勃格')))) {
    return false;
  }
  const harmNames = QI_HARM_PATTERN_NAMES[qi];
  if (harmNames && badPatterns.some((name) => harmNames.has(name))) return false;
  if (isMenPo && qi in STEM_WUXING && isKe(STEM_WUXING[qi as HeavenlyStem], QIMEN_PALACE_ELEMENTS[gong])) {
    return false;
  }
  return true;
}

/**
 * 逐宫及全局计算奇门格局叠加与吉凶制衡关系（吉格折损/反凶、凶格救应/通关、全局约束）。
 */
export function analyzeQimenPatternRelations(data: QimenData): QimenPatternRelations {
  const voidGongSet = new Set((data.voidPalaces ?? []).map((item) => item.palace));
  const patternsByGong = new Map<number, NonNullable<QimenData['classicPatterns']>>();
  for (const item of data.classicPatterns ?? []) {
    for (const gong of new Set(item.palaces)) {
      const group = patternsByGong.get(gong);
      if (group) group.push(item);
      else patternsByGong.set(gong, [item]);
    }
  }
  const patternTags = data.patternTags ?? [];

  const damagedGoodPalaces: QimenDamagedGoodPalace[] = [];
  const badRescuePalaces: QimenBadRescuePalace[] = [];

  for (const palace of data.jiuGongGe) {
    if (palace.gong === 5 && data.method !== 'feipan') continue;
    const { gong, name, renPan, shenPan } = palace;
    const door = renPan.door;
    const doorEl = door ? getDoorElement(door) : '';
    const palaceClassic = patternsByGong.get(gong) ?? [];

    const bad = palaceClassic.filter(({ type, name }) =>
      type === 'bad' && !(name === '地罗遮蔽' && palace.diPan.stem !== '壬'));
    const hasSanQiClashBad = bad.some(({ name }) => catalog.counterQi.includes(name));
    const diWuxing = STEM_WUXING[palace.diPan.stem as HeavenlyStem];
    const heavenStemsHere = getTianPanStems(palace);
    const heavenYiControlsEarthQi = ['乙', '丙', '丁'].includes(palace.diPan.stem)
      && heavenStemsHere.some((ts) => {
        const tWx = STEM_WUXING[ts as HeavenlyStem];
        return !['乙', '丙', '丁'].includes(ts) && Boolean(tWx && diWuxing && isKe(tWx, diWuxing));
      });
    const hasBoGeBad = bad.some(({ name }) => name.includes('勃格'));
    const goodNames = palaceClassic
      .filter(({ type, name }) => {
        if (type !== 'good' || QIMEN_PASSIVE_GOOD_NAMES.has(name)) return false;
        if ((hasSanQiClashBad || heavenYiControlsEarthQi || hasBoGeBad) && (name.endsWith('得使') || name === '三奇游六仪')) return false;
        return true;
      })
      .map(({ name }) => name);
    for (const tag of patternTags) {
      const [prefix] = tag.split('（', 2);
      if (!tag.startsWith(prefix + '（') || !catalog.auspiciousTags.includes(prefix) || !tag.includes(`于${name}`)) continue;
      if ((prefix === '三奇得使' || prefix === '三奇游六仪') && (hasSanQiClashBad || heavenYiControlsEarthQi || hasBoGeBad)) continue;
      if (!goodNames.some((name) => name.includes(prefix) || prefix.includes(name))) goodNames.push(prefix);
    }
    const goodPatterns = uniqueStrings(goodNames);

    // 2. 收集本宫负面因子
    const harms = (nameOfHarm: string) => {
      const named = bad.filter((item) => item.name.endsWith(nameOfHarm)).map((item) => item.name);
      if (named.length) return named;
      return patternTags.some((tag) => tag.startsWith(`${nameOfHarm}（`) && tag.includes(`落${name}`))
        ? [nameOfHarm] : [];
    };
    const isStemHarm = (name: string) => name.endsWith('击刑') || name.endsWith('入墓');
    const isMenPo = Boolean(door && doorEl && isKe(doorEl, QIMEN_PALACE_ELEMENTS[gong]));
    const isVoid = voidGongSet.has(gong);
    const rawHarmDoor = Boolean(door && QIMEN_HARM_DOORS.has(door));
    const intrinsicFiveJiaDoor = Boolean(
      door
      && goodPatterns.some((p) => FIVE_JIA_INTRINSIC_DOORS[p] === door)
      && !goodPatterns.some((p) => !(p in FIVE_JIA_INTRINSIC_DOORS)),
    );
    const harmDoor = rawHarmDoor && !intrinsicFiveJiaDoor;

    const otherBadClassics = bad.filter((item) =>
      item.name !== '门迫' && !isStemHarm(item.name));
    const mergeBoGe = (names: string[]) => {
      const tags: string[] = [];
      const out: string[] = [];
      for (const n of names) {
        const m = n.match(/^(岁干|月干|日干|时干)?勃格$/u);
        if (m) {
          if (m[1] && !tags.includes(m[1])) tags.push(m[1]);
          continue;
        }
        out.push(n);
      }
      if (tags.length || names.includes('勃格')) {
        out.push(tags.length ? `勃格(${tags.join('/')}同引)` : '勃格');
      }
      return out;
    };
    const uniqueNegatives = mergeBoGe(uniqueStrings([
      ...harms('击刑'), isMenPo ? `门迫（${door}克${name}）` : '', ...harms('入墓'),
      isVoid ? '空亡（待冲空/填实）' : '', harmDoor ? `凶门${door}` : '',
      ...otherBadClassics.map((item) => item.name),
    ]));

    if (goodPatterns.length > 0 && uniqueNegatives.length > 0) {
      const onlyVoid = uniqueNegatives.length === 1 && isVoid;
      const hasSevereConflict = isMenPo || harmDoor || otherBadClassics.length || bad.some(({ name }) => isStemHarm(name));
      const hasTopGood = goodPatterns.some((n) => QIMEN_TOP_GOOD_PATTERNS.has(n));
      const verdict: QimenDamagedGoodPalace['verdict'] = onlyVoid
        ? '吉格逢空（待填实/冲空）'
        : hasTopGood && hasSevereConflict
          ? '吉格折损/反凶'
          : '吉格折损';
      damagedGoodPalaces.push({
        gong,
        palaceName: name,
        goodPatterns,
        negativeFactors: uniqueNegatives,
        verdict,
      });
    }

    // 3. 收集本宫凶象并检查救应/通关因子
    const badNames = bad.map((item) => item.name);
    if (isMenPo && !badNames.includes('门迫')) badNames.push('门迫');
    const badPatterns = mergeBoGe(uniqueStrings(badNames));

    if (badPatterns.length > 0) {
      const rescueFactors: string[] = [];
      const isDamagedHere = damagedGoodPalaces.some((d) => d.gong === gong);
      const has朱雀入狱 = badPatterns.includes('朱雀入狱');
      if (door && goodDoors.has(door) && !isMenPo && !isVoid && !(isDamagedHere && has朱雀入狱)) {
        rescueFactors.push(`吉门${door}`);
      }
      const sanQiInPalace = getTianPanStems(palace).filter((stem) => QIMEN_SAN_QI.has(stem));
      for (const qi of sanQiInPalace) {
        if (canSanQiRescuePalace(qi, gong, bad, badPatterns, isMenPo)) {
          rescueFactors.push(`天盘${qi}奇`);
        }
      }
      if (door && doorEl && !rawHarmDoor && isSheng(QIMEN_PALACE_ELEMENTS[gong], doorEl)) rescueFactors.push(`宫生门（${name}生${door}）`);
      const zhiFuSelfBlocked = isVoid || isMenPo
        || harms('击刑').length > 0 || harms('入墓').length > 0
        || (getTianPanStems(palace).includes('戊') && (palace.diPan.stem === '辛' || palace.diPan.stem === '庚'));
      if ((shenPan.god === '值符' || hasTianPanStar(palace, data.zhiFu)) && !zhiFuSelfBlocked) {
        rescueFactors.push(shenPan.god === '值符' ? '值符神护持' : `值符星${data.zhiFu}护持`);
      }
      const uniqueRescues = uniqueStrings(rescueFactors);
      badRescuePalaces.push({
        gong,
        palaceName: name,
        badPatterns,
        rescueFactors: uniqueRescues,
        hasRescue: uniqueRescues.length > 0,
      });
    }
  }

  const globalConstraints = catalog.globalConstraints.flatMap(({ flag, tags, text }) => {
    if (flag) return data.specialConditions?.[flag as keyof NonNullable<QimenData['specialConditions']>] ? [text] : [];
    const matched = patternTags.filter((tag) => tags?.includes(tag)).join('、');
    return matched ? [fillText(text, [matched])] : [];
  });
  return { damagedGoodPalaces, badRescuePalaces, globalConstraints };
}

/**
 * 将奇门格局叠加与吉凶制衡关系格式化为客观结构化提示词文本。
 */
export function formatQimenPatternRelations(data: QimenData, options?: { compact?: boolean }): string {
  const relations = analyzeQimenPatternRelations(data);
  const compact = Boolean(options?.compact);
  const damage = relations.damagedGoodPalaces.map(({ palaceName, verdict, goodPatterns, negativeFactors }) =>
    compact
      ? `${palaceName}［${goodPatterns.join('、')}遇(${negativeFactors.map((f) => f.replace('（待冲空/填实）', '')).join('、')})${verdict === '吉格逢空（待填实/冲空）' ? '·逢空' : ''}］`
      : `${palaceName}［${verdict}：吉格(${goodPatterns.join('、')})同宫遇(${negativeFactors.join('、')})］`);
  const rescued: string[] = [];
  const unrescued: string[] = [];
  for (const item of relations.badRescuePalaces) {
    if (compact) {
      const badShort = item.badPatterns.map((b) => b.replace(/（([^）]{1,2})[^）]*）/gu, '($1)')).join('、');
      const rescueShort = item.rescueFactors
        .map((r) => r.replace(/^吉门/, '').replace(/^天盘/, '').replace(/神?护持$/, '').replace(/（[^）]+）/gu, ''))
        .join('、');
      if (item.hasRescue) rescued.push(`${item.palaceName}［${badShort}得(${rescueShort})救］`);
      else unrescued.push(`${item.palaceName}［${badShort}(无明救)］`);
    } else {
      const prefix = `${item.palaceName}［凶象(${item.badPatterns.join('、')})`;
      if (item.hasRescue) rescued.push(`${prefix}得(${item.rescueFactors.join('、')})救应/通关］`);
      else unrescued.push(`${prefix}无吉门/三奇/宫生门/值符明救］`);
    }
  }
  return kvLines([
    ['吉格折损/反凶检查', damage.length ? `${damage.join('；')}。` : catalog.relationFallbacks[0]],
    ['凶格救应/通关检查', rescued.length || unrescued.length ? `${[...rescued, ...unrescued].join('；')}。` : catalog.relationFallbacks[1]],
    ['全局约束', relations.globalConstraints.length
      ? `${relations.globalConstraints.join('；')}。`
      : compact
        ? '无五不遇/伏吟/反吟/日时干入墓全局制约（各宫入墓见单宫）。'
        : catalog.relationFallbacks[2]],
  ]).join('\n');
}
