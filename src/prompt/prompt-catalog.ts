import rawCatalog from './prompt-catalog.json';

export type CatalogSubtopic = { id: string; label: string };

type RawCatalog = typeof rawCatalog;
export type PromptCatalogMethod = keyof RawCatalog['methods'];

type ExpandedEntry<M extends PromptCatalogMethod> = Omit<
  RawCatalog['methods'][M],
  'topicIds' | 'scopeIds' | 'defaultScope'
> & {
  topicIds: string[];
  subtopics: Record<string, CatalogSubtopic[]>;
  scopeIds: string[];
  defaultScope: string;
};

export type PromptCatalog = {
  [M in PromptCatalogMethod]: ExpandedEntry<M>;
};

const sharedSubtopics = rawCatalog.sharedSubtopics as Record<string, readonly CatalogSubtopic[]>;

export const PROMPT_CATALOG = Object.fromEntries(
  (Object.keys(rawCatalog.methods) as PromptCatalogMethod[]).map((method) => {
    const entry = rawCatalog.methods[method];
    const subtopics = Object.fromEntries(
      entry.topicIds.flatMap((topicId) =>
        Object.hasOwn(sharedSubtopics, topicId)
          ? [[topicId, sharedSubtopics[topicId].map((item) => ({ ...item }))]]
          : [],
      ),
    );
    return [
      method,
      {
        ...entry,
        topicIds: [...entry.topicIds],
        subtopics,
        scopeIds: [...entry.scopeIds],
      },
    ];
  }),
) as unknown as PromptCatalog;

export function catalogSubtopic(method: PromptCatalogMethod, topicId: string | undefined, subtopicId: string) {
  const topics = PROMPT_CATALOG[method].subtopics;
  return topicId && Object.hasOwn(topics, topicId)
    ? topics[topicId]?.find(item => item.id === subtopicId) : undefined;
}
