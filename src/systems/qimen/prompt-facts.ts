import { formatSections } from '../shared/declarative';
import { buildQimenStarDoorStateSummary, type QimenEvidenceAnalysis } from './evidence';
import type { QimenData } from './types';

export function qimenFactsSection(data: QimenData, evidence: QimenEvidenceAnalysis, kind: 'setup' | 'board') {
  if (kind === 'setup') {
    return formatSections([{ title: '起局与规则', lines: [
      evidence.calculationEvidenceFacts.map((fact) => fact.promptText).join('；'),
      evidence.ruleSourceFacts[0]?.promptText,
    ] }]);
  }
  return formatSections([{ title: '九宫', lines: [
    ...evidence.palaceFacts.map((fact) => fact.promptText), buildQimenStarDoorStateSummary(data),
  ] }]);
}
