import type { HumanDesignData } from '../systems/human-design';
import type { PlanetaryReturnResult, TransitChannelResult } from '../systems/human-design/cycles';
import {
  CENTERS_META,
  CHANNELS,
  type CenterId,
} from '../systems/human-design/constants';
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  createBoardHeader,
  createMetaGrid,
  type UnknownRecord,
} from './dom';
import { createTermChipsBar, el, renderOptionalBoardSection, svgEl, unwrapBoardData } from './shared';

const CENTER_FILLS: Record<CenterId, string> = {
  head: '#fef08a',
  ajna: '#bbf7d0',
  throat: '#fed7aa',
  g: '#fde047',
  heart: '#fecaca',
  spleen: '#fdba74',
  solarPlexus: '#fcd34d',
  sacral: '#fca5a5',
  root: '#d6d3d1',
};

const CENTER_SHORT_ZH: Record<CenterId, string> = {
  head: '头顶',
  ajna: '逻辑',
  throat: '喉咙',
  g: 'G中心',
  heart: '意志力',
  spleen: '直觉',
  solarPlexus: '情绪',
  sacral: '荐骨',
  root: '根部',
};

function stripEnParens(text: string): string {
  return text.replace(/\s*[（(][A-Za-z][^）)]*[）)]/g, '').replace(/\s+/g, ' ').trim();
}

function formatUtcZh(raw: string): string {
  const cleaned = raw.trim().replace(/\.\d+Z$/, 'Z');
  const m = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return cleaned.replace('T', ' ').replace(/Z$/, '');
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}（世界时）`;
}

function getCenterPoint(id: CenterId): { x: number; y: number } {
  const s = CENTERS_META[id].svg;
  return { x: s.x, y: s.y };
}

function channelHalfPath(
  c1: CenterId,
  c2: CenterId,
  channelId: string,
  half: 1 | 2,
): string {
  const p1 = getCenterPoint(c1);
  const p2 = getCenterPoint(c2);
  let mx = (p1.x + p2.x) / 2;
  let my = (p1.y + p2.y) / 2;

  if (channelId === '20-57') {
    mx = 112;
    my = 290;
  } else if (channelId === '20-34') {
    mx = 148;
    my = 300;
  } else if (channelId === '10-57') {
    mx = 132;
    my = 356;
  } else if (channelId === '10-34') {
    mx = 166;
    my = 348;
  } else if (channelId === '24-61') {
    mx = 186;
  } else if (channelId === '4-63') {
    mx = 214;
  } else if (channelId === '17-62') {
    mx = 186;
  } else if (channelId === '11-56') {
    mx = 214;
  } else if (channelId === '7-31') {
    mx = 186;
  } else if (channelId === '13-33') {
    mx = 214;
  } else if (channelId === '5-15') {
    mx = 186;
  } else if (channelId === '29-46') {
    mx = 214;
  } else if (channelId === '42-53') {
    mx = 186;
  } else if (channelId === '9-52') {
    mx = 214;
  } else if (channelId === '1-8' || channelId === '23-43' || channelId === '2-14' || channelId === '3-60') {
    mx = 200;
  } else if (channelId === '10-20') {
    mx = 162;
    my = 240;
  } else if (channelId === '34-57') {
    mx = 138;
    my = 398;
  }

  return half === 1
    ? `M ${p1.x} ${p1.y} L ${mx} ${my}`
    : `M ${p2.x} ${p2.y} L ${mx} ${my}`;
}

function buildCenterShape(id: CenterId, defined: boolean): SVGElement {
  const fill = defined ? CENTER_FILLS[id] : 'var(--surface-base, #ffffff)';
  const stroke = defined ? 'var(--wuxing-tu, #78350f)' : 'var(--border-strong, #9ca3af)';
  const strokeWidth = defined ? '2.4' : '1.6';

  switch (id) {
    case 'head':
      return svgEl('polygon', { points: '166,70 234,70 200,18', fill, stroke, 'stroke-width': strokeWidth, class: 'hd-center-shape' });
    case 'ajna':
      return svgEl('polygon', { points: '166,94 234,94 200,146', fill, stroke, 'stroke-width': strokeWidth, class: 'hd-center-shape' });
    case 'throat':
      return svgEl('rect', { x: 172, y: 168, width: 56, height: 56, rx: 6, fill, stroke, 'stroke-width': strokeWidth, class: 'hd-center-shape' });
    case 'g':
      return svgEl('polygon', { points: '200,244 242,286 200,328 158,286', fill, stroke, 'stroke-width': strokeWidth, class: 'hd-center-shape' });
    case 'heart':
      return svgEl('polygon', { points: '246,326 304,292 304,344', fill, stroke, 'stroke-width': strokeWidth, class: 'hd-center-shape' });
    case 'spleen':
      return svgEl('polygon', { points: '52,358 106,392 52,426', fill, stroke, 'stroke-width': strokeWidth, class: 'hd-center-shape' });
    case 'solarPlexus':
      return svgEl('polygon', { points: '348,358 294,392 348,426', fill, stroke, 'stroke-width': strokeWidth, class: 'hd-center-shape' });
    case 'sacral':
      return svgEl('rect', { x: 172, y: 378, width: 56, height: 56, rx: 6, fill, stroke, 'stroke-width': strokeWidth, class: 'hd-center-shape' });
    case 'root':
      return svgEl('rect', { x: 172, y: 466, width: 56, height: 56, rx: 6, fill, stroke, 'stroke-width': strokeWidth, class: 'hd-center-shape' });
  }
}

function buildBodyGraphSection(data: UnknownRecord): HTMLElement {
  const card = el('div', { className: 'wb-card hd-body-svg-card' });
  const definedCenterSet = new Set<string>(asArray(data.definedCenters).map(asString).filter((x): x is string => Boolean(x)));
  const gateColorMap = new Map<number, 'personality' | 'design' | 'both'>();
  for (const rawGate of asArray(data.activatedGates)) {
    const rec = asRecord(rawGate);
    const gate = Number(rec?.gate);
    const color = asString(rec?.activationColor);
    if (Number.isFinite(gate) && (color === 'personality' || color === 'design' || color === 'both')) {
      gateColorMap.set(gate, color);
    }
  }

  const svg = svgEl('svg', {
    viewBox: '0 0 400 546',
    class: 'hd-body-svg',
    role: 'img',
    'aria-label': '人类图身体图',
  });

  const defs = svgEl('defs');
  const pattern = svgEl('pattern', {
    id: 'hd-both-stripe',
    width: '8',
    height: '8',
    patternTransform: 'rotate(45)',
    patternUnits: 'userSpaceOnUse',
  });
  pattern.append(
    svgEl('rect', { x: 0, y: 0, width: 4, height: 8, fill: '#1f2937' }),
    svgEl('rect', { x: 4, y: 0, width: 4, height: 8, fill: '#dc2626' }),
  );
  defs.append(pattern);
  svg.append(defs);

  const colorStroke = (c?: 'personality' | 'design' | 'both') =>
    c === 'both' ? 'url(#hd-both-stripe)' : c === 'personality' ? '#1f2937' : c === 'design' ? '#dc2626' : 'var(--border-soft, #e5e7eb)';

  for (const ch of CHANNELS) {
    const [g1, g2] = ch.gates;
    const [c1, c2] = ch.centers;
    const d1 = channelHalfPath(c1, c2, ch.id, 1);
    const d2 = channelHalfPath(c1, c2, ch.id, 2);
    const st1 = colorStroke(gateColorMap.get(g1));
    const st2 = colorStroke(gateColorMap.get(g2));

    svg.append(
      svgEl('path', {
        d: d1,
        fill: 'none',
        stroke: st1,
        'stroke-width': gateColorMap.has(g1) ? '5.5' : '4',
        'stroke-linecap': 'round',
      }),
      svgEl('path', {
        d: d2,
        fill: 'none',
        stroke: st2,
        'stroke-width': gateColorMap.has(g2) ? '5.5' : '4',
        'stroke-linecap': 'round',
      }),
    );
  }

  const centerNodes = new Map<CenterId, SVGGElement>();
  const centerDetail = el('div', { className: 'hd-center-detail' });
  centerDetail.setAttribute('aria-live', 'polite');

  const selectCenter = (centerId: CenterId) => {
    const meta = CENTERS_META[centerId];
    const isDefined = definedCenterSet.has(centerId);
    for (const [id, node] of centerNodes) {
      node.classList.toggle('is-selected', id === centerId);
    }
    const kindTags: string[] = [];
    if (meta.isMotor) kindTags.push('动力中心');
    if (meta.isAwareness) kindTags.push('觉察中心');
    if (meta.isPressure) kindTags.push('压力中心');

    centerDetail.replaceChildren(
      el(
        'div',
        { className: 'hd-center-detail-head' },
        el('strong', { text: meta.nameZh }),
        el('span', {
          className: `wb-badge ${isDefined ? 'wb-badge-good' : 'wb-badge-neutral'}`,
          text: isDefined ? '已定义（稳定输出）' : '开放空白（受环境放大）',
        }),
        ...kindTags.map((t) => el('span', { className: 'board-chip', text: t })),
      ),
      el('div', {
        className: 'hd-center-detail-text',
        text: isDefined ? meta.definedThemeZh : meta.undefinedThemeZh,
      }),
    );
  };

  for (const centerId of Object.keys(CENTERS_META) as CenterId[]) {
    const isDefined = definedCenterSet.has(centerId);
    const g = svgEl('g', {
      class: `hd-center-node${isDefined ? ' is-defined' : ' is-open'}`,
      tabindex: '0',
      role: 'button',
      'aria-label': `${CENTERS_META[centerId].nameZh}（${isDefined ? '已定义' : '开放'}）`,
    });
    const shape = buildCenterShape(centerId, isDefined);
    g.append(shape);

    const { x, y } = getCenterPoint(centerId);
    const labelY = centerId === 'head' ? y + 10 : centerId === 'ajna' ? y - 6 : centerId === 'heart' ? y + 3 : y + 4;
    const labelX = centerId === 'heart' ? x + 10 : centerId === 'spleen' ? x - 8 : centerId === 'solarPlexus' ? x + 8 : x;
    const text = svgEl('text', {
      x: labelX,
      y: labelY,
      'text-anchor': 'middle',
      'font-size': centerId === 'heart' ? '9.5' : '10.5',
      'font-weight': isDefined ? '700' : '500',
      fill: isDefined ? '#111827' : 'var(--text-secondary, #6b7280)',
      'pointer-events': 'none',
    });
    text.textContent = CENTER_SHORT_ZH[centerId];
    g.append(text);

    g.addEventListener('click', () => selectCenter(centerId));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectCenter(centerId);
      }
    });
    centerNodes.set(centerId, g);
    svg.append(g);
  }

  const initialCenter = (Object.keys(CENTERS_META) as CenterId[]).find((c) => definedCenterSet.has(c)) ?? 'g';
  selectCenter(initialCenter);
  card.append(svg, centerDetail);
  return card;
}

function buildPlanetColumn(title: string, items: unknown[], side: 'design' | 'personality'): HTMLElement {
  const card = el('div', { className: `wb-card ${side === 'design' ? 'hd-col-design' : 'hd-col-personality'}` });
  const heading = el('div', { className: `hd-col-head is-${side}`, text: title });
  card.append(heading);

  for (const raw of items) {
    const rec = asRecord(raw);
    if (!rec) continue;
    const symbol = asString(rec.symbol) ?? '';
    const nameZh = asString(rec.nameZh) ?? '';
    const gateLine = asString(rec.gateLine) ?? '';
    const retro = rec.retrograde ? ' ℞' : '';
    const row = el(
      'div',
      { className: 'hd-planet-row' },
      el('span', { className: 'hd-planet-name', text: `${symbol} ${nameZh}` }),
      el('strong', { className: `hd-planet-gate is-${side}`, text: `${gateLine}${retro}` }),
    );
    card.append(row);
  }
  return card;
}

function formatChannels(channels: TransitChannelResult[]): string {
  return channels.map(({ id, nameZh }) => `${id} ${nameZh}`).join('、') || '无';
}

function renderTransitCard(transit: HumanDesignData['transitOverlay']): HTMLElement | undefined {
  if (!asString(transit.referenceTimeUtc) || !asString(transit.status) ||
      (transit.status === 'ok' && (!Array.isArray(transit.electromagneticChannels) ||
        !Array.isArray(transit.pureTransitChannels)))) return;
  const card = el('section', { className: 'wb-card hd-transit-card', ariaLabel: '过境合成通道' });
  const head = el(
    'div',
    { className: 'hd-card-head' },
    el('strong', { text: '过境合成通道' }),
    el('span', { className: 'board-chip', text: formatUtcZh(transit.referenceTimeUtc) }),
  );
  card.append(head);

  if (transit.status === 'ok') {
    const meta = createMetaGrid([
      ['电磁接通通道', formatChannels(transit.electromagneticChannels)],
      ['纯过境通道', formatChannels(transit.pureTransitChannels)],
    ]);
    if (meta) card.append(meta);
    if (transit.shiftSummary) {
      card.append(el('div', { className: 'hd-transit-note', text: transit.shiftSummary }));
    }
  } else {
    card.append(el('div', { className: 'hd-transit-note', text: '参考时刻超出星历范围（1900–2100 年）' }));
  }
  return card;
}

function renderReturnsCard(returns: HumanDesignData['lifeReturns']): HTMLElement | undefined {
  const { solarReturn, saturnReturns, uranusOpposition, chironReturn } = returns;
  const isUsableReturn = (result: PlanetaryReturnResult | undefined) =>
    result && asString(result.status) && Array.isArray(result.passes) &&
    result.passes.every((pass) => asString(pass?.exactTimeUtc) && asString(pass.direction));
  if (asNumber(solarReturn?.year) === undefined || !Array.isArray(saturnReturns) ||
      ![solarReturn.personalityReturn, saturnReturns[0], saturnReturns[1], uranusOpposition, chironReturn].every(isUsableReturn) ||
      (solarReturn.designReturn && !isUsableReturn(solarReturn.designReturn))) return;
  const card = el('section', { className: 'wb-card hd-return-card', ariaLabel: '四大生命回归' });
  const head = el('div', { className: 'hd-card-head' });
  const statusChip = el('span', { className: 'board-chip is-accent' });
  head.append(el('strong', { text: '四大生命回归' }), statusChip);

  const strip = el('div', { className: 'hd-return-strip', ariaLabel: '选择回归周期' });
  const detail = el('div', { className: 'hd-return-detail' });
  detail.setAttribute('aria-live', 'polite');

  const renderPasses = (label: string, result: PlanetaryReturnResult) => {
    const status = {
      ok: '',
      partial_range: '部分搜寻窗口超出星历范围',
      out_of_range: '超出 1900–2100 年星历',
      not_found: '窗口内无精确交会',
    }[result.status];
    const times = result.passes.map(({ exactTimeUtc, direction }) =>
      `${formatUtcZh(exactTimeUtc)} ${direction === 'direct' ? '顺行' : direction === 'retrograde' ? '逆行' : '停驻'}`);
    return el(
      'div',
      { className: 'hd-return-row' },
      el('span', { className: 'hd-return-row-k', text: label }),
      el('span', { className: 'hd-return-row-v', text: [...times, status].filter(Boolean).join(' ｜ ') || '无交会记录' }),
    );
  };

  const groups: Array<{ label: string; rows: Array<[string, PlanetaryReturnResult]> }> = [
    {
      label: '太阳回归',
      rows: [
        [`${solarReturn.year} 年本命太阳回归`, solarReturn.personalityReturn],
        ...(solarReturn.designReturn ? [['设计太阳回归（-88°）', solarReturn.designReturn] as [string, PlanetaryReturnResult]] : []),
      ],
    },
    { label: '土星回归', rows: [['第一次土星回归', saturnReturns[0]], ['第二次土星回归', saturnReturns[1]]] },
    { label: '天王对分', rows: [['天王星对分', uranusOpposition]] },
    { label: '凯龙回归', rows: [['凯龙星回归', chironReturn]] },
  ];

  const buttons = groups.map(({ label }, index) =>
    el('button', {
      type: 'button',
      className: 'hd-return-btn',
      text: label,
      onClick: () => select(index),
    }),
  );

  const isBeforeBirth = solarReturn.status === 'before_birth';

  function select(index: number) {
    buttons.forEach((button, i) => {
      button.classList.toggle('is-selected', i === index);
      button.setAttribute('aria-pressed', String(i === index));
    });
    const grp = groups[index]!;
    statusChip.textContent = grp.label;
    const items = index === 0 && isBeforeBirth
      ? [el(
          'div',
          { className: 'hd-return-row' },
          el('span', { className: 'hd-return-row-k', text: '太阳回归' }),
          el('span', { className: 'hd-return-row-v', text: '参考时刻早于出生，尚无个人太阳回归' }),
        )]
      : grp.rows.map(([label, result]) => renderPasses(label, result));
    const core = solarReturn.coreGates;
    const hasValidCoreGates = Boolean(
      core && [core.sunGate, core.sunLine, core.earthGate, core.earthLine, core.southNodeGate, core.northNodeGate]
        .every((value) => asNumber(value) !== undefined),
    );
    if (index === 0 && !isBeforeBirth && hasValidCoreGates && core) {
      items.push(el(
        'div',
        { className: 'hd-return-row' },
        el('span', { className: 'hd-return-row-k', text: '流年核心闸门' }),
        el('span', {
          className: 'hd-return-row-v',
          text: `太阳 ${core.sunGate}.${core.sunLine} ｜ 地球 ${core.earthGate}.${core.earthLine} ｜ 南北交点 ${core.southNodeGate}／${core.northNodeGate} ｜ ${solarReturn.incarnationCrossAngleZh}`,
        }),
      ));
    }
    if (
      index === 0
      && !isBeforeBirth
      && hasValidCoreGates
      && Array.isArray(solarReturn.newlyBridgedChannels)
      && solarReturn.newlyBridgedChannels.every(asRecord)
    ) {
      items.push(el(
        'div',
        { className: 'hd-return-row' },
        el('span', { className: 'hd-return-row-k', text: '流年接通通道' }),
        el('span', { className: 'hd-return-row-v', text: formatChannels(solarReturn.newlyBridgedChannels) }),
      ));
    }
    detail.replaceChildren(...items);
  }

  strip.append(...buttons);
  select(0);
  card.append(head, strip, detail);
  return card;
}

export function renderHumanDesignBoard(host: HTMLElement, value: unknown): boolean {
  const data = unwrapBoardData(value);
  if (!data || !asRecord(data.type) || !Array.isArray(data.personality) || !Array.isArray(data.design)) {
    return false;
  }

  const typeObj = asRecord(data.type)!;
  const authObj = asRecord(data.authority);
  const defObj = asRecord(data.definition);
  const profObj = asRecord(data.profile);
  const crossObj = asRecord(data.incarnationCross);
  const varsObj = asRecord(data.variables);
  const basisObj = asRecord(data.basis);

  const shell = el('section', { className: 'wb-shell human-design-board-shell', ariaLabel: '人类图身体图' });
  const comp = asRecord(data.composite);

  if (comp) {
    const compP2 = asRecord(comp.person2);
    const compP2Type = asRecord(compP2?.type);
    const compP2Prof = asRecord(compP2?.profile);
    const compCh = asRecord(comp.channels);
    const emList = asArray(compCh?.electromagnetic).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
    const cpList = asArray(compCh?.companionship).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
    const domList = asArray(compCh?.dominance).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
    const cmpList = asArray(compCh?.compromise).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
    const newCenters = asArray(comp.newlyDefinedCenters).map(asString).filter((x): x is string => Boolean(x));
    const openCenters = asArray(comp.combinedOpenCenters).map(asString).filter((x): x is string => Boolean(x));

    shell.append(
      createBoardHeader(
        '人类图双人合图',
        `${asString(comp.person1Name) ?? '命主一'} × ${asString(comp.person2Name) ?? '命主二'}`,
        [
          { text: asString(comp.centerRatioLabelZh) ?? asString(comp.centerRatio) ?? '', tone: 'accent' },
          { text: `电磁 ${emList.length} · 伴侣 ${cpList.length}`, tone: 'good' },
          { text: `主导 ${domList.length} · 妥协 ${cmpList.length}` },
        ],
      ),
    );

    const compMeta = createMetaGrid([
      [asString(comp.person1Name) ?? '命主一', `${asString(typeObj?.nameZh) ?? ''} · ${asString(profObj?.code) ?? ''} · ${asString(authObj?.nameZh) ?? ''}`],
      [asString(comp.person2Name) ?? '命主二', `${asString(compP2Type?.nameZh) ?? ''} · ${asString(compP2Prof?.code) ?? ''} · ${asString(asRecord(compP2?.authority)?.nameZh) ?? ''}`],
      ['合图新点亮中心', newCenters.map((c) => CENTER_SHORT_ZH[c as CenterId] ?? c).join('、') || '无'],
      ['共同开放中心', openCenters.map((c) => CENTER_SHORT_ZH[c as CenterId] ?? c).join('、') || '无'],
    ]);
    if (compMeta) shell.append(compMeta);

    const relGroups: Array<[string, UnknownRecord[]]> = [
      ['电磁吸引（各自补全一半，产生火花）', emList],
      ['伴侣共鸣（双方皆已定义，天然同步）', cpList],
      ['主导牵引（一方整条覆盖另一方空白）', domList],
      ['妥协磨合（一方整条覆另一方单闸门）', cmpList],
    ];
    const relCard = el('div', { className: 'wb-card hd-channel-card' });
    for (const [label, items] of relGroups) {
      const grp = el('div', { className: 'hd-comp-group' });
      grp.append(el('div', { className: 'hd-comp-label', text: `${label}（${items.length}）` }));
      if (items.length === 0) {
        grp.append(el('div', { className: 'hd-empty-note', text: '无' }));
      } else {
        const wrap = el('div', { className: 'hd-chip-list' });
        for (const ch of items) {
          wrap.append(el('span', { className: 'board-chip', text: `${asString(ch.id) ?? ''} ${asString(ch.nameZh) ?? ''}` }));
        }
        grp.append(wrap);
      }
      relCard.append(grp);
    }
    shell.append(relCard);
  }

  shell.append(
    createBoardHeader(comp ? `${asString(comp.person1Name) ?? '命主一'} 个人人类图` : '人类图 BodyGraph', undefined, [
      { text: asString(typeObj.nameZh) ?? '', tone: 'accent' },
      { text: `${asString(profObj?.code) ?? ''} ${asString(profObj?.nameZh) ?? ''}`.trim(), tone: 'good' },
      { text: asString(defObj?.nameZh) ?? '' },
    ]),
  );

  const strategyZh = stripEnParens(asString(typeObj.strategyZh) ?? '—');
  const sigZh = stripEnParens(asString(typeObj.signatureZh) ?? '');
  const notSelfZh = stripEnParens(asString(typeObj.notSelfZh) ?? '');
  const metaGrid = createMetaGrid([
    ['人生策略', strategyZh],
    ['内在权威', stripEnParens(asString(authObj?.nameZh) ?? '—')],
    ['轮回交叉', stripEnParens(asString(crossObj?.summary) ?? '—')],
    ['变量箭头', asString(varsObj?.code) ?? '—'],
    ['正念 / 非我', `${sigZh} / ${notSelfZh}`],
    ['设计回溯', basisObj?.rollbackDays !== undefined ? `-${String(basisObj.rollbackDays)} 天（太阳 -88°）` : '—'],
  ]);
  if (metaGrid) shell.append(metaGrid);
  const hdTypeName = stripEnParens(asString(typeObj.nameZh) ?? '');
  shell.append(
    createTermChipsBar([hdTypeName, '内在权威', '人生角色', '能量中心'].filter(Boolean), '人类图与玛雅'),
  );

  const grid = el('div', { className: 'hd-body-grid' });
  const designCol = buildPlanetColumn('设计（红 · 潜意识）', asArray(data.design), 'design');
  const svgCard = buildBodyGraphSection(data);
  const personalityCol = buildPlanetColumn('个性（黑 · 意识）', asArray(data.personality), 'personality');

  grid.append(designCol, svgCard, personalityCol);
  shell.append(grid);

  const channelsCard = el('section', { className: 'wb-card hd-channel-card' });
  const channels = asArray(data.definedChannels).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  channelsCard.append(
    el(
      'div',
      { className: 'hd-card-head' },
      el('strong', { text: `已定义通道（${channels.length}/36）` }),
      el('span', { className: 'board-chip', text: channels.length === 0 ? '反映者全开放' : `${channels.length} 条接通` }),
    ),
  );

  if (channels.length === 0) {
    channelsCard.append(el('div', { className: 'hd-empty-note', text: '无已定义通道（全开放反映者结构）' }));
  } else {
    const chList = el('div', { className: 'hd-chip-list' });
    for (const ch of channels) {
      chList.append(el('span', { className: 'board-chip is-accent', text: `${asString(ch.id) ?? ''} ${asString(ch.nameZh) ?? ''}` }));
    }
    channelsCard.append(chList);
  }

  const hanging = asArray(data.hangingGates).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (hanging.length > 0) {
    const detailsEl = el('details', { className: 'hd-hanging-details' });
    const summaryEl = el('summary', { className: 'hd-hanging-summary', text: `悬空闸门（等待对接通道 · ${hanging.length} 个）` });
    const chipWrap = el('div', { className: 'hd-chip-list hd-hanging-chips' });
    for (const g of hanging) {
      chipWrap.append(
        el('span', { className: 'board-chip', text: `${String(g.gate ?? '')} ${asString(g.nameZh) ?? ''}` }),
      );
    }
    detailsEl.append(summaryEl, chipWrap);
    channelsCard.append(detailsEl);
  }

  shell.append(channelsCard);
  const transit = asRecord(data.transitOverlay);
  const returns = asRecord(data.lifeReturns);
  const transitCard = transit && renderOptionalBoardSection(() => renderTransitCard(transit as HumanDesignData['transitOverlay']));
  const returnsCard = returns && renderOptionalBoardSection(() => renderReturnsCard(returns as HumanDesignData['lifeReturns']));
  if (transitCard) shell.append(transitCard);
  if (returnsCard) shell.append(returnsCard);
  host.append(shell);
  return true;
}
