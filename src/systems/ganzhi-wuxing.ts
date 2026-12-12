/**
 * @file 五行生克、六亲、旺相休囚死与五行量化统计
 * @description 提供五行关系推导、月令旺衰与带权五行分布计算。
 */

import {
  BRANCH_HIDDEN_STEMS,
  BRANCH_WUXING,
  KE_MAP,
  NAYIN_MAP,
  SHENG_MAP,
  STEM_WUXING,
  WUXING,
  assertBranch,
  type EarthlyBranch,
  type HeavenlyStem,
  type Wuxing,
} from './ganzhi-tables';

export type WuxingRelation = '比和' | '生' | '被生' | '克' | '被克';
export type SixRelative = '兄弟' | '子孙' | '父母' | '妻财' | '官鬼';

const SIX_RELATIVE_BY_RELATION: Record<WuxingRelation, SixRelative> = {
  比和: '兄弟',
  生: '子孙',
  被生: '父母',
  克: '妻财',
  被克: '官鬼',
};

export function tryGetElementRelation(source: string, target: string): WuxingRelation | undefined {
  if (!Object.hasOwn(SHENG_MAP, source) || !Object.hasOwn(SHENG_MAP, target)) return undefined;
  if (source === target) return '比和';
  if (SHENG_MAP[source as Wuxing] === target) return '生';
  if (SHENG_MAP[target as Wuxing] === source) return '被生';
  return KE_MAP[source as Wuxing] === target ? '克' : '被克';
}

export function getElementRelation(source: string, target: string): WuxingRelation {
  const relation = tryGetElementRelation(source, target);
  if (!relation) throw new Error(`五行生克参数无效：${source || '空'} -> ${target || '空'}`);
  return relation;
}

export function getSixRelative(dayElement: string | undefined, targetElement: string | undefined): SixRelative | '' {
  if (!dayElement || !targetElement) return '';
  const relation = tryGetElementRelation(dayElement, targetElement);
  return relation ? SIX_RELATIVE_BY_RELATION[relation] : '';
}

export function isSheng(source: string, target: string): boolean {
  return Object.hasOwn(SHENG_MAP, source) && SHENG_MAP[source as Wuxing] === target;
}

export function isKe(source: string, target: string): boolean {
  return Object.hasOwn(KE_MAP, source) && KE_MAP[source as Wuxing] === target;
}

/** 按月令五行定旺相休囚死（旺=同令，相=令生我，休=我生令，囚=我克令，死=令克我）。 */
export function getElementSeasonState(monthElement: string, element: string): '旺' | '相' | '休' | '囚' | '死' {
  const relation = tryGetElementRelation(monthElement, element);
  if (!relation) throw new Error(`无法确定月令五行状态：${monthElement}/${element}`);
  if (relation === '比和') return '旺';
  if (relation === '生') return '相';
  if (relation === '被生') return '休';
  if (relation === '被克') return '囚';
  return '死';
}

/** 按月令地支本气定五行旺相休囚死（旺=同令，相=令生我，休=我生令，囚=我克令，死=令克我）。 */
export function getSeasonState(element: string, month: string): '旺' | '相' | '休' | '囚' | '死' {
  return getElementSeasonState(BRANCH_WUXING[assertBranch(month)], element);
}

/**
 * 统计一组干支的五行分布（支持单字天干/地支或双字干支）。
 * @param options.weightHidden 为 true 时，地支按藏干权重计入（本气 1、中气 0.5、余气 0.3）；否则按地支本气五行计 1。
 */
export function tallyWuxing(
  items: readonly string[],
  options: { weightHidden?: boolean } = {},
): Record<Wuxing, number> {
  // 以十分之一为单位整数累加，避免浮点精度误差
  const tenths: Record<Wuxing, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  const weights = [10, 5, 3];

  const addToken = (token: string) => {
    if (Object.hasOwn(STEM_WUXING, token)) {
      tenths[STEM_WUXING[token as HeavenlyStem]] += 10;
      return;
    }
    if (Object.hasOwn(BRANCH_WUXING, token)) {
      const branch = token as EarthlyBranch;
      if (options.weightHidden) {
        BRANCH_HIDDEN_STEMS[branch].forEach((stem, i) => {
          tenths[STEM_WUXING[stem]] += weights[i] ?? 3;
        });
      } else {
        tenths[BRANCH_WUXING[branch]] += 10;
      }
      return;
    }
    if (token !== '') {
      throw new Error(`干支或五行计数参数无效：${token}`);
    }
  };

  for (const item of items) {
    if (item.length === 2 && Object.hasOwn(NAYIN_MAP, item)) {
      addToken(item[0]);
      addToken(item[1]);
    } else {
      addToken(item);
    }
  }

  return {
    木: tenths.木 / 10,
    火: tenths.火 / 10,
    土: tenths.土 / 10,
    金: tenths.金 / 10,
    水: tenths.水 / 10,
  };
}

export interface WuxingStrengthProfile {
  counts: Record<Wuxing, number>;
  dominant: Wuxing;
  dominantElements: Wuxing[];
  weakest: Wuxing;
  weakestElements: Wuxing[];
  lacking: Wuxing[];
}

export function getWuxingStrengthProfile(
  items: readonly string[],
  options: { weightHidden?: boolean } = {},
): WuxingStrengthProfile {
  const counts = tallyWuxing(items, { weightHidden: options.weightHidden ?? true });
  let max = -Infinity;
  let min = Infinity;
  for (const w of WUXING) {
    if (counts[w] > max) max = counts[w];
    if (counts[w] < min) min = counts[w];
  }
  const dominantElements = WUXING.filter((w) => counts[w] === max);
  const weakestElements = WUXING.filter((w) => counts[w] === min);
  const lacking = WUXING.filter((w) => counts[w] === 0);
  return {
    counts,
    dominant: dominantElements[0],
    dominantElements,
    weakest: weakestElements[0],
    weakestElements,
    lacking,
  };
}
