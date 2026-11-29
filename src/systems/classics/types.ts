/**
 * @file types.ts
 * Shared classical text excerpt types for v2-next systems.
 */

export type ClassicTextType = 'verbatim' | 'paraphrase' | 'summary' | 'pending';

export type ClassicProvenanceStatus = 'verified' | 'editorial' | 'unverified';

export interface ClassicProvenance {
  /** 出处核验状态：verified=原典节录（已核公开底本），editorial=编者释义（非原文），unverified=出处待核 */
  status: ClassicProvenanceStatus;
  /** 可公开核验的底本链接（原典节录必填严格 http/https URL） */
  sourceUrl?: string;
  /** 具体版本/刊本/卷次信息（原典节录必填非空具体版本说明） */
  edition?: string;
  /** 核验或出处未核定说明 */
  note?: string;
}

export interface ClassicExcerpt {
  book: string;
  chapter?: string;
  title: string;
  quote: string;
  explanation?: string;
  condition?: string;
  /** 文本性质：verbatim=原典节录，paraphrase=编者释义（非原文），summary=编者释义（非原文·资料提要），pending=出处待核 */
  textType?: ClassicTextType;
  /** 结构化出处模型；原典节录必须显式提供 status='verified'、非空 edition 与严格 http/https sourceUrl，缺失或冲突一律按出处待核过滤 */
  provenance?: ClassicProvenance;
  /** 可核查的版本、刊本或公开古籍出处 */
  edition?: string;
  /** 适用流派或口径 */
  school?: string;
  /** 异本文字或不同流派分歧说明 */
  variantNote?: string;
  /** 互斥条件、反证边界或失灵前提 */
  counterCondition?: string;
  /** 明确标注输入缺失或核验边界 */
  verificationNote?: string;
}

export interface ReferenceClassicEntry {
  id?: string;
  book: string;
  chapter?: string;
  summary: string;
  application?: string;
  sourceUrl?: string;
  edition?: string;
  textType?: ClassicTextType;
  provenance?: ClassicProvenance;
  school?: string;
  variantNote?: string;
  counterCondition?: string;
}

export interface ReferenceClassicMatchResult {
  matched: boolean;
  /** 结合当前盘面、主题或范围生成的具体命中条件说明 */
  matchedCondition?: string;
}

export type ReferenceClassicMatcher = (
  entry: ReferenceClassicEntry,
) => boolean | ReferenceClassicMatchResult;

export interface FormatClassicExcerptsOptions {
  /** 开启古籍但当前盘面/范围无命中时，是否输出显式无命中说明 */
  showEmptyNote?: boolean;
  /** 自定义无命中提示文案 */
  emptyNote?: string;
}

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
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

function resolveEditionText(excerpt: Pick<ClassicExcerpt, 'edition' | 'provenance'>): string {
  const parts: string[] = [];
  const primaryEdition = excerpt.provenance?.edition?.trim() || excerpt.edition?.trim();
  if (primaryEdition) parts.push(primaryEdition);
  const sourceUrl = excerpt.provenance?.sourceUrl?.trim();
  if (sourceUrl) {
    const decodedUrl = safeDecodeUri(sourceUrl);
    const alreadyPresent = parts.some(
      (part) => part.includes(sourceUrl) || safeDecodeUri(part).includes(decodedUrl),
    );
    if (!alreadyPresent) {
      parts.push(sourceUrl);
    }
  }
  return parts.join('；');
}

function hasVerifiableUrl(edition?: string, sourceUrl?: string): boolean {
  const trimmedUrl = sourceUrl?.trim();
  const trimmedEdition = edition?.trim();
  return (
    (Boolean(trimmedUrl) && STRICT_HTTP_URL_RE.test(trimmedUrl!))
    || (Boolean(trimmedEdition) && HTTP_URL_RE.test(trimmedEdition!))
  );
}

function stripOuterEditorialQuotes(text: string): string {
  const trimmed = text.trim();
  if (
    (trimmed.startsWith('「') && trimmed.endsWith('」'))
    || (trimmed.startsWith('“') && trimmed.endsWith('”'))
    || (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * 判定典籍片段的有效出处层级：
 * - 'verbatim'（原典节录）：仅当同时满足 textType==='verbatim'、显式 provenance.status==='verified'、
 *   非空具体 provenance.edition、严格 http/https provenance.sourceUrl，有书名与正文，
 *   且不含待核标记、非原典声明或虚构页码/版本特征时成立。
 *   仅有 textType='verbatim' + edition URL、缺 verified 状态、或 provenance.status==='editorial' 冲突时一律判为 'pending'。
 * - 'editorial'（编者释义（非原文））：显式标注 paraphrase/summary、具备版本说明且无待核/虚构来源标记；
 *   绝不带引号冒充原典。
 * - 'pending'（出处待核）：pending、缺少 textType/provenance、元数据冲突、缺少出处、或含待核/虚构来源标记；
 *   一律过滤，不得输出为典籍证据。
 */
export function resolveClassicProvenanceTier(
  excerpt: ClassicExcerpt,
): 'verbatim' | 'editorial' | 'pending' {
  if (excerpt.provenance?.status === 'unverified') {
    return 'pending';
  }
  if (
    excerpt.textType !== 'verbatim'
    && excerpt.textType !== 'paraphrase'
    && excerpt.textType !== 'summary'
  ) {
    return 'pending';
  }
  const book = excerpt.book?.trim();
  const chapter = excerpt.chapter?.trim() ?? '';
  const quote = excerpt.quote?.trim();
  const edition = resolveEditionText(excerpt);
  if (!book || !quote || !edition) {
    return 'pending';
  }
  const combinedSourceCheck = `${book} ${chapter} ${edition} ${excerpt.edition ?? ''} ${excerpt.provenance?.edition ?? ''} ${excerpt.provenance?.sourceUrl ?? ''} ${excerpt.provenance?.note ?? ''}`;
  if (
    PENDING_MARKER_RE.test(edition)
    || PENDING_MARKER_RE.test(quote)
    || PENDING_MARKER_RE.test(excerpt.provenance?.note ?? '')
    || FABRICATED_SOURCE_RE.test(combinedSourceCheck)
    || FABRICATED_SOURCE_RE.test(quote)
  ) {
    return 'pending';
  }
  if (excerpt.textType === 'summary') {
    if (!chapter || !excerpt.condition?.trim()) {
      return 'pending';
    }
    return 'editorial';
  }
  if (excerpt.textType === 'verbatim') {
    const provenance = excerpt.provenance;
    if (provenance?.status !== 'verified') {
      return 'pending';
    }
    const provenanceEdition = provenance.edition?.trim() ?? '';
    const provenanceUrl = provenance.sourceUrl?.trim() ?? '';
    if (
      !provenanceEdition
      || STRICT_HTTP_URL_RE.test(provenanceEdition)
      || !STRICT_HTTP_URL_RE.test(provenanceUrl)
      || NON_VERBATIM_EDITION_RE.test(provenanceEdition)
      || NON_VERBATIM_EDITION_RE.test(edition)
      || NON_VERBATIM_EDITION_RE.test(provenance.note ?? '')
    ) {
      return 'pending';
    }
    return 'verbatim';
  }
  return 'editorial';
}

/**
 * Deduplicate classic excerpts while preserving insertion order.
 */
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

/**
 * 判断典籍片段是否具备公开进入提示词的最低核验条件：
 * 仅「原典节录」（verbatim + 显式 provenance.status='verified' + 非空具体 provenance.edition + 严格 http/https provenance.sourceUrl）
 * 或显式「编者释义（非原文）」（paraphrase/summary）可进入输出；
 * 「出处待核」（pending、缺 textType/provenance、状态冲突、无公开链接的原典声明、含待核或虚构页码/版本标记）一律过滤。
 */
export function isPublishableClassicExcerpt(excerpt: ClassicExcerpt): boolean {
  return resolveClassicProvenanceTier(excerpt) !== 'pending';
}

/**
 * 判断 reference.classics 中的资料提要是否具备可公开进入提示词的核验条件：
 * summary 本质为资料提要（非原文），绝不接受 textType==='verbatim'；
 * 仅允许显式 summary/paraphrase（且非 unverified），具备书名、篇目、提要正文、适用条件及可追溯 URL/版本出处，
 * 且不含待核或虚构页码/版本特征。
 */
export function isPublishableReferenceClassic(entry: ReferenceClassicEntry): boolean {
  if (entry.provenance?.status === 'unverified') {
    return false;
  }
  if (entry.textType !== 'summary' && entry.textType !== 'paraphrase') {
    return false;
  }
  const book = entry.book?.trim();
  const chapter = entry.chapter?.trim();
  const summary = entry.summary?.trim();
  const application = entry.application?.trim();
  const sourceUrl = entry.provenance?.sourceUrl?.trim() || entry.sourceUrl?.trim();
  const edition = entry.provenance?.edition?.trim() || entry.edition?.trim();
  if (!book || !chapter || !summary || !application) {
    return false;
  }
  if (!hasVerifiableUrl(edition, sourceUrl)) {
    return false;
  }
  const combinedSourceCheck = `${book} ${chapter} ${edition ?? ''} ${sourceUrl ?? ''} ${entry.provenance?.note ?? ''}`;
  if (
    PENDING_MARKER_RE.test(summary)
    || (edition && PENDING_MARKER_RE.test(edition))
    || PENDING_MARKER_RE.test(entry.provenance?.note ?? '')
    || FABRICATED_SOURCE_RE.test(combinedSourceCheck)
    || FABRICATED_SOURCE_RE.test(summary)
  ) {
    return false;
  }
  return true;
}

/**
 * 将典籍片段列表格式化为可直接嵌入提示词或报告的文本块。
 * 严格区分「原典节录」（加引号）与「编者释义（非原文）」（绝不加引号冒充原典）；
 * 「出处待核」条目一律过滤，绝不向模型输出待核正文或虚构出处。
 */
export function formatClassicExcerpts(
  excerpts: readonly ClassicExcerpt[],
  heading?: string,
  options?: FormatClassicExcerptsOptions,
): string {
  const title = heading ?? '典籍片段';
  const publishable = dedupeExcerpts(excerpts.filter(isPublishableClassicExcerpt));

  if (publishable.length === 0) {
    if (!options?.showEmptyNote) {
      return '';
    }
    const note = options.emptyNote ?? DEFAULT_EMPTY_CLASSICS_NOTE;
    return `【${title}】\n- 说明：${note}`;
  }

  const lines = publishable.map((excerpt) => {
    const tier = resolveClassicProvenanceTier(excerpt);
    const source = excerpt.chapter
      ? `《${excerpt.book}·${excerpt.chapter}》`
      : `《${excerpt.book}》`;
    const body =
      tier === 'verbatim'
        ? `原典节录：「${excerpt.quote.trim()}」`
        : excerpt.textType === 'summary'
          ? `编者释义（非原文·资料提要）：${stripOuterEditorialQuotes(excerpt.quote)}`
          : `编者释义（非原文）：${stripOuterEditorialQuotes(excerpt.quote)}`;
    const titlePart = excerpt.title?.trim() ? excerpt.title.trim() : '';
    const parts = [`- ${source}${titlePart}：${body}`];
    parts.push(`出处/版本：${resolveEditionText(excerpt)}`);
    if (excerpt.provenance?.note?.trim() && !PENDING_MARKER_RE.test(excerpt.provenance.note)) {
      parts.push(`出处说明：${excerpt.provenance.note.trim()}`);
    }
    if (excerpt.explanation?.trim()) {
      parts.push(`释义：${excerpt.explanation.trim()}`);
    }
    if (excerpt.school?.trim()) {
      parts.push(`适用口径：${excerpt.school.trim()}`);
    }
    if (excerpt.condition?.trim()) {
      parts.push(`命中条件：${excerpt.condition.trim()}`);
    }
    if (excerpt.counterCondition?.trim()) {
      parts.push(`互斥/反证：${excerpt.counterCondition.trim()}`);
    }
    if (excerpt.variantNote?.trim()) {
      parts.push(`异本/流派：${excerpt.variantNote.trim()}`);
    }
    if (excerpt.verificationNote?.trim() && !PENDING_MARKER_RE.test(excerpt.verificationNote)) {
      parts.push(`边界说明：${excerpt.verificationNote.trim()}`);
    }
    return parts.join(' ');
  });

  return `【${title}】\n${lines.join('\n')}`;
}

/**
 * 统一门控并格式化各术数 reference.classics 资料提要：
 * 1. 先核验条目完整性（仅允许 summary/paraphrase，拒绝 verbatim；需书名、篇目、提要、适用条件与可追溯 URL/版本出处）；
 * 2. 再按当前盘面、方法、主题与范围的显式匹配器筛选，不匹配或无法判定者一律省略；
 * 3. 复用 formatClassicExcerpts 统一强制标为「编者释义（非原文·资料提要）」并保留原出处链接，绝不输出「原典节录：「...」」。
 */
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
    const isMatched = typeof outcome === 'boolean' ? outcome : Boolean(outcome?.matched);
    if (!isMatched) continue;
    const matchedCondition =
      typeof outcome === 'object' && outcome?.matchedCondition?.trim()
        ? outcome.matchedCondition.trim()
        : entry.application!.trim();
    const editionParts: string[] = [];
    const baseEdition = entry.provenance?.edition?.trim() || entry.edition?.trim();
    const baseUrl = entry.provenance?.sourceUrl?.trim() || entry.sourceUrl?.trim();
    if (baseEdition) editionParts.push(baseEdition);
    if (baseUrl && !editionParts.some((part) => part.includes(baseUrl))) {
      editionParts.push(baseUrl);
    }
    const normalizedProvenance: ClassicProvenance | undefined = entry.provenance
      ? {
          ...entry.provenance,
          status: 'editorial',
          ...(baseUrl ? { sourceUrl: baseUrl } : {}),
          ...(baseEdition ? { edition: baseEdition } : {}),
        }
      : undefined;
    matchedExcerpts.push({
      book: entry.book.trim(),
      chapter: entry.chapter!.trim(),
      title: '',
      quote: entry.summary.trim(),
      condition: matchedCondition,
      textType: 'summary',
      ...(normalizedProvenance ? { provenance: normalizedProvenance } : {}),
      edition: editionParts.join('；'),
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
