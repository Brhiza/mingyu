import data from './data/liuren.json';
import matching from './data/matching.json';
import { createClassicMatcher } from './selectors';
import { dedupeExcerpts, type ClassicExcerpt, type ClassicProvenance } from './types';

const notes = matching.liurenGuaTi;
const classic = createClassicMatcher('liuren');
const transmissions = matching.transmissions.map(([pattern, key]) => ({ pattern: new RegExp(pattern), key }));
const transmissionEntries: Record<string, (typeof data.liurenTransmissions)['伏吟']> = data.liurenTransmissions;
const transmissionNotes: Record<string, string> = matching.transmissionNotes;
const lessons = Object.entries(data.liurenLessonPatterns);
const biFaVerses = Object.entries(data.biFaVerses);
const heavenlyGenerals = Object.entries(data.liurenGenerals);

export interface LiurenGuaTiClassicInput {
  name: string; sourceTitle: string; sourceQuote: string; sourceUrl?: string;
  sourceQuoteType?: 'verbatim' | 'paraphrase' | 'pending'; sourceNote?: string; matchedConditions?: string[];
}

function guaTiExcerpt(fact: LiurenGuaTiClassicInput, schoolLabel: string): ClassicExcerpt {
  const { sourceTitle, sourceUrl, sourceQuote, sourceNote, matchedConditions } = fact;
  const title = sourceTitle.match(/^《([^》]+)》[·\s]*(.*)$/);
  const [book, ...chapters] = sourceTitle.split('·');
  const chapterPart = title?.[2] || (chapters.length ? chapters.join('·') : '三传课体');
  const quoteType = fact.sourceQuoteType ?? 'pending';
  const edition = quoteType === 'paraphrase'
    ? `${sourceTitle}（规则口径释义，非逐字原典${sourceUrl ? `；可复查底本：${sourceUrl}` : ''}）`
    : `${sourceTitle}${sourceUrl ? `（公开底本：${sourceUrl}）` : ''}`;
  const provenance: ClassicProvenance = quoteType === 'pending'
    ? { status: 'unverified', note: '出处待核：未声明核验文本性质' }
    : { status: quoteType === 'paraphrase' ? 'editorial' : sourceUrl ? 'verified' : 'unverified',
      edition, ...(sourceUrl ? { sourceUrl } : {}) };
  return classic('guaTi', {
    fact, cleanBook: title?.[1] || book.replace(/[《》]/g, '') || '六壬指南', chapterPart, schoolLabel, quoteType, edition, provenance,
    quote: sourceQuote.replace(/\n+/g, ' '),
    baseExplanation: matchedConditions?.length ? `本课实算命中：${matchedConditions.join('；')}。` : '',
    noteText: sourceNote || '课体只限定结构取象，须与日干旺衰、空亡和三传生克合参。',
  }, {
    ...(sourceNote?.includes('《订讹》') ? { variantNote: notes.variantNote } : {}),
    ...(quoteType !== 'verbatim' ? { verificationNote: notes.verificationNote } : {}),
  });
}

export function selectLiurenClassics({
  transmissionRule, generals, lessonPatterns, guaTiFacts, schools,
}: {
  transmissionRule?: string; generals?: string[]; lessonPatterns?: string[];
  guaTiFacts?: readonly LiurenGuaTiClassicInput[]; schools?: readonly string[];
} = {}): ClassicExcerpt[] {
  const schoolLabel = schools?.length ? schools.join(' / ') : '《大六壬大全》/《六壬指南》通行口径';
  const match = transmissionRule && transmissions.find(({ pattern }) => pattern.test(transmissionRule));
  const facts = guaTiFacts ?? [];
  const matched = new Set<string>();
  const generalsFound = (generals ?? []).flatMap((name) => heavenlyGenerals.flatMap(([key, entry]) => {
    if (!name?.includes(key) || matched.has(key)) return [];
    matched.add(key);
    return [classic('general', { entry, schoolLabel })];
  }));
  return dedupeExcerpts([
    ...classic.match([[match, 'transmission', match
      ? { entry: transmissionEntries[match.key], transmissionRule, variantNote: transmissionNotes[match.key] } : undefined]], { schoolLabel }),
    ...facts.map((fact) => guaTiExcerpt(fact, schoolLabel)),
    ...(lessonPatterns ?? []).flatMap((name) => lessons.flatMap(([key, entry]) =>
      name?.includes(key) && !facts.some((fact) => fact.name.includes(key)) ? [classic('lesson', { entry, schoolLabel, key })] : [])),
    ...(lessonPatterns ?? []).flatMap((name) => biFaVerses.flatMap(([key, entry]) => {
      const hit = name?.includes(key) || (key === '支传干与干传支' && (name?.includes('支传干') || name?.includes('干传支')));
      return hit && !facts.some((fact) => fact.name.includes(key)) ? [classic('biFa', { entry, schoolLabel, key })] : [];
    })),
    ...generalsFound,
    ...classic.match([[matched.size, 'generalPrinciple', { conditionDetail: [...matched].join('、') }]], { schoolLabel }),
  ]);
}
