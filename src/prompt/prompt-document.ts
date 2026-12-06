import { parsePromptBlocks, renderPromptBlocks, type ParsePromptBlocksOptions } from './prompt-blocks';
import { joinPromptQuestion, splitPromptQuestion } from './prompt-question';

export interface PromptSection {
  header: string;
  body: string;
}

export interface PromptDocument {
  sections: PromptSection[];
  questionSection: string;
}

export type SectionMatcher = string | RegExp | ((section: PromptSection) => boolean);

function matchesSection(section: PromptSection, matcher: SectionMatcher): boolean {
  if (typeof matcher === 'string') return section.header === matcher;
  if (matcher instanceof RegExp) return matcher.test(section.header);
  return matcher(section);
}

export function parsePromptDocument(rawText: string, options?: ParsePromptBlocksOptions): PromptDocument {
  const { body, questionSection } = splitPromptQuestion(rawText);
  const sections = body.trim()
    ? parsePromptBlocks(body, options).map(({ header, body: sectionBody }) => ({ header, body: sectionBody }))
    : [];
  return { sections, questionSection };
}

export function renderPromptDocument(doc: PromptDocument): string {
  return joinPromptQuestion(renderPromptBlocks(doc.sections), doc.questionSection);
}

export function hasSection(doc: PromptDocument, matcher: SectionMatcher): boolean {
  return doc.sections.some((section) => matchesSection(section, matcher));
}

export function prependSection(
  doc: PromptDocument,
  section: PromptSection,
  options?: { ifMissing?: boolean },
): PromptDocument {
  if (!section.header && !section.body) return doc;
  if (options?.ifMissing && section.header && hasSection(doc, section.header)) return doc;
  return { ...doc, sections: [section, ...doc.sections] };
}

export function insertSectionBefore(
  doc: PromptDocument,
  anchor: SectionMatcher,
  sections: PromptSection | readonly PromptSection[],
): PromptDocument {
  const additions = (Array.isArray(sections) ? sections : [sections])
    .filter((section) => Boolean(section.header || section.body));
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
  const sections: PromptSection[] = [];
  let changed = false;
  doc.sections.forEach((section, index) => {
    const next = mapper(section, index);
    if (next === null || next === undefined) {
      changed = true;
      return;
    }
    if (next !== section) changed = true;
    sections.push(next);
  });
  return changed ? { ...doc, sections } : doc;
}
