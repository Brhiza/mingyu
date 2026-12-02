import tarotData from '../systems/tarot-data.json';
import lenormandData from '../systems/lenormand-data.json';
import { getSkinLenormandCardUrl, getSkinTarotCardUrl } from '../remote-assets';
import {
  appendCardFaceImage,
  createCardFaceRoot,
  createDeckImage,
  registerDeckArtwork,
  resolveDeckArtworkUrl,
  updateDeckImageSource,
  type TarotCardFaceOptions,
} from './card-art-core';
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  createBoardDetailBar,
  createBoardHeader,
  createBoardModalTrigger,
  createMetaGrid,
  el,
  svgEl,
  type UnknownRecord,
} from './dom';
import {
  createCardComboList,
  createCardDetailTrigger,
  createCardSpreadGrid,
  createCardSpreadSlotCard,
  createCardSpreadToolbar,
  formatCardDrawMethodLabel,
  type CardSpreadStripPill,
  type CardSpreadStripTone,
} from './card-spread-shared';

function shortElementLabel(raw?: string): string {
  if (!raw) return '';
  return raw.split('（')[0]?.trim() ?? raw;
}

interface SpatialPose {
  x: number;
  y: number;
  rotation?: number;
  layer?: number;
}

const YEAR_TWELVE_POSES: readonly SpatialPose[] = [
  { x: 50, y: 17 },
  { x: 69, y: 21 },
  { x: 82, y: 33 },
  { x: 87, y: 50 },
  { x: 82, y: 67 },
  { x: 69, y: 79 },
  { x: 50, y: 83 },
  { x: 31, y: 79 },
  { x: 18, y: 67 },
  { x: 13, y: 50 },
  { x: 18, y: 33 },
  { x: 31, y: 21 },
];

const SPATIAL_TAROT_LAYOUTS: Record<string, readonly SpatialPose[]> = {
  single: [{ x: 50, y: 50 }],
  three: [{ x: 18, y: 50 }, { x: 50, y: 50 }, { x: 82, y: 50 }],
  mindBodySpirit: [{ x: 18, y: 50 }, { x: 50, y: 50 }, { x: 82, y: 50 }],
  holyTriangle: [{ x: 50, y: 24 }, { x: 24, y: 72 }, { x: 76, y: 72 }],
  love: [
    { x: 20, y: 50 },
    { x: 80, y: 50 },
    { x: 50, y: 50 },
    { x: 50, y: 80 },
    { x: 50, y: 20 },
  ],
  fourElements: [
    { x: 50, y: 50 },
    { x: 50, y: 17 },
    { x: 50, y: 83 },
    { x: 18, y: 50 },
    { x: 82, y: 50 },
  ],
  decision: [
    { x: 50, y: 78 },
    { x: 26, y: 76 },
    { x: 19, y: 45 },
    { x: 74, y: 76 },
    { x: 81, y: 45 },
    { x: 50, y: 20 },
  ],
  relationship: [
    { x: 20, y: 24 },
    { x: 80, y: 24 },
    { x: 20, y: 70 },
    { x: 80, y: 70 },
    { x: 50, y: 34 },
    { x: 50, y: 76 },
  ],
  career: [
    { x: 20, y: 24 },
    { x: 50, y: 24 },
    { x: 80, y: 24 },
    { x: 34, y: 66 },
    { x: 66, y: 66 },
    { x: 50, y: 80 },
  ],
  universal: [
    { x: 50, y: 20 },
    { x: 22, y: 50 },
    { x: 78, y: 50 },
    { x: 33, y: 80 },
    { x: 67, y: 80 },
  ],
  wealth: [
    { x: 50, y: 20 },
    { x: 22, y: 50 },
    { x: 78, y: 50 },
    { x: 33, y: 80 },
    { x: 67, y: 80 },
  ],
  problemSolving: [
    { x: 50, y: 20 },
    { x: 22, y: 50 },
    { x: 78, y: 50 },
    { x: 33, y: 80 },
    { x: 67, y: 80 },
  ],
  chakra: [
    { x: 14, y: 28 },
    { x: 38, y: 28 },
    { x: 62, y: 28 },
    { x: 86, y: 28 },
    { x: 22, y: 74 },
    { x: 50, y: 74 },
    { x: 78, y: 74 },
  ],
  horseshoe: [
    { x: 10, y: 76 },
    { x: 21, y: 48 },
    { x: 35, y: 26 },
    { x: 50, y: 18 },
    { x: 65, y: 26 },
    { x: 79, y: 48 },
    { x: 90, y: 76 },
  ],
  celtic: [
    { x: 38, y: 50, layer: 2 },
    { x: 38, y: 50, rotation: 90, layer: 3 },
    { x: 38, y: 18 },
    { x: 38, y: 82 },
    { x: 17, y: 50 },
    { x: 59, y: 50 },
    { x: 84, y: 82 },
    { x: 84, y: 61 },
    { x: 84, y: 39 },
    { x: 84, y: 18 },
  ],
  hexagram: [
    { x: 50, y: 15 },
    { x: 78, y: 34 },
    { x: 78, y: 66 },
    { x: 50, y: 85 },
    { x: 22, y: 66 },
    { x: 22, y: 34 },
    { x: 50, y: 50 },
  ],
  year: YEAR_TWELVE_POSES,
  twelveHouses: YEAR_TWELVE_POSES,
};

function getTarotSlotStyle(spreadType: string, idx: number): { gridArea?: string; chakraColor?: string; roleHint?: string } {
  switch (spreadType) {
    case 'holyTriangle': {
      const areas = ['top', 'left', 'right'];
      return { gridArea: areas[idx] };
    }
    case 'love': {
      const areas = ['left', 'right', 'center', 'bottom', 'top'];
      return { gridArea: areas[idx] };
    }
    case 'fourElements': {
      const areas = ['center', 'top', 'bottom', 'left', 'right'];
      return { gridArea: areas[idx] };
    }
    case 'decision': {
      const areas = ['base', 'a1', 'a2', 'b1', 'b2', 'advice'];
      return { gridArea: areas[idx] };
    }
    case 'relationship': {
      const areas = ['you1', 'other1', 'you2', 'other2', 'core', 'outcome'];
      return { gridArea: areas[idx] };
    }
    case 'celtic': {
      const areas = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10'];
      const hints = [
        '十字核心',
        '横跨阻碍',
        '上方目标',
        '下方根基',
        '左方过去',
        '右方未来',
        '权杖一·态度',
        '权杖二·环境',
        '权杖三·心绪',
        '权杖四·结局',
      ];
      return { gridArea: areas[idx], roleHint: hints[idx] };
    }
    case 'chakra': {
      const colors = ['#b91c1c', '#ea580c', '#ca8a04', '#15803d', '#0284c7', '#4338ca', '#7e22ce'];
      return { chakraColor: colors[idx] };
    }
    case 'horseshoe': {
      const areas = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'];
      return { gridArea: areas[idx] };
    }
    case 'hexagram': {
      const areas = ['s1', 's2', 's3', 's4', 's5', 's6', 'core'];
      return { gridArea: areas[idx] };
    }
    default:
      return {};
  }
}

function renderTarot(container: HTMLElement, data: UnknownRecord): boolean {
  const cards = asArray(data.cards).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (cards.length === 0) return false;

  const spreadType = asString(data.spreadType) ?? 'single';
  const spreadName = asString(data.spreadName) ?? '塔罗牌阵';
  const draw = asRecord(data.draw);
  const drawMethod = asString(draw?.method);
  const isMajorOnly = asNumber(draw?.deckSize) === 22;
  const ev = asRecord(data.evidenceAnalysis);
  const reversedCount = cards.filter((c) => c.reversed === true).length;
  const uprightCount = cards.length - reversedCount;
  const majorCount = cards.filter((c) => {
    const id = asNumber(c.id);
    return id !== undefined && id <= 22;
  }).length;
  const courtCount = cards.filter((c) => /侍者|侍从|骑士|王后|国王/u.test(asString(c.name) ?? '')).length;

  const badges: Array<{ text: string; tone?: 'accent' | 'neutral' | 'good' | 'warn' }> = [
    ...(isMajorOnly ? [{ text: '22张大阿卡纳', tone: 'accent' as const }] : [{ text: `大阿卡纳 ${majorCount}/${cards.length}`, tone: 'accent' as const }]),
    ...(courtCount > 0 ? [{ text: `宫廷牌 ${courtCount}`, tone: 'neutral' as const }] : []),
    { text: `正位 ${uprightCount}`, tone: 'good' },
    { text: `逆位 ${reversedCount}`, tone: reversedCount > 0 ? 'warn' : 'neutral' },
  ];

  container.append(
    createBoardHeader(
      isMajorOnly ? `大阿卡纳 · ${spreadName}` : spreadName,
      [isMajorOnly ? '22张大牌组' : '78张完整牌组', `${cards.length}张牌`, formatCardDrawMethodLabel(drawMethod)].filter(Boolean).join(' · '),
      badges,
    ),
  );

  // 四元素与大阿卡纳分布条（多牌阵展示）+ 卡片明细/牌桌视图切换
  const elemCounts = new Map<string, number>();
  for (const c of cards) {
    const elKey = shortElementLabel(asString(c.element));
    if (elKey) elemCounts.set(elKey, (elemCounts.get(elKey) ?? 0) + 1);
  }
  const pills: CardSpreadStripPill[] = [];
  if (cards.length > 1 && elemCounts.size > 0) {
    const order: Array<{ key: string; toneKey: CardSpreadStripTone }> = [
      { key: '大阿卡纳', toneKey: 'major' },
      { key: '火', toneKey: '火' },
      { key: '水', toneKey: '水' },
      { key: '风', toneKey: '风' },
      { key: '土', toneKey: '土' },
    ];
    for (const item of order) {
      const cnt = elemCounts.get(item.key);
      if (cnt) pills.push({ text: `${item.key} ×${cnt}`, toneKey: item.toneKey });
    }
  }

  const viewPills = el('div', 'cb-tarot-view-pills');
  const btnGrid = el('button', 'cb-tarot-view-btn is-active', '卡片明细');
  btnGrid.type = 'button';
  btnGrid.setAttribute('aria-pressed', 'true');
  const btnSpatial = el('button', 'cb-tarot-view-btn', '牌桌视图');
  btnSpatial.type = 'button';
  btnSpatial.setAttribute('aria-pressed', 'false');
  viewPills.append(btnGrid, btnSpatial);
  const toolbar = createCardSpreadToolbar(pills, viewPills);
  if (toolbar) container.append(toolbar);

  const dignitiesText = asArray(ev?.elementalDignities)
    .map(asRecord)
    .flatMap((d) => {
      const name = asString(d?.name);
      const label = asString(d?.label);
      return name && label ? [`${name} · ${label}`] : [];
    })
    .join('；');
  const clustersText = asArray(ev?.numerologyClusters)
    .map(asRecord)
    .flatMap((c) => {
      const kind = asString(c?.kind);
      const rank = asString(c?.rankLabel);
      const count = asNumber(c?.count);
      const theme = asString(c?.themeZh);
      if (!kind || !rank || count === undefined) return [];
      return [`${kind} · ${rank} ×${count}${theme ? `（${theme}）` : ''}`];
    })
    .join('；');

  const detailTriggers: HTMLElement[] = [];

  // 空间牌桌视图
  const spatialPoses = SPATIAL_TAROT_LAYOUTS[spreadType];
  const densityClass =
    cards.length <= 3 ? 'is-small-spread' : cards.length <= 6 ? 'is-medium-spread' : 'is-dense';
  const spatialWrap = el('div', `cb-tarot-spatial-wrap spread-${spreadType}`);
  spatialWrap.hidden = true;
  const spatialBoard = el(
    'div',
    `cb-tarot-spatial-board spread-${spreadType} ${densityClass} is-dealing`,
  );
  spatialBoard.setAttribute('aria-label', `${spreadName}空间牌阵`);

  for (const [idx, card] of cards.entries()) {
    const reversed = card.reversed === true;
    const cardName = asString(card.name) ?? '未知牌';
    const position = asString(card.position) ?? `第 ${idx + 1} 牌位`;
    const element = asString(card.element);
    const keywords = asArray(card.keywords).map(asString).filter((x): x is string => Boolean(x));
    const pose = spatialPoses?.[idx] ?? {
      x: 50,
      y: 50,
    };

    const slot = el(
      'button',
      `cb-spatial-card${reversed ? ' is-reversed' : ''}${spreadType === 'celtic' && idx === 1 ? ' is-crossing' : ''}`,
    );
    slot.type = 'button';
    slot.setAttribute('aria-label', `${position}，${cardName}，${reversed ? '逆位' : '正位'}`);
    if (slot.style) slot.style.cssText = [
      `--spread-x: ${pose.x}%`, `--spread-y: ${pose.y}%`,
      `--spread-rotation: ${pose.rotation ?? 0}deg`, `--deal-index: ${idx}`,
      ...(pose.layer === undefined ? [] : [`z-index: ${pose.layer}`]),
    ].join('; ');

    const posTag = el('span', 'cb-spatial-pos');
    posTag.append(el('i', '', String(idx + 1)), document.createTextNode(position));
    slot.append(posTag);

    const faceWrap = el('div', 'cb-spatial-face-frame');
    faceWrap.append(
      createTarotCardFace(
        {
          id: asNumber(card.id),
          name: cardName,
          reversed,
          position,
          element,
          keywords,
        },
        { size: cards.length <= 3 ? 'md' : 'sm' },
      ),
    );
    slot.append(faceWrap);

    const nameLine = el('strong', 'cb-spatial-name', cardName);
    const oriBadge = el(
      'span',
      `cb-spatial-ori ${reversed ? 'is-reversed' : 'is-upright'}`,
      reversed ? '逆位' : '正位',
    );
    slot.append(nameLine, oriBadge);

    slot.addEventListener('click', () => {
      detailTriggers[idx]?.click();
    });
    spatialBoard.append(slot);
  }
  spatialWrap.append(spatialBoard);

  if (cards.length >= 7) {
    const legend = el('div', 'cb-spatial-legend');
    for (const [idx, card] of cards.entries()) {
      const reversed = card.reversed === true;
      const cardName = asString(card.name) ?? '未知牌';
      const position = asString(card.position) ?? `第 ${idx + 1} 牌位`;
      const pill = el('button', 'cb-spatial-legend-item');
      pill.type = 'button';
      pill.append(
        el('span', 'cb-slot-index', String(idx + 1)),
        el('span', 'cb-spatial-legend-pos', position),
        el('strong', 'cb-spatial-legend-name', cardName),
        el('span', `wb-badge ${reversed ? 'wb-badge-warn' : 'wb-badge-good'}`, reversed ? '逆位' : '正位'),
      );
      pill.addEventListener('click', () => {
        detailTriggers[idx]?.click();
      });
      legend.append(pill);
    }
    spatialWrap.append(legend);
  }
  container.append(spatialWrap);

  const grid = el(
    'div',
    `cb-tarot-spread-table cb-card-grid cb-spread-${spreadType} cb-count-${cards.length}`,
  );
  if (grid.dataset) grid.dataset.spread = spreadType;
  grid.hidden = false;

  btnSpatial.addEventListener('click', () => {
    spatialWrap.hidden = false;
    grid.hidden = true;
    btnSpatial.classList.add('is-active');
    btnSpatial.setAttribute('aria-pressed', 'true');
    btnGrid.classList.remove('is-active');
    btnGrid.setAttribute('aria-pressed', 'false');
  });
  btnGrid.addEventListener('click', () => {
    spatialWrap.hidden = true;
    grid.hidden = false;
    btnGrid.classList.add('is-active');
    btnGrid.setAttribute('aria-pressed', 'true');
    btnSpatial.classList.remove('is-active');
    btnSpatial.setAttribute('aria-pressed', 'false');
  });

  for (const [idx, card] of cards.entries()) {
    const reversed = card.reversed === true;
    const cardName = asString(card.name) ?? '未知牌';
    const position = asString(card.position) ?? `第 ${idx + 1} 牌位`;
    const element = asString(card.element);
    const shortEl = shortElementLabel(element);
    const archetype = asString(card.archetype);
    const keywords = asArray(card.keywords).map(asString).filter((x): x is string => Boolean(x));
    const slotStyle = getTarotSlotStyle(spreadType, idx);

    const meaning = asString(card.meaning);
    const triggerEl = createCardDetailTrigger({
      label: cardName,
      query: cardName,
      category: '塔罗',
      modalTitle: `${cardName}（${reversed ? '逆位' : '正位'}）`,
      subtitle: [position, element, archetype].filter(Boolean).join(' · ') || undefined,
      meaning: meaning ?? (keywords.length > 0 ? `核心关键词：${keywords.join('、')}` : archetype),
      keywords,
      detailLines: [element ? `牌组属性：${element}${archetype ? `；牌阶：${archetype}` : ''}` : archetype ?? ''].filter(Boolean),
    });
    detailTriggers.push(triggerEl);

    const rightTag = slotStyle.roleHint
      ? { text: slotStyle.roleHint, className: 'cb-slot-hint' }
      : shortEl
        ? { text: shortEl, className: 'cb-slot-el' }
        : undefined;

    const item = createCardSpreadSlotCard({
      indexLabel: String(idx + 1),
      position,
      rightTags: rightTag ? [rightTag] : undefined,
      face: createTarotCardFace(
        {
          id: asNumber(card.id),
          name: cardName,
          reversed,
          position,
          element,
          keywords,
        },
        { size: cards.length === 1 ? 'lg' : cards.length >= 10 ? 'sm' : 'md' },
      ),
      titleTrigger: triggerEl,
      badge: { text: reversed ? '逆位' : '正位', tone: reversed ? 'warn' : 'good' },
      subtitle: archetype || element ? [shortEl, archetype].filter(Boolean).join(' · ') : undefined,
      keywords,
      extraClassName: [
        reversed ? 'is-reversed' : '',
        spreadType === 'celtic' && idx === 1 ? 'is-crossing' : '',
        slotStyle.chakraColor ? 'is-chakra-slot' : '',
      ]
        .filter(Boolean)
        .join(' '),
    });
    if (slotStyle.gridArea) item.style?.setProperty('grid-area', slotStyle.gridArea);
    if (slotStyle.chakraColor) item.style?.setProperty('--chakra-accent', slotStyle.chakraColor);
    grid.append(item);
  }
  container.append(grid);

  // 读取真实 evidenceAnalysis 结构（相邻元素互动 / 重复主题 / 逆位提示）并收拢至弹窗
  const adjacent = asArray(ev?.adjacent).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const recurring = asArray(ev?.recurringThemes).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const reversalNotes = asArray(ev?.reversalConstraints).map(asString).filter((x): x is string => Boolean(x));

  const extraPairs: Array<[string, string | undefined]> = [
    [
      '元素尊贵',
      dignitiesText || undefined,
    ],
    [
      '数字与牌阶群聚',
      clustersText || undefined,
    ],
    [
      '牌阵主元素主题',
      recurring.length > 0
        ? recurring.map((t) => `${asString(t.element) ?? ''} ${asNumber(t.count) ?? 0}张`).join(' · ')
        : undefined,
    ],
    [
      '相邻牌位元素呼应',
      adjacent.length > 0
        ? adjacent
            .map(
              (a) =>
                `${asString(a.first) ?? ''}→${asString(a.second) ?? ''}：${asString(a.relation) ?? ''}`,
            )
            .join('；')
        : undefined,
    ],
    [
      '逆位留意要点',
      reversalNotes.length > 0 ? reversalNotes.join(' ') : undefined,
    ],
  ];
  const validCount = extraPairs.filter((p) => Boolean(p[1])).length;
  if (validCount > 0) {
    const tarotBar = createBoardDetailBar([
      createBoardModalTrigger(
        '牌阵呼应与逆位线索',
        '塔罗牌阵元素呼应与逆位要点',
        () => createMetaGrid(extraPairs) ?? el('div'),
      ),
    ]);
    if (tarotBar) container.append(tarotBar);
  }

  return true;
}

function getLenormandSlotArea(spreadType: string, idx: number): string | undefined {
  if (spreadType === 'five') return ['l1', 'l2', 'l3', 'l4', 'l5'][idx];
  if (spreadType === 'relationship') return ['you', 'other', 'bond', 'hidden', 'outcome'][idx];
  if (spreadType === 'decision') return ['base', 'a1', 'a2', 'b1', 'b2', 'advice'][idx];
  return undefined;
}

function renderLenormandGrandTableau(container: HTMLElement, data: UnknownRecord, cards: UnknownRecord[]): boolean {
  const spreadName = asString(data.spreadName) ?? '大桌牌阵';
  const draw = asRecord(data.draw);
  const geometry = asRecord(asRecord(data.evidenceAnalysis)?.grandTableauGeometry);
  const eightColumns = data.grandTableauLayout === '8x4+4';
  const indicators = asArray(geometry?.indicators).map(asRecord).filter((item): item is UnknownRecord => Boolean(item));
  const homeCards = cards.filter((c) => asString(c.name) && asString(c.name) === asString(c.house));
  const peopleCards = cards.filter((c) => ['男士', '女士'].includes(asString(c.name) ?? ''));

  container.append(
    createBoardHeader(
      spreadName,
      [eightColumns ? '8列 × 4排 · 宿命行' : '9列 × 4排', formatCardDrawMethodLabel(asString(draw?.method))].filter(Boolean).join(' · '),
      homeCards.length > 0 ? [{ text: `归宫 ${homeCards.length} 张`, tone: 'good' }] : [],
    ),
  );

  // 找出男士/女士的近身格（8邻格）
  const nearPersonSet = new Set<number>();
  for (const p of peopleCards) {
    const pr = asNumber(p.row) ?? 0;
    const pc = asNumber(p.column) ?? 0;
    for (const c of cards) {
      const cr = asNumber(c.row) ?? 0;
      const cc = asNumber(c.column) ?? 0;
      if (Math.abs(cr - pr) <= 1 && Math.abs(cc - pc) <= 1 && !(cr === pr && cc === pc)) {
        const cid = asNumber(c.id);
        if (cid !== undefined) nearPersonSet.add(cid);
      }
    }
  }

  const gtGrid = el('div', `cb-lenormand-gt-grid${eightColumns ? ' is-eight-columns' : ''}`);
  gtGrid.setAttribute('role', 'group');
  gtGrid.setAttribute('aria-label', '雷诺曼三十六宫大桌');

  const detailCard = el('div', 'cb-gt-detail');
  const cellButtons: HTMLButtonElement[] = [];
  const indicatorButtons = new Map<number, HTMLButtonElement>();

  const selectIndex = (selectedIdx: number) => {
    cellButtons.forEach((btn, i) => {
      const active = i === selectedIdx;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    for (const [idx, button] of indicatorButtons) {
      const active = idx === selectedIdx;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    const c = cards[selectedIdx];
    if (!c) return;
    const cid = asNumber(c.id);
    const cName = asString(c.name) ?? '未知牌';
    const cPos = asString(c.position) ?? '';
    const cHouse = asString(c.house);
    const cRow = asNumber(c.row);
    const cCol = asNumber(c.column);
    const isHome = Boolean(cHouse && cName === cHouse);
    const kws = asArray(c.keywords).map(asString).filter((x): x is string => Boolean(x));

    const neighbors = cards
      .filter((other) => {
        const or = asNumber(other.row);
        const oc = asNumber(other.column);
        if (or === undefined || oc === undefined || cRow === undefined || cCol === undefined) return false;
        const dr = Math.abs(or - cRow);
        const dc = Math.abs(oc - cCol);
        return dr <= 1 && dc <= 1 && dr + dc > 0;
      })
      .map((other) => `${asString(other.name) ?? ''}(#${asNumber(other.id) ?? ''})`)
      .join('、');

    detailCard.replaceChildren();
    const head = el('div', 'qm-detail-head');
    head.append(
      el(
        'strong',
        'qm-detail-title',
        `#${cid ?? '?'} ${cName}${cHouse ? ` · 落${cHouse}宫` : ''}${isHome ? '（归宫）' : ''}`,
      ),
    );
    const badges = el('div', 'wb-badges');
    if (cRow && cCol) badges.append(el('span', 'wb-badge wb-badge-neutral', `第${cRow}排 · 第${cCol}列`));
    if (isHome) badges.append(el('span', 'wb-badge wb-badge-good', '牌宫合一·归宫'));
    if (cid !== undefined && nearPersonSet.has(cid)) badges.append(el('span', 'wb-badge wb-badge-accent', '人物近身牌'));
    head.append(badges);
    detailCard.append(head);

    const indicator = indicators.find((item) => asNumber(item.idx) === selectedIdx);
    if (indicator) {
      const cross = asRecord(indicator.cross);
      const diagonals = asRecord(indicator.diagonals);
      const mirrors = asRecord(indicator.mirrors);
      const structure = el('div', 'wb-chip-wrap');
      const parts: [string, unknown[]][] = [
        ['跳马', asArray(indicator.knightIndices)],
        ['十字', Object.values(cross ?? {}).flatMap(asArray)],
        ['斜线', Object.values(diagonals ?? {}).flatMap(asArray)],
        ['镜像', Object.values(mirrors ?? {})],
      ];
      for (const [label, indices] of parts) {
        const names = [...new Set(indices.map(asNumber))]
          .map((idx) => idx === undefined ? undefined : asString(cards[idx]?.name))
          .filter(Boolean);
        const badge = el('span', 'wb-badge wb-badge-accent', `${label} ${names.length}`);
        if (names.length) badge.title = names.join('、');
        structure.append(badge);
      }
      detailCard.append(structure);
    }

    detailCard.append(createLenormandCardFace({
      id: cid,
      name: cName,
      isHomeHouse: isHome,
    }));

    const meta = createMetaGrid([
      ['所在宫位', cPos],
      ['核心牌义', asString(c.meaning)],
      ['关键词', kws.join(' · ') || undefined],
      ['近身牌', neighbors || undefined],
    ]);
    if (meta) detailCard.append(meta);
  };

  cards.forEach((c, idx) => {
    const cid = asNumber(c.id);
    const cName = asString(c.name) ?? '';
    const cHouse = asString(c.house) ?? '';
    const isHome = Boolean(cHouse && cName === cHouse);
    const isPerson = cName === '男士' || cName === '女士';
    const isNearPerson = cid !== undefined && nearPersonSet.has(cid);

    const cell = el(
      'button',
      `cb-gt-cell${isHome ? ' is-home' : ''}${isPerson ? ' is-person' : ''}${isNearPerson ? ' is-near-person' : ''}`,
    );
    cell.type = 'button';
    cell.append(el('span', 'cb-gt-house', `${idx + 1}·${cHouse || '宫'}`));
    cell.append(el('strong', 'cb-gt-card-name', cName));
    cell.append(el('span', 'cb-gt-card-id', `#${cid ?? '?'}`));
    cell.addEventListener('click', () => selectIndex(idx));
    cellButtons.push(cell);
    gtGrid.append(cell);
  });

  const corners = el('div', 'cb-gt-corners');
  const cornerLabels = ['左上', '右上', '左下', '右下'];
  for (const [i, value] of asArray(geometry?.cornerIndices).entries()) {
    const idx = asNumber(value);
    if (idx === undefined || !cards[idx]) continue;
    const card = cards[idx];
    const name = asString(card.name) ?? '';
    const button = el('button', 'cb-gt-cell');
    button.type = 'button';
    button.append(
      el('span', 'cb-gt-house', cornerLabels[i]),
      createLenormandCardFace({ id: asNumber(card.id), name }, { size: 'sm' }),
      el('strong', 'cb-gt-card-name', name),
    );
    button.addEventListener('click', () => selectIndex(idx));
    corners.append(button);
  }
  if (corners.childElementCount) {
    const cornerSection = el('section', 'lr-section');
    cornerSection.append(el('h4', 'lr-section-title', '四角定调'), corners);
    container.append(cornerSection);
  }

  const focusPicker = el('div', 'wb-chip-wrap');
  focusPicker.setAttribute('role', 'group');
  focusPicker.setAttribute('aria-label', '核心指示牌');
  for (const indicator of indicators) {
    const idx = asNumber(indicator.idx);
    if (idx === undefined || !cards[idx]) continue;
    const button = el('button', 'cb-tarot-view-btn', asString(cards[idx].name));
    button.type = 'button';
    button.addEventListener('click', () => selectIndex(idx));
    indicatorButtons.set(idx, button);
    focusPicker.append(button);
  }
  container.append(gtGrid);
  if (focusPicker.childElementCount) container.append(focusPicker);
  container.append(detailCard);
  const firstFocus = cards.findIndex((c) => ['男士', '女士'].includes(asString(c.name) ?? ''));
  selectIndex(firstFocus >= 0 ? firstFocus : 0);

  return true;
}

function appendLenormandSummaries(container: HTMLElement, data: UnknownRecord, cards: UnknownRecord[]) {
  const spreadType = asString(data.spreadType) ?? '';
  if (spreadType === 'three' && cards.length === 3) {
    const note = el('div', 'wb-note-box');
    note.append(
      el('strong', undefined, '镜像与焦点脉络：'),
      `中心焦点牌「${asString(cards[1]?.position) ?? ''}·${asString(cards[1]?.name) ?? ''}」；首尾镜像「${asString(cards[0]?.name) ?? ''} ↔ ${asString(cards[2]?.name) ?? ''}」。`,
    );
    container.append(note);
  } else if ((spreadType === 'five' || spreadType === 'relationship') && cards.length === 5) {
    const note = el('div', 'wb-note-box');
    note.append(
      el('strong', undefined, '中心与双层镜像：'),
      `中心焦点牌「${asString(cards[2]?.position) ?? ''}·${asString(cards[2]?.name) ?? ''}」；外层镜像「${asString(cards[0]?.name) ?? ''} ↔ ${asString(cards[4]?.name) ?? ''}」；内层镜像「${asString(cards[1]?.name) ?? ''} ↔ ${asString(cards[3]?.name) ?? ''}」。`,
    );
    container.append(note);
  }

  const layoutEvidence = asArray(data.layoutEvidence).map(asString).filter((x): x is string => Boolean(x));
  const combos = asArray(data.combinations).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (layoutEvidence.length > 0 || combos.length > 0) {
    const fixedCombos = combos.filter((c) => asString(c.source) === '固定组合');
    const adjCombos = combos.filter((c) => asString(c.source) !== '固定组合');
    const ordered = [...fixedCombos, ...adjCombos];

    const lmBar = createBoardDetailBar([
      createBoardModalTrigger(
        '布局线索与组合详析',
        '雷诺曼牌阵布局路径与牌面组合详析',
        () => {
          const frag = document.createDocumentFragment();
          if (layoutEvidence.length > 0) {
            const sec = el('div', 'lr-section');
            sec.append(el('h4', 'lr-section-title', '牌阵布局路径与宫位线索'));
            const chipWrap = el('div', 'wb-chip-wrap');
            for (const line of layoutEvidence) {
              chipWrap.append(el('span', 'wb-badge wb-badge-neutral', line));
            }
            sec.append(chipWrap);
            frag.append(sec);
          }
          if (ordered.length > 0) {
            const sec = el('div', 'lr-section');
            sec.append(
              el(
                'h4',
                'lr-section-title',
                `牌面联动与固定组合（固定 ${fixedCombos.length} 组 · 相邻 ${adjCombos.length} 组）`,
              ),
            );
            const comboEntries = ordered.flatMap((combo) => {
              const isFixed = asString(combo.source) === '固定组合';
              const meaning = asString(combo.meaning);
              const conditioned = asString(combo.conditioned);
              if (!meaning && !conditioned) return [];
              return [{
                badgeText: isFixed ? '固定组合' : asString(combo.relation) ?? '相邻合读',
                badgeTone: isFixed ? 'accent' as const : 'neutral' as const,
                pairTitle: `${asString(combo.card1) ?? ''} + ${asString(combo.card2) ?? ''}`,
                description: meaning ?? '',
                extraText: conditioned ? `传统条件：${conditioned}` : undefined,
                highlight: isFixed,
              }];
            });
            if (comboEntries.length > 0) {
              sec.append(createCardComboList(comboEntries));
              frag.append(sec);
            }
          }
          return frag;
        },
        combos.length > 0 ? `${combos.length}组` : undefined,
      ),
    ]);
    if (lmBar) container.append(lmBar);
  }
}

function renderLenormand(container: HTMLElement, data: UnknownRecord): boolean {
  const cards = asArray(data.cards).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (cards.length === 0) return false;

  const spreadType = asString(data.spreadType) ?? 'single';
  const spreadName = asString(data.spreadName) ?? '雷诺曼牌阵';

  if (spreadType === 'grandTableau' && cards.length === 36) {
    const ok = renderLenormandGrandTableau(container, data, cards);
    appendLenormandSummaries(container, data, cards);
    return ok;
  }

  const draw = asRecord(data.draw);
  const fixedCount = asArray(data.combinations).filter((c) => asString(asRecord(c)?.source) === '固定组合').length;
  container.append(
    createBoardHeader(
      spreadName,
      [`${cards.length}张牌`, formatCardDrawMethodLabel(asString(draw?.method))].filter(Boolean).join(' · '),
      [
        ...(fixedCount > 0 ? [{ text: `固定组合 ${fixedCount} 组`, tone: 'accent' as const }] : []),
        ...(spreadType === 'nine' ? [{ text: '3×3 九宫格', tone: 'good' as const }] : []),
      ],
    ),
  );

  const grid = createCardSpreadGrid(`cb-lenormand-spread-${spreadType}`, cards.length);

  for (const [idx, card] of cards.entries()) {
    const cardName = asString(card.name) ?? '未知牌';
    const position = asString(card.position) ?? `第 ${idx + 1} 牌位`;
    const cardId = asNumber(card.id);
    const meaning = asString(card.meaning);
    const house = asString(card.house);
    const rowNum = asNumber(card.row);
    const colNum = asNumber(card.column);
    const isHomeHouse = Boolean(house && house === cardName);
    const isCenter = (spreadType === 'nine' && idx === 4) || (spreadType === 'five' && idx === 2) || (spreadType === 'three' && idx === 1);
    const keywords = asArray(card.keywords).map(asString).filter((x): x is string => Boolean(x));

    const rightTags = [
      ...(rowNum !== undefined && colNum !== undefined ? [{ text: `${rowNum}-${colNum}`, className: 'cb-card-coord' }] : []),
      ...(cardId !== undefined ? [{ text: `#${cardId}`, className: 'cb-card-num' }] : []),
    ];

    const item = createCardSpreadSlotCard({
      indexLabel: String(idx + 1),
      position,
      rightTags,
      face: createLenormandCardFace(
        {
          id: cardId,
          name: cardName,
          position,
          meaning,
          keywords,
          isHomeHouse,
        },
        { size: cards.length === 1 ? 'lg' : cards.length >= 10 ? 'sm' : 'md' },
      ),
      titleTrigger: createCardDetailTrigger({
        label: cardName,
        query: cardName,
        category: '雷诺曼',
        modalTitle: cardId !== undefined ? `#${cardId} ${cardName}` : cardName,
        subtitle: [position, house ? `落${house}宫` : ''].filter(Boolean).join(' · ') || undefined,
        meaning,
        keywords,
      }),
      badge: isCenter
        ? { text: '中心焦点', tone: 'accent' }
        : isHomeHouse
          ? { text: '归宫', tone: 'good' }
          : undefined,
      meaning,
      keywords,
      extraClassName: [
        'cb-lenormand-card',
        isCenter ? 'is-center-focus' : '',
        isHomeHouse ? 'is-home-house' : '',
      ]
        .filter(Boolean)
        .join(' '),
    });
    const gridArea = getLenormandSlotArea(spreadType, idx);
    if (gridArea) item.style?.setProperty('grid-area', gridArea);
    grid.append(item);
  }
  container.append(grid);
  appendLenormandSummaries(container, data, cards);
  return true;
}

const SSGW_CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

function formatSsgwChineseLot(num?: number): string | undefined {
  if (num === undefined || !Number.isInteger(num) || num < 1 || num > 99) return undefined;
  if (num < 10) return `第${SSGW_CN_DIGITS[num]}签`;
  const tens = Math.floor(num / 10);
  const ones = num % 10;
  return `第${tens === 1 ? '十' : `${SSGW_CN_DIGITS[tens]}十`}${ones === 0 ? '' : SSGW_CN_DIGITS[ones]}签`;
}

function parseSsgwTitle(
  rawTitle?: string,
  num?: number,
): { lotNo: string; poeticTitle: string; shortLuck?: string } {
  const fallbackLot = formatSsgwChineseLot(num) ?? (num !== undefined ? `第${num}签` : '灵签');
  if (!rawTitle) {
    return { lotNo: fallbackLot, poeticTitle: '三山国王灵签' };
  }
  const match = rawTitle.match(/^(第[^·\s]+签)\s*·\s*(.+?)(?:[（(]([^）)]+)[）)])?$/u);
  if (match) {
    return {
      lotNo: match[1]!.trim(),
      poeticTitle: match[2]!.trim().replace(/[，,]/gu, ' · '),
      shortLuck: match[3]?.trim(),
    };
  }
  return { lotNo: fallbackLot, poeticTitle: rawTitle.trim() };
}

function resolveSsgwSeal(
  luck?: string,
  shortLuck?: string,
): { tone: 'great' | 'mid' | 'low' | 'peace'; top: string; bottom: string } {
  const text = `${luck ?? ''} ${shortLuck ?? ''}`;
  if (text.includes('上签') || text.includes('大吉')) {
    return { tone: 'great', top: '上签', bottom: '大吉' };
  }
  if (text.includes('无事') || text.includes('平安')) {
    return { tone: 'peace', top: '无事', bottom: '平安' };
  }
  if (text.includes('下签') || text.includes('凶')) {
    return { tone: 'low', top: '下签', bottom: '慎行' };
  }
  return { tone: 'mid', top: '中签', bottom: shortLuck || '中平' };
}

function splitSsgwPoemClauses(poem: string): string[] {
  return poem
    .split(/[\n，。！？；]+/u)
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseSsgwOverview(raw: string): {
  summary: string;
  verses: Array<{ line: string; gloss: string }>;
} {
  const chunks = raw
    .split(/\s+-\s+/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const summary = chunks[0] ?? '';
  const verses: Array<{ line: string; gloss: string }> = [];
  for (const item of chunks.slice(1)) {
    const parts = item.split(/\s*——\s*/u);
    if (parts.length >= 2) {
      verses.push({ line: parts[0]!.trim(), gloss: parts.slice(1).join('——').trim() });
    } else {
      verses.push({ line: item, gloss: '' });
    }
  }
  return { summary, verses };
}

function createSsgwEmblemSvg(): SVGSVGElement {
  const svg = svgEl('svg', {
    class: 'ssgw-slip-emblem',
    viewBox: '0 0 36 24',
    fill: 'none',
    'aria-hidden': 'true',
  });
  svg.append(
    svgEl('path', {
      d: 'M3 20.5L10.5 9.5L15 16L18 4.5L21 16L25.5 9.5L33 20.5',
      stroke: 'currentColor',
      'stroke-width': '1.65',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
    svgEl('path', {
      d: 'M1.5 21.5H34.5',
      stroke: 'currentColor',
      'stroke-width': '1.2',
      'stroke-linecap': 'round',
      opacity: '0.55',
    }),
    svgEl('circle', {
      cx: 18,
      cy: 2.6,
      r: 1.2,
      fill: 'currentColor',
      opacity: '0.85',
    }),
  );
  return svg;
}

function createSsgwCornerSvg(pos: 'tl' | 'tr' | 'bl' | 'br'): SVGSVGElement {
  const svg = svgEl('svg', {
    class: `ssgw-slip-corner is-${pos}`,
    viewBox: '0 0 22 22',
    fill: 'none',
    'aria-hidden': 'true',
  });
  svg.append(
    svgEl('path', {
      d: 'M2 20V5C2 3.343 3.343 2 5 2H20M6 16V7.5C6 6.672 6.672 6 7.5 6H16M6 10.5H10.5V6',
      stroke: 'currentColor',
      'stroke-width': '1.25',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
  );
  return svg;
}

function renderSsgw(container: HTMLElement, data: UnknownRecord): boolean {
  const rawTitle = asString(data.title);
  const poem = asString(data.poem);
  if (!rawTitle && !poem) return false;

  const details = asRecord(data.details);
  const luck = asString(details?.['吉凶']);
  const core = asString(details?.['此签核心']) ?? asString(details?.['核心寓意']);
  const num = asNumber(data.number);
  const ganzhi = asRecord(data.ganzhi);
  const draw = asRecord(data.draw);

  const parsed = parseSsgwTitle(rawTitle, num);
  const seal = resolveSsgwSeal(luck, parsed.shortLuck);
  const drawMethodText = formatCardDrawMethodLabel(asString(draw?.method), 'ssgw');
  const ganzhiText = ganzhi
    ? [
        asString(ganzhi.year),
        asString(ganzhi.month),
        asString(ganzhi.day),
        asString(ganzhi.hour),
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const signCard = el('article', 'cb-sign-card ssgw-slip-board');
  const slipPaper = el('section', `ssgw-slip-paper is-tone-${seal.tone}`);
  slipPaper.append(
    createSsgwCornerSvg('tl'),
    createSsgwCornerSvg('tr'),
    createSsgwCornerSvg('bl'),
    createSsgwCornerSvg('br'),
  );

  const plaque = el('header', 'ssgw-slip-plaque');
  const plaqueBrand = el('div', 'ssgw-slip-brand');
  plaqueBrand.append(createSsgwEmblemSvg());
  const brandMeta = el('div', 'ssgw-slip-brand-meta');
  brandMeta.append(el('span', 'ssgw-slip-temple', '三山国王灵签'));
  if (luck) {
    brandMeta.append(el('small', 'ssgw-slip-luck-label', luck));
  }
  plaqueBrand.append(brandMeta);
  plaque.append(plaqueBrand);

  const sealNode = el('div', `ssgw-grade-seal is-tone-${seal.tone}`);
  sealNode.setAttribute('aria-label', luck ?? `${seal.top}${seal.bottom}`);
  sealNode.append(el('span', undefined, seal.top), el('span', undefined, seal.bottom));
  plaque.append(sealNode);
  slipPaper.append(plaque);

  const slipBody = el('div', 'ssgw-slip-body');

  const slipScroll = el('div', 'ssgw-slip-scroll');
  const heading = el('div', 'ssgw-slip-heading');
  heading.append(el('span', 'ssgw-slip-lot-badge', parsed.lotNo));
  heading.append(el('h3', 'ssgw-slip-poetic-title', parsed.poeticTitle));
  slipScroll.append(heading);

  if (poem) {
    const clauses = splitSsgwPoemClauses(poem);
    if (clauses.length === 4) {
      const poemGrid = el('div', 'ssgw-poem-vertical');
      poemGrid.setAttribute('aria-label', '木刻灵签签诗');
      for (const clause of clauses) {
        poemGrid.append(el('p', 'ssgw-poem-col', clause));
      }
      slipScroll.append(poemGrid);
    } else {
      const poemBox = el('div', 'cb-sign-poem ssgw-poem-horizontal');
      for (const line of poem.split('\n')) {
        const trimmed = line.trim();
        if (trimmed) poemBox.append(el('p', 'cb-sign-poem-line', trimmed));
      }
      slipScroll.append(poemBox);
    }
  }

  slipBody.append(slipScroll);
  slipPaper.append(slipBody);

  if (ganzhiText || drawMethodText) {
    const colophon = el('footer', 'ssgw-slip-colophon');
    if (ganzhiText) {
      colophon.append(el('span', 'ssgw-colophon-ganzhi', ganzhiText));
    }
    if (drawMethodText) {
      colophon.append(el('span', 'ssgw-colophon-method', drawMethodText));
    }
    slipPaper.append(colophon);
  }

  signCard.append(slipPaper);

  if (core) {
    const coreStrip = el('div', 'ssgw-core-strip');
    coreStrip.append(el('span', 'ssgw-core-tag', '签眼'));
    coreStrip.append(el('p', 'ssgw-core-text', core));
    signCard.append(coreStrip);
  }

  const careerVal = asString(details?.['事业']);
  const wealthVal = asString(details?.['财运']) ?? asString(details?.['求财']);
  const loveVal =
    [asString(details?.['感情']), asString(details?.['婚姻'])]
      .filter((item, idx, arr) => Boolean(item) && arr.indexOf(item) === idx)
      .join(' ') || undefined;
  const studyVal = asString(details?.['学业']);
  const healthVal = asString(details?.['健康']);

  const ledgerRows: Array<[string, string | undefined]> = [
    ['事业', careerVal],
    ['财运', wealthVal],
    ['感情', loveVal],
    ['学业', studyVal],
    ['健康', healthVal],
  ].filter((item): item is [string, string] => Boolean(item[1]));

  if (ledgerRows.length > 0) {
    const ledger = el('div', 'ssgw-ledger');
    for (const [label, text] of ledgerRows) {
      const row = el('div', 'ssgw-ledger-row');
      row.append(el('span', 'ssgw-ledger-key', label));
      row.append(el('p', 'ssgw-ledger-val', text));
      ledger.append(row);
    }
    signCard.append(ledger);
  }

  const adviceVal = asString(details?.['行动建议']);
  const riskVal = asString(details?.['风险提醒']);
  if (adviceVal || riskVal) {
    const yijiRow = el('div', 'ssgw-yiji-row');
    if (adviceVal) {
      const yiItem = el('div', 'ssgw-yiji-item is-yi');
      yiItem.append(el('span', 'ssgw-yiji-badge', '宜'));
      yiItem.append(el('p', 'ssgw-yiji-text', adviceVal));
      yijiRow.append(yiItem);
    }
    if (riskVal) {
      const jiItem = el('div', 'ssgw-yiji-item is-ji');
      jiItem.append(el('span', 'ssgw-yiji-badge', '忌'));
      jiItem.append(el('p', 'ssgw-yiji-text', riskVal));
      yijiRow.append(jiItem);
    }
    signCard.append(yijiRow);
  }

  container.append(signCard);

  const overviewRaw = asString(details?.['解签总论']) ?? asString(details?.['解曰']);
  const xianjiRaw = asString(details?.['仙机']);
  const reminderRaw = asString(details?.['提醒']);
  const storyRaw = asString(data.story) ?? asString(details?.['故事']);
  const poetryRaw = asString(details?.['诗意']) ?? asString(details?.['圣意']);

  const modalCount = [overviewRaw, poetryRaw, xianjiRaw, reminderRaw, storyRaw].filter(Boolean).length;
  if (modalCount > 0) {
    const ssgwBar = createBoardDetailBar([
      createBoardModalTrigger(
        '古本解曰与典故出处',
        `${parsed.lotNo} · ${parsed.poeticTitle}`,
        () => {
          const frag = document.createDocumentFragment();
          if (overviewRaw) {
            const { summary, verses } = parseSsgwOverview(overviewRaw);
            if (summary) {
              const box = el('div', 'wb-note-box');
              box.append(el('strong', undefined, '解签总论：'), document.createTextNode(summary));
              frag.append(box);
            }
            if (verses.length > 0) {
              const verseList = el('div', 'ssgw-modal-verse-list');
              for (const v of verses) {
                const row = el('div', 'ssgw-modal-verse-item');
                row.append(el('strong', 'ssgw-modal-verse-line', v.line));
                if (v.gloss) {
                  row.append(el('p', 'ssgw-modal-verse-gloss', v.gloss));
                }
                verseList.append(row);
              }
              frag.append(verseList);
            }
          }
          if (poetryRaw) {
            const box = el('div', 'wb-note-box');
            box.append(el('strong', undefined, '圣意诗诀：'), document.createTextNode(poetryRaw));
            frag.append(box);
          }
          if (xianjiRaw) {
            const box = el('div', 'wb-note-box');
            box.append(el('strong', undefined, '仙机指迷：'), document.createTextNode(xianjiRaw));
            frag.append(box);
          }
          if (reminderRaw) {
            const box = el('div', 'wb-note-box');
            box.append(el('strong', undefined, '签语提醒：'), document.createTextNode(reminderRaw));
            frag.append(box);
          }
          if (storyRaw) {
            const box = el('div', 'wb-note-box');
            box.append(el('strong', undefined, '典故出处：'), document.createTextNode(storyRaw));
            frag.append(box);
          }
          return frag;
        },
        `${modalCount}项`,
      ),
    ]);
    if (ssgwBar) container.append(ssgwBar);
  }
  return true;
}

function renderZhuge(container: HTMLElement, data: UnknownRecord): boolean {
  const draws = asArray(data.draws).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (draws.length > 0 || asString(data.symbol)) {
    const name = asString(data.name);
    const poem = asString(data.poem);
    if (!name && !poem) return false;

    const num = asNumber(data.number);
    const grade = asString(data.grade);
    const symbolText = asString(data.symbol);
    const interp = asRecord(data.interpretation);
    const sealTone = grade && (grade.includes('吉') || grade.includes('上')) ? 'great' : 'mid';

    const signCard = el('article', 'cb-sign-card ssgw-slip-board');
    const slipPaper = el('section', `ssgw-slip-paper is-tone-${sealTone}`);
    slipPaper.append(
      createSsgwCornerSvg('tl'),
      createSsgwCornerSvg('tr'),
      createSsgwCornerSvg('bl'),
      createSsgwCornerSvg('br'),
    );

    const plaque = el('header', 'ssgw-slip-plaque');
    const plaqueBrand = el('div', 'ssgw-slip-brand');
    const brandMeta = el('div', 'ssgw-slip-brand-meta');
    brandMeta.append(el('span', 'ssgw-slip-temple', '诸葛神数'));
    if (symbolText) {
      brandMeta.append(el('small', 'ssgw-slip-luck-label', symbolText));
    }
    plaqueBrand.append(brandMeta);
    plaque.append(plaqueBrand);

    const sealNode = el('div', `ssgw-grade-seal is-tone-${sealTone}`);
    sealNode.setAttribute('aria-label', grade ?? '三十二课');
    if (grade && [...grade].length >= 2) {
      const chars = [...grade];
      sealNode.append(el('span', undefined, chars.slice(0, 2).join('')), el('span', undefined, chars.slice(2).join('') || '神课'));
    } else {
      sealNode.append(el('span', undefined, grade || '神课'), el('span', undefined, '武侯'));
    }
    plaque.append(sealNode);
    slipPaper.append(plaque);

    const slipBody = el('div', 'ssgw-slip-body');
    const slipScroll = el('div', 'ssgw-slip-scroll');
    const heading = el('div', 'ssgw-slip-heading');
    heading.append(el('span', 'ssgw-slip-lot-badge', `第${num ?? ''}卦`));
    if (name) {
      heading.append(el('h3', 'ssgw-slip-poetic-title', name));
    }
    slipScroll.append(heading);

    if (draws.length > 0) {
      const coinRow = el('div', 'zg-slip-coins');
      for (const d of draws) {
        const polarity = asString(d.polarity) ?? '';
        const isYang = polarity === '阳' || asString(d.symbol) === '●';
        const coin = el('span', `cb-coin ${isYang ? 'is-yang' : 'is-yin'}`);
        const img = document.createElement('img');
        img.className = 'cb-coin-img';
        img.src = isYang
          ? '/divination-assets/ritual/coin-heads.webp'
          : '/divination-assets/ritual/coin-tails.webp';
        img.alt = isYang ? '阳（正面）' : '阴（反面）';
        img.loading = 'lazy';
        img.addEventListener('error', () => {
          coin.textContent = asString(d.symbol) ?? (isYang ? '●' : '○');
        });
        coin.appendChild(img);
        coinRow.append(coin);
      }
      slipScroll.append(coinRow);
    }

    if (poem) {
      const poemBox = el('div', 'cb-sign-poem zg-slip-poem');
      poemBox.append(el('p', 'cb-sign-poem-line', poem));
      slipScroll.append(poemBox);
    }
    slipBody.append(slipScroll);
    slipPaper.append(slipBody);
    signCard.append(slipPaper);

    const quote = asString(interp?.quote);
    if (quote) {
      const coreStrip = el('div', 'ssgw-core-strip');
      coreStrip.append(el('span', 'ssgw-core-tag', '卦辞'));
      coreStrip.append(el('p', 'ssgw-core-text', quote));
      signCard.append(coreStrip);
    }
    container.append(signCard);

    const extraPairs: Array<[string, string | undefined]> = [
      ['象意取喻', asString(interp?.imageMeaning)],
      ['象意解读', asString(interp?.interpretation)],
      ['应验条件', asString(interp?.condition)],
    ];
    if (extraPairs.some((p) => Boolean(p[1]))) {
      const zgBar = createBoardDetailBar([
        createBoardModalTrigger(
          '象意详析与应验条件',
          '诸葛神数象意详析与应验条件',
          () => createMetaGrid(extraPairs) ?? el('div'),
        ),
      ]);
      if (zgBar) container.append(zgBar);
    }
    return true;
  }

  const sign = asRecord(data.sign);
  const poem = asString(sign?.poem);
  if (!sign && !poem) return false;

  const num = asNumber(data.number);
  const rawNumber = asNumber(data.rawNumber);
  const text = asString(data.text);
  const numbers = asArray(data.numbers).map(asNumber).filter((x): x is number => x !== undefined);
  const interp = asRecord(data.interpretation);
  const subtitleParts = [
    text ? `测字「${text}」` : numbers.length === 3 ? `报数「${numbers.join(' · ')}」` : '',
    rawNumber !== undefined ? `合数 ${rawNumber}` : '',
    asString(data.sourceSummary),
  ].filter(Boolean);

  const signCard = el('article', 'cb-sign-card ssgw-slip-board');
  const slipPaper = el('section', 'ssgw-slip-paper is-tone-mid');
  slipPaper.append(
    createSsgwCornerSvg('tl'),
    createSsgwCornerSvg('tr'),
    createSsgwCornerSvg('bl'),
    createSsgwCornerSvg('br'),
  );

  const plaque = el('header', 'ssgw-slip-plaque');
  const plaqueBrand = el('div', 'ssgw-slip-brand');
  const brandMeta = el('div', 'ssgw-slip-brand-meta');
  brandMeta.append(el('span', 'ssgw-slip-temple', '诸葛神数'));
  if (subtitleParts.length > 0) {
    brandMeta.append(el('small', 'ssgw-slip-luck-label', subtitleParts.join(' · ')));
  }
  plaqueBrand.append(brandMeta);
  plaque.append(plaqueBrand);

  const sealNode = el('div', 'ssgw-grade-seal is-tone-mid');
  sealNode.setAttribute('aria-label', '三百八十四签');
  sealNode.append(el('span', undefined, '神数'), el('span', undefined, '灵签'));
  plaque.append(sealNode);
  slipPaper.append(plaque);

  const slipBody = el('div', 'ssgw-slip-body');
  const slipScroll = el('div', 'ssgw-slip-scroll');
  const heading = el('div', 'ssgw-slip-heading');
  heading.append(el('span', 'ssgw-slip-lot-badge', `第${num ?? ''}签`));
  slipScroll.append(heading);

  const chars = asArray(data.chars).map(asString);
  const strokes = asArray(data.strokes).map(asNumber);
  const digits = asArray(data.digits).map(asNumber);
  if (chars.length > 0) {
    const charRow = el('div', 'zg-slip-tiles');
    chars.forEach((ch, idx) => {
      if (!ch) return;
      const box = el('div', 'zg-slip-tile');
      box.append(el('strong', 'zg-slip-glyph', ch));
      box.append(el('span', 'zg-slip-sub', `${strokes[idx] ?? '?'}画 → ${digits[idx] ?? '?'}`));
      charRow.append(box);
    });
    slipScroll.append(charRow);
  } else if (numbers.length === 3) {
    const numRow = el('div', 'zg-slip-tiles');
    numbers.forEach((n, idx) => {
      const box = el('div', 'zg-slip-tile');
      box.append(el('strong', 'zg-slip-glyph', String(n)));
      box.append(el('span', 'zg-slip-sub', `个位 → ${digits[idx] ?? n % 10}`));
      numRow.append(box);
    });
    slipScroll.append(numRow);
  }

  if (poem) {
    const poemBox = el('div', 'cb-sign-poem zg-slip-poem');
    for (const line of poem.split('\n')) {
      const trimmed = line.trim();
      if (trimmed) poemBox.append(el('p', 'cb-sign-poem-line', trimmed));
    }
    slipScroll.append(poemBox);
  }

  slipBody.append(slipScroll);
  slipPaper.append(slipBody);
  signCard.append(slipPaper);

  const summary = asString(sign?.summary);
  if (summary) {
    const coreStrip = el('div', 'ssgw-core-strip');
    coreStrip.append(el('span', 'ssgw-core-tag', '签意'));
    coreStrip.append(el('p', 'ssgw-core-text', summary));
    signCard.append(coreStrip);
  }
  container.append(signCard);

  const extraPairs: Array<[string, string | undefined]> = [
    ['典籍点睛', asString(interp?.quote)],
    ['象意取喻', asString(interp?.imageMeaning)],
    ['解曰', asString(interp?.interpretation)],
    ['应验条件', asString(interp?.condition)],
  ];
  if (extraPairs.some((p) => Boolean(p[1]))) {
    const zgBar = createBoardDetailBar([
      createBoardModalTrigger(
        '象意详析与应验条件',
        '诸葛神数象意详析与应验条件',
        () => createMetaGrid(extraPairs) ?? el('div'),
      ),
    ]);
    if (zgBar) container.append(zgBar);
  }
  return true;
}

function renderSanshanShengbei(container: HTMLElement, data: UnknownRecord): boolean {
  const slots = asArray(data.slots).map((s) => asRecord(s)).filter((s): s is UnknownRecord => Boolean(s));
  const base = asRecord(data.base);
  const target = asRecord(data.target);
  const evolution = asRecord(data.evolution);
  const patrol = asRecord(data.patrol);
  const finalPatrol = asRecord(patrol?.final);
  const climate = asRecord(data.climate);
  const solarTerm = asRecord(data.solarTerm);
  const ganzhi = asRecord(data.ganzhi);
  const draw = asRecord(data.draw);
  const timingClues = asRecord(data.timingClues);
  const formations = asArray(data.formations).map((f) => asRecord(f)).filter((f): f is UnknownRecord => Boolean(f));
  const recastTraces = asArray(evolution?.recastTraces)
    .map((r) => asRecord(r))
    .filter((r): r is UnknownRecord => Boolean(r));

  if (slots.length !== 4 || !base || !target || !finalPatrol) return false;

  const baseJu = asNumber(base.juNumber) ?? 0;
  const targetJu = asNumber(target.juNumber) ?? baseJu;
  const patrolId = asString(finalPatrol.id) ?? 'wenying';
  const sealTone = patrolId === 'anmiao' ? 'warn' : patrolId === 'wuying' || patrolId === 'guanhou' ? 'mid' : 'good';

  const card = el('article', 'cb-sign-card ssgw-slip-board sssb-board');
  const paper = el('section', `ssgw-slip-paper is-tone-${sealTone}`);
  paper.append(
    createSsgwCornerSvg('tl'),
    createSsgwCornerSvg('tr'),
    createSsgwCornerSvg('bl'),
    createSsgwCornerSvg('br'),
  );

  const plaque = el('header', 'ssgw-slip-plaque');
  const brand = el('div', 'ssgw-slip-brand');
  brand.append(createSsgwEmblemSvg());
  const meta = el('div', 'ssgw-slip-brand-meta');
  meta.append(el('span', 'ssgw-slip-temple', '三山圣筶'));
  const juText = baseJu === targetJu ? `第 ${baseJu} / 81 局` : `第 ${baseJu} 局 → 第 ${targetJu} 局`;
  meta.append(el('small', 'ssgw-slip-luck-label', `${juText} · ${asString(evolution?.mode) ?? ''}`));
  brand.append(meta);
  plaque.append(brand);

  const patrolName = asString(finalPatrol.name) ?? '文营';
  const sealNode = el('div', `ssgw-grade-seal is-tone-${sealTone}`);
  sealNode.setAttribute('aria-label', patrolName);
  const chars = [...patrolName];
  sealNode.append(el('span', undefined, chars[0] ?? '圣'), el('span', undefined, chars[1] ?? '筶'));
  plaque.append(sealNode);
  paper.append(plaque);

  const cupFacesByKind: Record<string, readonly ['yang' | 'yin', 'yang' | 'yin']> = {
    sacred: ['yang', 'yin'],
    laugh: ['yang', 'yang'],
    yin: ['yin', 'yin'],
  };
  const slotsGrid = el('div', 'sssb-board-slots');
  for (const s of slots) {
    const slotNum = asNumber(s.slot) ?? 0;
    const kind = asString(s.kind) ?? 'sacred';
    const cupFaces = cupFacesByKind[kind] ?? ['yang', 'yin'];
    const recast = recastTraces.find((r) => asNumber(r.slot) === slotNum);
    const cell = el('div', `sssb-board-slot is-${kind}`);
    cell.append(el('span', 'sssb-board-seat', asString(s.seat) ?? ''));
    cell.append(el('small', 'sssb-board-domain', asString(s.domain) ?? ''));
    const cupPair = el('div', 'sssb-board-cup-pair');
    cupPair.setAttribute('aria-hidden', 'true');
    for (const face of cupFaces) {
      const cupImg = document.createElement('img');
      cupImg.className = 'sssb-board-cup-img';
      cupImg.src = `/divination-assets/ritual/shengbei-${face}.webp`;
      cupImg.alt = '';
      cupImg.loading = 'lazy';
      cupImg.decoding = 'async';
      cupImg.draggable = false;
      cupImg.addEventListener('error', () => {
        cupImg.remove();
        if (cupPair.childElementCount === 0) cupPair.remove();
      });
      cupPair.append(cupImg);
    }
    cell.append(cupPair);
    cell.append(el('strong', 'sssb-board-label', asString(s.label) ?? ''));
    if (recast) {
      const labels = asArray(recast.labels).map(asString).filter(Boolean);
      const finalLabel = asString(recast.finalLabel) ?? '';
      const traceText = labels.length ? `复：${labels.join('→')}` : finalLabel;
      cell.append(el('em', `sssb-board-recast is-${asString(recast.status) ?? 'pending'}`, traceText));
    }
    slotsGrid.append(cell);
  }
  paper.append(slotsGrid);

  const targetTripod = asRecord(target.tripod);
  const baseBal = asNumber(base.balance) ?? 0;
  const targetBal = asNumber(target.balance) ?? 0;
  const balSpan = baseBal === targetBal ? `${baseBal >= 0 ? `+${baseBal}` : baseBal}` : `${baseBal >= 0 ? `+${baseBal}` : baseBal} → ${targetBal >= 0 ? `+${targetBal}` : targetBal}`;

  const diagBox = el('div', 'sssb-board-diag');
  diagBox.append(
    el(
      'div',
      'sssb-board-diag-row',
      `${asString(targetTripod?.name) ?? ''}（${asString(targetTripod?.pattern) ?? ''}） · 衡平 ${balSpan} · ${asString(evolution?.trend) ?? ''}`,
    ),
  );
  diagBox.append(
    el(
      'div',
      'sssb-board-diag-sub',
      `${asString(finalPatrol.stance) ?? ''}｜${asString(climate?.name) ?? ''}（${asString(climate?.nature) ?? ''}）`,
    ),
  );
  if (formations.length > 0) {
    const badges = el('div', 'sssb-board-badges');
    for (const f of formations) {
      const name = asString(f.name);
      if (name) badges.append(el('span', 'sssb-board-badge', name));
    }
    diagBox.append(badges);
  }
  paper.append(diagBox);

  const colophon = el('footer', 'ssgw-slip-colophon');
  const ganzhiText = ganzhi
    ? [asString(ganzhi.year), asString(ganzhi.month), asString(ganzhi.day), asString(ganzhi.hour)].filter(Boolean).join(' · ')
    : '';
  if (ganzhiText) colophon.append(el('span', 'ssgw-colophon-ganzhi', ganzhiText));
  const drawMethod = asString(draw?.method);
  const drawText =
    drawMethod === 'manual' ? '录入真筶' : drawMethod === 'interactive' ? '亲掷四筶' : '随机起局';
  const windowText = asString(timingClues?.window) ?? (solarTerm ? `${asString(solarTerm.currentJie) ?? ''}` : '');
  colophon.append(el('span', 'ssgw-colophon-method', [drawText, windowText].filter(Boolean).join(' · ')));
  paper.append(colophon);

  card.append(paper);
  container.append(card);

  const detailPairs: Array<[string, string | undefined]> = [
    ['三山鼎势', `${asString(targetTripod?.summary) ?? ''}${asString(targetTripod?.keyAdvice) ?? ''}`],
    ['营盘行动', asString(finalPatrol.actionGuide)],
    ['界石气候', `${asString(climate?.imagery) ?? ''} ${asString(climate?.synergy) ?? ''}`],
    ['应期线索', asArray(timingClues?.milestones).map(asString).filter(Boolean).join(' ')],
  ];
  const bar = createBoardDetailBar([
    createBoardModalTrigger(
      '三山鼎势与候气详析',
      '三山圣筶 · 鼎势与候气详析',
      () => createMetaGrid(detailPairs) ?? el('div'),
    ),
  ]);
  if (bar) container.append(bar);
  return true;
}

export function renderCardsBoard(container: HTMLElement, method: string, data: unknown): boolean {
  const rec = asRecord(data);
  if (!rec) return false;
  switch (method) {
    case 'tarot':
      return renderTarot(container, rec);
    case 'lenormand':
      return renderLenormand(container, rec);
    case 'ssgw':
      return renderSsgw(container, rec);
    case 'sanshan-shengbei':
      return renderSanshanShengbei(container, rec);
    case 'zhuge':
      return renderZhuge(container, rec);
    default:
      return false;
  }
}

const TAROT_NAME_TO_INDEX = new Map<string, number>(
  tarotData.cards.map((card, index) => [card.name, index]),
);

const LENORMAND_NAME_TO_ID = new Map<string, number>(
  lenormandData.cards.map((card) => [card.name, card.id]),
);

export function getTarotCardImageUrl(
  card: Pick<TarotCardFaceInput, 'id' | 'name'>,
): string {
  return buildTarotImageUrl(resolveTarotAssetIndex(card));
}

export function getLenormandCardImageUrl(
  card: Pick<LenormandCardFaceInput, 'id' | 'name'>,
): string {
  return buildLenormandImageUrl(resolveLenormandAssetId(card));
}

function resolveTarotAssetIndex(card: TarotCardFaceInput): number {
  if (typeof card.id === 'number' && Number.isInteger(card.id) && card.id >= 1 && card.id <= 78) {
    return card.id - 1;
  }
  const byName = TAROT_NAME_TO_INDEX.get(card.name.trim());
  return typeof byName === 'number' ? byName : 0;
}

function resolveLenormandAssetId(card: LenormandCardFaceInput): number {
  if (typeof card.id === 'number' && Number.isInteger(card.id) && card.id >= 1 && card.id <= 36) {
    return card.id;
  }
  const byName = LENORMAND_NAME_TO_ID.get(card.name.trim());
  return typeof byName === 'number' ? byName : 1;
}

function buildDefaultTarotImageUrl(assetIndex: number): string {
  return `/cards/tarot/${String(assetIndex).padStart(3, '0')}.webp`;
}

function buildDefaultLenormandImageUrl(id: number): string {
  return `/cards/lenormand/${String(id).padStart(3, '0')}.webp`;
}

function buildTarotImageUrl(assetIndex: number): string {
  return resolveDeckArtworkUrl((skin) => getSkinTarotCardUrl(skin, assetIndex), () => buildDefaultTarotImageUrl(assetIndex));
}

function buildLenormandImageUrl(id: number): string {
  return resolveDeckArtworkUrl((skin) => getSkinLenormandCardUrl(skin, id), () => buildDefaultLenormandImageUrl(id));
}

export interface TarotCardFaceInput {
  id?: number;
  name: string;
  reversed?: boolean;
  position?: string;
  element?: string;
  keywords?: readonly string[];
}

export interface LenormandCardFaceInput {
  id?: number;
  name: string;
  position?: string;
  meaning?: string;
  keywords?: readonly string[];
  isHomeHouse?: boolean;
}

export function registerTarotAndLenormandArtwork(): void {
  registerDeckArtwork<HTMLImageElement>('img.tarot-art-deck-img[data-tarot-index]', (img) => {
    const index = Number(img.dataset?.tarotIndex ?? '0');
    updateDeckImageSource(img, buildTarotImageUrl(Number.isInteger(index) ? index : 0));
  });
  registerDeckArtwork<HTMLImageElement>('img.lenormand-art-deck-img[data-lenormand-id]', (img) => {
    const id = Number(img.dataset?.lenormandId ?? '1');
    updateDeckImageSource(img, buildLenormandImageUrl(Number.isInteger(id) ? id : 1));
  });
}

export function createTarotCardFace(card: TarotCardFaceInput, options?: TarotCardFaceOptions): HTMLElement {
  const reversed = Boolean(card.reversed);
  const size = options?.size ?? 'md';
  const index = resolveTarotAssetIndex(card);
  registerTarotAndLenormandArtwork();
  const root = createCardFaceRoot(`tarot-art-card is-size-${size}${reversed ? ' is-reversed' : ''}`);
  const img = createDeckImage('tarot-art-deck-img', buildTarotImageUrl(index), card.name || '塔罗牌面', { tarotIndex: String(index) });
  const fallback = el('div', 'tarot-card-text-fallback',
    el('strong', '', card.name || '塔罗牌'), el('span', '', reversed ? '逆位' : '正位'));
  appendCardFaceImage(root, img, buildDefaultTarotImageUrl(index), fallback);
  return root;
}

export function createLenormandCardFace(card: LenormandCardFaceInput, options?: TarotCardFaceOptions): HTMLElement {
  const size = options?.size ?? 'md';
  const id = resolveLenormandAssetId(card);
  registerTarotAndLenormandArtwork();
  const root = createCardFaceRoot(`lenormand-art-card is-size-${size}${card.isHomeHouse ? ' is-home-house' : ''}`);
  const img = createDeckImage('lenormand-art-deck-img', buildLenormandImageUrl(id), card.name || '雷诺曼牌面', { lenormandId: String(id) });
  const fallback = el('div', 'lenormand-card-text-fallback',
    el('strong', '', card.name || '雷诺曼'), el('span', '', `#${id}`));
  appendCardFaceImage(root, img, buildDefaultLenormandImageUrl(id), fallback);
  return root;
}
