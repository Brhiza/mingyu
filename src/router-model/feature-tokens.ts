import featureRules from './feature-rules.json';
import { compileRules, PHONE_NUMBER, PLATE_RE } from './text-patterns';
import type { RouterInput } from './feature-methods';
import { NEGATED_CLAUSE_RE, PHONE_GLOBAL, type prepareQuery } from './feature-query';
import { relativeDayText } from './relative-day';

function emitNgrams(tokens: string[], text: string, prefix = '') {
  const cleaned = text.replace(PHONE_GLOBAL, 'P').replace(/\d{4}年/g, 'Y年').replace(/\d+/g, 'N')
    .replace(/[，。！？、；：“”‘’（）()【】\[\]《》<>—…·.,!?;:'"~`@#$%^&*+=\/\\|-]/g, ' ');

  for (const seg of cleaned.split(/\s+/)) {
    const chars = Array.from(seg);
    for (let i = 0; i < chars.length; i++) {
      tokens.push(`${prefix}1:${chars[i]}`);
      if (i + 1 < chars.length) tokens.push(`${prefix}2:${chars[i]}${chars[i + 1]}`);
      if (i + 2 < chars.length) tokens.push(`${prefix}3:${chars[i]}${chars[i + 1]}${chars[i + 2]}`);
      if (i + 3 < chars.length) tokens.push(`${prefix}4:${chars[i]}${chars[i + 1]}${chars[i + 2]}${chars[i + 3]}`);
    }
  }
}

function pushNgrams(tokens: string[], text: string) {
  let cursor = 0;
  NEGATED_CLAUSE_RE.lastIndex = 0;
  for (const match of text.matchAll(NEGATED_CLAUSE_RE)) {
    const start = match.index ?? 0;
    if (start > cursor) emitNgrams(tokens, text.slice(cursor, start), '');
    emitNgrams(tokens, match[0], 'NEG:');
    cursor = start + match[0].length;
  }
  if (cursor < text.length) emitNgrams(tokens, text.slice(cursor), '');
}

const SEMANTIC_PATTERNS: readonly SignalPattern[] = compileRules(featureRules.SEMANTIC_PATTERNS);

type SignalPattern = readonly [name: string, pattern: RegExp, required?: RegExp];
function pushPatternTokens(
  tokens: string[],
  text: string,
  patterns: readonly SignalPattern[],
  positiveText = text,
) {
  for (const [signal, pattern, required] of patterns) {
    const source = signal === 'negation_cue' ? text : signal === 'time_short_horizon' ? relativeDayText(positiveText) : positiveText;
    if (pattern.test(source) && (!required || required.test(source))) tokens.push(`SEM:${signal}`);
  }
}

const STRUCTURED_FEATURES: readonly [string, RegExp][] = [
  ['phone_num', new RegExp(String.raw`${PHONE_NUMBER}|尾号\s*\d{3,4}`)],
  ['car_plate', PLATE_RE],
  ['compass_angle', /\d{1,3}\s*度/],
  ['has_year', /(?:19|20)\d{2}(?:年|[-/.]\d{1,2}[-/.]\d{1,2})|(?<!\d)(?:[5-9]\d|0\d|1[0-4])年(?:\s*(?:农历|阴历|公历|阳历)?\s*(?:\d{1,2}|[正冬腊一二三四五六七八九十]{1,2})月|冬天|夏天|春天|秋天|生)/],
  ['has_clock_time', /\d{1,2}\s*[点时:]\s*\d{0,2}/],
];

const TWO_BIRTHDATES_RE =
  /(?:19\d{2}|20(?:0\d|1\d)|(?<!\d)(?:[5-9]\d|0\d|1[0-4]))[-/.年]\s*(?:农历|阴历|公历|阳历)?\s*(?:\d{1,2}|[正冬腊一二三四五六七八九十]{1,2})[-/.月]/g;

export function collectFeatureTokens(input: RouterInput, query: ReturnType<typeof prepareQuery>): string[] {
  const { text: raw, positiveText, wild, wideLength, longTerm, shortTerm, twoPerson } = query;
  const bt = input.birthTimeStatus ?? 'not_provided';
  const trad = input.traditionPref ?? 'any';
  const depth = input.depthPref ?? 'standard';
  const tokens: string[] = [];
  if (wild) tokens.push(`SEM:wild_${wild}`, `SEM:wild_${wild}`);
  if (wideLength <= 6) tokens.push('SEM:short_fragment');
  else if (wideLength >= 75) tokens.push('SEM:long_story');
  pushPatternTokens(tokens, raw, STRUCTURED_FEATURES);
  pushNgrams(tokens, raw);

  if (wideLength >= 75) {
    const tail = Array.from(raw).slice(-45).join('');
    const tailPositive = tail.replace(NEGATED_CLAUSE_RE, ' ');
    pushNgrams(tokens, tail);
    pushPatternTokens(tokens, tail, SEMANTIC_PATTERNS, tailPositive);
  }

  tokens.push(`OPT:bt=${bt}`, `OPT:trad=${trad}`, `OPT:depth=${depth}`);
  if (input.hasManualCast) tokens.push('OPT:manual=1');
  if (input.hasHouseFacing) tokens.push('OPT:facing=1');
  if (longTerm) tokens.push('SEM:long_term');
  if (shortTerm) tokens.push('SEM:short_term');
  if (twoPerson) tokens.push('SEM:two_person');
  if ((positiveText.match(TWO_BIRTHDATES_RE)?.length ?? 0) >= 2) tokens.push('SEM:two_birthdates');
  pushPatternTokens(tokens, raw, SEMANTIC_PATTERNS, positiveText);

  if (bt === 'unknown' && shortTerm && !longTerm) tokens.push('INT:unknown_short');
  if (bt === 'unknown' && longTerm) tokens.push('INT:unknown_long');
  if (bt === 'range' && /(星盘|上升|西洋|占星)/.test(raw)) tokens.push('INT:range_astrolabe');
  if (bt === 'range' && /(七政|果老|宿度|命度)/.test(raw)) tokens.push('INT:range_qizheng');
  if (trad === 'western_cards' && twoPerson) tokens.push('INT:western_synastry');
  if (trad === 'western_cards' && shortTerm) tokens.push('INT:western_short');
  if (trad === 'folk_signs' && shortTerm) tokens.push('INT:folk_short');
  if (depth === 'quick' && shortTerm) tokens.push('INT:quick_short');
  if (depth === 'deep' && longTerm) tokens.push('INT:deep_long');
  if (input.hasHouseFacing) {
    const residential = /命卦|八宅|我和|全家|老婆|老公|孩子|阳宅/.test(raw);
    if (residential || raw.includes('全屋')) tokens.push('INT:facing_residential');
    if (!residential) tokens.push('INT:facing_xuankong');
  }

  return tokens;
}
