import outputTerminology from './output-terminology.json';
import { joinPromptQuestion, splitPromptQuestion } from '../prompt/prompt-question';
import type { Method } from '../method-meta';
import { getMethodTerminologyGroups, type TerminologyGroup } from './method-capabilities';

import { promptSectionHeader } from '../prompt/prompt-section-ids';

export const OUTPUT_LANGUAGE_HEADER = promptSectionHeader('output-language');

const simplifiedAliases = new Set([
  'zh', 'zh-cn', 'zh-hans', 'zh-sg', 'cn', 'chs', 'chinese', 'simplified chinese', '简体中文', '简体', '中文',
]);
const traditionalAliases = new Map([
  ['zh-tw', 'zh-TW'], ['zh-hk', 'zh-HK'], ['zh-mo', 'zh-MO'], ['zh-hant', 'zh-Hant'],
  ['cht', 'zh-TW'], ['tw', 'zh-TW'], ['hk', 'zh-HK'], ['traditional chinese', 'zh-TW'],
  ['繁體中文', 'zh-TW'], ['繁体中文', 'zh-TW'], ['繁體', 'zh-TW'], ['繁体', 'zh-TW'],
]);
const languageAliases = {
  en: ['eng', 'english'],
  ja: ['jp', 'jpn', 'japanese', '日本語', '日语', '日文'],
  ko: ['kr', 'kor', 'korean', '한국어', '韩语', '韩文'],
  vi: ['vn', 'vie', 'vietnamese', 'tiếng việt', 'tieng viet', '越南语', '越语'],
};

type LanguageBucket = 'zh-hant' | keyof typeof languageAliases | 'other';

export const OUTPUT_LANGUAGE_PATTERN = /^[\p{L}\p{N} _()/-]+$/u;

export function normalizeOutputLanguage(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length > 64 || !OUTPUT_LANGUAGE_PATTERN.test(trimmed)) return undefined;
  const lower = trimmed.toLowerCase().replace(/^([a-z]{2})_/, '$1-');
  if (simplifiedAliases.has(lower)) return undefined;
  const traditional = traditionalAliases.get(lower);
  if (traditional) return traditional;
  for (const [code, aliases] of Object.entries(languageAliases)) {
    if (lower.startsWith(`${code}-`)) return code === 'en' ? `en-${trimmed.slice(3).toUpperCase()}` : code;
    if (lower === code || aliases.includes(lower)) return code;
  }
  return trimmed;
}

function classifyLanguageBucket(normalized: string): LanguageBucket {
  const lower = normalized.toLowerCase();
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant') return 'zh-hant';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower === 'ja') return 'ja';
  if (lower === 'ko') return 'ko';
  if (lower === 'vi') return 'vi';
  return 'other';
}

export function buildOutputLanguageDirective(outputLanguage: string | undefined, method: Method): string {
  const normalized = normalizeOutputLanguage(outputLanguage);
  if (!normalized) return '';
  const bucket = classifyLanguageBucket(normalized);
  if (bucket === 'zh-hant') {
    return [
      OUTPUT_LANGUAGE_HEADER,
      `- Write the entire response in natural Traditional Chinese (${normalized} / 繁體中文), matching Taiwan/Hong Kong metaphysics conventions (如：紫微斗數、四柱八字、命宮、財帛宮、官祿宮、化祿化權化科化忌、正官七殺、陽宅風水).`,
      '- Do NOT recalculate, modify, or fabricate any chart facts above. Classical Chinese quotes may remain verbatim alongside clear Traditional Chinese explanation.',
    ].join('\n');
  }
  if (bucket !== 'other') {
    const { lead, guard, fallback, terms } = outputTerminology.languages[bucket];
    const groups = getMethodTerminologyGroups(method);
    const lines = Object.entries(terms).flatMap(([group, text]) =>
      groups.has(group as TerminologyGroup) ? [text] : []);
    return [OUTPUT_LANGUAGE_HEADER, lead.replace('{language}', () => normalized), ...(lines.length ? lines : [fallback]), guard].join('\n');
  }
  return [
    OUTPUT_LANGUAGE_HEADER,
    `- Write the entire response strictly in "${normalized}".`,
    '- Translate conceptual divination/astrology terms naturally into that language. For untranslatable Chinese proper nouns, render them as "Romanization/Pinyin (汉字)" on first mention with a concise plain-language gloss.',
    '- Do NOT recalculate, alter, or invent any chart facts above; translate any quoted classical lines faithfully.',
  ].join('\n');
}

export function applyOutputLanguageToPrompt<T extends { text?: string; renderedOutputLanguage?: string }>(
  prompt: T,
  outputLanguage: string | undefined,
  method: Method,
): T {
  if (!prompt || typeof prompt.text !== 'string' || !prompt.text.trim()) return prompt;
  if (prompt.renderedOutputLanguage) return prompt;
  const directive = buildOutputLanguageDirective(outputLanguage, method);
  if (!directive) return prompt;
  const { body, questionSection } = splitPromptQuestion(prompt.text);
  return { ...prompt, renderedOutputLanguage: outputLanguage, text: joinPromptQuestion(`${body.trimEnd()}\n\n${directive}`, questionSection) };
}
