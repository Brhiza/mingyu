import definitions from './definitions.json';
import { BRANCH_WUXING, isKe, isSheng, STEM_WUXING } from '../ganzhi-foundation';
import { getPath } from '../shared/declarative';
import { selectedSchools } from '../shared/school-selection';

export interface SchoolVerdictSignals {
  favorableElements?: readonly string[];
  avoidElements?: readonly string[];
  strengthBias?: 'suppress-strong' | 'support-weak' | 'balanced' | 'special';
  xinpaiStrength?: 'strong' | 'weak' | 'balanced';
  monthVoidFallbackToYear?: boolean;
  climateUrgency?: string;
  primaryClimateElement?: string;
  patternGrade?: string;
  workAxis?: string;
}
export interface SchoolStructuredVerdict {
  stance: string; primaryFocus: string; favorableSignals: string[]; riskSignals: string[];
  score?: number; keyConclusion: string; signals?: SchoolVerdictSignals;
}
export interface SchoolAlgorithmEvaluation {
  school: string; label: string; ruleFocus: string;
  findings: string[]; structuredVerdict?: SchoolStructuredVerdict;
}

type Facts = Readonly<Record<string, unknown>>;
type Choice<T> = { when: string; then: T; otherwise: T };
type Field = string | { when: string; then: Field; otherwise: Field };
type Line = Field | { spread: Lines };
type Lines = string | readonly Line[] | { when: string; then: Lines; otherwise: Lines };
type Definition = Pick<SchoolAlgorithmEvaluation, 'label' | 'ruleFocus'> & {
  findings: Lines;
  structuredVerdict?: { stance: Field; primaryFocus: string; favorableSignals: Lines;
    riskSignals: Lines; score?: string; keyConclusion: Field };
};
const catalog = definitions as unknown as Record<keyof typeof definitions, Readonly<Record<string, Definition>>>;

// A placeholder on its own keeps the fact's type so a row can insert a list or test a count.
function buildSchoolResult({ label, ruleFocus, findings, structuredVerdict }: Definition, facts: Facts) {
  const lookup = (path: string): unknown => getPath(facts, path);
  const value = (text: string): unknown => {
    const reference = /^\{([\w.]+)\}$/.exec(text);
    return reference ? lookup(reference[1]) : interpolate(text, lookup);
  };
  const choose = <T>({ when, then, otherwise }: Choice<T>) => value(when) ? then : otherwise;
  const render = (field: Field): string => typeof field === 'string' ? String(value(field)) : render(choose(field));
  const lines = (template: Lines): string[] => {
    if (typeof template === 'string') return value(template) as string[];
    if ('when' in template) return lines(choose(template));
    return template.flatMap((line) => typeof line === 'object' && 'spread' in line ? lines(line.spread) : [render(line)]);
  };
  const result = { label, ruleFocus, findings: lines(findings) };
  if (!structuredVerdict) return result;
  return { ...result, structuredVerdict: {
    stance: render(structuredVerdict.stance), primaryFocus: structuredVerdict.primaryFocus,
    favorableSignals: lines(structuredVerdict.favorableSignals), riskSignals: lines(structuredVerdict.riskSignals),
    ...(structuredVerdict.score === undefined ? {} : { score: value(structuredVerdict.score) as number }),
    keyConclusion: render(structuredVerdict.keyConclusion),
  } };
}

export function evaluateSelectedSchools<Id extends string, Evidence>(
  schools: readonly Id[] | undefined,
  fallback: Id,
  evaluate: Record<Id, () => Evidence>,
  format: (id: Id, evidence: Evidence) => Omit<SchoolAlgorithmEvaluation, 'school'>,
): SchoolAlgorithmEvaluation[] {
  return selectedSchools(schools).map((school) => {
    const id = Object.hasOwn(evaluate, school) ? school : fallback;
    return { school, ...format(id, evaluate[id]()) };
  });
}

export function evaluateSchoolRules<Id extends string>(
  system: keyof typeof definitions, schools: readonly Id[] | undefined, fallback: Id, evaluate: Record<Id, () => Facts>,
): SchoolAlgorithmEvaluation[] {
  return evaluateSelectedSchools(schools, fallback, evaluate, (id, facts) => buildSchoolResult(catalog[system][id], facts));
}

export function clampScore(value: number, min = 10, max = 98): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export const BRANCH_ELEMENT: Record<string, string> = BRANCH_WUXING;
export const STEM_ELEMENT: Record<string, string> = STEM_WUXING;

export function compareWuxing(subject: string, object: string): '比和' | '主生客' | '客生主' | '主克客' | '客克主' | '未明' {
  if (!subject || !object) return '未明';
  if (subject === object) return '比和';
  if (isSheng(subject, object)) return '主生客';
  if (isSheng(object, subject)) return '客生主';
  if (isKe(subject, object)) return '主克客';
  return isKe(object, subject) ? '客克主' : '未明';
}

export { default as schoolNotes } from './notes.json';
export const signals = (...items: Array<string | false | number | undefined>): string[] =>
  items.filter((item): item is string => typeof item === 'string' && item.length > 0);
function interpolate(template: string, lookup: (path: string) => unknown): string {
  return template.replace(/\{([\w.]+)\}/g, (_, path) => String(lookup(path)));
}
export const renderNote = (template: string, facts: Facts): string => interpolate(template, (path) => getPath(facts, path));
