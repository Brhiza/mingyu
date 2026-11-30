import {
  asArray,
  asNumber,
  asRecord,
  asString,
  createBoardHeader,
  createMetaGrid,
  type UnknownRecord,
} from './dom';
import { el, svgEl, unwrapBoardData } from './shared';

const asBoolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

const PLANET_ORDER = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'] as const;

const PLANET_GLYPHS: Record<string, string> = {
  sun: '☉',
  moon: '☽',
  mercury: '☿',
  venus: '♀',
  mars: '♂',
  jupiter: '♃',
  saturn: '♄',
};

const HOUSE_SYSTEM_ZH: Record<string, string> = {
  regiomontanus: '雷乔蒙塔努斯制',
  alcabitius: '阿尔卡比图斯制',
  whole_sign: '整宫制',
};

const SOLAR_CONDITION_ZH: Record<string, string> = {
  cazimi: '日心合相',
  combust: '灼伤',
  under_beams: '日光掩蔽',
};

const ASPECT_ZH: Record<string, string> = {
  conjunction: '合相',
  sextile: '六合',
  sextitle: '六合',
  square: '四分相',
  trine: '三合',
  opposition: '对冲',
};

const PHASE_ZH: Record<string, string> = {
  applying: '入相',
  separating: '出相',
  exact: '正相',
};

const PLANET_ZH: Record<string, string> = {
  sun: '太阳',
  moon: '月亮',
  mercury: '水星',
  venus: '金星',
  mars: '火星',
  jupiter: '木星',
  saturn: '土星',
};

const ROMAN_HOUSES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'] as const;

const ZODIAC_SIGNS = [
  { symbol: '♈', el: 'fire' },
  { symbol: '♉', el: 'earth' },
  { symbol: '♊', el: 'air' },
  { symbol: '♋', el: 'water' },
  { symbol: '♌', el: 'fire' },
  { symbol: '♍', el: 'earth' },
  { symbol: '♎', el: 'air' },
  { symbol: '♏', el: 'water' },
  { symbol: '♐', el: 'fire' },
  { symbol: '♑', el: 'earth' },
  { symbol: '♒', el: 'air' },
  { symbol: '♓', el: 'water' },
] as const;

function formatUtcZh(raw?: string): string {
  if (!raw) return '—';
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return raw;
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}（世界时）`;
}

function toWheelPoint(longitude: number, ascLongitude: number, radius: number, cx = 210, cy = 210) {
  const screenDeg = 180 - (longitude - ascLongitude);
  const rad = (screenDeg * Math.PI) / 180;
  return {
    x: cx + Math.cos(rad) * radius,
    y: cy + Math.sin(rad) * radius,
  };
}

function angularDiff(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function midpointLongitude(a: number, b: number): number {
  const span = (b - a + 360) % 360;
  return (a + span / 2) % 360;
}

function buildHoraryWheelCard(
  data: UnknownRecord,
  ascLon: number,
  mcLon: number | undefined,
  planets: UnknownRecord,
): HTMLElement {
  const card = el('section', { className: 'horary-wheel-card' });
  const querentLord = asString(data.querentLord) ?? '';
  const quesitedLord = asString(data.quesitedLord) ?? '';
  const cusps = asArray(data.cusps).map((v) => asNumber(v)).filter((v): v is number => v !== undefined);
  const quesitedHouse = asNumber(data.quesitedHouse);

  const cx = 210;
  const cy = 210;
  const rOuter = 186;
  const rZodiacIn = 154;
  const rHouseNum = 143;
  const rCore = 68;

  const svg = svgEl('svg', {
    class: 'horary-wheel-svg',
    viewBox: '0 0 420 420',
    role: 'img',
    'aria-label': '古典卜卦十二宫星盘图',
  });

  svg.append(
    svgEl('circle', { cx, cy, r: rOuter, fill: 'none', class: 'horary-ring-outer' }),
    svgEl('circle', { cx, cy, r: rZodiacIn, fill: 'none', class: 'horary-ring-inner' }),
    svgEl('circle', { cx, cy, r: rCore, fill: 'none', class: 'horary-ring-core' }),
  );

  // Twelve zodiac segments
  for (let i = 0; i < 12; i += 1) {
    const startLon = i * 30;
    const p1 = toWheelPoint(startLon, ascLon, rZodiacIn, cx, cy);
    const p2 = toWheelPoint(startLon, ascLon, rOuter, cx, cy);
    const lblPt = toWheelPoint(startLon + 15, ascLon, (rZodiacIn + rOuter) / 2, cx, cy);
    const signInfo = ZODIAC_SIGNS[i]!;
    svg.append(
      svgEl('line', { x1: p1.x.toFixed(1), y1: p1.y.toFixed(1), x2: p2.x.toFixed(1), y2: p2.y.toFixed(1), class: 'horary-zodiac-line' }),
      svgEl(
        'text',
        {
          x: lblPt.x.toFixed(1),
          y: lblPt.y.toFixed(1),
          class: `horary-zodiac-label is-${signInfo.el}`,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
        },
        signInfo.symbol,
      ),
    );
  }

  // Twelve houses (from data.cusps, fallback equal 30° if missing)
  const effectiveCusps = cusps.length === 12
    ? cusps
    : Array.from({ length: 12 }, (_, i) => (ascLon + i * 30) % 360);

  for (let i = 0; i < 12; i += 1) {
    const lon = effectiveCusps[i]!;
    const nextLon = effectiveCusps[(i + 1) % 12]!;
    const houseNo = i + 1;
    const isAngle = houseNo === 1 || houseNo === 4 || houseNo === 7 || houseNo === 10;
    const p1 = toWheelPoint(lon, ascLon, rCore, cx, cy);
    const p2 = toWheelPoint(lon, ascLon, rZodiacIn, cx, cy);
    svg.append(
      svgEl('line', {
        x1: p1.x.toFixed(1),
        y1: p1.y.toFixed(1),
        x2: p2.x.toFixed(1),
        y2: p2.y.toFixed(1),
        class: isAngle ? 'horary-house-line is-angle' : 'horary-house-line',
      }),
    );

    const midLon = midpointLongitude(lon, nextLon);
    const numPt = toWheelPoint(midLon, ascLon, rHouseNum, cx, cy);
    const isQuesited = quesitedHouse === houseNo;
    svg.append(
      svgEl(
        'text',
        {
          x: numPt.x.toFixed(1),
          y: numPt.y.toFixed(1),
          class: `horary-house-num${isQuesited ? ' is-quesited' : ''}`,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
        },
        ROMAN_HOUSES[i]!,
      ),
    );
  }

  // ASC & MC labels outside rim
  const ascTagPt = toWheelPoint(ascLon, ascLon, rOuter + 13, cx, cy);
  svg.append(
    svgEl('text', { x: ascTagPt.x.toFixed(1), y: ascTagPt.y.toFixed(1), class: 'horary-axis-tag', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, '上升'),
  );
  if (mcLon !== undefined) {
    const mcTagPt = toWheelPoint(mcLon, ascLon, rOuter + 13, cx, cy);
    svg.append(
      svgEl('text', { x: mcTagPt.x.toFixed(1), y: mcTagPt.y.toFixed(1), class: 'horary-axis-tag', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, '中天'),
    );
  }

  // Core summary inside center circle
  const coreLabel = asString(data.quesitedHouseLabelZh) ?? '卜卦事体';
  const sectLabel = asString(data.sect) === 'day' ? '日生盘' : '夜生盘';
  svg.append(
    svgEl('text', { x: cx, y: cy - 11, class: 'horary-core-title', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, coreLabel.split('（')[0] ?? '卜卦'),
    svgEl('text', { x: cx, y: cy + 10, class: 'horary-core-sub', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, sectLabel),
  );

  const detailBox = el('div', { className: 'horary-wheel-detail' });
  detailBox.setAttribute('aria-live', 'polite');

  const markerMap = new Map<string, SVGGElement>();
  const placed: Array<{ lon: number }> = [];

  const selectPlanet = (key: string) => {
    const st = asRecord(planets[key]);
    if (!st) return;
    for (const [id, node] of markerMap) {
      node.classList.toggle('is-selected', id === key);
    }
    const dig = asRecord(st.dignityBreakdown);
    const roles: string[] = [];
    if (key === querentLord) roles.push('1宫主（问卜方）');
    if (key === quesitedLord) roles.push('事体宫主');
    if (key === 'moon') roles.push('共征象（月亮）');
    const solarCond = asString(st.solarCondition);
    const condText = solarCond ? SOLAR_CONDITION_ZH[solarCond] ?? solarCond : '';

    detailBox.replaceChildren(
      el(
        'div',
        { className: 'horary-wheel-detail-head' },
        el('strong', { text: `${PLANET_GLYPHS[key] ?? ''} ${asString(st.nameZh) ?? key} · ${asString(st.formattedDeg) ?? ''}` }),
        el('span', { className: 'board-chip', text: `第 ${String(asNumber(st.house) ?? '—')} 宫` }),
        ...roles.map((r) => el('span', { className: 'board-chip is-accent', text: r })),
      ),
      el('div', {
        className: 'horary-wheel-detail-text',
        text: `${asBoolean(st.inSect) ? '得时' : '失时'}${asBoolean(st.retrograde) ? ' · 逆行℞' : ''}${condText ? ` · ${condText}` : ''} · 尊贵分 ${String(asNumber(dig?.total) ?? 0)}`,
      }),
    );
  };

  for (const key of PLANET_ORDER) {
    const st = asRecord(planets[key]);
    const lon = asNumber(st?.lon);
    if (!st || lon === undefined) continue;
    const nearby = placed.filter((p) => angularDiff(p.lon, lon) < 15).length;
    placed.push({ lon });
    const tier = nearby % 3;
    const radius = tier === 0 ? 110 : tier === 1 ? 86 : 126;
    const pt = toWheelPoint(lon, ascLon, radius, cx, cy);
    const rimPt = toWheelPoint(lon, ascLon, rZodiacIn, cx, cy);

    const isQuerent = key === querentLord;
    const isQuesited = key === quesitedLord;
    const isMoon = key === 'moon';
    const roleCls = isQuerent
      ? 'is-querent'
      : isQuesited
        ? 'is-quesited'
        : isMoon
          ? 'is-moon'
          : '';

    const g = svgEl('g', {
      class: `horary-planet-marker ${roleCls}`.trim(),
      tabindex: '0',
      role: 'button',
      'aria-label': `${asString(st.nameZh) ?? key} ${asString(st.formattedDeg) ?? ''}`,
    });
    g.append(
      svgEl('line', { x1: pt.x.toFixed(1), y1: pt.y.toFixed(1), x2: rimPt.x.toFixed(1), y2: rimPt.y.toFixed(1), class: 'horary-planet-tick' }),
      svgEl('circle', { cx: pt.x.toFixed(1), cy: pt.y.toFixed(1), r: 12.5, class: 'horary-planet-dot' }),
      svgEl(
        'text',
        { x: pt.x.toFixed(1), y: pt.y.toFixed(1), class: 'horary-planet-label', 'text-anchor': 'middle', 'dominant-baseline': 'central' },
        `${PLANET_GLYPHS[key] ?? ''}${asBoolean(st.retrograde) ? '℞' : ''}`,
      ),
    );
    g.addEventListener('click', () => selectPlanet(key));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectPlanet(key);
      }
    });
    markerMap.set(key, g);
    svg.append(g);
  }

  const legend = el(
    'div',
    { className: 'horary-wheel-legend' },
    el('span', { className: 'horary-legend-item' }, el('span', { className: 'horary-legend-dot is-querent' }), el('span', { text: '1宫主（问卜方）' })),
    el('span', { className: 'horary-legend-item' }, el('span', { className: 'horary-legend-dot is-quesited' }), el('span', { text: '事体宫主' })),
    el('span', { className: 'horary-legend-item' }, el('span', { className: 'horary-legend-dot is-moon' }), el('span', { text: '月亮（共征象）' })),
  );

  selectPlanet(querentLord && planets[querentLord] ? querentLord : 'moon');
  card.append(svg, legend, detailBox);
  return card;
}

export function renderHoraryBoard(host: HTMLElement, raw: unknown): boolean {
  const data = unwrapBoardData(raw);
  const asc = asRecord(data?.asc);
  const mc = asRecord(data?.mc);
  const planets = asRecord(data?.planets);
  if (!data || !asc || !planets) return false;

  const voc = asRecord(data.voidOfCourse);
  const isVoid = asBoolean(voc?.isVoid) === true;
  const strictures = asArray(data.strictures).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const rad = asRecord(data.radicality);
  const sigAspects = asRecord(data.significatorAspects);
  const moonFlow = asRecord(data.moonFlow);

  const rawSystem = asString(data.houseSystem) ?? 'regiomontanus';
  const houseSystemZh = HOUSE_SYSTEM_ZH[rawSystem] ?? rawSystem;
  const timeZh = formatUtcZh(asString(data.utcIso));

  const shell = el('section', { className: 'wb-shell horary-board-shell', ariaLabel: '古典卜卦占星盘' });
  shell.append(
    createBoardHeader(
      '古典卜卦占星',
      `${timeZh} ｜ ${houseSystemZh}`,
      [
        {
          text: strictures.length === 0 ? '盘面有效' : `审盘警示 ${strictures.length} 项`,
          tone: asBoolean(data.isChartFitForJudgment) ? 'good' : 'warn',
        },
        { text: isVoid ? '月亮空亡' : '月亮有传相', tone: isVoid ? 'warn' : 'accent' },
      ],
    ),
  );

  const metaGrid = createMetaGrid([
    ['上升点', asString(asc.formattedDeg) ?? '—'],
    ['中天', asString(mc?.formattedDeg) ?? '—'],
    ['事体宫位', asString(data.quesitedHouseLabelZh) ?? '—'],
    ['得时区间', asString(data.sect) === 'day' ? '日生盘' : '夜生盘'],
    ['合根性', asString(rad?.reasonZh) ?? '—'],
  ]);
  if (metaGrid) shell.append(metaGrid);

  const ascLon = asNumber(asc.lon) ?? 0;
  const mcLon = asNumber(mc?.lon);
  const wheelCard = buildHoraryWheelCard(data, ascLon, mcLon, planets);

  const infoCol = el('div', { className: 'horary-info-col' });

  if (strictures.length > 0) {
    const strCard = el('div', { className: 'wb-card horary-stricture-card' });
    strCard.append(el('strong', { className: 'horary-card-title', text: '审盘警示（判前核验）' }));
    for (const st of strictures) {
      strCard.append(el('div', { className: 'horary-stricture-row', text: `· ${asString(st.messageZh) ?? ''}` }));
    }
    infoCol.append(strCard);
  }

  const aspectCard = el('div', { className: 'wb-card horary-aspect-card' });
  aspectCard.append(el('strong', { className: 'horary-card-title', text: '成事征象与月亮动向' }));

  const sigPairs: Array<[string, unknown]> = [
    ['1宫主 ↔ 事体主', sigAspects?.querentToQuesited],
    ['月亮 ↔ 事体主', sigAspects?.moonToQuesited],
    ['月亮 ↔ 1宫主', sigAspects?.moonToQuerent],
  ];
  for (const [label, rawAsp] of sigPairs) {
    const asp = asRecord(rawAsp);
    const hasHit = Boolean(asp);
    const aspKey = (asString(asp?.aspect) ?? '').toLowerCase();
    const phaseKey = (asString(asp?.phase) ?? '').toLowerCase();
    const txt = asp
      ? `${ASPECT_ZH[aspKey] ?? asString(asp.aspect) ?? ''}（${PHASE_ZH[phaseKey] ?? asString(asp.phase) ?? ''}，容许度 ${String(asp.orb ?? '')}°）`
      : '无容许度内托勒密相位';
    aspectCard.append(
      el(
        'div',
        { className: `horary-sig-row${hasHit ? ' is-hit' : ''}` },
        el('span', { className: 'horary-sig-k', text: label }),
        el('span', { className: 'horary-sig-v', text: txt }),
      ),
    );
  }

  const lastMoon = asRecord(moonFlow?.lastAspect);
  const nextMoon = asRecord(moonFlow?.nextAspectBeforeSignExit);
  const fmtMoonStep = (step: UnknownRecord | undefined): string => {
    if (!step) return '无';
    const aspKey = (asString(step.aspect) ?? '').toLowerCase();
    const otherKey = (asString(step.other) ?? '').toLowerCase();
    const aspZh = ASPECT_ZH[aspKey] ?? asString(step.aspect) ?? '';
    const otherZh = PLANET_ZH[otherKey] ?? asString(step.other) ?? '';
    return `${aspZh} ${otherZh}`.trim();
  };
  aspectCard.append(
    el('div', {
      className: 'horary-moon-flow',
      text: `月亮上一出相：${fmtMoonStep(lastMoon)} ｜ 下一入相：${fmtMoonStep(nextMoon)}`,
    }),
  );

  const lightTransfers = asArray(data.lightTransfers).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  for (const lt of lightTransfers) {
    aspectCard.append(el('div', { className: 'horary-highlight-note is-good', text: `· 光线传递：${asString(lt.descriptionZh) ?? ''}` }));
  }

  const mutuals = asArray(data.mutualReceptions).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  for (const mr of mutuals) {
    aspectCard.append(el('div', { className: 'horary-highlight-note is-accent', text: `· 互容：${asString(mr.descriptionZh) ?? ''}` }));
  }
  infoCol.append(aspectCard);

  const layout = el('div', { className: 'horary-layout' });
  layout.append(wheelCard, infoCol);
  shell.append(layout);

  const tableCard = el('section', { className: 'wb-card horary-table-card' });
  tableCard.append(el('strong', { className: 'horary-card-title', text: '古典七星落位与尊贵表' }));

  const tableWrap = el('div', { className: 'horary-table-scroll' });
  const table = el('table', { className: 'horary-table' });
  const thead = el('thead');
  const headRow = el('tr');
  for (const col of ['星体', '黄道位置', '宫位', '日态与逆行', '尊贵分']) {
    headRow.append(el('th', { text: col }));
  }
  thead.append(headRow);
  const tbody = el('tbody');

  for (const key of PLANET_ORDER) {
    const st = asRecord(planets[key]);
    if (!st) continue;
    const dig = asRecord(st.dignityBreakdown);
    const totalDig = asNumber(dig?.total);
    const tr = el('tr');
    const flags: string[] = [];
    if (asBoolean(st.retrograde)) flags.push('逆行℞');
    const solarCond = asString(st.solarCondition);
    if (solarCond) flags.push(SOLAR_CONDITION_ZH[solarCond] ?? solarCond);
    if (asBoolean(st.viaCombusta)) flags.push('燃烧之路');
    flags.push(asBoolean(st.inSect) ? '得时' : '失时');

    const cells = [
      `${PLANET_GLYPHS[key] ?? ''} ${asString(st.nameZh) ?? key}`.trim(),
      asString(st.formattedDeg) ?? '—',
      `第 ${String(asNumber(st.house) ?? '—')} 宫`,
      flags.join(' · '),
    ];
    for (const c of cells) {
      tr.append(el('td', { text: c }));
    }
    const scoreTd = el('td');
    const scoreTone = totalDig !== undefined && totalDig > 0 ? 'is-good' : totalDig !== undefined && totalDig < 0 ? 'is-bad' : '';
    scoreTd.append(el('span', { className: `horary-score-pill ${scoreTone}`.trim(), text: String(totalDig ?? '—') }));
    tr.append(scoreTd);
    tbody.append(tr);
  }
  table.append(thead, tbody);
  tableWrap.append(table);
  tableCard.append(tableWrap);
  shell.append(tableCard);

  host.append(shell);
  return true;
}
