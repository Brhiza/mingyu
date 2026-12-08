import data from './data/qimen.json';
import stemPairNames from '../qimen/stem-pair-names.json';
import { createClassicMatcher, lookupClassic } from './selectors';
import { dedupeExcerpts, type ClassicExcerpt } from './types';

const verified = data.verifiedQimenRuleExcerpts as Record<string, ClassicExcerpt>;
const pairs: Record<string, { name: string; summary: string; type: string }> = stemPairNames;
const variants: Record<string, Pick<ClassicExcerpt, 'counterCondition' | 'variantNote'> & { category?: string }> = data.stemPairVariantMeta;
const classic = createClassicMatcher('qimen');
const threeEscapes = new Set(['天遁', '地遁', '人遁']);
const deShiTag = /^(?:(?:宝鉴)?三|[日月星])奇得使(?:临吉门)?$/u;

export interface SelectQimenClassicsInput {
  zhiFu?: string; zhiShi?: string; deities?: string[]; stemPairs?: string[];
  hitPatterns?: string[]; hasMenPo?: boolean; hasRuMu?: boolean; hasJiXing?: boolean; schools?: string[];
}

export function selectQimenClassics({
  zhiFu, zhiShi, deities, stemPairs, hitPatterns, hasMenPo, hasRuMu, hasJiXing,
}: SelectQimenClassicsInput = {}): ClassicExcerpt[] {
  const names = (hitPatterns ?? []).map((name) => name.trim());
  const tags = names.join(' ');
  const ruleMatches = [
    [hasMenPo || tags.includes('门迫'), '门迫'], [hasJiXing || tags.includes('击刑'), '击刑'],
    [/日奇入墓|月奇入墓|星奇入墓|入墓（[^）]*[乙丙丁]/.test(tags), '三奇入墓'],
    [hasRuMu || tags.includes('入墓'), '入墓'], [names.some((name) => deShiTag.test(name)), '三奇得使'],
    [names.some((name) => threeEscapes.has(name)), '三遁'], [tags.includes('玉女守门'), '玉女守门'],
    [tags.includes('五不遇时'), '五不遇时'],
  ] as const;
  const results = ruleMatches.flatMap(([matched, key]) => matched ? [structuredClone(verified[key])] : []);
  for (const raw of stemPairs ?? []) {
    const cleaned = raw.trim();
    const [heaven, earth] = cleaned.includes('+') ? cleaned.split('+').map((stem) => stem.trim()) : cleaned.length === 2 ? [...cleaned] : [];
    if (heaven?.length !== 1 || earth?.length !== 1) continue;
    const pair = heaven + earth;
    const spec = lookupClassic(pairs, pair);
    if (!spec) continue;
    const { category, ...meta } = variants[pair] ?? {};
    const auspice = ['戊丙', '丙戊'].includes(pair) ? '大吉' : ['乙辛', '辛乙', '丁癸', '癸丁', '丙庚'].includes(pair)
      ? '大凶' : spec.type === 'good' ? '吉' : spec.type === 'bad' ? '凶' : '平';
    results.push(classic('stemPair', { parsed: { heaven, earth }, spec, auspice, chapter: category ?? '十干克应' }, meta));
  }
  const starName = zhiFu?.trim();
  const star = starName && lookupClassic(data.qimenStarClassics, starName, starName.replace(/星$/, '') + '星');
  if (star) results.push(structuredClone(verified.九星总论), classic('star', { star }));
  const doorName = zhiShi?.trim();
  const door = doorName && lookupClassic(data.qimenDoorClassics, doorName, doorName.replace(/门$/, '') + '门');
  if (door) results.push(structuredClone(verified.八门总论), classic('door', { door }));
  for (const raw of deities ?? []) {
    const deity = raw && lookupClassic(data.qimenDeityClassics, raw.trim());
    if (deity) results.push(classic('deity', { deity }));
  }
  return dedupeExcerpts(results);
}
