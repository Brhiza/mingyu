import { kvLines } from '../shared/declarative';

export type ClassicTextType = 'verbatim' | 'paraphrase' | 'summary' | 'pending';

export type ClassicProvenanceStatus = 'verified' | 'editorial' | 'unverified';

export interface ClassicProvenance {
  status: ClassicProvenanceStatus;
  sourceUrl?: string;
  edition?: string;
  note?: string;
}

interface ClassicCitation {
  book: string;
  chapter?: string;
  edition?: string;
  textType?: ClassicTextType;
  provenance?: ClassicProvenance;
  school?: string;
  variantNote?: string;
  counterCondition?: string;
}

export interface ClassicExcerpt extends ClassicCitation {
  title: string;
  quote: string;
  explanation?: string;
  condition?: string;
  verificationNote?: string;
}

export interface ReferenceClassicEntry extends ClassicCitation {
  id?: string;
  summary: string;
  application?: string;
  sourceUrl?: string;
}

export interface ReferenceClassicMatchResult { matched: boolean; matchedCondition?: string }
export type ReferenceClassicMatcher = (entry: ReferenceClassicEntry) => boolean | ReferenceClassicMatchResult;
export interface FormatClassicExcerptsOptions { showEmptyNote?: boolean; emptyNote?: string }

const HTTP_URL_RE = /https?:\/\/[^\s)）]+/i;
const STRICT_HTTP_URL_RE = /^https?:\/\/\S+$/i;
const PENDING_MARKER_RE = /待考|出处待核|待核|未核验|出处不明|未知出处/u;
const FABRICATED_SOURCE_RE =
  /扫描第\s*\d|影印第\s*\d|第\s*\d+\s*[—–\-~～]\s*\d+\s*页|第\s*\d+\s*页|\bpp?\.?\s*\d+\b|1946年本|大杂字万事不求人|协纪辨方书[·.\s]*卷十/iu;
const NON_VERBATIM_EDITION_RE =
  /拟托|拟编|非原典|非逐字|非古籍原文|现代综括|规则提要|口径释义|通俗韵编|通俗口诀|编者释义/u;

export const DEFAULT_EMPTY_CLASSICS_NOTE =
  '本次没有可核验的古籍原文；请仅依据实算盘面事实解读，严禁凭记忆补写或编造古籍原文、页码或版本。';

function safeDecodeUri(value: string): string {
  try { return decodeURI(value); } catch { return value; }
}

function resolveEditionText(excerpt: Pick<ClassicExcerpt, 'edition' | 'provenance'>): string {
  const edition = excerpt.provenance?.edition?.trim() || excerpt.edition?.trim() || '';
  const url = excerpt.provenance?.sourceUrl?.trim();
  if (!url || edition.includes(url) || safeDecodeUri(edition).includes(safeDecodeUri(url))) return edition;
  return [edition, url].filter(Boolean).join('；');
}

function stripOuterEditorialQuotes(text: string): string {
  const trimmed = text.trim();
  const closing = { '「': '」', '“': '”', '"': '"' }[trimmed[0]];
  return closing && trimmed.endsWith(closing) ? trimmed.slice(1, -1).trim() : trimmed;
}

function hasInvalidSource(quote: string, edition: string, citation: string, note = ''): boolean {
  return [quote, edition, note].some((text) => PENDING_MARKER_RE.test(text))
    || FABRICATED_SOURCE_RE.test(citation) || FABRICATED_SOURCE_RE.test(quote);
}

// Verbatim evidence requires explicit verification against a specific public edition.
export function resolveClassicProvenanceTier(excerpt: ClassicExcerpt): 'verbatim' | 'editorial' | 'pending' {
  const { textType, provenance } = excerpt;
  if (provenance?.status === 'unverified' || !['verbatim', 'summary', 'paraphrase'].includes(textType ?? '')) return 'pending';
  const edition = resolveEditionText(excerpt);
  const chapter = excerpt.chapter?.trim() ?? '';
  const quote = excerpt.quote?.trim();
  if (!excerpt.book?.trim() || !quote || !edition) return 'pending';
  const citation = [
    excerpt.book.trim(), chapter, edition, excerpt.edition, provenance?.edition, provenance?.sourceUrl, provenance?.note,
  ].join(' ');
  if (hasInvalidSource(quote, edition, citation, provenance?.note)) return 'pending';
  if (textType === 'summary') return chapter && excerpt.condition?.trim() ? 'editorial' : 'pending';
  if (textType === 'paraphrase') return 'editorial';
  const sourceEdition = provenance?.edition?.trim() ?? '';
  const sourceUrl = provenance?.sourceUrl?.trim() ?? '';
  return provenance?.status === 'verified' && sourceEdition && !STRICT_HTTP_URL_RE.test(sourceEdition)
    && STRICT_HTTP_URL_RE.test(sourceUrl)
    && ![sourceEdition, edition, provenance.note ?? ''].some((text) => NON_VERBATIM_EDITION_RE.test(text))
    ? 'verbatim' : 'pending';
}

export function dedupeExcerpts(excerpts: ClassicExcerpt[]): ClassicExcerpt[] {
  const seen = new Set<string>();
  const result: ClassicExcerpt[] = [];
  for (const item of excerpts) {
    const key = `${item.book}::${item.chapter ?? ''}::${item.title}::${item.quote}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

export function isPublishableClassicExcerpt(excerpt: ClassicExcerpt): boolean {
  return resolveClassicProvenanceTier(excerpt) !== 'pending';
}

export function isPublishableReferenceClassic(entry: ReferenceClassicEntry): boolean {
  const { provenance, textType } = entry;
  if (provenance?.status === 'unverified' || (textType !== 'summary' && textType !== 'paraphrase')) return false;
  const [book, chapter, summary, application] = [entry.book, entry.chapter, entry.summary, entry.application].map((s) => s?.trim());
  const sourceUrl = provenance?.sourceUrl?.trim() || entry.sourceUrl?.trim() || '';
  const edition = provenance?.edition?.trim() || entry.edition?.trim() || '';
  if (!book || !chapter || !summary || !application) return false;
  const citation = [book, chapter, edition, sourceUrl, provenance?.note].join(' ');
  return (STRICT_HTTP_URL_RE.test(sourceUrl) || HTTP_URL_RE.test(edition))
    && !hasInvalidSource(summary, edition, citation, provenance?.note);
}

export function formatClassicExcerpts(
  excerpts: readonly ClassicExcerpt[],
  heading?: string,
  options?: FormatClassicExcerptsOptions,
): string {
  const title = heading ?? '典籍片段';
  const publishable = dedupeExcerpts(excerpts.filter(isPublishableClassicExcerpt));

  if (!publishable.length) {
    return options?.showEmptyNote ? `【${title}】\n- 说明：${options.emptyNote ?? DEFAULT_EMPTY_CLASSICS_NOTE}` : '';
  }
  const lines = publishable.map((excerpt) => {
    const source = excerpt.chapter ? `《${excerpt.book}·${excerpt.chapter}》` : `《${excerpt.book}》`;
    const body = resolveClassicProvenanceTier(excerpt) === 'verbatim' ? `原典节录：「${excerpt.quote.trim()}」`
      : `编者释义（非原文${excerpt.textType === 'summary' ? '·资料提要' : ''}）：${stripOuterEditorialQuotes(excerpt.quote)}`;
    return [
      `- ${source}${excerpt.title?.trim() ?? ''}：${body}`,
      ...kvLines([
        ['出处/版本', resolveEditionText(excerpt)], ['出处说明', verifiedNote(excerpt.provenance?.note)],
        ['释义', excerpt.explanation], ['适用口径', excerpt.school], ['命中条件', excerpt.condition],
        ['互斥/反证', excerpt.counterCondition], ['异本/流派', excerpt.variantNote], ['边界说明', verifiedNote(excerpt.verificationNote)],
      ]),
    ].join(' ');
  });
  return `【${title}】\n${lines.join('\n')}`;
}

function verifiedNote(text?: string): string | undefined {
  return text && !PENDING_MARKER_RE.test(text) ? text : undefined;
}

export function formatReferenceClassics(
  entries: readonly ReferenceClassicEntry[],
  matcher: ReferenceClassicMatcher,
  heading = '经典依据',
  options?: FormatClassicExcerptsOptions,
): string {
  const matchedExcerpts: ClassicExcerpt[] = [];
  for (const entry of entries) {
    if (!isPublishableReferenceClassic(entry)) continue;
    const outcome = matcher(entry);
    if (!(typeof outcome === 'boolean' ? outcome : outcome?.matched)) continue;
    const condition = (typeof outcome === 'object' && outcome?.matchedCondition?.trim()) || entry.application!.trim();
    const baseEdition = entry.provenance?.edition?.trim() || entry.edition?.trim();
    const baseUrl = entry.provenance?.sourceUrl?.trim() || entry.sourceUrl?.trim();
    const edition = [baseEdition, baseUrl && !baseEdition?.includes(baseUrl) ? baseUrl : undefined].filter(Boolean).join('；');
    const provenance: ClassicProvenance | undefined = entry.provenance && {
      ...entry.provenance, status: 'editorial',
      ...(baseUrl ? { sourceUrl: baseUrl } : {}), ...(baseEdition ? { edition: baseEdition } : {}),
    };
    matchedExcerpts.push({
      book: entry.book.trim(), chapter: entry.chapter!.trim(), title: '', quote: entry.summary.trim(),
      condition, textType: 'summary', edition, ...(provenance ? { provenance } : {}),
      ...(entry.school ? { school: entry.school } : {}),
      ...(entry.variantNote ? { variantNote: entry.variantNote } : {}),
      ...(entry.counterCondition ? { counterCondition: entry.counterCondition } : {}),
    });
  }

  return formatClassicExcerpts(matchedExcerpts, heading, {
    showEmptyNote: options?.showEmptyNote ?? true,
    emptyNote: options?.emptyNote ?? DEFAULT_EMPTY_CLASSICS_NOTE,
  });
}
