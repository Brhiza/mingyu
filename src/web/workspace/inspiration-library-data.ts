import library from '../../data/inspiration-library.json';
import type { Method } from '../../schemas/index';

export type InspirationContextMode = 'natal' | 'compatibility' | 'divination' | 'tool';
export type InspirationMethod = Method | 'custom-oracle';

export interface InspirationEntry {
  label: string;
  question: string;
  prompt?: string;
  keywords?: string;
}

export interface InspirationSubSection {
  id: string;
  heading: string;
  items: readonly InspirationEntry[];
}

export interface InspirationTabGroup {
  id: string;
  label: string;
  sections: readonly InspirationSubSection[];
}

type StoredSection = Omit<InspirationSubSection, 'items'> & { items: readonly (readonly string[])[] };
type StoredGroup = { label: string; sections: readonly StoredSection[] };

function decodeGroup<Group extends StoredGroup>(group: Group) {
  return {
    ...group,
    sections: group.sections.map(({ id, heading, items }): InspirationSubSection => ({
      id, heading,
      items: items.map(([label, question, keywords, focusScope]): InspirationEntry => ({
        label, question,
        ...(focusScope !== undefined ? {
          prompt: `请围绕「${label}」深入解读，重点覆盖：${focusScope}。先给清晰结论，再结合本命与当下阶段岁运说明现实表现、时间节奏与可调整边界。`,
        } : {}),
        ...(keywords ? { keywords } : {}),
      })),
    })),
  };
}

export const MATTER_INSPIRATION_TABS: readonly InspirationTabGroup[] = library.matter.map(decodeGroup);
export const NATAL_INSPIRATION_TABS: readonly InspirationTabGroup[] = library.natal.map(decodeGroup);
export const COMPAT_INSPIRATION_TABS: readonly InspirationTabGroup[] = library.compatibility.map(decodeGroup);
export const METHOD_SPECIAL_INSPIRATION: Partial<
  Record<InspirationMethod, { label: string; sections: readonly InspirationSubSection[] }>
> = Object.fromEntries(Object.entries(library.methods).map(([method, group]) => [method, decodeGroup(group)]));
