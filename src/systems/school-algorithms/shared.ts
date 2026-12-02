import { BRANCH_WUXING, isKe, isSheng, KE_MAP, STEM_WUXING } from '../ganzhi-foundation';

export interface SchoolStructuredVerdict {
  stance: string;
  primaryFocus: string;
  favorableSignals: string[];
  riskSignals: string[];
  score?: number;
  keyConclusion: string;
}

export interface SchoolAlgorithmEvaluation {
  school: string;
  label: string;
  ruleFocus: string;
  findings: string[];
  structuredVerdict?: SchoolStructuredVerdict;
}

export function clampScore(value: number, min = 10, max = 98): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export const WUXING_CONTROL: Record<string, string> = KE_MAP;

export function compareWuxing(subject: string, object: string): '比和' | '主生客' | '客生主' | '主克客' | '客克主' | '未明' {
  if (!subject || !object) return '未明';
  if (subject === object) return '比和';
  if (isSheng(subject, object)) return '主生客';
  if (isSheng(object, subject)) return '客生主';
  if (isKe(subject, object)) return '主克客';
  if (isKe(object, subject)) return '客克主';
  return '未明';
}

export const BRANCH_ELEMENT: Record<string, string> = BRANCH_WUXING;
export const STEM_ELEMENT: Record<string, string> = STEM_WUXING;

