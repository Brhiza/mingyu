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
import { createTermChipsBar, el, renderOptionalBoardSection, svgEl, unwrapBoardData } from './shared';
import { createBoardDisposer, type BoardFrameScheduler } from './disposer';
import { ASHTAKAVARGA_PLANETS, gradeSavBindus, SAV_GRADE_LABELS } from '../systems/vedic/ashtakavarga';
import { GRAHA_NAMES, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, type GrahaKey } from '../systems/vedic/constants';
import {
  DHAIYA_LABELS,
  KALA_SARPA_STATUS_LABELS,
  MANGALIK_SEVERITY_LABELS,
  SADE_SATI_LABELS,
  TRANSIT_OUTLOOK_LABELS,
  TRANSIT_WEIGHT_LABELS,
} from '../systems/vedic/dosha';
import type { calculateVedicData } from '../systems/vedic';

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

function formatFriendlyUtcTime(raw?: string): string {
  if (!raw) return '—';
  const cleaned = raw.trim();
  const match = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!match) return cleaned.replace('T', ' ');
  const [, y, m, d, hh, mm, tz] = match;
  const tzNote = tz === 'Z' ? '（世界时）' : tz ? `（${tz}）` : '';
  return `${y}年${Number(m)}月${Number(d)}日 ${hh}:${mm}${tzNote}`;
}

function dignityBadgeTone(state: string): 'good' | 'warn' | 'neutral' {
  if (state === 'exalted' || state === 'own' || state === 'moolatrikona' || state === 'vargottama') return 'good';
  if (state === 'debilitated' || state === 'enemy') return 'warn';
  return 'neutral';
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

function getPlacementForVarga(row: PlacementRow, varga: VedicVarga): { signIndex: number; signZh: string; house: number } {
  if (varga === 'D9') return { signIndex: row.d9SignIndex, signZh: row.d9SignZh || SIGN_SHORT[row.d9SignIndex] || '', house: row.d9House };
  if (varga === 'D10') return { signIndex: row.d10SignIndex, signZh: row.d10SignZh || SIGN_SHORT[row.d10SignIndex] || '', house: row.d10House };
  return { signIndex: row.signIndex, signZh: row.signZh || SIGN_SHORT[row.signIndex] || '', house: row.houseD1 };
}

function buildNorthIndianSvg(
  lagna: PlacementRow | undefined,
  grahas: PlacementRow[],
  varga: VedicVarga,
  selectedHouse: number,
  onSelectHouse: (house: number) => void,
): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 360 360',
    class: 'vedic-chart-svg',
    role: 'img',
    'aria-label': `北印度菱形盘 ${varga}`,
  });

  const housePolygons: Record<number, string> = {
    1: '180,10 265,95 180,180 95,95',
    2: '10,10 180,10 95,95',
    3: '10,10 95,95 10,180',
    4: '95,95 180,180 95,265 10,180',
    5: '10,180 95,265 10,350',
    6: '10,350 95,265 180,350',
    7: '180,180 265,265 180,350 95,265',
    8: '180,350 265,265 350,350',
    9: '265,265 350,180 350,350',
    10: '265,95 350,180 265,265 180,180',
    11: '265,95 350,10 350,180',
    12: '180,10 350,10 265,95',
  };

  const houseCenters: Record<number, [number, number]> = {
    1: [180, 95],
    2: [95, 45],
    3: [46, 95],
    4: [95, 180],
    5: [46, 265],
    6: [95, 315],
    7: [180, 265],
    8: [265, 315],
    9: [314, 265],
    10: [265, 180],
    11: [314, 95],
    12: [265, 45],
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

  // Clickable house polygons underneath grid lines
  for (let h = 1; h <= 12; h++) {
    const [x, y] = houseCenters[h]!;
    const signIdx = (ascSign + h - 1) % 12;
    const isSel = h === selectedHouse;
    const g = svgEl('g', {
      class: `vedic-cell-group${isSel ? ' is-selected' : ''}`,
      tabindex: '0',
      role: 'button',
      'aria-label': `第${h}宫 ${SIGN_SHORT[signIdx]}`,
    });
    g.append(
      svgEl('polygon', {
        points: housePolygons[h]!,
        class: 'vedic-house-hit',
      }),
      svgEl(
        'text',
        {
          x,
          y: y - 11,
          'text-anchor': 'middle',
          class: 'vedic-sign-num',
        },
        `${h}宫 · ${SIGN_SHORT[signIdx]}`,
      ),
    );

    const items = byHouse.get(h) ?? [];
    if (items.length) {
      const line1 = items.slice(0, 3).join(' ');
      const line2 = items.slice(3).join(' ');
      g.append(
        svgEl(
          'text',
          {
            x,
            y: y + 7,
            'text-anchor': 'middle',
            class: 'vedic-graha-txt',
          },
          line1,
        ),
      );
      if (line2) {
        g.append(
          svgEl(
            'text',
            {
              x,
              y: y + 21,
              'text-anchor': 'middle',
              class: 'vedic-graha-txt is-sub',
            },
            line2,
          ),
        );
      }
    }
    g.addEventListener('click', () => onSelectHouse(h));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelectHouse(h);
      }
    });
    svg.append(g);
  }

  // Outer lines rendered sharply on top
  svg.append(
    svgEl('rect', { x: 10, y: 10, width: 340, height: 340, class: 'vedic-line-frame', 'pointer-events': 'none' }),
    svgEl('line', { x1: 10, y1: 10, x2: 350, y2: 350, class: 'vedic-line-diag', 'pointer-events': 'none' }),
    svgEl('line', { x1: 350, y1: 10, x2: 10, y2: 350, class: 'vedic-line-diag', 'pointer-events': 'none' }),
    svgEl('polygon', { points: '180,10 350,180 180,350 10,180', class: 'vedic-line-diamond', 'pointer-events': 'none' }),
  );
  return svg;
}

function buildSouthIndianSvg(
  lagna: PlacementRow | undefined,
  grahas: PlacementRow[],
  varga: VedicVarga,
  selectedHouse: number,
  onSelectHouse: (house: number) => void,
): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 360 360',
    class: 'vedic-chart-svg',
    role: 'img',
    'aria-label': `南印度方形盘 ${varga}`,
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
    const [col, row] = signBoxes[s]!;
    const x = pad + col * cell;
    const y = pad + row * cell;
    const houseNum = ((s - ascSign + 12) % 12) + 1;
    const isAsc = s === ascSign;
    const isSel = houseNum === selectedHouse;

    const g = svgEl('g', {
      class: `vedic-cell-group${isAsc ? ' is-asc' : ''}${isSel ? ' is-selected' : ''}`,
      tabindex: '0',
      role: 'button',
      'aria-label': `${SIGN_SHORT[s]} 第${houseNum}宫`,
    });

    g.append(
      svgEl('rect', {
        x,
        y,
        width: cell,
        height: cell,
        class: 'vedic-south-cell',
      }),
      svgEl(
        'text',
        {
          x: x + 6,
          y: y + 16,
          class: 'vedic-sign-num',
        },
        `${SIGN_SHORT[s]} · ${houseNum}宫${isAsc ? ' 命' : ''}`,
      ),
    );
    const items = bySign.get(s) ?? [];
    if (items.length) {
      g.append(
        svgEl(
          'text',
          {
            x: x + cell / 2,
            y: y + 43,
            'text-anchor': 'middle',
            class: 'vedic-graha-txt',
          },
          items.slice(0, 3).join(' '),
        ),
      );
      if (items.length > 3) {
        g.append(
          svgEl(
            'text',
            {
              x: x + cell / 2,
              y: y + 60,
              'text-anchor': 'middle',
              class: 'vedic-graha-txt is-sub',
            },
            items.slice(3).join(' '),
          ),
        );
      }
    }
    g.addEventListener('click', () => onSelectHouse(houseNum));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelectHouse(houseNum);
      }
    });
    svg.append(g);
  }

  const vargaLabel = varga === 'D1' ? '本命盘 D1' : varga === 'D9' ? '婚姻分盘 D9' : '事业分盘 D10';
  svg.append(
    svgEl(
      'text',
      {
        x: 180,
        y: 170,
        'text-anchor': 'middle',
        class: 'vedic-core-title',
      },
      vargaLabel,
    ),
    svgEl(
      'text',
      {
        x: 180,
        y: 193,
        'text-anchor': 'middle',
        class: 'vedic-core-sub',
      },
      `上升 ${SIGN_SHORT[ascSign]}`,
    ),
  );
  return svg;
}

type VedicData = Awaited<ReturnType<typeof calculateVedicData>>;

export function buildVimshottariAntardashas(mahaLord: GrahaKey, mahaStartJd: number) {
  const startIndex = VIMSHOTTARI_ORDER.indexOf(mahaLord);
  const mahaYears = VIMSHOTTARI_YEARS[mahaLord];
  let startJd = mahaStartJd;
  return Array.from({ length: VIMSHOTTARI_ORDER.length }, (_, index) => {
    const lord = VIMSHOTTARI_ORDER[(startIndex + index) % VIMSHOTTARI_ORDER.length]!;
    const years = mahaYears * (VIMSHOTTARI_YEARS[lord] / 120);
    const endJd = startJd + years * 365.25;
    const period = { lord, startJd, endJd, years };
    startJd = endJd;
    return period;
  });
}

function createDashaCard(dashas: VedicData['dashas'], scheduleFrame: BoardFrameScheduler): HTMLElement | undefined {
  const timeline = dashas.vimshottariTimeline;
  if (!Array.isArray(timeline) || !timeline.length || !timeline.every((period) =>
    period && VIMSHOTTARI_ORDER.includes(period.lord) && asString(period.lordZh) &&
    asString(period.startYearMonth) && asString(period.endYearMonth) &&
    [period.startJd, period.endJd].every((jd) => Number.isFinite(jd) && Math.abs(jd) < 10_000_000))) return;
  const activeIndex = timeline.findIndex((period) => period.isActive);
  const card = el('section', { className: 'wb-card vedic-dasha-card', ariaLabel: '月宿大运与中运' });
  const head = el('div', { className: 'vedic-card-head' });
  const titleEl = el('strong', { text: '月宿大运与中运' });
  const statusChip = el('span', { className: 'board-chip' });
  head.append(titleEl, statusChip);

  const mahaStrip = el('div', { className: 'vedic-dasha-strip', ariaLabel: '大运' });
  const antardashas = el('div', { className: 'vedic-dasha-strip', ariaLabel: '中运' });
  const summary = el('div', { className: 'vedic-dasha-summary' });
  summary.setAttribute('aria-live', 'polite');

  const toDate = (jd: number) => new Date(Math.round((jd - 2_440_587.5) * 86_400_000)).toISOString().slice(0, 10);
  const revealCurrent = (strip: HTMLElement) => {
    const button = strip.querySelector<HTMLElement>('.is-today, .is-selected');
    if (!button) return;
    const offset = button.getBoundingClientRect().left - strip.getBoundingClientRect().left;
    strip.scrollLeft = Math.max(0, strip.scrollLeft + offset - (strip.clientWidth - button.offsetWidth) / 2);
  };

  const chooseMaha = (index: number) => {
    for (const [itemIndex, button] of Array.from(mahaStrip.children).entries()) {
      button.classList.toggle('is-selected', index === itemIndex);
      button.setAttribute('aria-pressed', String(index === itemIndex));
    }
    const maha = timeline[index];
    if (!maha) return;
    const startJd = index === 0
      ? dashas.firstMahaStartJd ?? maha.endJd - VIMSHOTTARI_YEARS[maha.lord] * 365.25
      : maha.startJd;
    const subPeriods = buildVimshottariAntardashas(maha.lord, startJd);
    const currentLord = maha.isActive ? dashas.active?.vimshottari?.antarKey : null;

    const chooseSub = (subIndex: number) => {
      for (const [itemIndex, button] of Array.from(antardashas.children).entries()) {
        button.classList.toggle('is-selected', subIndex === itemIndex);
        button.setAttribute('aria-pressed', String(subIndex === itemIndex));
      }
      const sub = subPeriods[subIndex];
      if (!sub) return;
      const subZh = GRAHA_NAMES[sub.lord].zh;
      statusChip.textContent = `${maha.lordZh}大运 · ${subZh}中运`;
      summary.replaceChildren(
        el(
          'div',
          { className: 'vedic-dasha-stat' },
          el('span', { className: 'vedic-dasha-stat-k', text: '当前大运' }),
          el('strong', { className: 'vedic-dasha-stat-v', text: `${maha.lordZh}大运` }),
          el('small', { className: 'vedic-dasha-stat-sub', text: `${maha.startYearMonth} 至 ${maha.endYearMonth}（${maha.years}年）` }),
        ),
        el(
          'div',
          { className: 'vedic-dasha-stat' },
          el('span', { className: 'vedic-dasha-stat-k', text: '选中中运' }),
          el('strong', { className: 'vedic-dasha-stat-v', text: `${subZh}中运` }),
          el('small', { className: 'vedic-dasha-stat-sub', text: `${toDate(sub.startJd)} 至 ${toDate(sub.endJd)}` }),
        ),
        el(
          'div',
          { className: 'vedic-dasha-stat' },
          el('span', { className: 'vedic-dasha-stat-k', text: '中运时长' }),
          el('strong', { className: 'vedic-dasha-stat-v', text: `${sub.years.toFixed(2)} 年` }),
          el('small', { className: 'vedic-dasha-stat-sub', text: sub.lord === currentLord ? '当前正在运行中' : '点击上方按钮可切换区间' }),
        ),
      );
    };

    antardashas.replaceChildren(
      ...subPeriods.map((sub, subIndex) =>
        el(
          'button',
          {
            type: 'button',
            className: `vedic-dasha-btn${currentLord === sub.lord ? ' is-today' : ''}`,
            onClick: () => chooseSub(subIndex),
          },
          el('strong', { className: 'vedic-dasha-lord', text: GRAHA_NAMES[sub.lord].zh }),
          el('span', { className: 'vedic-dasha-range', text: `${toDate(sub.startJd).slice(0, 7)}起` }),
          currentLord === sub.lord ? el('span', { className: 'vedic-dasha-now', text: '当前' }) : null,
        ),
      ),
    );
    antardashas.scrollLeft = 0;
    chooseSub(Math.max(0, subPeriods.findIndex((sub) => sub.lord === currentLord)));
    scheduleFrame(antardashas, () => revealCurrent(antardashas));
  };

  for (const [index, period] of timeline.entries()) {
    mahaStrip.append(
      el(
        'button',
        {
          type: 'button',
          className: `vedic-dasha-btn${period.isActive ? ' is-today' : ''}`,
          onClick: () => chooseMaha(index),
        },
        el('strong', { className: 'vedic-dasha-lord', text: period.lordZh }),
        el('span', { className: 'vedic-dasha-range', text: `${period.startYearMonth.slice(0, 4)}–${period.endYearMonth.slice(0, 4)}` }),
        period.isActive ? el('span', { className: 'vedic-dasha-now', text: '当前' }) : null,
      ),
    );
  }
  chooseMaha(Math.max(0, activeIndex));
  if (activeIndex >= 0) {
    scheduleFrame(mahaStrip, () => revealCurrent(mahaStrip));
  }

  card.append(
    head,
    el('div', { className: 'vedic-strip-label', text: '百廿大运（点击切换对应中运）' }),
    mahaStrip,
    el('div', { className: 'vedic-strip-label', text: '对应中运区间' }),
    antardashas,
    summary,
  );
  return card;
}

function createSavCard(data: VedicData['ashtakavarga']): HTMLElement | undefined {
  const hasHouseValues = (values: unknown) => Array.isArray(values) && values.length === 12 && values.every(Number.isInteger);
  if (!Number.isFinite(data.grandTotal) || !hasHouseValues(data.savByHouse) ||
      !ASHTAKAVARGA_PLANETS.every((key) => hasHouseValues(data.bavByHouse?.[key]))) return;
  const card = el('section', { className: 'wb-card vedic-sav-card', ariaLabel: '八分盘吉点' });
  const head = el('div', { className: 'vedic-card-head' });
  head.append(
    el('strong', { text: `八分盘吉点 · 总计 ${data.grandTotal}` }),
    el('span', { className: 'board-chip', text: '点击各宫看七星明细' }),
  );

  const grid = el('div', { className: 'vedic-sav-grid' });
  const detail = el('div', { className: 'vedic-sav-detail' });
  detail.setAttribute('aria-live', 'polite');

  const buttons: HTMLButtonElement[] = [];
  const selectHouse = (idx: number) => {
    buttons.forEach((btn, i) => {
      btn.classList.toggle('is-selected', i === idx);
      btn.setAttribute('aria-pressed', String(i === idx));
    });
    const score = data.savByHouse[idx] ?? 0;
    const grade = SAV_GRADE_LABELS[gradeSavBindus(score)];
    const chips = ASHTAKAVARGA_PLANETS.map((key) => {
      const val = data.bavByHouse[key][idx] ?? 0;
      const cls = val >= 5 ? 'is-good' : val <= 2 ? 'is-warn' : '';
      return el('span', { className: `board-chip ${cls}`.trim(), text: `${GRAHA_NAMES[key].zh} ${val}` });
    });
    detail.replaceChildren(
      el(
        'div',
        { className: 'vedic-sav-detail-head' },
        el('strong', { text: `第 ${idx + 1} 宫单星吉点分布（SAV ${score} 点 · ${grade}）` }),
      ),
      el('div', { className: 'vedic-sav-chips' }, ...chips),
    );
  };

  for (const [index, score] of data.savByHouse.entries()) {
    const tone = score >= 28 ? 'good' : score < 25 ? 'warn' : 'neutral';
    const btn = el('button', {
      type: 'button',
      className: `vedic-sav-btn is-${tone}`,
      text: `${index + 1}宫 · ${score}点 · ${SAV_GRADE_LABELS[gradeSavBindus(score)]}`,
      onClick: () => selectHouse(index),
    });
    buttons.push(btn);
    grid.append(btn);
  }

  selectHouse(0);
  card.append(head, grid, detail);
  return card;
}

function createGocharaCard(gochara: VedicData['gochara'], paired: boolean): HTMLElement | undefined {
  const { saturn, jupiter, dasha } = gochara;
  if (!asString(saturn?.signZh) || !asString(jupiter?.signZh) || !asRecord(dasha) || !asString(gochara.referenceTime)) return;
  const saturnStage = saturn.sadeSatiPhase
    ? `土星七年半期 · ${SADE_SATI_LABELS[saturn.sadeSatiPhase]}`
    : saturn.dhaiyaType
      ? DHAIYA_LABELS[saturn.dhaiyaType]
      : saturn.beneficFromMoon
        ? '土星月宫吉位'
        : '土星常规过境';
  const weight = (planet: typeof saturn | typeof jupiter) =>
    `单星吉点 ${planet.bavBindus} · 总吉点 ${planet.savBindus} · ${TRANSIT_WEIGHT_LABELS[planet.weight]}`;
  const meta = createMetaGrid([
    ['土星过境', `${saturn.signZh} · 月亮起第${saturn.houseFromMoon}宫 · 上升起第${saturn.houseFromLagna}宫 · ${weight(saturn)}`],
    ['木星过境', `${jupiter.signZh} · 月亮起第${jupiter.houseFromMoon}宫 · 上升起第${jupiter.houseFromLagna}宫 · ${TRANSIT_OUTLOOK_LABELS[jupiter.effectiveOutlook ?? (jupiter.vedhaActive ? 'mixed' : jupiter.outlook)]} · ${weight(jupiter)}`],
    ['木星过境阻滞', jupiter.vedhaActive ? `第${jupiter.vedhaHouse}宫见${jupiter.vedhaPlanets.map((key) => GRAHA_NAMES[key].zh).join('、')}` : undefined],
    ['大运联动', dasha.lord ? `${GRAHA_NAMES[dasha.lord].zh} · ${dasha.natalActivation ? (dasha.aspectFromJupiter === 1 ? '过境木星同宫' : `过境木星第${dasha.aspectFromJupiter}宫相位`) : '本命未受木星照临'}${dasha.doubleTransit ? ' · 双星过境同宫或对望' : ''}${jupiter.vedhaActive && dasha.dashaTransitSynergy !== 'none' ? ' · 阻滞削弱联动' : dasha.dashaTransitSynergy === 'strong_auspicious' ? ' · 联动支持较强' : ''}` : undefined],
  ]);

  const card = el('section', { className: 'wb-card vedic-subcard' });
  const head = el('div', { className: 'vedic-card-head' });
  head.append(
    el('strong', { text: `${paired ? '甲方' : ''}土星与木星过境` }),
    el('span', { className: `wb-badge wb-badge-${saturn.sadeSatiPhase || saturn.dhaiyaType ? 'warn' : 'neutral'}`, text: saturnStage }),
  );
  card.append(
    head,
    el('div', { className: 'vedic-time-note', text: `参考时刻：${formatFriendlyUtcTime(gochara.referenceTime)}` }),
  );
  if (meta) card.append(meta);
  return card;
}

function createDoshaCard(doshas: VedicData['doshas'], paired: boolean): HTMLElement | undefined {
  const { manglik, kalaSarpa } = doshas;
  if (!Object.hasOwn(MANGALIK_SEVERITY_LABELS, manglik?.effectiveSeverity ?? '') ||
      !Object.hasOwn(KALA_SARPA_STATUS_LABELS, kalaSarpa?.status ?? '') ||
      !Array.isArray(manglik.exemptions) || !manglik.exemptions.every((entry) => asString(entry?.label))) return;
  const card = el('section', { className: 'wb-card vedic-subcard' });
  const head = el('div', { className: 'vedic-card-head' });
  head.append(el('strong', { text: `${paired ? '甲方' : ''}本命煞格` }));

  const badges = el(
    'div',
    { className: 'wb-chip-wrap' },
    el('span', {
      className: `wb-badge wb-badge-${manglik.effectiveSeverity === 'cancelled' ? 'good' : manglik.rawManglik ? 'warn' : 'neutral'}`,
      text: `火星煞 · ${MANGALIK_SEVERITY_LABELS[manglik.effectiveSeverity]}`,
    }),
    el('span', {
      className: `wb-badge wb-badge-${kalaSarpa.status === 'none' ? 'neutral' : 'warn'}`,
      text: `蛇局 · ${KALA_SARPA_STATUS_LABELS[kalaSarpa.status]}${kalaSarpa.typeNameZh ? ` · ${kalaSarpa.typeNameZh}` : ''}`,
    }),
  );
  card.append(head, badges);
  if (manglik.exemptions.length > 0) {
    card.append(
      el(
        'div',
        { className: 'vedic-exemption-list' },
        ...manglik.exemptions.map(({ label, effect }) => el('span', { className: 'board-chip is-accent', text: `${effect ? MANGALIK_SEVERITY_LABELS[effect] : '原判依据'} · ${label}` })),
      ),
    );
  }
  return card;
}

function createSynastryCard(synastry: NonNullable<VedicData['synastry']>, partner: NonNullable<VedicData['partner']>): HTMLElement {
  const { totalScore, maxScore, grade, kootas, manglikSummary, cancellationReasons, warnings } = synastry;
  const meters = el('div', { className: 'vedic-synastry-meters' });
  for (const item of kootas) {
    const bar = el('progress', { ariaLabel: item.label });
    bar.max = item.maxScore;
    bar.value = item.score;
    bar.className = 'vedic-koota-bar';
    meters.append(
      el(
        'div',
        { className: 'vedic-koota-item' },
        el('div', { className: 'vedic-koota-row' }, el('span', { text: item.label }), el('strong', { text: `${item.score}/${item.maxScore}` })),
        bar,
      ),
    );
  }
  const moon = partner.grahas.moon;
  const isWarn = warnings.includes(manglikSummary);
  return el(
    'section',
    { className: 'wb-card vedic-subcard' },
    el(
      'div',
      { className: 'vedic-card-head' },
      el('strong', { text: `八部合婚 · ${totalScore}/${maxScore} 分` }),
      el('span', { className: 'wb-badge wb-badge-accent', text: grade }),
    ),
    el('div', { className: 'vedic-time-note', text: `乙方上升 ${partner.lagna.signZh} · 月亮 ${moon.signZh} · ${moon.nakshatra.zhCN}第${moon.nakshatra.pada}足` }),
    meters,
    el(
      'div',
      { className: 'wb-chip-wrap' },
      el('span', {
        className: `wb-badge wb-badge-${isWarn ? 'warn' : synastry.mutual_manglik_cancellation ? 'good' : 'neutral'}`,
        text: manglikSummary,
      }),
      ...partner.doshas.manglik.exemptions.map(({ label }) => el('span', { className: 'board-chip is-accent', text: `乙方火星煞豁免 · ${label}` })),
      ...cancellationReasons.filter((reason) => reason !== manglikSummary).map((text) => el('span', { className: 'board-chip', text })),
      ...warnings.filter((warning) => warning !== manglikSummary).map((text) => el('span', { className: 'wb-badge wb-badge-warn', text })),
    ),
  );
}

export function renderVedicBoard(container: HTMLElement, value: unknown, disposer?: ReturnType<typeof createBoardDisposer>): boolean {
  const data = unwrapBoardData(value);
  if (!data || !data.lagna || !data.grahas) return false;
  const frameDisposer = disposer ?? createBoardDisposer();

  const { lagna, grahas } = parsePlacements(data);
  const detail = data as Partial<VedicData>;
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
  let selectedHouse = 1;

  const shell = el('div', { className: 'wb-shell vedic-board-shell' });
  shell.append(
    createBoardHeader(
      detail.synastry ? '印度占星双盘' : '印度占星 · Jyotish',
      asString(basis?.ayanamsaLabel)?.split('（')[0],
      [
        { text: '整宫制', tone: 'neutral' },
        ...(lagna ? [{ text: `上升 ${lagna.signZh}`, tone: 'accent' as const }] : []),
        ...(moonNak ? [{ text: `月宿 ${asString(moonNak.suyaoZh) ?? ''}`, tone: 'good' as const }] : []),
        ...(activeVim ? [{ text: `当前大运 ${asString(activeVim.maha) ?? ''}/${asString(activeVim.antar) ?? ''}`, tone: 'accent' as const }] : []),
      ],
    ),
  );
  const { synastry, partner } = detail;
  if (asRecord(synastry) && asRecord(partner) && synastry && partner && Array.isArray(synastry.kootas) &&
      Array.isArray(synastry.warnings) && Array.isArray(synastry.cancellationReasons) && partner.grahas?.moon) {
    const card = renderOptionalBoardSection(() => createSynastryCard(synastry, partner));
    if (card) shell.append(card);
  }

  // Two clear segmented control groups (chart style vs divisional chart)
  const controlsBar = el('div', { className: 'vedic-controls-bar' });
  const styleGroup = el('div', { className: 'vedic-seg-group', role: 'group', ariaLabel: '印度盘式切换' });
  const vargaGroup = el('div', { className: 'vedic-seg-group', role: 'group', ariaLabel: '分盘切换' });

  const layout = el('div', { className: 'vedic-layout' });
  const wheelCard = el('section', { className: 'vedic-wheel-card' });
  const chartHost = el('div', { className: 'vedic-chart-host' });
  const wheelDetail = el('div', { className: 'vedic-wheel-detail' });
  wheelDetail.setAttribute('aria-live', 'polite');
  wheelCard.append(chartHost, wheelDetail);

  const infoCol = el('div', { className: 'vedic-info-col' });
  const meta = createMetaGrid([
    ['灵魂星 AK', atmakaraka ? `${asString(atmakaraka.zhName) ?? ''}（${asString(atmakaraka.signZh) ?? ''} · D9 ${asString(atmakaraka.d9SignZh) ?? ''}）` : undefined],
    ['命中格局', activeYogas.map((y) => asString(y.zhName)).filter(Boolean).join(' · ') || '无重点大格'],
  ]);
  if (meta) infoCol.append(meta);

  const grahaCard = el('section', { className: 'wb-card vedic-graha-card' });
  const grahaCardHead = el('div', { className: 'vedic-card-head' });
  const grahaListTitle = el('strong', { text: '九曜核心速览' });
  const grahaVargaBadge = el('span', { className: 'board-chip is-accent', text: 'D1 本命' });
  grahaCardHead.append(grahaListTitle, grahaVargaBadge);
  const grahaList = el('div', { className: 'vedic-graha-list' });
  grahaCard.append(grahaCardHead, grahaList);
  infoCol.append(grahaCard);
  infoCol.append(
    createTermChipsBar(['二十七宿', '九分盘', '大运Dasha', '上升点', '北交点', '南交点'], '占星'),
  );

  const allPoints = [...(lagna ? [lagna] : []), ...grahas];
  const rawGrahas = asRecord(data.grahas);
  const rawPoints = [asRecord(data.lagna), ...grahas.map((point) => asRecord(rawGrahas?.[point.key]))];
  const availableVargas: VedicVarga[] = ['D1'];
  for (const varga of ['D9', 'D10'] as const) {
    const prefix = varga.toLowerCase();
    if (rawPoints.every((point) => {
      const sign = asNumber(point?.[`${prefix}SignIndex`]);
      const house = asNumber(point?.[`${prefix}House`]);
      return sign !== undefined && Number.isInteger(sign) && sign >= 0 && sign < 12 &&
        house !== undefined && Number.isInteger(house) && house >= 1 && house <= 12;
    })) availableVargas.push(varga);
  }

  const syncSelection = () => {
    const ascSign = lagna ? getPlacementForVarga(lagna, currentVarga).signIndex : 0;
    const selSignIdx = (ascSign + selectedHouse - 1) % 12;
    const inHouse = allPoints.filter((p) => getPlacementForVarga(p, currentVarga).house === selectedHouse);
    const vargaLabel = currentVarga === 'D1' ? 'D1 本命' : currentVarga === 'D9' ? 'D9 婚姻' : 'D10 事业';

    wheelDetail.replaceChildren(
      el(
        'div',
        { className: 'vedic-wheel-detail-head' },
        el('strong', { text: `第 ${selectedHouse} 宫 · ${SIGN_SHORT[selSignIdx]}座` }),
        el('span', { className: 'board-chip', text: vargaLabel }),
      ),
      el('div', {
        className: 'vedic-wheel-detail-text',
        text: inHouse.length > 0
          ? `宫内星曜：${inHouse.map((p) => `${p.zhName}${p.retrograde ? '℞' : ''}${p.isCombust ? '灼' : ''}`).join('、')}`
          : '本宫空宫，可参看本宫主星及对宫投射相位（Drishti）。',
      }),
    );

    grahaVargaBadge.textContent = vargaLabel;
    grahaList.replaceChildren(
      ...allPoints.map((p) => {
        const pos = getPlacementForVarga(p, currentVarga);
        const isHit = pos.house === selectedHouse;
        const rowBtn = el('button', {
          type: 'button',
          className: `vedic-graha-row${isHit ? ' is-highlighted' : ''}`,
          onClick: () => {
            selectedHouse = pos.house;
            rerenderChart();
          },
        });
        const left = el(
          'div',
          { className: 'vedic-graha-main' },
          el('strong', { className: 'vedic-graha-name', text: p.zhName }),
          el('span', {
            className: 'vedic-graha-pos',
            text: `${pos.signZh}${currentVarga === 'D1' ? ` ${p.signDeg.toFixed(1)}°` : ''} · ${pos.house}宫`,
          }),
        );
        const right = el('div', { className: 'vedic-graha-tags' });
        if (p.nakSuyao) {
          right.append(el('span', { className: 'vedic-nak-tag', text: `${p.nakSuyao}·${p.pada}足` }));
        }
        if (p.key !== 'lagna' && p.dignityZh) {
          const dTone = dignityBadgeTone(p.dignityState);
          right.append(el('span', { className: `vedic-dig-tag is-${dTone}`, text: p.dignityZh }));
        }
        if (p.retrograde) right.append(el('span', { className: 'vedic-flag-tag', text: '逆' }));
        if (p.isCombust) right.append(el('span', { className: 'vedic-flag-tag is-warn', text: '灼' }));
        rowBtn.append(left, right);
        return rowBtn;
      }),
    );
  };

  const rerenderChart = () => {
    chartHost.replaceChildren(
      currentStyle === 'north'
        ? buildNorthIndianSvg(lagna, grahas, currentVarga, selectedHouse, (h) => {
            selectedHouse = h;
            rerenderChart();
          })
        : buildSouthIndianSvg(lagna, grahas, currentVarga, selectedHouse, (h) => {
            selectedHouse = h;
            rerenderChart();
          }),
    );
    styleGroup.querySelectorAll<HTMLButtonElement>('button[data-style]').forEach((btn) => {
      const active = btn.dataset.style === currentStyle;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
    });
    vargaGroup.querySelectorAll<HTMLButtonElement>('button[data-varga]').forEach((btn) => {
      const active = btn.dataset.varga === currentVarga;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('is-active', active);
    });
    syncSelection();
  };

  for (const [id, label] of [['north', '北印菱形盘'], ['south', '南印方形盘']] as const) {
    styleGroup.append(
      el('button', {
        type: 'button',
        className: 'vedic-seg-btn',
        text: label,
        dataset: { style: id },
        onClick: () => {
          currentStyle = id;
          rerenderChart();
        },
      }),
    );
  }
  for (const v of availableVargas) {
    const label = v === 'D1' ? 'D1 本命' : v === 'D9' ? 'D9 婚姻' : 'D10 事业';
    vargaGroup.append(
      el('button', {
        type: 'button',
        className: 'vedic-seg-btn',
        text: label,
        dataset: { varga: v },
        onClick: () => {
          currentVarga = v;
          if (v === 'D1') {
            rerenderChart();
          } else {
            try {
              rerenderChart();
            } catch {
              currentVarga = 'D1';
              rerenderChart();
            }
          }
        },
      }),
    );
  }

  controlsBar.append(styleGroup, vargaGroup);
  rerenderChart();
  layout.append(wheelCard, infoCol);
  shell.append(controlsBar, layout);

  const { dashas: dashaData, ashtakavarga, gochara, doshas } = detail;
  const dashaCard = timeline.length && dashaData && renderOptionalBoardSection(() => createDashaCard(dashaData, frameDisposer.requestFrame));
  const savCard = ashtakavarga && renderOptionalBoardSection(() => createSavCard(ashtakavarga));
  if (dashaCard) shell.append(dashaCard);
  if (savCard) shell.append(savCard);

  const extraGrid = el('div', { className: 'vedic-extra-grid' });
  const gocharaCard = gochara && renderOptionalBoardSection(() => createGocharaCard(gochara, Boolean(partner)));
  const doshaCard = doshas && renderOptionalBoardSection(() => createDoshaCard(doshas, Boolean(partner)));
  if (gocharaCard) extraGrid.append(gocharaCard);
  if (doshaCard) extraGrid.append(doshaCard);
  if (extraGrid.childElementCount > 0) shell.append(extraGrid);

  const bar = createBoardDetailBar([
    createBoardModalTrigger(
      '九曜分盘与相位详情',
      `印度占星 ${availableVargas.join('/')} 与九曜相照详情`,
      () => {
        const frag = document.createDocumentFragment();
        const rowsWrap = el('div', { className: 'vedic-modal-list' });
        for (const p of allPoints) {
          rowsWrap.append(
            el('div', {
              className: 'vedic-modal-row',
              text: [
                `${p.zhName}：D1 第${p.houseD1}宫 ${p.signZh} ${p.signDeg.toFixed(1)}°（${p.dignityZh}）`,
                p.nakSuyao && `${p.nakSuyao} 第${p.pada}足`,
                ...availableVargas.slice(1).map((varga) => {
                  const { signZh, house } = getPlacementForVarga(p, varga);
                  return `${varga} ${signZh}(${house}宫)`;
                }),
              ].filter(Boolean).join('｜'),
            }),
          );
        }
        frag.append(rowsWrap);
        const activeEdges = drishti.filter((e) => asArray(e.targetsInHouse).length > 0);
        if (activeEdges.length) {
          frag.append(el('h4', { className: 'vedic-modal-heading', text: '九曜投射相照（Drishti）' }));
          for (const e of activeEdges) {
            frag.append(el('div', { className: 'vedic-modal-row', text: asString(e.note) ?? '' }));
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
  if (!disposer) frameDisposer.didMount();
  return true;
}
