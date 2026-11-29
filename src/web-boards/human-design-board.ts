import {
  CENTERS_META,
  CHANNELS,
  type CenterId,
} from '../systems/human-design/constants';
import {
  asArray,
  asRecord,
  asString,
  createBoardHeader,
  createMetaGrid,
  type UnknownRecord,
} from './dom';
import { el, svgEl, unwrapBoardData } from './shared';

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
  const fill = defined ? CENTER_FILLS[id] : '#ffffff';
  const stroke = defined ? '#78350f' : '#9ca3af';
  const strokeWidth = defined ? '2.4' : '1.6';

  switch (id) {
    case 'head':
      return svgEl('polygon', { points: '166,70 234,70 200,18', fill, stroke, 'stroke-width': strokeWidth });
    case 'ajna':
      return svgEl('polygon', { points: '166,94 234,94 200,146', fill, stroke, 'stroke-width': strokeWidth });
    case 'throat':
      return svgEl('rect', { x: 172, y: 168, width: 56, height: 56, rx: 6, fill, stroke, 'stroke-width': strokeWidth });
    case 'g':
      return svgEl('polygon', { points: '200,244 242,286 200,328 158,286', fill, stroke, 'stroke-width': strokeWidth });
    case 'heart':
      return svgEl('polygon', { points: '248,326 296,294 296,342', fill, stroke, 'stroke-width': strokeWidth });
    case 'spleen':
      return svgEl('polygon', { points: '52,358 106,392 52,426', fill, stroke, 'stroke-width': strokeWidth });
    case 'solarPlexus':
      return svgEl('polygon', { points: '348,358 294,392 348,426', fill, stroke, 'stroke-width': strokeWidth });
    case 'sacral':
      return svgEl('rect', { x: 172, y: 378, width: 56, height: 56, rx: 6, fill, stroke, 'stroke-width': strokeWidth });
    case 'root':
      return svgEl('rect', { x: 172, y: 466, width: 56, height: 56, rx: 6, fill, stroke, 'stroke-width': strokeWidth });
  }
}

function buildBodyGraphSvg(data: UnknownRecord): SVGElement {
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
    role: 'img',
    'aria-label': '人类图身体图',
  });
  svg.style.cssText = 'width:100%;max-width:340px;height:auto;display:block;margin:0 auto;';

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
    c === 'both' ? 'url(#hd-both-stripe)' : c === 'personality' ? '#1f2937' : c === 'design' ? '#dc2626' : '#e5e7eb';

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

  for (const centerId of Object.keys(CENTERS_META) as CenterId[]) {
    const isDefined = definedCenterSet.has(centerId);
    const shape = buildCenterShape(centerId, isDefined);
    svg.append(shape);
    const { x, y } = getCenterPoint(centerId);
    const labelY = centerId === 'head' ? y + 10 : centerId === 'ajna' ? y - 6 : centerId === 'heart' ? y + 4 : y + 4;
    const labelX = centerId === 'heart' ? x + 8 : centerId === 'spleen' ? x - 8 : centerId === 'solarPlexus' ? x + 8 : x;
    const text = svgEl('text', {
      x: labelX,
      y: labelY,
      'text-anchor': 'middle',
      'font-size': '10.5',
      'font-weight': isDefined ? '700' : '500',
      fill: isDefined ? '#111827' : '#6b7280',
    });
    text.textContent = CENTER_SHORT_ZH[centerId];
    svg.append(text);
  }

  return svg;
}

function buildPlanetColumn(title: string, items: unknown[], side: 'design' | 'personality'): HTMLElement {
  const card = el('div', { className: 'wb-card' });
  card.style.cssText = 'padding:10px;display:flex;flex-direction:column;gap:4px;';
  const heading = el('div', { text: title });
  heading.style.cssText = `font-size:12px;font-weight:700;padding-bottom:6px;border-bottom:1px solid var(--border,#e5e7eb);color:${side === 'design' ? '#dc2626' : '#111827'};`;
  card.append(heading);

  for (const raw of items) {
    const rec = asRecord(raw);
    if (!rec) continue;
    const symbol = asString(rec.symbol) ?? '';
    const nameZh = asString(rec.nameZh) ?? '';
    const gateLine = asString(rec.gateLine) ?? '';
    const retro = rec.retrograde ? ' ℞' : '';
    const row = el('div');
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-size:12px;padding:2px 0;';
    const left = el('span', { text: `${symbol} ${nameZh}` });
    left.style.cssText = 'opacity:0.85;';
    const right = el('strong', { text: `${gateLine}${retro}` });
    right.style.cssText = `font-variant-numeric:tabular-nums;color:${side === 'design' ? '#dc2626' : 'inherit'};`;
    row.append(left, right);
    card.append(row);
  }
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
        '人类图双人合图（Connection Chart）',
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
    const relCard = el('div', { className: 'wb-card' });
    relCard.style.cssText = 'padding:12px;display:flex;flex-direction:column;gap:8px;';
    for (const [label, items] of relGroups) {
      const grp = el('div');
      grp.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
      const lbl = el('div', { text: `${label}（${items.length}）` });
      lbl.style.cssText = 'font-size:12px;font-weight:700;';
      grp.append(lbl);
      if (items.length === 0) {
        const empty = el('div', { text: '无' });
        empty.style.cssText = 'font-size:12px;opacity:0.65;';
        grp.append(empty);
      } else {
        const wrap = el('div');
        wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
        for (const ch of items) {
          const chip = el('span', { text: `${asString(ch.id) ?? ''} ${asString(ch.nameZh) ?? ''}` });
          chip.style.cssText = 'font-size:12px;padding:3px 8px;border-radius:6px;background:var(--surface-muted,#f3f4f6);border:1px solid var(--border,#e5e7eb);';
          wrap.append(chip);
        }
        grp.append(wrap);
      }
      relCard.append(grp);
    }
    shell.append(relCard);
  }

  shell.append(
    createBoardHeader(comp ? `${asString(comp.person1Name) ?? '命主一'} 个人 BodyGraph` : '人类图 BodyGraph', undefined, [
      { text: asString(typeObj.nameZh) ?? '', tone: 'accent' },
      { text: `${asString(profObj?.code) ?? ''} ${asString(profObj?.nameZh) ?? ''}`.trim(), tone: 'good' },
      { text: asString(defObj?.nameZh) ?? '' },
    ]),
  );

  const metaGrid = createMetaGrid([
    ['人生策略', asString(typeObj.strategyZh) ?? '—'],
    ['内在权威', asString(authObj?.nameZh) ?? '—'],
    ['轮回交叉', asString(crossObj?.summary) ?? '—'],
    ['变量箭头', asString(varsObj?.code) ?? '—'],
    ['正念 / 非我', `${asString(typeObj.signatureZh) ?? ''} / ${asString(typeObj.notSelfZh) ?? ''}`],
    ['设计回溯', basisObj?.rollbackDays !== undefined ? `-${String(basisObj.rollbackDays)} 天 (-88°)` : '—'],
  ]);
  if (metaGrid) shell.append(metaGrid);

  const grid = el('div');
  grid.style.cssText = 'display:grid;grid-template-columns:minmax(125px,1fr) minmax(240px,1.4fr) minmax(125px,1fr);gap:12px;align-items:start;';

  const designCol = buildPlanetColumn('设计（红 · 潜意识）', asArray(data.design), 'design');
  const svgCard = el('div', { className: 'wb-card' });
  svgCard.style.cssText = 'padding:10px;';
  svgCard.append(buildBodyGraphSvg(data));
  const personalityCol = buildPlanetColumn('个性（黑 · 意识）', asArray(data.personality), 'personality');

  grid.append(designCol, svgCard, personalityCol);
  shell.append(grid);

  const channelsCard = el('div', { className: 'wb-card' });
  channelsCard.style.cssText = 'padding:12px;display:flex;flex-direction:column;gap:6px;';
  const channels = asArray(data.definedChannels).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const chTitle = el('div', { text: `已定义通道（${channels.length}/36）` });
  chTitle.style.cssText = 'font-size:13px;font-weight:700;';
  channelsCard.append(chTitle);

  if (channels.length === 0) {
    channelsCard.append(el('div', { text: '无已定义通道（全开放反映者结构）' }));
  } else {
    const chList = el('div');
    chList.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
    for (const ch of channels) {
      const chip = el('span', { text: `${asString(ch.id) ?? ''} ${asString(ch.nameZh) ?? ''}` });
      chip.style.cssText = 'font-size:12px;padding:4px 8px;border-radius:6px;background:var(--surface-muted,#f3f4f6);border:1px solid var(--border,#e5e7eb);';
      chList.append(chip);
    }
    channelsCard.append(chList);
  }

  const hanging = asArray(data.hangingGates).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (hanging.length > 0) {
    const hRow = el('div', {
      text: `悬空闸门：${hanging.map((g) => `${String(g.gate ?? '')}(${asString(g.nameZh) ?? ''})`).join('、')}`,
    });
    hRow.style.cssText = 'font-size:12px;opacity:0.8;margin-top:4px;';
    channelsCard.append(hRow);
  }

  shell.append(channelsCard);
  host.append(shell);
  return true;
}
