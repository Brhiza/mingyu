import descriptorData from './data/evidence-descriptors.json';
import { fillText } from './rule-text';
import { type QimenPalaceIndex } from './palace-index';
import type { QimenData, QimenJiuGongGe } from './types';
import { CALCULATION_FACT_LIMITATION, RULE_SOURCE_LIMITATION } from './evidence-types';
import type { QimenCalculationEvidenceFact, QimenRuleSourceFact } from './evidence-types';
import { SCOPE_LABELS, getActiveGanZhi } from './evidence-palaces';
import type { QimenEvidenceScope } from './evidence-palaces';

function buildLeaderFact(
  field: 'zhiFu' | 'zhiShi', leader: string, activeGanZhi: string, palace: QimenJiuGongGe | undefined,
): QimenCalculationEvidenceFact {
  const stage = field === 'zhiFu' ? '值符定位' : '值使定位';
  return {
    key: `qimen:calculation:${field.toLowerCase()}`,
    stage,
    status: palace ? '已确定' : '落宫缺失',
    inputs: { activeGanZhi, [field]: leader },
    result: { [field]: leader, ...(palace ? { palace: palace.gong, palaceName: palace.name } : { palaceName: '落宫未检出' }) },
    promptText: `${stage}：${leader}${palace ? `落${palace.name}` : '落宫未检出'}`,
    sourceKeys: ['rule:qimen:leaders', 'rule:qimen:layout'],
    limitation: CALCULATION_FACT_LIMITATION,
  };
}

export function buildSetupFacts(data: QimenData, index: QimenPalaceIndex, scope: QimenEvidenceScope) {
  const scopeLabel = SCOPE_LABELS[scope];
  const layoutMethod = data.method ?? 'zhuanpan';
  const layoutMethodLabel = layoutMethod === 'feipan' ? '飞盘法' : '转盘法';
  const juMethod =
    data.juMethod ?? (data.timeInfo?.juMethod as 'chaibu' | 'zhirun' | 'maoshan' | undefined) ?? 'chaibu';
  const juMethodLabel = juMethod === 'zhirun' ? '置闰法' : juMethod === 'maoshan' ? '茅山道人法' : '拆补法';
  const isYearOrMonth = scope === 'year' || scope === 'month';
  const setupMethodLabel = isYearOrMonth ? '三元阴遁定局' : juMethodLabel;
  const juTerm = data.timeInfo.juTerm || data.timeInfo.solarTerm;
  const activeGanZhi = getActiveGanZhi(data);
  const setup = descriptorData.setupRules[scope];
  const { year, month, day, hour } = data.ganzhi;
  const { epoch, solarTerm, juMethodNote } = data.timeInfo;
  const { isYangDun, juShu } = data;
  const templates = descriptorData.calculationTemplates;
  const sourcesByRule = {
    setup: setup.setup,
    leaders: setup.leaders,
    layout: layoutMethod === 'feipan' ? descriptorData.flyingLayoutSources : setup.layout,
    relations: descriptorData.sources.ruleSourceFacts,
  };
  const setupPromptText = isYearOrMonth
    ? fillText(templates.yearMonthSetup, [scopeLabel, year, epoch, juShu])
    : fillText(templates.dayHourSetup, [scopeLabel, juMethodLabel, juMethodNote ? `；${juMethodNote}` : '']);
  const ruleSourceFacts: QimenRuleSourceFact[] = descriptorData.ruleSources.map((entry) => ({
    key: `rule:qimen:${entry.id}`,
    status: '已声明',
    category: entry.category as QimenRuleSourceFact['category'],
    rule: entry.rule ? fillText(entry.rule, [layoutMethodLabel]) : setup.rule,
    appliesTo: [...entry.appliesTo],
    sources: [...sourcesByRule[entry.id as keyof typeof sourcesByRule]],
    promptText: entry.text ? fillText(entry.text, [layoutMethodLabel]) : setupPromptText,
    limitation: RULE_SOURCE_LIMITATION,
  }));
  const calculation = (
    id: string, stage: QimenCalculationEvidenceFact['stage'],
    inputs: QimenCalculationEvidenceFact['inputs'], result: QimenCalculationEvidenceFact['result'], promptText: string,
  ): QimenCalculationEvidenceFact => ({
    key: `qimen:calculation:${id}`, stage, status: '已确定', inputs, result, promptText,
    sourceKeys: ['rule:qimen:setup'], limitation: CALCULATION_FACT_LIMITATION,
  });
  const setupText = isYearOrMonth
    ? fillText(templates.yearMonthResult, [year, epoch, juShu])
    : fillText(templates.dayHourResult, [juTerm, epoch, isYangDun ? '阳遁' : '阴遁', juShu,
      juTerm !== solarTerm ? `；排盘时实际节气为${solarTerm}` : '']);
  const calculationEvidenceFacts = [
    calculation('scope', '排盘范围', { scope, activeGanZhi, layoutMethod }, { scopeLabel, activeGanZhi, layoutMethodLabel },
      fillText(templates.scope, [scopeLabel, layoutMethodLabel, setupMethodLabel, activeGanZhi])),
    calculation('setup', '定局', isYearOrMonth ? { yearGanZhi: year, epoch, activeGanZhi }
      : { solarTerm, juTerm, epoch, activeGanZhi }, { isYangDun, juShu }, setupText),
    buildLeaderFact('zhiFu', data.zhiFu, activeGanZhi, index.byStar[data.zhiFu]),
    buildLeaderFact('zhiShi', data.zhiShi, activeGanZhi, index.byDoor[data.zhiShi]),
    calculation('ganzhi', '四柱背景', {}, { year, month, day, hour }, fillText(templates.ganzhi, [year, month, day, hour])),
  ];
  return { ruleSourceFacts, calculationEvidenceFacts };
}
