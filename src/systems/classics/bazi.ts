import data from './data/bazi.json';
import { baziAliases } from './data/matching.json';
import { selectQiongtongExcerpt } from './bazi-qiongtong';
import { createClassicMatcher, lookupClassic } from './selectors';
import { dedupeExcerpts, type ClassicExcerpt } from './types';

export type BaziDitiansuiEntry = (typeof data.ditiansui)[keyof typeof data.ditiansui];
export type BaziZipingPatternEntry = (typeof data.zipingPatterns)[keyof typeof data.zipingPatterns] & { category: '正格' | '变格' };
const stems: Record<string, BaziDitiansuiEntry> = data.ditiansui;
const patterns = data.zipingPatterns as Record<string, BaziZipingPatternEntry>;
const aliases: Record<string, string> = baziAliases;
const patternSources = data.zipingProvenance as Record<string, Partial<ClassicExcerpt>>;
const classic = createClassicMatcher('bazi');

export type BaziClassicsContext = {
  climateApplicability?: string; climateMissingInputs?: string[]; climateConflicts?: string[];
  patternStatus?: string; patternReason?: string; schools?: string[]; isUnknownTime?: boolean;
  hasSevenKillFocus?: boolean; secondaryPatterns?: readonly string[];
};

export function getBaziDitiansuiAdvice(dayMaster: string): BaziDitiansuiEntry | undefined {
  return lookupClassic(stems, dayMaster.trim());
}

export function getBaziZipingPatternAdvice(pattern: string): BaziZipingPatternEntry | undefined {
  if (!pattern) return undefined;
  const name = pattern.trim().replace(/（[^（）]*）$/, '');
  return lookupClassic(patterns, name, Object.hasOwn(aliases, name) ? aliases[name] : name);
}

function patternExcerpt(entry: BaziZipingPatternEntry, name: string, context?: BaziClassicsContext): ClassicExcerpt {
  const [book, chapter] = entry.sourceBook.split('·');
  const { patternStatus, patternReason, isUnknownTime, schools } = context ?? {};
  const meta = patternSources[entry.pattern];
  const label = name && name !== entry.pattern ? `${name}（归入${entry.pattern}）` : entry.pattern;
  const counterCondition = [
    meta?.counterCondition,
    patternStatus && /破|未成|待核|存疑|不成立/.test(patternStatus)
      && `当前盘面格局核算呈「${patternStatus}」${patternReason ? `（${patternReason}）` : ''}，不得径按成格吉断`,
    isUnknownTime && '出生时辰未定，时柱透藏可能改变格神成败或从格真假',
  ].filter(Boolean).join('；') || undefined;
  return classic('pattern', {
    book, chapter, entry, counterCondition, school: schools?.length ? schools.join(' / ') : '子平格局派',
    textType: meta?.textType ?? 'paraphrase', edition: meta?.edition,
    provenance: meta?.provenance ?? { status: 'editorial', edition: '子平格局通论编者释义（非逐字原典）' },
    variantNote: meta?.variantNote, verificationNote: meta?.verificationNote,
    condition: `格局为${label}${patternStatus ? ` · 格局状态：${patternStatus}` : ''}`,
    explanationDetail: entry.taboos.join('、'),
  });
}

export function selectBaziClassics(
  dayMaster: string, patternName?: string, monthBranch?: string, context?: BaziClassicsContext,
): ClassicExcerpt[] {
  const { climateApplicability, climateMissingInputs, climateConflicts, isUnknownTime, schools } = context ?? {};
  const school = schools?.length ? schools.join(' / ') : undefined;
  const entry = getBaziDitiansuiAdvice(dayMaster);
  const [book, chapter] = entry?.sourceBook.split('·') ?? [];
  const pattern = patternName && getBaziZipingPatternAdvice(patternName);
  const secondaryExcerpts = (context?.secondaryPatterns ?? []).flatMap((raw) => {
    const clean = raw.trim();
    const matched = clean && clean !== patternName?.trim() ? getBaziZipingPatternAdvice(clean) : undefined;
    if (!matched || matched === pattern) return [];
    return [patternExcerpt(matched, clean, { ...context, patternStatus: undefined, patternReason: undefined })];
  });
  return dedupeExcerpts([
    entry && classic('dayStem', {
      book, chapter, entry, school: school ?? '十干体象通论',
      variantNote: entry.stem === '庚' ? '部分《滴天髓阐微》通行本作「刚健为最」。' : undefined,
      counterCondition: isUnknownTime ? '出生时辰未定，十干体象仅反映日干本性，不能替代含时柱的全局旺衰与喜忌裁定' : undefined,
    }),
    monthBranch && selectQiongtongExcerpt(dayMaster, monthBranch, {
      applicability: climateApplicability, missingInputs: climateMissingInputs, conflicts: climateConflicts, isUnknownTime, schoolNote: school,
    }),
    patternName && pattern && patternExcerpt(pattern, patternName.trim(), context),
    ...secondaryExcerpts,
    (context?.hasSevenKillFocus || (patternName && /偏官|七杀|阳刃/.test(patternName))
      || secondaryExcerpts.some((ex) => /偏官|七杀|阳刃/.test(ex.condition ?? ''))) && classic('supplemental', {
      entry: data.verifiedSupplemental.yuanhai_pianguan,
      school: school ?? '宋明渊海子平/格局煞刃参论',
    }),
    (context?.schools?.some((item) => /病药|神峰|扶抑|格局/.test(item)) || Boolean(context?.patternStatus)) && classic('supplemental', {
      entry: data.verifiedSupplemental.bingyao,
      school: school ?? '明清子平/神峰病药派',
    }),
  ].filter((excerpt): excerpt is ClassicExcerpt => Boolean(excerpt)));
}
