import type { StaticDatasetLoader } from '../../static-data';
import { loadStaticDataset } from '../static-data-loader';
import type { ClassicExcerpt } from './types';

interface YilinDataset {
  hexagrams: readonly string[];
  entries: readonly string[];
}

export const YILIN_HEXAGRAM_ORDER: readonly string[] = [
  '乾', '坤', '屯', '蒙', '需', '訟', '師', '比',
  '小畜', '履', '泰', '否', '同人', '大有', '謙', '豫',
  '隨', '蠱', '臨', '觀', '噬嗑', '賁', '剝', '復',
  '无妄', '大畜', '頤', '大過', '坎', '離', '咸', '恒',
  '遯', '大壯', '晉', '明夷', '家人', '睽', '蹇', '解',
  '損', '益', '夬', '姤', '萃', '升', '困', '井',
  '革', '鼎', '震', '艮', '漸', '歸妹', '豐', '旅',
  '巽', '兌', '渙', '節', '中孚', '小過', '既濟', '未濟',
];

const HEXAGRAM_INDEX = new Map<string, number>(
  YILIN_HEXAGRAM_ORDER.map((name, index) => [name, index]),
);

const FULL_NAME_TO_SHORT = new Map<string, string>([
  ['乾为天', '乾'], ['坤为地', '坤'], ['水雷屯', '屯'], ['山水蒙', '蒙'],
  ['水天需', '需'], ['天水讼', '讼'], ['地水师', '师'], ['水地比', '比'],
  ['风天小畜', '小畜'], ['天泽履', '履'], ['地天泰', '泰'], ['天地否', '否'],
  ['天火同人', '同人'], ['火天大有', '大有'], ['地山谦', '谦'], ['雷地豫', '豫'],
  ['泽雷随', '随'], ['山风蛊', '蛊'], ['地泽临', '临'], ['风地观', '观'],
  ['火雷噬嗑', '噬嗑'], ['山火贲', '贲'], ['山地剥', '剥'], ['地雷复', '复'],
  ['天雷无妄', '无妄'], ['山天大畜', '大畜'], ['山雷颐', '颐'], ['泽风大过', '大过'],
  ['坎为水', '坎'], ['离为火', '离'], ['泽山咸', '咸'], ['雷风恒', '恒'],
  ['天山遁', '遁'], ['雷天大壮', '大壮'], ['火地晋', '晋'], ['地火明夷', '明夷'],
  ['风火家人', '家人'], ['火泽睽', '睽'], ['水山蹇', '蹇'], ['雷水解', '解'],
  ['山泽损', '损'], ['风雷益', '益'], ['泽天夬', '夬'], ['天风姤', '姤'],
  ['泽地萃', '萃'], ['地风升', '升'], ['泽水困', '困'], ['水风井', '井'],
  ['泽火革', '革'], ['火风鼎', '鼎'], ['震为雷', '震'], ['艮为山', '艮'],
  ['风山渐', '渐'], ['雷泽归妹', '归妹'], ['雷火丰', '丰'], ['火山旅', '旅'],
  ['巽为风', '巽'], ['兑为泽', '兑'], ['风水涣', '涣'], ['水泽节', '节'],
  ['风泽中孚', '中孚'], ['雷山小过', '小过'], ['水火既济', '既济'], ['火水未济', '未济'],
]);

let loadedYilinEntries: readonly string[] | null = null;

/** 按需加载《焦氏易林》4,096 条林辞索引，避免将 425 KB 数据直接打入主包或 Worker。 */
export async function ensureYilinLoaded(load?: StaticDatasetLoader): Promise<readonly string[]> {
  const data = await loadStaticDataset<YilinDataset>('yilin', load);
  if (!load || !loadedYilinEntries) {
    loadedYilinEntries = data.entries;
  }
  return data.entries;
}

const HEXAGRAM_ALIASES: Record<string, string> = {
  㢲: '巽',
  兊: '兌',
  兑: '兌',
  剥: '剝',
  归妹: '歸妹',
  随: '隨',
  观: '觀',
  贲: '賁',
  颐: '頤',
  讼: '訟',
  师: '師',
  复: '復',
  晋: '晉',
  遁: '遯',
  無妄: '无妄',
  恆: '恒',
  㤗: '泰',
  丰: '豐',
  离: '離',
  节: '節',
  损: '損',
  渐: '漸',
  既济: '既濟',
  未济: '未濟',
  大过: '大過',
  小过: '小過',
  大壮: '大壯',
  涣: '渙',
  谦: '謙',
  临: '臨',
  蛊: '蠱',
};

export interface YilinEntry {
  base: string;
  target: string;
  key: string;
  text: string;
}

const TRAD_HEX_CHAR_MAP: Record<string, string> = {
  為: '为', 訟: '讼', 師: '师', 隨: '随', 蠱: '蛊', 臨: '临', 觀: '观', 賁: '贲',
  剝: '剥', 復: '复', 無: '无', 頤: '颐', 過: '过', 離: '离', 恆: '恒', 遯: '遁',
  壯: '壮', 晉: '晋', 損: '损', 漸: '渐', 歸: '归', 豐: '丰', 兌: '兑', 渙: '涣',
  節: '节', 既: '既', 濟: '济', 風: '风', 澤: '泽', 雷: '雷', 山: '山', 火: '火',
  水: '水', 天: '天', 地: '地', 謙: '谦',
};

/**
 * 将卦名（含简体、繁体、异体及周易全名如“乾为天”）规范化为《焦氏易林》64 卦名。
 */
export function normalizeYilinHexagramName(value: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/卦$/u, '');
  if (!trimmed) return undefined;

  const simplified = Array.from(trimmed, (ch) => TRAD_HEX_CHAR_MAP[ch] ?? ch).join('');
  const candidate = FULL_NAME_TO_SHORT.get(trimmed) ?? FULL_NAME_TO_SHORT.get(simplified) ?? trimmed;
  if (HEXAGRAM_INDEX.has(candidate)) {
    return candidate;
  }
  return Object.hasOwn(HEXAGRAM_ALIASES, candidate) ? HEXAGRAM_ALIASES[candidate] : undefined;
}

/**
 * 按本卦与变卦查询《焦氏易林》4,096 卦变林辞（未加载时安全返回 undefined）。
 */
export function getYilinEntry(
  baseHexagram: string,
  targetHexagram: string,
  entries: readonly string[] | null = loadedYilinEntries,
): YilinEntry | undefined {
  const base = normalizeYilinHexagramName(baseHexagram);
  const target = normalizeYilinHexagramName(targetHexagram);
  if (!base || !target) return undefined;

  const baseIdx = HEXAGRAM_INDEX.get(base);
  const targetIdx = HEXAGRAM_INDEX.get(target);
  if (baseIdx === undefined || targetIdx === undefined) return undefined;

  if (!entries) {
    return undefined;
  }
  const text = entries[baseIdx * YILIN_HEXAGRAM_ORDER.length + targetIdx];
  if (text === undefined) return undefined;

  return {
    base,
    target,
    key: `${base}之${target}`,
    text,
  };
}

/**
 * 严格查询《焦氏易林》林辞，无效卦名或未加载时抛出中文错误。
 */
export function queryYilinEntry(
  baseHexagram: string,
  targetHexagram: string,
  entries: readonly string[] | null = loadedYilinEntries,
): YilinEntry {
  const base = normalizeYilinHexagramName(baseHexagram);
  if (!base) {
    throw new Error(`本卦不是有效的六十四卦名：${baseHexagram || '（空）'}。`);
  }
  const target = normalizeYilinHexagramName(targetHexagram);
  if (!target) {
    throw new Error(`变卦不是有效的六十四卦名：${targetHexagram || '（空）'}。`);
  }
  if (!entries) {
    throw new Error('《焦氏易林》资料尚未加载。');
  }
  const entry = getYilinEntry(base, target, entries);
  if (!entry) {
    throw new Error(`《焦氏易林》中未找到 ${base}之${target} 条目。`);
  }
  return entry;
}

export function explainYilinTone(verse: string): string {
  const sanitized = verse.replace(
    /(?:不|无|無|弗|未)(?:吉|喜|利|福|安|和|成|通|昌|樂|乐|泰|興|兴|貴|贵|豐|丰|得|歸|归|憂|忧|災|灾|阻|難|难|失|危|悔|凶|病|訟|讼|苦|敗|败|傷|伤|亡|驚|惊|困)/gu,
    '',
  );
  const positiveHits = (sanitized.match(/(吉|喜|利|福|安|和|成|通|昌|乐|泰|兴|贵|丰|得|归)/gu) ?? []).length;
  const cautionHits = (sanitized.match(/(忧|灾|阻|难|失|危|悔|凶|病|讼|苦|败|伤|亡|惊|困)/gu) ?? []).length;
  if (positiveHits > cautionHits + 1) {
    return '林辞主基调偏吉顺畅达，重在顺势推进或得贵人相济。';
  }
  if (cautionHits > positiveHits + 1) {
    return '林辞主基调偏警示阻滞，提醒防口舌损耗，宜慎守避险。';
  }
  return '林辞取比兴象征，兼具转机与权衡之意，须结合卦象与所问具体人事合看。';
}

const YILIN_SOURCE_URL = 'https://zh.wikisource.org/wiki/%E7%84%A6%E6%B0%8F%E6%98%93%E6%9E%97';
const YILIN_EDITION =
  `西汉·焦延寿《焦氏易林》（维基文库公开转录本 ${YILIN_SOURCE_URL}，项目内录 4,096 变通行本林辞）`;

/**
 * 为梅花易数或六爻生成按需附带的《焦氏易林》典籍片段。
 */
export function selectYilinClassic({
  baseHexagram,
  targetHexagram,
  entries,
}: {
  baseHexagram?: string;
  targetHexagram?: string;
  entries?: readonly string[];
} = {}): ClassicExcerpt | undefined {
  if (!baseHexagram || !targetHexagram) return undefined;
  const entry = getYilinEntry(baseHexagram, targetHexagram, entries);
  if (!entry) return undefined;

  return {
    book: '焦氏易林',
    title: entry.key,
    quote: entry.text,
    textType: 'verbatim',
    edition: YILIN_EDITION,
    explanation: explainYilinTone(entry.text),
    condition: `${entry.base}→${entry.target}`,
    counterCondition: '《焦氏易林》属汉代占易林辞系统，仅供象意参看；静卦以本卦林辞为主、动变以本之变林辞为主，不能覆盖京房六爻世应用神或梅花体用生克判断。',
    variantNote: '《焦氏易林》历代刻本（如四部丛刊本、牟庭校本）间偶有异字，取象须与本变卦实盘合参。',
    provenance: {
      status: 'verified',
      sourceUrl: YILIN_SOURCE_URL,
      edition: YILIN_EDITION,
    },
  };
}
