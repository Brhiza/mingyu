import reference from './data/human-design-reference.json';
import copy from './data/human-design-interpretation.json';
import type { z } from 'zod';
import { bulletList, kvLine, kvLines, formatSections, fillTemplate } from '../shared/declarative';
import { formatSchoolGuidance } from '../../prompt/prompt-selection';
import type { humanDesignInput } from '../../schemas/index';
import { buildMethodSituationDigest } from '../situation-digest';
import type { PlanetaryReturnResult, TransitChannelResult } from './cycles';
import { CIRCUIT_GROUP_LABELS, SUBCIRCUIT_LABELS } from './circuitry';
import {
  AUTHORITY_META,
  CENTERS_META,
  DEFINITION_META,
  GATES_META,
  PLANET_META,
  TYPE_META,
  type CenterId,
} from './constants';
import type { CompositeChannelItem, HumanDesignData, PlanetaryActivation } from '../human-design';

type Input = z.infer<typeof humanDesignInput>;

function formatHdUtc(iso: string): string {
  return `${iso.replace('T', ' ').replace(/Z$/, '')}（协调世界时）`;
}

const centerName = (id: CenterId) => id === 'g' ? '自我与方向中心' : CENTERS_META[id].nameZh;
const centerList = (ids: CenterId[]) => ids.map(centerName).join('、') || '无';
const zhOnly = (label: string) => label.replace(/（[A-Za-z][A-Za-z &/-]*）/g, '');
const fmtChannels = (channels: TransitChannelResult[]) => channels.map(({ id, nameZh }) => `${id} ${nameZh}`).join('、') || '无';
const fmtAct = ({ symbol, nameZh, gateLine, gate, retrograde }: PlanetaryActivation) =>
  `${symbol}${nameZh}： ${gateLine}（${GATES_META[gate].hexagramZh}${retrograde ? ' ℞' : ''}）`;
const fmtShare = <Key extends string>(labels: Record<Key, string>, shares: Record<Key, { count: number; ratio: number }>) =>
  (Object.keys(labels) as Key[]).map((key) => `${labels[key]} ${shares[key].count} 条（${(shares[key].ratio * 100).toFixed(1)}%）`).join('、');

function compositePrompt(data: HumanDesignData) {
  const c = data.composite;
  if (!c) return [];
  const chartLabel = (chart: Pick<HumanDesignData, 'type' | 'profile' | 'authority'>) =>
    `${chart.type.nameZh} · ${chart.profile.code} · ${chart.authority.nameZh}`;
  const formatChannel = (channel: CompositeChannelItem) => {
    const { id, nameZh, kind, person1Gates, person2Gates, dominantSide } = channel;
    const suffix = kind === 'electromagnetic'
      ? `（${c.person1Name}出${person1Gates.join(',')} + ${c.person2Name}出${person2Gates.join(',')}）`
      : kind === 'dominance' || kind === 'compromise' ? `（${c[dominantSide === 'person1' ? 'person1Name' : 'person2Name']}整条主导）` : '';
    return `${id} ${nameZh}${suffix}`;
  };
  return bulletList(kvLines([
    ['双方配置', `${c.person1Name}（${chartLabel(data)}）× ${c.person2Name}（${chartLabel(c.person2)}）`],
    ['合图中心格局', `${c.centerRatioLabelZh}（共定义 ${c.combinedDefinedCenters.length} / 开放 ${c.combinedOpenCenters.length}）`],
    ['合图新点亮中心', `${centerList(c.newlyDefinedCenters)} ｜ 共同定义中心：${centerList(c.sharedDefinedCenters)} ｜ 仍开放中心：${centerList(c.combinedOpenCenters)}`],
    ...Object.entries(reference.compositeKinds).map(([kind, [label, note]]) => {
      const channels = c.channels[kind as keyof typeof c.channels];
      return [`${label}（${channels.length} 条，${note}）`, channels.map(formatChannel).join('；') || '无'] as const;
    }),
  ]));
}

function formatReturn(label: string, result: PlanetaryReturnResult) {
  const passes = result.passes.map(({ direction, exactTimeUtc }) => `${formatHdUtc(exactTimeUtc)} ${reference.returnDirection[direction]}`);
  return `${label}：${[...passes, reference.returnStatus[result.status]].filter(Boolean).join('；')}`;
}

function returnPrompt(data: HumanDesignData) {
  const returns = data.lifeReturns, solar = returns?.solarReturn;
  if (!returns || !solar) return [];
  const { coreGates, composite, upcomingDesignReturn } = solar;
  const labels = copy.lifeReturns;
  return bulletList([
    solar.status === 'before_birth'
      ? labels.beforeBirth
      : solar.status === 'before_first_return'
        ? fillTemplate(labels.beforeFirstReturn, { year: solar.year })
        : formatReturn(fillTemplate(labels.solar, { year: solar.year }), solar.personalityReturn),
    solar.designReturn && formatReturn(labels.design, solar.designReturn),
    upcomingDesignReturn && formatReturn(fillTemplate(labels.upcoming, { year: upcomingDesignReturn.year }), upcomingDesignReturn.designReturn),
    coreGates && fillTemplate(reference.returnPrompt, { ...coreGates, angle: solar.incarnationCrossAngleZh ?? '' }),
    coreGates && kvLine('回归新增通道', fmtChannels(solar.newlyBridgedChannels)),
    coreGates && composite && kvLine('本命与回归合图', `${composite.definedCenters.map(centerName).join('、') || '无定义中心'}；${TYPE_META[composite.type].nameZh}／${AUTHORITY_META[composite.authority].nameZh}／${DEFINITION_META[composite.definition].nameZh}`),
    coreGates && composite && `交点主题：${solar.lunarNodesTheme!.map(({ node, gate, line }) => `${PLANET_META[node].nameZh} ${gate}.${line} ${GATES_META[gate].nameZh}`).join('；')}`,
    ...returns.saturnReturns.map((result, index) => formatReturn(labels.saturn[index], result)),
    formatReturn(labels.uranus, returns.uranusOpposition), formatReturn(labels.chiron, returns.chironReturn),
  ]);
}

export function renderHumanDesignPrompt(data: HumanDesignData, question: string, options?: Input['prompt']) {
  const { type, authority, definition, profile, incarnationCross: cross, variables, circuitryBalance: circuit, basis, transitOverlay: transit } = data;
  const { name, gender, locationName } = data.input.birth;
  const meta = kvLines([['称谓', name], ['性别', gender === 'male' ? '男' : gender === 'female' ? '女' : ''], ['出生地', locationName]]);
  const arrows = Object.entries(reference.variables).map(([key, label]) => {
    const { direction, colorNameZh, color, tone } = variables[key as keyof typeof reference.variables];
    return `${label} ${direction === 'L' ? '左' : '右'}／${zhOnly(colorNameZh)}（Color ${color}，Tone ${tone}）`;
  }).join('｜');
  const coreValues = {
    type: type.nameZh, strategy: zhOnly(type.strategyZh), signature: zhOnly(type.signatureZh), notSelf: zhOnly(type.notSelfZh),
    authority: authority.nameZh, guidance: zhOnly(authority.guidanceZh), definition: definition.nameZh, components: definition.componentCount,
    profile: profile.code, profileName: zhOnly(profile.nameZh), cross: cross.summary, quarter: cross.quarterZh, variableCode: variables.code, arrows,
  };
  const channels = bulletList(data.definedChannels.map(({ id, nameZh, centers: [first, second] }) =>
    `${id} ${nameZh}（${centerName(first)}↔${centerName(second)}）`));
  const dual = data.activatedGates.filter(({ activationColor }) => activationColor === 'both').map(({ gate, nameZh }) => `${gate}（${nameZh}）`);
  const hanging = data.hangingGates.map(({ gate, nameZh, activationColor }) => `${gate}（${nameZh}／${reference.gateColors[activationColor]}）`);
  const school = formatSchoolGuidance(options?.schools, reference.HUMAN_DESIGN_SCHOOL_LABELS, copy.school);
  return { text: formatSections([
    { title: '人类图机械图谱', lines: [fillTemplate(reference.basisPrompt, {
      meta: meta.length ? meta.join('；') + '；' : '', natal: formatHdUtc(basis.natalUtcIso),
      design: formatHdUtc(basis.designUtcIso), rollback: basis.rollbackDays, node: basis.nodeModel === 'true' ? '真交点' : '平交点',
    })] },
    { title: '局势要点', lines: buildMethodSituationDigest('human-design', data, question) },
    { title: '核心机械架构', lines: bulletList(reference.corePrompt.map((line) => fillTemplate(line, coreValues))) },
    { title: '能量中心与通道分布', lines: [
      ...bulletList(kvLines([
        [`已定义中心（${data.definedCenters.length}/9）`, centerList(data.definedCenters)],
        [`开放中心（${data.undefinedCenters.length}/9）`, centerList(data.undefinedCenters)],
      ])),
      `- 已定义通道（${channels.length}/36）：`, ...(channels.length ? channels : [copy.noChannels]),
      ...bulletList([
        circuit && (circuit.totalDefinedChannels
          ? kvLine('回路平衡（按已定义通道，整合计入个体）', fmtShare(CIRCUIT_GROUP_LABELS, circuit.groups)) : copy.noCircuit),
        circuit?.totalDefinedChannels ? kvLine('子回路', fmtShare(SUBCIRCUIT_LABELS, circuit.subcircuits)) : '',
        kvLine('黑红双色闸门', dual.join('、') || '无'), kvLine('悬空闸门', hanging.join('、') || '无'),
      ]),
    ] },
    { title: '双人人类图合图（通道与中心叠加）', lines: compositePrompt(data) },
    { title: '每日过境叠加', lines: [kvLine('参考时刻', formatHdUtc(transit.referenceTimeUtc)), ...bulletList(transit.status === 'ok' ? [
      kvLine('十三星体', transit.transitActivations.map(fmtAct).join(' ｜ ')),
      `电磁接通：${fmtChannels(transit.electromagneticChannels)}｜妥协：${fmtChannels(transit.compromiseChannels)}｜纯过境通道：${fmtChannels(transit.pureTransitChannels)}｜本命新增通道：${fmtChannels(transit.natalNewChannels)}`,
      `${transit.shiftSummary.replace(CENTERS_META.g.nameZh, centerName('g'))}。`,
    ] : [reference.returnStatus.out_of_range + '。'])] },
    { title: '四大生命回归', lines: returnPrompt(data) },
    { title: '黑/个性（意识）与红/设计（潜意识）13 星激活', lines: bulletList(kvLines([
      ['个性（黑）', data.personality.map(fmtAct).join(' ｜ ')], ['设计（红）', data.design.map(fmtAct).join(' ｜ ')],
    ])) },
    { lines: [school] }, { title: '任务', lines: [reference.tasks[data.mode]] },
    { title: '限制', lines: [data.limitations.join('\n')] },
    { lines: [`【问题】\n${question}`] },
  ]) };
}
