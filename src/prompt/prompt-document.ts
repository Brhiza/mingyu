import type { SectionBlock } from '../systems/shared/declarative';
import { parsePromptBlocks, renderPromptBlock, renderPromptBlocks, type ParsePromptBlocksOptions } from './prompt-blocks';
import { formatPromptQuestion, joinPromptQuestion, quoteBodyQuestionHeadings, splitPromptQuestion } from './prompt-question';
import { promptSectionId, type PromptSectionId } from './prompt-section-ids';
import type { PromptMeta } from './prompt-meta';

export type RepromptOutput = { text: string; promptMeta?: PromptMeta };

interface SectionCopy {
  header: string;
  body: string;
  id?: PromptSectionId;
}

export interface PromptSection extends SectionCopy {
  id: PromptSectionId;
  /** Preserve source formatting for direct engine consumers. */
  sourceSeparator?: string;
  sourceSuffix?: string;
  /** 仅契约携带，不把用户原文或其他章节解释为时间约束。 */
  window?: import('../router-model/relative-window').RelativeWindow;
}

export interface PromptDocument {
  sections: readonly PromptSection[];
  question?: { id: 'question'; text: string };
}

export type SectionMatcher = string | RegExp | ((section: PromptSection) => boolean);

function matchesSection(section: PromptSection, matcher: SectionMatcher): boolean {
  if (typeof matcher === 'string') return section.header === matcher || section.id === matcher;
  if (matcher instanceof RegExp) return matcher.test(section.header);
  return matcher(section);
}

export function promptSection({ id, header, body }: SectionCopy): PromptSection {
  return { id: id ?? promptSectionId(header), header, body };
}

export function parsePromptSections(body: string, options?: ParsePromptBlocksOptions): PromptSection[] {
  return body.trim() ? parsePromptBlocks(body, options).map(promptSection) : [];
}

export function promptSectionsFromCopy(
  blocks: ReadonlyArray<SectionBlock & { id?: PromptSectionId }>,
): PromptSection[] {
  return blocks.flatMap(({ id, title, lines }) => {
    const body = lines.filter((line): line is string => typeof line === 'string' && line.length > 0).join('\n');
    if (!body) return [];
    if (title) return [promptSection({ id, header: `【${title}】`, body })];
    const sections = parsePromptBlocks(body);
    return sections.map((block, index) => {
      const section = promptSection(block);
      const previous = sections[index - 1];
      const lastLine = previous?.lines.findLastIndex((line) => Boolean(line.trim()));
      return previous && lastLine !== undefined
        ? { ...section, sourceSeparator: '\n'.repeat(1 + previous.lines.length - Math.max(lastLine + 1, 0)) }
        : section;
    });
  });
}

export function parsePromptDocument(rawText: string, options?: ParsePromptBlocksOptions): PromptDocument {
  const { body, questionSection } = splitPromptQuestion(rawText);
  return {
    sections: parsePromptSections(body, options),
    ...(questionSection ? { question: { id: 'question', text: questionSection } } : {}),
  };
}

export function createPromptDocument(sections: readonly PromptSection[], question?: string): PromptDocument {
  return { sections, ...(question === undefined ? {} : { question: { id: 'question', text: formatPromptQuestion(question) } }) };
}

export function renderPromptDocument(doc: PromptDocument, cleanBody?: (body: string) => string): string {
  const body = renderPromptBlocks(doc.sections);
  const rendered = cleanBody ? cleanBody(body) : body;
  return joinPromptQuestion(doc.question ? quoteBodyQuestionHeadings(rendered) : rendered, doc.question?.text ?? '');
}

function renderSourcePrompt(doc: PromptDocument): string {
  const sections = doc.sections.filter(({ header, body }) => header || body);
  const body = sections.map((section, index) =>
    `${index ? section.sourceSeparator ?? '\n\n' : ''}${renderPromptBlock(section)}${section.sourceSuffix ?? ''}`,
  ).join('');
  return [doc.question ? quoteBodyQuestionHeadings(body) : body, doc.question?.text].filter(Boolean).join('\n\n');
}

const sourceDocuments = new WeakMap<object, PromptDocument>();
const parsedPrompts = new WeakMap<object, { text: string; document: PromptDocument }>();

/** Keep the existing prompt shape for callers that read text directly. */
export function documentPrompt<T extends object = {}>(doc: PromptDocument, metadata?: T): { text: string } & T {
  let text: string | undefined;
  const prompt = { ...metadata, get text() { return text ??= renderSourcePrompt(doc); } } as { text: string } & T;
  sourceDocuments.set(prompt, doc);
  return prompt;
}

export function sourcePromptDocument(prompt: object): PromptDocument | undefined {
  return sourceDocuments.get(prompt);
}

export async function withPromptMeta(
  prompt: Promise<{ text: string }> | { text: string },
  promptMeta: PromptMeta,
): Promise<RepromptOutput> {
  const resolved = await prompt;
  const doc = sourcePromptDocument(resolved);
  return doc ? documentPrompt(doc, { promptMeta }) : { ...resolved, promptMeta };
}

export function readPromptDocument(prompt: { text: string }): PromptDocument {
  const source = sourcePromptDocument(prompt);
  if (source) return source;
  const text = prompt.text;
  const cached = parsedPrompts.get(prompt);
  if (cached?.text === text) return cached.document;
  const document = parsePromptDocument(text);
  parsedPrompts.set(prompt, { text, document });
  return document;
}

export function hasSection(doc: PromptDocument, matcher: SectionMatcher): boolean {
  return doc.sections.some((section) => matchesSection(section, matcher));
}

export function prependSection(
  doc: PromptDocument,
  section: SectionCopy,
  options?: { ifMissing?: boolean },
): PromptDocument {
  if (!section.header && !section.body) return doc;
  const next = promptSection(section);
  if (options?.ifMissing && next.header && hasSection(doc, section.id ?? next.header)) return doc;
  return { ...doc, sections: [next, ...doc.sections] };
}

export function insertSectionBefore(
  doc: PromptDocument,
  anchor: SectionMatcher,
  sections: SectionCopy | readonly SectionCopy[],
): PromptDocument {
  const additions = (Array.isArray(sections) ? sections : [sections])
    .filter((section) => Boolean(section.header || section.body)).map(promptSection);
  if (!additions.length) return doc;
  const index = doc.sections.findIndex((section) => matchesSection(section, anchor));
  if (index < 0) return { ...doc, sections: [...doc.sections, ...additions] };
  return {
    ...doc,
    sections: [...doc.sections.slice(0, index), ...additions, ...doc.sections.slice(index)],
  };
}

export function removeSections(doc: PromptDocument, matcher: SectionMatcher): PromptDocument {
  const sections = doc.sections.filter((section) => !matchesSection(section, matcher));
  return sections.length === doc.sections.length ? doc : { ...doc, sections };
}

export function mapSections(
  doc: PromptDocument,
  mapper: (section: PromptSection, index: number) => PromptSection | null | undefined,
): PromptDocument {
  const sections = doc.sections.flatMap((section, index) => mapper(section, index) ?? []);
  return sections.length === doc.sections.length && sections.every((section, index) => section === doc.sections[index])
    ? doc
    : { ...doc, sections };
}
