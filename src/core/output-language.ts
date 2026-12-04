import outputTerminology from './output-terminology.json';
import { joinPromptQuestion, splitPromptQuestion } from '../prompt/prompt-question';
import type { Method } from '../method-meta';
import {
  BAZI_METHODS, CARD_SIGN_METHODS, CHINESE_CARDS_METHODS, FENGSHUI_METHODS, HORARY_METHODS, HUMAN_DESIGN_METHODS,
  MAYA_METHODS, MULTI_NATAL_METHODS, QIZHENG_METHODS, RUNES_METHODS, SUYAO_METHODS,
  TRADITIONAL_DIVINATION_METHODS, VEDIC_METHODS, WESTERN_ASTRO_METHODS, ZIWEI_METHODS,
} from '../method-registry';

export const OUTPUT_LANGUAGE_HEADER = '【Output Language / 输出语言】';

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

export function normalizeOutputLanguage(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const trimmed = raw.trim();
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

const baziTerms = (method: Method) => BAZI_METHODS.has(method) || MULTI_NATAL_METHODS.has(method) || method === 'bazi-reverse' || method === 'instant';
const ziweiTerms = (method: Method) => ZIWEI_METHODS.has(method) || MULTI_NATAL_METHODS.has(method) || method === 'instant' || QIZHENG_METHODS.has(method);
const westernTerms = (method: Method) => WESTERN_ASTRO_METHODS.has(method) || MULTI_NATAL_METHODS.has(method) || method === 'instant' || HORARY_METHODS.has(method);
const vedicTerms = (method: Method) => VEDIC_METHODS.has(method);
const suyaoTerms = (method: Method) => SUYAO_METHODS.has(method);
const humanDesignTerms = (method: Method) => HUMAN_DESIGN_METHODS.has(method);
const mayaTerms = (method: Method) => MAYA_METHODS.has(method);
const runeTerms = (method: Method) => RUNES_METHODS.has(method);
const traditionalTerms = (method: Method) => TRADITIONAL_DIVINATION_METHODS.has(method) || method === 'qimen-lifetime' || method === 'random-divination' || method === 'zhouyi';
const cardTerms = (method: Method) => CARD_SIGN_METHODS.has(method) || CHINESE_CARDS_METHODS.has(method) || method === 'number-energy' || method === 'random-divination';
const fengshuiTerms = (method: Method) => FENGSHUI_METHODS.has(method) || method === 'almanac' || method === 'calendar';
const westernOrVedicTerms = (method: Method) => westernTerms(method) || vedicTerms(method);
const modernSystemsTerms = (method: Method) => humanDesignTerms(method) || mayaTerms(method) || runeTerms(method);

const termMethods = {
  baziTerms, ziweiTerms, westernTerms, vedicTerms, suyaoTerms, humanDesignTerms, mayaTerms,
  runeTerms, traditionalTerms, fengshuiTerms, cardTerms, westernOrVedicTerms, modernSystemsTerms,
};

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
    const lines = Object.entries(terms).flatMap(([group, text]) =>
      termMethods[group as keyof typeof termMethods](method) ? [text] : []);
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
