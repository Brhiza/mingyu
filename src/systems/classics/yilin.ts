import { inputError, serviceUnavailableError } from '../../core/domain-error-base';
import type { StaticDatasetLoader } from '../../data/loaders/static-data';
import { loadStaticDataset } from '../static-data-loader';
import data from './data/matching.json';
import { createClassicMatcher } from './selectors';
import type { ClassicExcerpt } from './types';

interface YilinDataset { hexagrams: readonly string[]; entries: readonly string[] }
export const YILIN_HEXAGRAM_ORDER: readonly string[] = data.yilinOrder;
const indexByName = new Map(YILIN_HEXAGRAM_ORDER.map((name, index) => [name, index]));
const fullNames = new Map(Object.entries(data.yilinNames));
const traditional: Record<string, string> = data.yilinTraditional;
const aliases: Record<string, string> = data.yilinAliases;
const classic = createClassicMatcher('yilin');
let loadedYilinEntries: readonly string[] | null = null;

/** Callers with a scoped loader receive its own corpus, including during concurrent loads. */
export async function ensureYilinLoaded(load?: StaticDatasetLoader): Promise<readonly string[]> {
  const data = await loadStaticDataset<YilinDataset>('yilin', load);
  if (!load || !loadedYilinEntries) loadedYilinEntries = data.entries;
  return data.entries;
}

export interface YilinEntry { base: string; target: string; key: string; text: string }

export function normalizeYilinHexagramName(value: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  const name = value.trim().replace(/卦$/u, '');
  const simplified = Array.from(name, (ch) => traditional[ch] ?? ch).join('');
  const candidate = fullNames.get(name) ?? fullNames.get(simplified) ?? name;
  if (indexByName.has(candidate)) return candidate;
  return Object.hasOwn(aliases, candidate) ? aliases[candidate] : undefined;
}

export function getYilinEntry(
  baseHexagram: string, targetHexagram: string, entries: readonly string[] | null = loadedYilinEntries,
): YilinEntry | undefined {
  const base = normalizeYilinHexagramName(baseHexagram);
  const target = normalizeYilinHexagramName(targetHexagram);
  if (!base || !target || !entries) return undefined;
  const text = entries[indexByName.get(base)! * YILIN_HEXAGRAM_ORDER.length + indexByName.get(target)!];
  return text === undefined ? undefined : { base, target, key: `${base}之${target}`, text };
}

export function queryYilinEntry(
  baseHexagram: string, targetHexagram: string, entries: readonly string[] | null = loadedYilinEntries,
): YilinEntry {
  const base = normalizeYilinHexagramName(baseHexagram);
  const target = normalizeYilinHexagramName(targetHexagram);
  if (!base) throw inputError(`本卦不是有效的六十四卦名：${baseHexagram || '（空）'}。`, 'baseHexagram');
  if (!target) throw inputError(`变卦不是有效的六十四卦名：${targetHexagram || '（空）'}。`, 'targetHexagram');
  if (!entries) throw serviceUnavailableError('《焦氏易林》资料尚未加载。');
  const entry = getYilinEntry(base, target, entries);
  if (!entry) throw new Error(`《焦氏易林》中未找到 ${base}之${target} 条目。`);
  return entry;
}

export function explainYilinTone(verse: string): string {
  const sanitized = verse.replace(
    /(?:不|无|無|弗|未)(?:吉|喜|利|福|安|和|成|通|昌|樂|乐|泰|興|兴|貴|贵|豐|丰|得|歸|归|憂|忧|災|灾|阻|難|难|失|危|悔|凶|病|訟|讼|苦|敗|败|傷|伤|亡|驚|惊|困)/gu, '',
  );
  const positive = sanitized.match(/[吉喜利福安和成通昌樂乐泰興兴貴贵豐丰得歸归]/gu)?.length ?? 0;
  const caution = sanitized.match(/[憂忧災灾阻難难失危悔凶病訟讼苦敗败傷伤亡驚惊困]/gu)?.length ?? 0;
  return data.yilinTone[positive > caution + 1 ? 'positive' : caution > positive + 1 ? 'caution' : 'balanced'];
}

export function selectYilinClassic({
  baseHexagram, targetHexagram, entries,
}: { baseHexagram?: string; targetHexagram?: string; entries?: readonly string[] } = {}): ClassicExcerpt | undefined {
  if (!baseHexagram || !targetHexagram) return undefined;
  const entry = getYilinEntry(baseHexagram, targetHexagram, entries);
  return entry && classic('verse', { entry, explanation: explainYilinTone(entry.text) });
}
