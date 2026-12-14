import type { Method } from '../../method-meta';
import { asRecord } from '../../lib/record-coerce';
import { PROMPT_CATALOG } from '../prompt-catalog';
import groupA from './a.json';
import groupB from './b.json';
import groupC from './c.json';
import { readingContract } from './contract';

import { selectedSchoolOptions, type SchoolField } from './preferences';
export { normalizeSchoolPreferences, selectedSchoolOptions, schoolMethods,
  type SchoolField, type SchoolPreferences, type SchoolSelections } from './preferences';

type Guide = { label: string; focus: string };
type Entry = Record<string, string | Guide> | Method;
type SchoolGroup = { field: SchoolField; title: string; options: readonly (Guide & { id: string })[] };

const entries: Partial<Record<Method, Entry>> = { ...groupA, ...groupB, ...groupC } as Partial<Record<Method, Entry>>;

// 取证步骤与中文名供提示词、网页、CLI / MCP / API 目录共用。已有占法目录沿用其标签。
function group(method: Method, field: SchoolField = 'schools', title = '解读流派与断法'): SchoolGroup[] {
  const entry = entries[method];
  if (typeof entry === 'string') return buildGroup(entry, field, title);
  return buildGroup(method, field, title);
}

function buildGroup(method: Method, field: SchoolField, title: string): SchoolGroup[] {
  const source = entries[method];
  if (!source || typeof source === 'string') return [];
  const existing = (PROMPT_CATALOG as Partial<Record<Method, { schools?: Record<string, { label: string }> }>>)[method]?.schools;
  const options = Object.entries(source).map(([id, guide]) => ({
    id,
    label: existing?.[id]?.label ?? (typeof guide === 'string' ? '' : guide.label),
    focus: (typeof guide === 'string' ? guide : guide.focus).replace(/。$/u, ''),
  }));
  return options.length ? [{ field, title, options }] : [];
}

export function schoolGroups(method: Method): readonly SchoolGroup[] {
  return method === 'bazi-ziwei'
    ? [...group('bazi', 'baziSchools', '八字解读'), ...group('ziwei', 'ziweiSchools', '紫微解读')]
    : group(method);
}

export function selectedSchoolGuides(method: Method, options: unknown) {
  const raw = asRecord(options);
  if (!raw || (!raw.schools && !raw.baziSchools && !raw.ziweiSchools)) return [];
  const selected = selectedSchoolOptions(method, options);
  return schoolGroups(method).flatMap(group => (selected[group.field] ?? []).map(id => {
    const guide = group.options.find(item => item.id === id)!;
    return { ...guide, field: group.field };
  }));
}

export function schoolReadingRule(method: Method, options: unknown): string {
  if (!options) return '';
  const steps = selectedSchoolGuides(method, options).map(({ field, label, focus }) => {
    const system = field === 'baziSchools' ? '八字·' : field === 'ziweiSchools' ? '紫微·' : '';
    return `「${system}${label}」${focus}`;
  });
  return readingContract(steps);
}
