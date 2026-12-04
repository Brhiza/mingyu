import tables from './data/minglu-glossary-tables.json';
import glossary from './data/minglu-glossary.json';

export interface MingluGlossaryEntry {
  term: string;
  category: '干支' | '十神' | '神煞' | '星曜' | '格局' | '宫位' | '占星' | '风水' | '八字' | '七政四余' | '奇门' | '印度占星' | '宿曜' | '人类图' | '玛雅历';
  pinyin: string;
  shortDesc: string;
  fullDesc: string;
  classicSource?: string;
  relatedTerms: readonly string[];
}

export const MINGLU_GLOSSARY_ENTRIES = glossary as readonly MingluGlossaryEntry[];
export const ORIGINAL_MINGLU_GLOSSARY_ENTRIES = MINGLU_GLOSSARY_ENTRIES.slice(0, 33);

const STEM_TERM_MAP: Record<string, string> = tables.STEM_TERM_MAP;
const shenshaAliases: Readonly<Record<string, string>> = tables.shenshaAliases;
const ziweiTerms: Readonly<Record<string, string>> = tables.ziweiStars;
const systemTerms = Object.entries(tables.systemTerms) as [keyof typeof tables.systemTerms, string[]][];

export function selectMingluGlossary(options: {
  dayStems: readonly string[];
  tenGods: readonly string[];
  shenshaNames: readonly string[];
  ziweiStars: readonly string[];
  hasZiwei: boolean;
  hasAstrolabe: boolean;
  hasBazhai: boolean;
  additionalTerms?: readonly string[];
}): MingluGlossaryEntry[] {
  const matchedTerms = new Set(options.additionalTerms);
  for (const stem of options.dayStems) if (STEM_TERM_MAP[stem]) matchedTerms.add(STEM_TERM_MAP[stem]);
  for (const god of options.tenGods) matchedTerms.add(god);
  for (const name of options.shenshaNames) matchedTerms.add(Object.hasOwn(shenshaAliases, name) ? shenshaAliases[name] : name);
  for (const [flag, terms] of systemTerms) if (options[flag]) {
    for (const term of terms) matchedTerms.add(term);
  }
  if (options.hasZiwei) for (const name of options.ziweiStars) {
    if (Object.hasOwn(ziweiTerms, name)) matchedTerms.add(ziweiTerms[name]);
  }
  return MINGLU_GLOSSARY_ENTRIES
    .filter((entry) => matchedTerms.has(entry.term))
    .map((entry) => ({
      ...entry,
      relatedTerms: [...entry.relatedTerms],
    }));
}
