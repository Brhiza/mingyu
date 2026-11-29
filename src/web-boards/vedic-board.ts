import {
  asArray,
  asNumber,
  asRecord,
  asString,
  createBoardDetailBar,
  createBoardHeader,
  createBoardModalTrigger,
  createMetaGrid,
  type UnknownRecord,
} from './dom';
import { el, svgEl, unwrapBoardData } from './shared';

type VedicStyle = 'north' | 'south';
type VedicVarga = 'D1' | 'D9' | 'D10';

const SIGN_SHORT = ['白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼'] as const;

const GRAHA_SHORT: Record<string, string> = {
  lagna: '命',
  sun: '日',
  moon: '月',
  mars: '火',
  mercury: '水',
  jupiter: '木',
  venus: '金',
  saturn: '土',
  rahu: '罗',
  ketu: '计',
};

interface PlacementRow {
  key: string;
  zhName: string;
  short: string;
  signIndex: number;
  signZh: string;
  houseD1: number;
  signDeg: number;
  d9SignIndex: number;
  d9SignZh: string;
  d9House: number;
  d10SignIndex: number;
  d10SignZh: string;
  d10House: number;
  nakSuyao: string;
  nakSanskrit: string;
  pada: number;
  dignityZh: string;
  dignityState: string;
  retrograde: boolean;
  isCombust: boolean;
  isVargottama: boolean;
}

function parsePlacements(data: UnknownRecord): { lagna?: PlacementRow; grahas: PlacementRow[] } {
  const parseOne = (rec: UnknownRecord | undefined): PlacementRow | undefined => {
    if (!rec) return undefined;
    const key = asString(rec.key) ?? '';
    const nak = asRecord(rec.nakshatra);
    return {
      key,
      zhName: asString(rec.zhName) ?? key,
      short: GRAHA_SHORT[key] ?? key,
      signIndex: asNumber(rec.signIndex) ?? 0,
      signZh: asString(rec.signZh) ?? '',
      houseD1: asNumber(rec.houseD1) ?? 1,
      signDeg: asNumber(rec.signDeg) ?? 0,
      d9SignIndex: asNumber(rec.d9SignIndex) ?? 0,
      d9SignZh: asString(rec.d9SignZh) ?? '',
      d9House: asNumber(rec.d9House) ?? 1,
      d10SignIndex: asNumber(rec.d10SignIndex) ?? 0,
      d10SignZh: asString(rec.d10SignZh) ?? '',
      d10House: asNumber(rec.d10House) ?? 1,
      nakSuyao: asString(nak?.suyaoZh) ?? '',
      nakSanskrit: asString(nak?.sanskrit) ?? '',
      pada: asNumber(nak?.pada) ?? 1,
      dignityZh: asString(rec.dignityZh) ?? '',
      dignityState: asString(rec.dignityState) ?? 'neutral',
      retrograde: Boolean(rec.retrograde),
      isCombust: Boolean(rec.isCombust),
      isVargottama: Boolean(rec.isVargottama),
    };
  };

  const lagna = parseOne(asRecord(data.lagna));
  const grahasRec = asRecord(data.grahas);
  const order = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'];
  const grahas = order.flatMap((k) => {
    const row = parseOne(asRecord(grahasRec?.[k]));
    return row ? [row] : [];
  });
  return { lagna, grahas };
}

function getPlacementForVarga(row: PlacementRow, varga: VedicVarga): { signIndex: number; house: number } {
  if (varga === 'D9') return { signIndex: row.d9SignIndex, house: row.d9House };
  if (varga === 'D10') return { signIndex: row.d10SignIndex, house: row.d10House };
  return { signIndex: row.signIndex, house: row.houseD1 };
}

function buildNorthIndianSvg(
  lagna: PlacementRow | undefined,
  grahas: PlacementRow[],
  varga: VedicVarga,
): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 360 360',
    class: 'vedic-chart-svg',
    role: 'img',
    'aria-label': `北印度菱形盘 ${varga}`,
    style: 'width:100%;max-width:340px;height:auto;display:block;margin:0 auto;',
  });

  const stroke = 'currentColor';
  svg.append(
    svgEl('rect', { x: 10, y: 10, width: 340, height: 340, fill: 'none', stroke, 'stroke-width': 1.5, 'stroke-opacity': 0.55 }),
    svgEl('line', { x1: 10, y1: 10, x2: 350, y2: 350, stroke, 'stroke-width': 1, 'stroke-opacity': 0.35 }),
    svgEl('line', { x1: 350, y1: 10, x2: 10, y2: 350, stroke, 'stroke-width': 1, 'stroke-opacity': 0.35 }),
    svgEl('polygon', { points: '180,10 350,180 180,350 10,180', fill: 'none', stroke, 'stroke-width': 1.25, 'stroke-opacity': 0.55 }),
  );

  const houseCenters: Record<number, [number, number]> = {
    1: [180, 95],
    2: [95, 48],
    3: [48, 95],
    4: [95, 180],
    5: [48, 265],
    6: [95, 312],
    7: [180, 265],
    8: [265, 312],
    9: [312, 265],
    10: [265, 180],
    11: [312, 95],
    12: [265, 48],
  };

  const ascSign = lagna ? getPlacementForVarga(lagna, varga).signIndex : 0;
  const byHouse = new Map<number, string[]>();
  for (let h = 1; h <= 12; h++) byHouse.set(h, []);
  if (lagna) byHouse.get(1)!.push('命');
  for (const g of grahas) {
    const { house } = getPlacementForVarga(g, varga);
    const suffix = `${g.retrograde ? '逆' : ''}${g.isCombust ? '灼' : ''}`;
    byHouse.get(house)?.push(`${g.short}${suffix}`);
  }

  for (let h = 1; h <= 12; h++) {
    const [x, y] = houseCenters[h];
    const signIdx = (ascSign + h - 1) % 12;
    svg.append(
      svgEl('text', {
        x,
        y: y - 10,
        'text-anchor': 'middle',
        fill: 'currentColor',
        'fill-opacity': 0.58,
        'font-size': 10,
      }, `${signIdx + 1} ${SIGN_SHORT[signIdx]}`),
    );

    const items = byHouse.get(h) ?? [];
    if (items.length) {
      const line1 = items.slice(0, 3).join(' ');
      const line2 = items.slice(3).join(' ');
      svg.append(
        svgEl('text', {
          x,
          y: y + 8,
          'text-anchor': 'middle',
          fill: 'currentColor',
          'font-size': 12,
          'font-weight': 600,
        }, line1),
      );
      if (line2) {
        svg.append(
          svgEl('text', {
            x,
            y: y + 22,
            'text-anchor': 'middle',
            fill: 'currentColor',
            'font-size': 11,
            'font-weight': 600,
          }, line2),
        );
      }
    }
  }
  return svg;
}

function buildSouthIndianSvg(
  lagna: PlacementRow | undefined,
  grahas: PlacementRow[],
  varga: VedicVarga,
): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 360 360',
    class: 'vedic-chart-svg',
    role: 'img',
    'aria-label': `南印度方形盘 ${varga}`,
    style: 'width:100%;max-width:340px;height:auto;display:block;margin:0 auto;',
  });

  const cell = 85;
  const pad = 10;
  const signBoxes: Array<[number, number]> = [
    [1, 0], [2, 0], [3, 0], [3, 1],
    [3, 2], [3, 3], [2, 3], [1, 3],
    [0, 3], [0, 2], [0, 1], [0, 0],
  ];

  const ascSign = lagna ? getPlacementForVarga(lagna, varga).signIndex : 0;
  const bySign = new Map<number, string[]>();
  for (let s = 0; s < 12; s++) bySign.set(s, []);
  if (lagna) bySign.get(ascSign)?.push('命');
  for (const g of grahas) {
    const { signIndex } = getPlacementForVarga(g, varga);
    const suffix = `${g.retrograde ? '逆' : ''}${g.isCombust ? '灼' : ''}`;
    bySign.get(signIndex)?.push(`${g.short}${suffix}`);
  }

  for (let s = 0; s < 12; s++) {
    const [col, row] = signBoxes[s];
    const x = pad + col * cell;
    const y = pad + row * cell;
    const isAsc = s === ascSign;
    svg.append(
      svgEl('rect', {
        x,
        y,
        width: cell,
        height: cell,
        fill: isAsc ? 'currentColor' : 'none',
        'fill-opacity': isAsc ? 0.06 : 0,
        stroke: 'currentColor',
        'stroke-width': isAsc ? 1.8 : 1,
        'stroke-opacity': isAsc ? 0.75 : 0.4,
      }),
      svgEl('text', {
        x: x + 6,
        y: y + 15,
        fill: 'currentColor',
        'fill-opacity': 0.58,
        'font-size': 10,
      }, `${SIGN_SHORT[s]}${isAsc ? ' · 命' : ''}`),
    );
    const items = bySign.get(s) ?? [];
    if (items.length) {
      svg.append(
        svgEl('text', {
          x: x + cell / 2,
          y: y + 42,
          'text-anchor': 'middle',
          fill: 'currentColor',
          'font-size': 12,
          'font-weight': 600,
        }, items.slice(0, 3).join(' ')),
      );
      if (items.length > 3) {
        svg.append(
          svgEl('text', {
            x: x + cell / 2,
            y: y + 58,
            'text-anchor': 'middle',
            fill: 'currentColor',
            'font-size': 11,
            'font-weight': 600,
          }, items.slice(3).join(' ')),
        );
      }
    }
  }

  svg.append(
    svgEl('text', {
      x: 180,
      y: 172,
      'text-anchor': 'middle',
      fill: 'currentColor',
      'font-size': 14,
      'font-weight': 700,
    }, `Jyotish · ${varga}`),
    svgEl('text', {
      x: 180,
      y: 194,
      'text-anchor': 'middle',
      fill: 'currentColor',
      'fill-opacity': 0.65,
      'font-size': 11,
    }, `上升 ${SIGN_SHORT[ascSign]}`),
  );
  return svg;
}

export function renderVedicBoard(container: HTMLElement, value: unknown): boolean {
  const data = unwrapBoardData(value);
  if (!data || !data.lagna || !data.grahas) return false;

  const { lagna, grahas } = parsePlacements(data);
  const basis = asRecord(data.basis);
  const dashas = asRecord(data.dashas);
  const moonNak = asRecord(dashas?.birthMoonNakshatra);
  const activeDasha = asRecord(dashas?.active);
  const activeVim = asRecord(activeDasha?.vimshottari);
  const timeline = asArray(dashas?.vimshottariTimeline).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const yogasObj = asRecord(data.yogas);
  const verifiedYogas = asArray(yogasObj?.verifiedList).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const activeYogas = verifiedYogas.filter((y) => Boolean(y.present));
  const drishti = asArray(data.drishtiNetwork).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const atmakaraka = asRecord(data.atmakaraka);

  let currentStyle: VedicStyle = 'north';
  let currentVarga: VedicVarga = 'D1';

  const shell = el('div', { className: 'wb-shell vedic-board-shell' });
  shell.append(
    createBoardHeader(
      '印度占星 · Jyotish',
      asString(basis?.ayanamsaLabel)?.split('（')[0],
      [
        { text: '整宫制', tone: 'neutral' },
        ...(lagna ? [{ text: `上升 ${lagna.signZh}`, tone: 'accent' as const }] : []),
        ...(moonNak ? [{ text: `月宿 ${asString(moonNak.suyaoZh) ?? ''}`, tone: 'good' as const }] : []),
        ...(activeVim ? [{ text: `当前大运 ${asString(activeVim.maha) ?? ''}/${asString(activeVim.antar) ?? ''}`, tone: 'accent' as const }] : []),
      ],
    ),
  );

  const controls = el('div', { className: 'wb-chip-wrap' });
  controls.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px;';
  const chartHost = el('div', { className: 'vedic-chart-host' });
  chartHost.style.cssText = 'margin:8px 0 12px;';

  const rerenderChart = () => {
    chartHost.replaceChildren(
      currentStyle === 'north'
        ? buildNorthIndianSvg(lagna, grahas, currentVarga)
        : buildSouthIndianSvg(lagna, grahas, currentVarga),
    );
    controls.querySelectorAll<HTMLButtonElement>('button[data-style]').forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.style === currentStyle ? 'true' : 'false');
      btn.className = `wb-badge ${btn.dataset.style === currentStyle ? 'wb-badge-accent' : 'wb-badge-neutral'}`;
    });
    controls.querySelectorAll<HTMLButtonElement>('button[data-varga]').forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.varga === currentVarga ? 'true' : 'false');
      btn.className = `wb-badge ${btn.dataset.varga === currentVarga ? 'wb-badge-good' : 'wb-badge-neutral'}`;
    });
  };

  for (const [id, label] of [['north', '北印菱形盘'], ['south', '南印方形盘']] as const) {
    const btn = el('button', {
      type: 'button',
      text: label,
      dataset: { style: id },
      onClick: () => {
        currentStyle = id;
        rerenderChart();
      },
    });
    btn.style.cursor = 'pointer';
    controls.append(btn);
  }
  for (const v of ['D1', 'D9', 'D10'] as const) {
    const label = v === 'D1' ? 'D1 本命' : v === 'D9' ? 'D9 婚姻' : 'D10 事业';
    const btn = el('button', {
      type: 'button',
      text: label,
      dataset: { varga: v },
      onClick: () => {
        currentVarga = v;
        rerenderChart();
      },
    });
    btn.style.cursor = 'pointer';
    controls.append(btn);
  }
  rerenderChart();
  shell.append(controls, chartHost);

  const meta = createMetaGrid([
    ['灵魂星 AK', atmakaraka ? `${asString(atmakaraka.zhName) ?? ''}（${asString(atmakaraka.signZh) ?? ''} · D9 ${asString(atmakaraka.d9SignZh) ?? ''}）` : undefined],
    ['命中格局', activeYogas.map((y) => asString(y.zhName)).filter(Boolean).join(' · ') || '无重点大格'],
  ]);
  if (meta) shell.append(meta);

  if (timeline.length) {
    const dashaBar = el('div', { className: 'wb-chip-wrap' });
    dashaBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;';
    for (const item of timeline) {
      const isActive = Boolean(item.isActive);
      dashaBar.append(
        el('span', {
          className: `wb-badge ${isActive ? 'wb-badge-accent' : 'wb-badge-neutral'}`,
          text: `${asString(item.lordZh) ?? ''} ${asString(item.startYearMonth)?.slice(0, 4) ?? ''}–${asString(item.endYearMonth)?.slice(0, 4) ?? ''}`,
        }),
      );
    }
    shell.append(dashaBar);
  }

  const bar = createBoardDetailBar([
    createBoardModalTrigger(
      '九曜分盘与相位详情',
      '印度占星 D1/D9/D10 与 Graha Drishti 详情',
      () => {
        const frag = document.createDocumentFragment();
        const rowsWrap = el('div');
        rowsWrap.style.cssText = 'display:grid;gap:6px;';
        for (const p of [...(lagna ? [lagna] : []), ...grahas]) {
          const row = el('div', {
            text: `${p.zhName}：D1 第${p.houseD1}宫 ${p.signZh} ${p.signDeg.toFixed(1)}°（${p.dignityZh}）｜${p.nakSuyao} Pada ${p.pada}｜D9 ${p.d9SignZh}(${p.d9House}宫)｜D10 ${p.d10SignZh}(${p.d10House}宫)`,
          });
          row.style.cssText = 'font-size:13px;line-height:1.5;';
          rowsWrap.append(row);
        }
        frag.append(rowsWrap);
        const activeEdges = drishti.filter((e) => asArray(e.targetsInHouse).length > 0);
        if (activeEdges.length) {
          const h4 = el('h4', { text: 'Graha Drishti 落星照耀' });
          h4.style.cssText = 'margin:12px 0 6px;';
          frag.append(h4);
          for (const e of activeEdges) {
            const row = el('div', { text: asString(e.note) ?? '' });
            row.style.cssText = 'font-size:13px;line-height:1.5;';
            frag.append(row);
          }
        }
        return frag;
      },
      `${grahas.length}曜`,
    ),
  ]);
  if (bar) shell.append(bar);

  container.replaceChildren(shell);
  container.hidden = false;
  return true;
}
