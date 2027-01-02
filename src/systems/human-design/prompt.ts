import { selectedEvidence } from '../school-algorithms/selected-evidence';
import { promptInlineValue } from '../../prompt/prompt-question';
import { formatCappedList } from '../shared/list-format';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { OUTER_END_MS, OUTER_START_MS } from '../astronomy/outer-planet-index';
import { timestampToJulianDay } from '../shared/julian-day';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import reference from './data/human-design-reference.json';
import copy from './data/human-design-interpretation.json';
import type { z } from 'zod';
import { bulletList, kvLine, kvLines, formatSections, fillTemplate, formatGenderLabel } from '../shared/declarative';
import { formatSchoolGuidance } from '../../prompt/prompt-selection';
import type { humanDesignInput } from '../../schemas/index';
import { digestHumanDesign } from '../situation-digest/human-design';
import type { DigestRecord } from '../situation-digest/types';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { forecastClockNote } from '../astrology/western-clock';
import { calculateTransitOverlay, type PlanetaryReturnResult, type TransitChannelResult } from './cycles';
import { deriveBodyGraphDefinition, longitudeToGateSubstructure } from './bodygraph';
import { axisLongitude, axisSource } from './birth-sensitivity';
import {
  AUTHORITY_META,
  CENTERS_META,
  DEFINITION_META,
  GATES_META,
  PLANET_META,
  PLANET_ORDER,
  TYPE_META,
} from './constants';
import type { HumanDesignData, PlanetaryActivation } from '../human-design';
import {
  buildHdDstAdvisory,
  buildHdPrecisionAndDisclaimerLines,
  buildVariableArrowsLine,
  centerName,
  formatHdUtc,
  zhOnly,
} from './prompt-boundaries';
import {
  buildCenterAndChannelLines,
  buildSplitTopologyLines,
  compositePrompt,
} from './prompt-centers';
import { buildHumanDesignTopicFocusBlock } from './topic-focus';

type Input = z.infer<typeof humanDesignInput>;

const fmtChannels = (channels: TransitChannelResult[]) => channels.map(({ id, nameZh }) => `${id} ${nameZh}`).join('、') || '无';

function fastActivationsAt(utcMs: number, nodeType: 'true_node' | 'mean_node') {
  const jd = timestampToJulianDay(utcMs);
  return PLANET_ORDER.map((body) => {
    const source = axisSource(body, nodeType);
    const lon = axisLongitude(body, embeddedEphemeris.longitude(source, jd));
    const sub = longitudeToGateSubstructure(lon);
    const meta = PLANET_META[body];
    return {
      body, symbol: meta.symbol, nameZh: meta.nameZh, nameEn: meta.nameEn,
      lon, retrograde: false, center: GATES_META[sub.gate].center, ...sub,
    };
  });
}

function findGateExitTimeMs(body: 'sun' | 'moon', startMs: number, currentGate: number, nodeType: 'true_node' | 'mean_node'): number | null {
  const maxMs = body === 'moon' ? 36 * 3_600_000 : 8 * 86_400_000;
  const endLimit = Math.min(OUTER_END_MS, startMs + maxMs);
  const stepMs = body === 'moon' ? 3_600_000 : 6 * 3_600_000;
  const gateAt = (ms: number) => longitudeToGateSubstructure(axisLongitude(body, embeddedEphemeris.longitude(axisSource(body, nodeType), timestampToJulianDay(ms)))).gate;
  let lo = startMs;
  for (let hi = Math.min(endLimit, startMs + stepMs); lo < endLimit; hi = Math.min(endLimit, lo + stepMs)) {
    if (gateAt(hi) !== currentGate) {
      let left = lo, right = hi;
      while (right - left > 60_000) {
        const mid = Math.floor((left + right) / 2);
        if (gateAt(mid) === currentGate) left = mid;
        else right = mid;
      }
      return right;
    }
    lo = hi;
  }
  return null;
}

function summarizeOuterReturnOverlay(
  natalGates: readonly number[],
  result: PlanetaryReturnResult,
  nodeType: 'true_node' | 'mean_node',
): string {
  const pass = result.primaryPass;
  if (!pass || pass.exactTimeMs < OUTER_START_MS || pass.exactTimeMs > OUTER_END_MS) return '';
  const overlay = calculateTransitOverlay(
    pass.exactTimeMs,
    natalGates,
    (ms) => fastActivationsAt(ms, nodeType),
    deriveBodyGraphDefinition,
  );
  if (overlay.status !== 'ok') return '';
  const newCh = overlay.electromagneticChannels.map((c) => c.id);
  const newCenters = overlay.transitingDefinedCenters.map(centerName);
  const shifts = [
    newCh.length ? `新通${newCh.join('、')}` : '',
    newCenters.length ? `暂亮${newCenters.join('、')}` : '',
    overlay.typeChanged ? `临转${TYPE_META[overlay.mergedType].nameZh}` : '',
    overlay.authorityChanged ? `临转${AUTHORITY_META[overlay.mergedAuthority].nameZh}` : '',
  ].filter(Boolean);
  return shifts.length ? `（叠加：${shifts.join('；')}）` : '（叠加：中心/类型不变）';
}

function formatReturn(label: string, result: PlanetaryReturnResult, extraNote = '') {
  const passText = result.passes.length
    ? formatCappedList(result.passes, 3, {
        sep: '、',
        unit: '次',
        render: (p) => `${formatHdUtc(p.exactTimeUtc)} ${reference.returnDirection[p.direction]}`,
      }) + (result.passes.length > 1 ? `（共${result.passes.length}次过点）` : '')
    : '';
  return `${label}：${[passText, reference.returnStatus[result.status]].filter(Boolean).join('；')}${extraNote}`;
}

function formatTransitElectromagnetic(transit: HumanDesignData['transitOverlay']): string {
  if (transit.status !== 'ok' || !transit.electromagneticChannels.length) return '无';
  const transitByGate = new Map<number, string[]>();
  for (const act of transit.transitActivations) {
    const list = transitByGate.get(act.gate) ?? [];
    list.push(act.nameZh);
    transitByGate.set(act.gate, list);
  }
  return transit.electromagneticChannels.map((ch) => {
    const tParts = ch.transitGatesPresent.map((g) => `${(transitByGate.get(g) ?? ['流星']).join('/')}${g}`);
    return `${tParts.join('+')}×本命${ch.natalGatesPresent.join(',')}→${ch.id} ${ch.nameZh}`;
  }).join('；');
}

function returnPrompt(data: HumanDesignData) {
  const returns = data.lifeReturns, solar = returns?.solarReturn;
  if (!returns || !solar) return [];
  const { coreGates, composite, upcomingDesignReturn } = solar;
  const labels = copy.lifeReturns;
  const nodeType = data.basis.nodeModel === 'mean' ? 'mean_node' : 'true_node';
  const natalGates = data.activatedGates.map(({ gate }) => gate);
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
    ...returns.saturnReturns.map((result, index) => formatReturn(labels.saturn[index], result, summarizeOuterReturnOverlay(natalGates, result, nodeType))),
    formatReturn(labels.uranus, returns.uranusOpposition, summarizeOuterReturnOverlay(natalGates, returns.uranusOpposition, nodeType)),
    formatReturn(labels.chiron, returns.chironReturn, summarizeOuterReturnOverlay(natalGates, returns.chironReturn, nodeType)),
  ]);
}

export function renderHumanDesignPrompt(chart: HumanDesignData, question: string, options?: Input['prompt']) {
  const data = chart.composite ? { ...chart, composite: {
    ...chart.composite,
    person1Name: promptInlineValue(chart.composite.person1Name),
    person2Name: promptInlineValue(chart.composite.person2Name),
  } } : chart;
  const { type, authority, definition, profile, incarnationCross: cross, variables, basis, transitOverlay: transit } = data;
  const { name, gender, locationName, timezone, timeZoneId } = data.input.birth;
  const tzOpts = { timezone, timeZoneId };
  const meta = kvLines([
    ['称谓', promptInlineValue(name)],
    ['性别', formatGenderLabel(gender)],
    ['出生地', promptInlineValue(locationName)],
  ]);

  const coupledStrategy = type.id === 'manifestingGenerator' && authority.id === 'emotional'
    ? '先等待回应 → 穿越情绪波达到清晰后 → 决定投入再行动前告知'
    : type.id === 'generator' && authority.id === 'emotional'
      ? '先等待回应 → 穿越情绪波达到清晰后再决定投入'
      : zhOnly(type.strategyZh);

  const coreValues = {
    type: type.nameZh,
    strategy: coupledStrategy,
    signature: zhOnly(type.signatureZh),
    notSelf: zhOnly(type.notSelfZh),
    authority: authority.nameZh,
    guidance: zhOnly(authority.guidanceZh),
    definition: definition.nameZh,
    components: definition.componentCount,
    profile: profile.code,
    profileName: zhOnly(profile.nameZh),
    cross: cross.summary,
    quarter: cross.quarterZh,
    variableCode: variables.code,
    arrows: buildVariableArrowsLine(variables),
  };

  const splitTopologyLines = buildSplitTopologyLines(data);
  const precisionLines = buildHdPrecisionAndDisclaimerLines(data, question);

  const sacral = data.definedCenters.includes('sacral');
  const spleen = data.definedCenters.includes('spleen');
  const lowerAuthority = authority.id === 'emotional' && (sacral || spleen)
    ? `${sacral ? '荐骨负责当下初始启动反应、仍须' : ''}经情绪波沉淀清晰后再最终承诺；${spleen ? '直觉中心的' : ''}即时人身安全警报豁免等待，其余非紧急决策不可越过主权威 ${zhOnly(authority.nameZh)} 拍板`
    : `下位已定义中心仅作体感辅助信号、不构成第二权威，须服从主权威 ${zhOnly(authority.nameZh)}`;
  const emotionalWaves = (() => {
    if (authority.id !== 'emotional' && !data.definedCenters.includes('solarPlexus')) return '';
    const channelIds = new Set(data.definedChannels.map((ch) => ch.id));
    const waves: string[] = [];
    if (channelIds.has('37-40') || channelIds.has('19-49')) waves.push('部落波（承诺/需要积压与周期回落）');
    if (channelIds.has('39-55') || channelIds.has('12-22')) waves.push('个体悲喜波（突变起伏与创作/社交情绪潮汐）');
    if (channelIds.has('35-36') || channelIds.has('30-41')) waves.push('集体期待波（攀升期待—落差归零重置）');
    if (channelIds.has('6-59')) waves.push('源头情绪波（亲密与摩擦张力基底）');
    return waves.length ? waves.join('；') : '情绪中心已定义（须避开情绪高/低峰期，待波浪趋平后拍板）';
  })();

  const fmtAllActs = (list: PlanetaryActivation[]) =>
    list.map((act) => `${act.symbol}${act.nameZh}:${act.gateLine}`).join(' ｜ ');

  const nodeType = data.basis.nodeModel === 'mean' ? 'mean_node' : 'true_node';
  const transitMs = transit.status === 'ok' ? parseIsoTimestamp(transit.referenceTimeUtc) : NaN;
  const transitKeyLine = transit.status === 'ok'
    ? (() => {
        const activeTransitGates = new Set([
          ...transit.electromagneticChannels.flatMap((c) => c.transitGatesPresent),
          ...transit.pureTransitChannels.flatMap((c) => [...c.gates]),
          ...transit.natalNewChannels.flatMap((c) => c.transitGatesPresent),
          ...transit.compromiseChannels.flatMap((c) => c.transitGatesPresent),
        ]);
        const natalSet = new Set(data.activatedGates.map((g) => g.gate));
        const undefinedSet = new Set(data.undefinedCenters);
        const items = transit.transitActivations.flatMap((act) => {
          const isChannel = activeTransitGates.has(act.gate);
          const isFast = act.body === 'sun' || act.body === 'moon';
          const isReinforce = !isChannel && natalSet.has(act.gate);
          const isOpenHit = !isChannel && !isReinforce && undefinedSet.has(act.center);
          if (!isChannel && !isFast && !isReinforce && !isOpenHit) return [];
          const tag = isChannel ? '' : isReinforce ? '(强化本命门)' : isOpenHit ? '(落未定中心)' : '';
          return [`${act.symbol}${act.nameZh}:${act.gateLine}${tag}`];
        });
        const shown = items.length ? items : transit.transitActivations.slice(0, 6).map((act) => `${act.symbol}${act.nameZh}:${act.gateLine}`);
        return formatCappedList(shown, 13, { sep: ' ｜ ', unit: '星' });
      })()
    : '';
  const transitShiftNote = transit.status === 'ok' && Number.isFinite(transitMs)
    ? (() => {
        const sunAct = transit.transitActivations.find((a) => a.body === 'sun');
        const moonAct = transit.transitActivations.find((a) => a.body === 'moon');
        const parts = ([['sun', sunAct], ['moon', moonAct]] as const).flatMap(([b, act]) => {
          if (!act) return [];
          const exit = findGateExitTimeMs(b, transitMs, act.gate, nodeType);
          return exit ? [`${act.nameZh}闸门${act.gate}预计 ${formatHdUtc(new Date(exit).toISOString(), tzOpts).replace(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2}):\d{2}(?=$|（| UTC)/, '$1')} 换门`] : [];
        });
        return parts.length ? `换门节点：${parts.join('；')}。` : '';
      })()
    : '';
  const synastryTransitNote = transit.status === 'ok' && data.composite && Number.isFinite(transitMs)
    ? (() => {
        const p2 = data.composite.person2;
        const p2Gates = [...new Set([...p2.personality, ...p2.design].map((a) => a.gate))];
        const p1Gates = data.activatedGates.map((g) => g.gate);
        const compGates = [...new Set([...p1Gates, ...p2Gates])];
        const actFn = (ms: number) => fastActivationsAt(ms, nodeType);
        const p2Ov = calculateTransitOverlay(transitMs, p2Gates, actFn, deriveBodyGraphDefinition);
        const cOv = calculateTransitOverlay(transitMs, compGates, actFn, deriveBodyGraphDefinition);
        const fmt = (ov: typeof p2Ov) => ov.status !== 'ok' ? '超出范围'
          : (ov.electromagneticChannels.length ? `电磁${ov.electromagneticChannels.map((c) => c.id).join('、')}` : '无新电磁')
            + (ov.transitingDefinedCenters.length ? `·暂亮${ov.transitingDefinedCenters.map(centerName).join('、')}` : '');
        return `${data.composite.person2Name}个人过境：${fmt(p2Ov)}；合图叠加过境：${fmt(cOv)}。`;
      })()
    : '';

  const semanticQ = stripNegatedClauses(stripQuestionBackground(question));
  const hasTimingIntent = /(?:过境|流日|流年|流月|今年|明年|近期|最近|回归|太阳回归|土星|天王|凯龙|运势|周期|阶段|转折|何时|\d{4}年)/u.test(semanticQ);
  const isPureStaticNatal = /(?:内在权威|决策机制|协作盲区|人生角色|本命)/u.test(semanticQ) && !hasTimingIntent;
  const dstAdvisory = buildHdDstAdvisory(data);

  const definedAuthChain = (['solarPlexus', 'sacral', 'spleen', 'heart', 'g'] as const)
    .filter((c) => data.definedCenters.includes(c))
    .map(centerName);
  const school = formatSchoolGuidance(options?.schools, reference.HUMAN_DESIGN_SCHOOL_LABELS, copy.school);

  return {
    text: formatSections([
      {
        title: '人类图机械图谱',
        lines: [fillTemplate(reference.basisPrompt, {
          meta: meta.length ? meta.join('；') + '；' : '',
          natal: formatHdUtc(basis.natalUtcIso, tzOpts),
          design: formatHdUtc(basis.designUtcIso, tzOpts),
          rollback: Number(basis.rollbackDays.toFixed(4)),
          node: basis.nodeModel === 'true' ? '真交点' : '平交点',
        }) + dstAdvisory,
          forecastClockNote,
          ...(basis.solarProjection ?? []).map(s => data.composite ? '命主一' + s : s),
          ...(data.composite?.person2.basis.solarProjection ?? []).map(s => '命主二' + s)],
      },
      { title: '局势要点', lines: digestHumanDesign(data as unknown as DigestRecord) },
      { lines: [buildHumanDesignTopicFocusBlock(data, question, !isPureStaticNatal)] },
      {
        title: '核心机械架构',
        lines: [
          ...bulletList(reference.corePrompt.map((line) => fillTemplate(line, coreValues))),
          ...(definedAuthChain.length >= 2 ? [`- 权威压制顺位：唯一内在权威为 ${zhOnly(authority.nameZh)}（非多重权威；已定义层级 ${definedAuthChain.join(' > ')}，${lowerAuthority}）`] : []),
          ...(emotionalWaves ? [`- 情绪波谱：${emotionalWaves}`] : []),
          ...splitTopologyLines,
          ...precisionLines,
        ],
      },
      { title: '能量中心与通道分布', lines: buildCenterAndChannelLines(data) },
      { title: '双人人类图合图（通道与中心叠加）', lines: compositePrompt(data) },
      ...(isPureStaticNatal
        ? []
        : [
            {
              title: '每日过境叠加',
              lines: [
                kvLine('参考时刻', formatHdUtc(transit.referenceTimeUtc, tzOpts).replace(/^([^\d]+)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})$/, '$2（$1）')),
                ...bulletList(transit.status === 'ok' ? [
                  kvLine('关键过境星', transitKeyLine),
                  `过境电磁接通：${formatTransitElectromagnetic(transit)}｜妥协：${fmtChannels(transit.compromiseChannels)}｜纯过境：${fmtChannels(transit.pureTransitChannels)}｜过境新增（临时）：${fmtChannels(transit.natalNewChannels)}`,
                  `${transit.shiftSummary.replace(CENTERS_META.g.nameZh, centerName('g'))}。`,
                  ...(transitShiftNote ? [transitShiftNote] : []),
                  ...(synastryTransitNote ? [synastryTransitNote] : []),
                ] : [reference.returnStatus.out_of_range + '。']),
              ],
            },
            { title: '四大生命回归', lines: returnPrompt(data) },
          ]),
      {
        title: '黑/个性（意识）与红/设计（潜意识）13 星激活',
        lines: bulletList(kvLines([
          ['个性13星激活', fmtAllActs(data.personality)],
          ['设计13星激活', fmtAllActs(data.design)],
        ])),
      },
      { lines: [selectedEvidence('human-design', options?.schools, {
        rave: () => [
          `${data.definedChannels.length}条通道定义${data.definedCenters.length}个中心，${definition.componentCount}个连通分量，${definition.nameZh}`,
          `${type.nameZh}，策略${coupledStrategy}，权威${authority.nameZh}，悬空闸门${data.hangingGates.map(g => g.gate).join('、') || '无'}`,
        ],
        'gene-keys': () => {
          const axes = (acts: typeof data.personality, first: string, second: string) => {
            const sun = acts.find(a => a.body === 'sun')!;
            const earth = acts.find(a => a.body === 'earth')!;
            return `${first}（太阳）${sun.gateLine} ↔ ${second}（地球）${earth.gateLine}`;
          };
          return [
            '个性轴：' + axes(data.personality, '生命工作', '进化'),
            '设计轴：' + axes(data.design, '光辉', '目的'),
            '本盘只定位四核心闸门与爻线，未提供阴影、天赋与悉地词表，不补写逐闸词条',
          ];
        },
        phs: () => {
          const details = [variables.determination, variables.environment, variables.perspective, variables.motivation];
          const where = ['设计日地·消化', '设计交点·环境', '个性交点·视角', '个性日地·动机'];
          return [`变量 ${variables.code}`, ...details.map(({ color, tone, direction }, index) =>
            `${where[index]} C${color}·T${tone}→${direction === 'L' ? '左' : '右'}`), '仅作观察线索，不给出饮食或治疗处方'];
        },
      }), school] },
      { lines: [`【问题】\n${question}`] },
    ]),
  };
}
