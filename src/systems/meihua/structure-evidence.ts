import tables from './data/evidence-data.json';
import { trigrams as trigramsByIndex } from './trigrams';
import { getSeasonState, isKe, isSheng } from '../calendar';
import { indexBy, matchRules, type DeclarativeRule } from '../shared/declarative';
import { renderNote } from '../school-algorithms/shared';
import { inspectSixLinePositions } from '../liuyao/line-index';
import { evidenceText } from './evidence-text';
import type {
  MeihuaEvidenceStageKey, MeihuaStageEvidence, MeihuaHexagramFact,
  MeihuaYaoFact, MeihuaYaoCoverageFact, MeihuaStageCoverageFact,
  MeihuaTransitionFact, MeihuaTraditionalFact, MeihuaData,
} from './evidence-types';

const neutralizeRiskText = /无咎|无悔|悔亡|无不利/g;
type SignalText = { original: string; risk: string };
const traditionalSignalRules = (tables.traditionalSignalRules as Array<[string, string, boolean]>)
  .map(([pattern, produce, risk]): DeclarativeRule<SignalText, string> => {
    const regex = new RegExp(pattern);
    return { when: (text) => regex.test(risk ? text.risk : text.original), produce };
  });
const traditionalTopicRules = tables.traditionalTopicRules.map(([pattern, produce]): DeclarativeRule<string, string> => {
  const regex = new RegExp(pattern);
  return { when: (text) => regex.test(text), produce };
});

function classifyTraditionalSignals(original: string): string[] {
  const signals = matchRules({ original, risk: original.replace(neutralizeRiskText, '') }, traditionalSignalRules);
  return signals.length ? signals : ['未见明确吉凶或进退标签'];
}

function classifyTraditionalTopics(text: string): string[] {
  const topics = matchRules(text, traditionalTopicRules);
  return topics.length ? topics : ['通用处境类象'];
}

export function conditionMeihuaTraditionalText(
  text: string,
  context: {
    stage: MeihuaTraditionalFact['stage'];
    hexagram: string;
    kind: MeihuaTraditionalFact['kind'];
    yaoPosition?: number;
    isMoving?: boolean;
  },
): Pick<MeihuaTraditionalFact, 'promptText' | 'traditionalSignals' | 'topicTags'> {
  const traditionalSignals = classifyTraditionalSignals(text);
  const topicTags = classifyTraditionalTopics(text);
  const location =
    context.kind === '卦辞'
      ? `${context.stage}${context.hexagram}卦辞`
      : context.kind === '用辞'
        ? `${context.stage}${context.hexagram}特殊用辞`
        : `${context.stage}${context.hexagram}第${context.yaoPosition ?? '?'}爻爻辞`;
  const promptText =
    context.kind === '用辞'
      ? `${location}：仅六爻皆变时使用；当前不满足六爻皆变，不作为本次判断依据`
      : context.kind === '卦辞'
        ? `${location}：${text}`
        : `${location}${context.isMoving ? '（本局动爻）' : '（变卦对应爻位）'}：${text}`;
  return {
    promptText,
    traditionalSignals,
    topicTags,
  };
}

const stageKeys: MeihuaEvidenceStageKey[] = tables.stageKeys as MeihuaEvidenceStageKey[];
export const stageDefinitions = tables.stages as Record<MeihuaEvidenceStageKey, {
  label: MeihuaHexagramFact['label']; field: 'mainHexagram' | 'interHexagram' | 'changedHexagram'; source: string;
}>;

export function buildTraditionalFacts(data: MeihuaData): MeihuaTraditionalFact[] {
  return stageKeys.flatMap((key) => {
    const { label: stage, field } = stageDefinitions[key];
    const hexagram = data[field];
    if (!hexagram) return [];
    const fact = (kind: '卦辞' | '爻辞', originalText: string, yaoPosition?: number): MeihuaTraditionalFact => {
      const isMoving = kind === '爻辞' && stage === '主卦';
      const applicability = kind === '卦辞' ? '当前卦辞辅助' : isMoving ? '当前动爻辅助' : '未发动背景';
      return {
        key: `${stage}:${hexagram.name}:${kind}${yaoPosition ? `:${yaoPosition}` : ''}`,
        status: '已映射', stage, hexagram: hexagram.name, kind,
        ...(yaoPosition ? { yaoPosition } : {}), applicability, originalText,
        ...conditionMeihuaTraditionalText(originalText, { stage, hexagram: hexagram.name, kind, yaoPosition, isMoving }),
        ...evidenceText('traditional', kind === '爻辞' ? 'yaoSources' : undefined),
      };
    };
    const facts = [fact('卦辞', hexagram.description)];
    if (stage !== '互卦') {
      (hexagram.yaoCi ?? []).forEach((line, index) => {
        if (index + 1 === data.movingYao.position) facts.push(fact('爻辞', line, index + 1));
      });
    }
    return facts;
  });
}

const trigramByName = indexBy(Object.values(trigramsByIndex).filter(Boolean), (item) => item.name);

function relationOf(yong: string, ti: string) {
  if (yong === ti) return '比和';
  if (isSheng(yong, ti)) return '用生体';
  if (isSheng(ti, yong)) return '体生用';
  if (isKe(yong, ti)) return '用克体';
  if (isKe(ti, yong)) return '体克用';
  return '关系未定';
}

const relationEvidence: Readonly<Partial<Record<string, { support: string[]; constraints: string[] }>>> = tables.relationEvidence;
const unknownRelationEvidence = tables.unknownRelationEvidence;

function stateEvidence(role: '体' | '用', state: string) {
  if (state === '旺' || state === '相')
    return { support: [`${role}卦得月令${state}`], constraints: [] };
  if (state === '休' || state === '囚' || state === '死') return { support: [], constraints: [`${role}卦月令${state}`] };
  return { support: [], constraints: [] };
}

function mutualRelation(role: '体互' | '用互', element: string, originalElement: string, tiStrong: boolean) {
  switch (relationOf(element, originalElement)) {
    case '比和': return { label: `${role}与原体比和`, supports: true };
    case '用生体': return { label: `${role}生原体`, supports: true };
    case '体克用': return { label: `原体克${role}`, supports: tiStrong,
      constraint: tiStrong ? `原体制约${role}可能伴随消耗` : `原体失令，制约${role}耗力` };
    case '体生用': return { label: `原体生${role}`, supports: false, constraint: `原体生${role}而泄耗` };
    case '用克体': return { label: `${role}克原体`, supports: false, constraint: `${role}克原体` };
    default: return { label: `${role}与原体关系未定`, supports: false, constraint: `${role}与原体关系未定` };
  }
}

function createStage(params: {
  stage: MeihuaEvidenceStageKey;
  label: string;
  hexagram: string;
  hexagramFactKey: string | null;
  ti: { name: string; element: string };
  yong: { name: string; element: string };
  monthBranch: string;
  basis: string;
  originalTi?: MeihuaData['tiGua'];
  balance: MeihuaData['analysis']['timelineTrend']['balance'];
}): MeihuaStageEvidence {
  const { tiStrong, startOk, endEffectiveOk } = params.balance;
  const mutual = params.originalTi && [
    mutualRelation('体互', params.ti.element, params.originalTi.element, tiStrong),
    mutualRelation('用互', params.yong.element, params.originalTi.element, tiStrong),
  ];
  const relation = mutual ? mutual.map(({ label }) => label).join('、') : relationOf(params.yong.element, params.ti.element);
  const controlLimited = relation === '体克用' && !(params.stage === 'result' ? endEffectiveOk : startOk);
  const relationItems = controlLimited
    ? { support: [], constraints: [tiStrong ? '克泄多于生扶，终局制用耗力' : '体卦失令，制用耗力'] }
    : relationEvidence[relation] ?? unknownRelationEvidence;
  const tiState = getSeasonState(params.ti.element, params.monthBranch);
  const yongState = getSeasonState(params.yong.element, params.monthBranch);
  const tiItems = stateEvidence('体', tiState);
  const yongItems = stateEvidence('用', yongState);
  const stage: MeihuaStageEvidence = {
    key: `meihua:stage:${params.stage}`,
    status: params.hexagramFactKey ? '已计算' : '卦象资料缺失',
    stage: params.stage,
    label: params.label,
    hexagram: params.hexagram,
    hexagramFactKey: params.hexagramFactKey,
    ti: { ...params.ti, seasonState: tiState },
    yong: { ...params.yong, seasonState: yongState },
    relation,
    support: mutual ? mutual.filter(({ supports }) => supports).map(({ label }) => label)
      : [...relationItems.support, ...tiItems.support, ...yongItems.support],
    constraints: mutual ? mutual.flatMap(({ constraint }) => constraint ? [constraint] : [])
      : [...relationItems.constraints, ...tiItems.constraints, ...yongItems.constraints],
    basis: params.basis,
    promptText: '',
    sources: [
      '动爻所在经卦定体用规则',
      '主卦、互卦、变卦上下经卦五行',
      ...(mutual ? ['《梅花易数·体用总诀》以体卦参看互卦生克'] : []),
      `月建${params.monthBranch}与五行旺相休囚死关系`,
    ],
    limitation: tables.factText.stageEvidence.limitation as MeihuaStageEvidence['limitation'],
  };
  const stateText = mutual
    ? `体互月令${tiState}、用互月令${yongState}；${stage.basis.replace(/。$/u, '')}`
    : `体${tiState}、用${yongState}${controlLimited ? '；' + relationItems.constraints[0] : ''}`;
  stage.promptText = `${formatStage(stage)}（${stateText}）${stage.status === '卦象资料缺失' ? '；卦象结构资料未记录' : ''}`;
  return stage;
}

function formatStage(stage: MeihuaStageEvidence) {
  const [tiLabel, yongLabel] = stage.stage === 'process' ? ['体互', '用互'] : ['体卦', '用卦'];
  return `${stage.label}${stage.hexagram}：${tiLabel}${stage.ti.name}${stage.ti.element}，${yongLabel}${stage.yong.name}${stage.yong.element}，关系${stage.relation}`;
}

export function buildHexagramStructureFacts(data: MeihuaData): MeihuaHexagramFact[] {
  const { upper, lower } = data.mainHexagram;
  const pure = upper === lower && (upper === '乾' || upper === '坤');
  return stageKeys.flatMap((stage): MeihuaHexagramFact[] => {
    const { label, field, source } = stageDefinitions[stage];
    const hexagram = data[field];
    if (!hexagram) return [];
    const { name, symbol, upper: upperTrigram, lower: lowerTrigram } = hexagram;
    return [{
      key: `meihua:hexagram:${stage}`, status: '已记录', stage, label,
      hexagram: name, symbol, upperTrigram, lowerTrigram,
      promptText: `${label}${name}${symbol}，上${upperTrigram}下${lowerTrigram}${stage === 'process' && pure ? '（乾坤无互，依《梅花易数》借变卦之互推导）' : ''}`,
      sources: [stage === 'process' && pure ? tables.mutualPureSource : source],
      limitation: tables.factText.hexagram.limitation as MeihuaHexagramFact['limitation'],
    }];
  });
}

export function buildYaoStructureFacts(data: MeihuaData): MeihuaYaoFact[] {
  const occurrences = new Map<number, number>();
  return (data.yaosDetail ?? []).map((item) => {
    const occurrence = (occurrences.get(item.position) ?? 0) + 1;
    occurrences.set(item.position, occurrence);
    return {
      key:
        occurrence === 1
          ? `meihua:yao:${item.position}`
          : `meihua:yao:${item.position}:occurrence:${occurrence}`,
      status: '已计算',
      position: item.position,
      yaoType: item.yaoType,
      tiYong: item.tiYong,
      isChanging: item.isChanging,
      promptText: `${item.position}爻${item.yaoType}(${item.tiYong}${item.isChanging ? '·动' : ''})`,
      ...evidenceText('yao'),
    };
  });
}

export function buildYaoCoverageFact(yaoFacts: MeihuaYaoFact[], movingYao: number): MeihuaYaoCoverageFact {
  const coverage = inspectSixLinePositions(yaoFacts);
  const changingPositions = yaoFacts.filter((item) => item.isChanging).map((item) => item.position).sort((a, b) => a - b);
  const { duplicatePositions, invalidPositions, missingPositions } = coverage;
  const status = duplicatePositions.length || invalidPositions.length ? '爻位异常'
    : missingPositions.length ? '缺少爻位'
    : changingPositions.length !== 1 || changingPositions[0] !== movingYao ? '动爻异常' : '完整';
  return {
    key: 'meihua:yao-coverage', status, ...coverage, changingPositions, yaoFactKeys: yaoFacts.map(({ key }) => key),
    promptText: renderNote(tables.yaoCoverageText[status], {
      movingYao, missing: missingPositions.join('、'), duplicate: duplicatePositions.join('、') || '无',
      invalid: invalidPositions.join('、') || '无', changing: changingPositions.join('、') || '无',
    }),
    ...evidenceText('yaoCoverage'),
  };
}

export function buildStageCoverageFact(stages: MeihuaStageEvidence[]): MeihuaStageCoverageFact {
  const actualStages = stages.map(({ stage }) => stage);
  const missingStages = stageKeys.filter((stage) => !actualStages.includes(stage));
  const incompleteStages = stages.filter(({ status }) => status === '卦象资料缺失').map(({ stage }) => stage);
  const status = missingStages.length ? '阶段缺失' : incompleteStages.length ? '阶段资料不完整' : '完整';
  const labels = (keys: MeihuaEvidenceStageKey[]) => keys.map((key) => `${stageDefinitions[key].label}阶段`).join('、');
  return {
    key: 'meihua:stage-coverage', status, expectedStages: [...stageKeys], actualStages, missingStages, incompleteStages,
    stageFactKeys: stages.map(({ key }) => key),
    promptText: renderNote(tables.stageCoverageText[status], { missing: labels(missingStages), incomplete: labels(incompleteStages) }),
    ...evidenceText('stageCoverage'),
  };
}

export function buildTransitionFacts(stages: MeihuaStageEvidence[]): MeihuaTransitionFact[] {
  return stages.slice(1).map((stage, index) => {
    const previous = stages[index];
    const status = stageKeys.indexOf(stage.stage) - stageKeys.indexOf(previous.stage) === 1 ? '连续' : '跨阶段缺口';
    return {
      key: `meihua:transition:${previous.stage}:${stage.stage}`,
      status,
      fromStageKey: previous.key,
      toStageKey: stage.key,
      fromStage: previous.stage,
      toStage: stage.stage,
      fromRelation: previous.relation,
      toRelation: stage.relation,
      promptText: `${previous.label}${previous.relation} → ${stage.label}${stage.relation}${status === '跨阶段缺口' ? '；中间阶段资料缺失，不补造过程' : ''}`,
      ...evidenceText('transition'),
    } satisfies MeihuaTransitionFact;
  });
}

export function buildStages(data: MeihuaData, monthBranch: string) {
  const stage = (key: MeihuaEvidenceStageKey, hexagram: string, ti: MeihuaData['tiGua'], yong: MeihuaData['yongGua'],
    basis: string, hasHexagram = true) => createStage({
    stage: key, label: stageDefinitions[key].label, hexagram, ti, yong, monthBranch, basis, balance: data.analysis.timelineTrend.balance,
    originalTi: key === 'process' ? data.tiGua : undefined,
    hexagramFactKey: hasHexagram ? `meihua:hexagram:${key}` : null,
  });
  const stages = [stage('origin', data.originalName, data.tiGua, data.yongGua, tables.stages.origin.basis)];
  const inter = data.interHexagram;
  const interUpper = inter?.upper ? trigramByName.get(inter.upper) : undefined;
  const interLower = inter?.lower ? trigramByName.get(inter.lower) : undefined;
  if (interUpper && interLower) {
    const movingInLower = data.movingYao.position <= 3;
    const interTi = data.interTiGua ?? (movingInLower ? interUpper : interLower);
    const interYong = data.interYongGua ?? (movingInLower ? interLower : interUpper);
    const basis = tables.interBasis[movingInLower ? 'lower' : 'upper'];
    stages.push(stage('process', inter?.name || data.interName || '互卦', interTi, interYong, basis));
  }
  if (data.changedTiGua && data.changedYongGua) {
    stages.push(stage('result', data.changedHexagram?.name || data.changedName || '变卦',
      data.changedTiGua, data.changedYongGua, tables.stages.result.basis, Boolean(data.changedHexagram)));
  }
  return stages;
}
