import reference from './data/human-design-reference.json';
import copy from './data/human-design-interpretation.json';
import { bulletList, kvLine, kvLines } from '../shared/declarative';
import { CIRCUIT_GROUP_LABELS, SUBCIRCUIT_LABELS } from './circuitry';
import { CHANNELS, type CenterId } from './constants';
import type { CompositeChannelItem, HumanDesignData, PlanetaryActivation } from '../human-design';
import { centerList, centerName } from './prompt-boundaries';

export function compositePrompt(data: HumanDesignData) {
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

export function buildSplitTopologyLines(data: HumanDesignData): string[] {
  const { type, authority, definition } = data;
  const components = definition.components;
  if (components.length < 2) return [];

  const centerToComponent = new Map<CenterId, number>();
  components.forEach((comp, idx) => comp.forEach((c) => centerToComponent.set(c, idx)));
  const islandDesc = components.map((comp, i) => `孤岛${i + 1}[${comp.map(centerName).join('、')}]`).join('；');
  const natalSet = new Set(data.activatedGates.map((g) => g.gate));
  const crossIslandChannels = CHANNELS.filter((ch) => {
    const c0 = centerToComponent.get(ch.centers[0]);
    const c1 = centerToComponent.get(ch.centers[1]);
    return c0 !== undefined && c1 !== undefined && c0 !== c1;
  });
  const singleGateBridges = crossIslandChannels.filter((ch) => ch.gates.filter((g) => natalSet.has(g)).length === 1);
  const motors = new Set<CenterId>(['solarPlexus', 'heart', 'sacral', 'root']);
  const motorShortCircuits = singleGateBridges
    .filter((ch) => (motors.has(ch.centers[0]) && (ch.centers[1] === 'throat' || ch.centers[1] === 'sacral'))
      || (motors.has(ch.centers[1]) && (ch.centers[0] === 'throat' || ch.centers[0] === 'sacral')))
    .map((ch) => ch.id);
  const shortCircuitHint = motorShortCircuits.length
    ? `二分短路风险（单闸门桥接动力通道 ${motorShortCircuits.join('、')}，遇他人/流日易形成“伪显示者”效应：急于跳过内在权威直接发起或过载）`
    : type.id === 'manifestingGenerator'
      ? (authority.id === 'emotional'
        ? '二分显生提示：孤岛未接通时勿凭“伪显示者”冲动抢先发起，先等待回应并穿越情绪波达清晰后再投入且行动前告知'
        : '二分显生提示：孤岛未接通时勿凭“伪显示者”冲动抢先发起，仍须由内在权威回应后定夺')
      : '';
  const bridgeLabel = singleGateBridges.length > 0
    ? `简单二分（单闸门可桥接：${singleGateBridges.map((ch) => `${ch.id}缺${ch.gates.find((g) => !natalSet.has(g))}`).slice(0, 4).join('、')}；缺门为二分补全磁吸点，协作中易生急于拍板或补充依赖）`
    : `广二分/Wide Split（跨孤岛无单闸门，需完整通道桥接：${crossIslandChannels.map((ch) => `${ch.id}${ch.nameZh}`).slice(0, 4).join('、') || '多步跨中心连接'}）`;
  const sacralCompIdx = centerToComponent.get('sacral');
  const motorToThroatIsolated = type.id === 'manifestingGenerator' && sacralCompIdx !== undefined
    ? ['35-36', '21-45', '12-22'].filter((cid) => {
        const ch = data.definedChannels.find((d) => d.id === cid);
        return Boolean(ch && ch.centers.some((c) => centerToComponent.get(c) !== sacralCompIdx));
      })
    : [];
  const motorFuelNote = motorToThroatIsolated.length
    ? `动力连喉通道(${motorToThroatIsolated.join('/')})与荐骨续航孤岛断开，严防情绪或动力波峰冲动起头却缺荐骨持续动能导致半途挫败`
    : '';
  const has3536 = data.definedChannels.some((ch) => ch.id === '35-36');
  const has4253 = data.definedChannels.some((ch) => ch.id === '42-53');
  const islandSplitNote = has3536 && has4253 && components.length >= 2
    ? '注：35-36（情绪-喉咙经历周期）与42-53（荐骨-根部成熟周期）分属不同孤岛，各自独立触发勿混同'
    : '';

  return [
    `- 二分连通与桥接拓扑：${islandDesc}`,
    `  - ${bridgeLabel}`,
    ...(shortCircuitHint ? [`  - ${shortCircuitHint}`] : []),
    ...(motorFuelNote ? [`  - ${motorFuelNote}`] : []),
    ...(islandSplitNote ? [`  - ${islandSplitNote}`] : []),
  ];
}

const fmtShare = <Key extends string>(labels: Record<Key, string>, shares: Record<Key, { count: number; ratio: number }>) =>
  (Object.keys(labels) as Key[]).filter((key) => shares[key].count > 0)
    .map((key) => `${labels[key]} ${shares[key].count} 条（${(shares[key].ratio * 100).toFixed(1)}%）`).join('、');

export function buildCenterAndChannelLines(data: HumanDesignData): string[] {
  const { circuitryBalance: circuit, definition } = data;
  const gatesByCenter = new Map<CenterId, number[]>();
  for (const g of data.activatedGates) {
    const list = gatesByCenter.get(g.center) ?? [];
    list.push(g.gate);
    gatesByCenter.set(g.center, list);
  }
  const HD_BODY_RANK: Record<string, number> = {
    sun: 0, earth: 1, north_node: 2, south_node: 3, moon: 4,
    mercury: 5, venus: 6, mars: 7, jupiter: 8, saturn: 9,
    uranus: 10, neptune: 11, pluto: 12,
  };
  const gateFocusByNum = new Map<number, { isDual: boolean; stars: Array<{ rank: number; sideRank: number; label: string }> }>();
  const recordGateStar = (gate: number, prefix: string, act: PlanetaryActivation) => {
    const entry = gateFocusByNum.get(gate) ?? { isDual: false, stars: [] };
    entry.stars.push({ rank: HD_BODY_RANK[act.body] ?? 99, sideRank: prefix === '设计' ? 0 : 1, label: `${prefix}${act.nameZh}` });
    gateFocusByNum.set(gate, entry);
  };
  for (const act of data.personality) recordGateStar(act.gate, '个性', act);
  for (const act of data.design) recordGateStar(act.gate, '设计', act);
  for (const g of data.activatedGates) {
    if (g.activationColor === 'both') {
      const entry = gateFocusByNum.get(g.gate) ?? { isDual: false, stars: [] };
      entry.isDual = true;
      gateFocusByNum.set(g.gate, entry);
    }
  }

  const openCentersText = data.undefinedCenters.map((c) => {
    const gates = [...new Set(gatesByCenter.get(c) ?? [])].sort((a, b) => a - b);
    const tagged = gates.map((g) => {
      const info = gateFocusByNum.get(g);
      if (info?.isDual) {
        const ordered = [...info.stars].sort((a, b) => a.rank - b.rank || a.sideRank - b.sideRank);
        const starCount = ordered.length;
        const shownStars = ordered.slice(0, 3).map((s) => s.label).join('·');
        return `双色${g}${starCount >= 2 ? `[${shownStars}${starCount > 3 ? `等${starCount}星` : ''}]` : ''}`;
      }
      return String(g);
    });
    return gates.length ? `${centerName(c)}（未定义·含休眠闸门${tagged.join('/')}）` : `${centerName(c)}（完全开放·0闸门）`;
  }).join('、') || '无';

  const gateColorByNum = new Map(data.activatedGates.map((g) => [g.gate, reference.gateColors[g.activationColor]] as const));
  const channels = bulletList(data.definedChannels.map(({ id, nameZh, gates, centers: [first, second] }) => {
    const gateTags = gates.map((g) => `${g}${gateColorByNum.get(g)?.charAt(0) ?? ''}`).join('-');
    return `${id} ${nameZh}（${gateTags}；${centerName(first)}↔${centerName(second)}）`;
  }));

  const natalSet = new Set(data.activatedGates.map((g) => g.gate));
  const definedSet = new Set(data.definedCenters);
  const centerToComponent = new Map<CenterId, number>();
  definition.components.forEach((comp, idx) => comp.forEach((c) => centerToComponent.set(c, idx)));

  const groupedHanging: Record<'跨岛单门桥接挂门' | '已定义中心悬空门' | '未定义中心休眠闸门', string[]> = {
    '跨岛单门桥接挂门': [],
    '已定义中心悬空门': [],
    '未定义中心休眠闸门': [],
  };
  for (const h of data.hangingGates) {
    const isDefinedCenter = definedSet.has(h.center);
    const selfComp = centerToComponent.get(h.center);
    const partnerRecords = CHANNELS.filter((ch) => ch.gates.includes(h.gate))
      .map((ch) => {
        const partner = ch.gates[0] === h.gate ? ch.gates[1] : ch.gates[0];
        if (natalSet.has(partner)) return null;
        const otherCenter = ch.centers[0] === h.center ? ch.centers[1] : ch.centers[0];
        const otherComp = centerToComponent.get(otherCenter);
        return {
          text: `缺${partner}通${centerName(otherCenter)}·${ch.id}${ch.nameZh}`,
          crossIsland: isDefinedCenter && selfComp !== undefined && otherComp !== undefined && selfComp !== otherComp,
        };
      })
      .filter((x): x is { text: string; crossIsland: boolean } => Boolean(x));
    const kindLabel: '跨岛单门桥接挂门' | '已定义中心悬空门' | '未定义中心休眠闸门' = !isDefinedCenter
      ? '未定义中心休眠闸门'
      : partnerRecords.some((r) => r.crossIsland)
        ? '跨岛单门桥接挂门'
        : '已定义中心悬空门';
    const partners = partnerRecords.map((r) => r.text);
    groupedHanging[kindLabel].push(`${h.gate}(${h.nameZh}/${reference.gateColors[h.activationColor]}${partners.length ? `→${partners.join('、')}` : ''})`);
  }
  const hangingSubLines = (['跨岛单门桥接挂门', '已定义中心悬空门', '未定义中心休眠闸门'] as const)
    .filter((label) => groupedHanging[label].length > 0)
    .flatMap((label) => {
      const list = groupedHanging[label];
      if (list.length <= 3) return [`  - [${label}]：${list.join('；')}`];
      return [`  - [${label}]：`, ...list.map((item) => `    · ${item}`)];
    });

  const OPEN_CENTER_CONTRACT_HINTS: Partial<Record<CenterId, string>> = {
    head: '开放头顶易为他人问题反复思虑焦虑',
    ajna: '开放逻辑易急于给不确定之事下定论',
    spleen: '开放直觉(脾)易因安全感匮乏而难舍不健康的旧关系或旧习惯',
    solarPlexus: '开放情绪易吸收放大他人情绪而急于息事宁人',
    heart: '开放意志力易靠过度承诺证明价值',
    sacral: '开放荐骨易借他人动能透支而不知何时停工',
    root: '开放根部易因外部催促急于求成',
    throat: '开放喉咙易抢话求注意',
    g: '开放自我与方向（G）中心随环境/伴侣切换身份与方向感（勿用固定标签自我设限，先择对场域与同行人）',
  };
  const splitBridgesByCenter = new Map<CenterId, string[]>();
  if (definition.components.length >= 2) {
    for (const ch of CHANNELS) {
      const i0 = centerToComponent.get(ch.centers[0]);
      const i1 = centerToComponent.get(ch.centers[1]);
      if (i0 !== undefined && i1 !== undefined && i0 !== i1 && ch.gates.filter((g) => natalSet.has(g)).length === 1) {
        for (const c of ch.centers) {
          const list = splitBridgesByCenter.get(c) ?? [];
          list.push(ch.id);
          splitBridgesByCenter.set(c, list);
        }
      }
    }
  }
  const conditioningLines = data.undefinedCenters.flatMap((c) => {
    const base = OPEN_CENTER_CONTRACT_HINTS[c];
    if (!base) return [];
    const gates = [...new Set(gatesByCenter.get(c) ?? [])].sort((a, b) => a - b);
    const bridges = splitBridgesByCenter.get(c) ?? [];
    const taggedGates = gates.map((g) => `${g}${gateColorByNum.get(g)?.charAt(0) ?? ''}`);
    const dualGatesInCenter = gates.filter((g) => gateFocusByNum.get(g)?.isDual);
    const gateDensityNote = dualGatesInCenter.length
      ? `（含双色休眠闸门${dualGatesInCenter.join('/')}，共${taggedGates.join('/')}，遇互补门易激活）`
      : gates.length >= 1
        ? `（含休眠闸门${taggedGates.join('/')}，遇互补门易受牵引）`
        : '（完全空白无固定闸门，极易放大场域他者状态）';
    const bridgeNote = bridges.length ? `［涉单门桥接${bridges.join('/')}，易放大补充急迫感］` : '';
    const incomingCrossGates = CHANNELS.flatMap((ch) => {
      const [c0, c1] = ch.centers;
      const [g0, g1] = ch.gates;
      if (c0 === c && definedSet.has(c1) && !natalSet.has(g0) && natalSet.has(g1)) return [`${centerName(c1)}${g1}→缺${g0}(${ch.nameZh})`];
      if (c1 === c && definedSet.has(c0) && !natalSet.has(g1) && natalSet.has(g0)) return [`${centerName(c0)}${g0}→缺${g1}(${ch.nameZh})`];
      return [];
    });
    const crossMagnetNote = incomingCrossGates.length
      ? `［跨中心磁吸指向：已定义${[...new Set(incomingCrossGates)].join('、')}］`
      : '';
    return [`  - ${base}${gateDensityNote}${bridgeNote}${crossMagnetNote}`];
  });

  const dual = data.activatedGates.filter(({ activationColor }) => activationColor === 'both').map(({ gate, nameZh }) => `${gate}（${nameZh}）`);
  const circuitLine = circuit && (circuit.totalDefinedChannels
    ? (() => {
        const integCount = circuit.subcircuits.integration.count;
        if (!integCount) return kvLine('回路平衡（按已定义通道）', fmtShare(CIRCUIT_GROUP_LABELS, circuit.groups));
        const total = circuit.totalDefinedChannels;
        const pureIndiv = Math.max(0, circuit.groups.individual.count - integCount);
        const parts = [
          pureIndiv > 0 ? `个体回路 ${pureIndiv} 条（${((pureIndiv / total) * 100).toFixed(1)}%）` : '',
          `整合回路(自保赋权) ${integCount} 条（${((integCount / total) * 100).toFixed(1)}%）`,
          circuit.groups.tribal.count > 0 ? `部落回路 ${circuit.groups.tribal.count} 条（${(circuit.groups.tribal.ratio * 100).toFixed(1)}%）` : '',
          circuit.groups.collective.count > 0 ? `集体回路 ${circuit.groups.collective.count} 条（${(circuit.groups.collective.ratio * 100).toFixed(1)}%）` : '',
        ].filter(Boolean);
        return kvLine('回路平衡（整合已单列，按已定义通道）', parts.join('、'));
      })()
    : copy.noCircuit);

  return [
    ...bulletList(kvLines([
      [`已定义中心（${data.definedCenters.length}/9）`, centerList(data.definedCenters)],
      [`未定义／开放中心（${data.undefinedCenters.length}/9）`, openCentersText],
    ])),
    `- 已定义通道（${channels.length}/36）：`, ...(channels.length ? channels : [copy.noChannels]),
    ...bulletList([
      circuitLine,
      circuit?.totalDefinedChannels ? kvLine('子回路', fmtShare(SUBCIRCUIT_LABELS, circuit.subcircuits)) : '',
      dual.length ? kvLine('黑红双色闸门', `${dual.join('、')}（兼显意识自觉主题与潜意识身体自动反应，双轨锚定）`) : '',
    ]),
    ...(hangingSubLines.length ? ['- 悬空与待接通配对：', ...hangingSubLines] : []),
    ...(conditioningLines.length ? ['- 开放中心契约与制约：', ...conditioningLines] : []),
  ];
}
