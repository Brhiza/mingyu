import {
  type calculateSuyaoData,
  calculateSuyaoMonthFlow,
  calculateSuyaoYearFlow,
  evaluateSanKuWithRyohan,
  getSuyaoYearMansion,
  LUNAR_MONTH_MANSION_IDX,
  SANJIU_POLARITY_LABELS,
  SUYAO_27_MANSIONS,
  type SuyaoMansionInfo,
} from '../systems/suyao';
import { TRADITIONAL_MANSIONS_28, type TraditionalMansion } from '../systems/suyao/mansions28';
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

const SANJIU_ROLES = ['命', '荣', '衰', '安', '危', '成', '坏', '友', '亲'] as const;

const QUADRANT_CLASS: Record<SuyaoMansionInfo['quadrant'], 'east' | 'north' | 'west' | 'south'> = {
  东方苍龙: 'east',
  北方玄武: 'north',
  西方白虎: 'west',
  南方朱雀: 'south',
};

const QUADRANT28_CLASS: Record<TraditionalMansion['quadrant'], 'east' | 'north' | 'west' | 'south'> = {
  东方青龙: 'east',
  北方玄武: 'north',
  西方白虎: 'west',
  南方朱雀: 'south',
};

const QUADRANT_RANGES: ReadonlyArray<{
  quadrant: SuyaoMansionInfo['quadrant'];
  cls: 'east' | 'north' | 'west' | 'south';
  startIdx: number;
  endIdx: number;
}> = [
  { quadrant: '东方苍龙', cls: 'east', startIdx: 0, endIdx: 6 },
  { quadrant: '北方玄武', cls: 'north', startIdx: 7, endIdx: 12 },
  { quadrant: '西方白虎', cls: 'west', startIdx: 13, endIdx: 19 },
  { quadrant: '南方朱雀', cls: 'south', startIdx: 20, endIdx: 26 },
];

const QUADRANT28_RANGES: ReadonlyArray<{
  quadrant: TraditionalMansion['quadrant'];
  cls: 'east' | 'north' | 'west' | 'south';
  startIdx: number;
  endIdx: number;
}> = [
  { quadrant: '东方青龙', cls: 'east', startIdx: 0, endIdx: 6 },
  { quadrant: '北方玄武', cls: 'north', startIdx: 7, endIdx: 13 },
  { quadrant: '西方白虎', cls: 'west', startIdx: 14, endIdx: 20 },
  { quadrant: '南方朱雀', cls: 'south', startIdx: 21, endIdx: 27 },
];

function polarXY(cx: number, cy: number, r: number, degFromTop: number): [number, number] {
  const rad = ((degFromTop - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function buildArcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const [x1, y1] = polarXY(cx, cy, r, startDeg);
  const [x2, y2] = polarXY(cx, cy, r, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

function buildWedgePath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
): string {
  const [ix1, iy1] = polarXY(cx, cy, rInner, startDeg);
  const [ox1, oy1] = polarXY(cx, cy, rOuter, startDeg);
  const [ox2, oy2] = polarXY(cx, cy, rOuter, endDeg);
  const [ix2, iy2] = polarXY(cx, cy, rInner, endDeg);
  return [
    `M ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    `L ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 0 1 ${ox2.toFixed(2)} ${oy2.toFixed(2)}`,
    `L ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 0 0 ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function appendSectorMarkers(
  g: SVGGElement,
  cx: number,
  cy: number,
  r: number,
  centerDeg: number,
  classes: string[],
): void {
  if (classes.length === 0) return;
  const spread = classes.length > 1 ? 3.5 : 0;
  classes.forEach((cls, i) => {
    const deg = centerDeg + (i - (classes.length - 1) / 2) * spread;
    const [dx, dy] = polarXY(cx, cy, r, deg);
    g.append(svgEl('circle', { cx: dx.toFixed(1), cy: dy.toFixed(1), r: classes.length > 2 ? 3.4 : 4, class: `suyao-marker-dot ${cls}` }));
  });
}

function describeSanjiuStep(fromIndex27: number, targetIndex27: number): {
  shortChar: string;
  fullLabel: string;
} {
  const diff = (targetIndex27 - fromIndex27 + 27) % 27;
  if (diff === 0) return { shortChar: '命', fullLabel: '本命星（同宿）' };
  const dist = diff <= 8 ? '近距离' : diff <= 17 ? '中距离' : '远距离';
  if (diff === 9) return { shortChar: '业', fullLabel: `${dist} · 业胎（业宿）` };
  if (diff === 18) return { shortChar: '胎', fullLabel: `${dist} · 业胎（胎宿）` };
  const step = diff % 9;
  const char = SANJIU_ROLES[step] ?? '命';
  const pair =
    char === '荣' || char === '亲'
      ? '荣亲'
      : char === '友' || char === '衰'
        ? '友衰'
        : char === '安' || char === '坏'
          ? '安坏'
          : '危成';
  return { shortChar: char, fullLabel: `${dist} · ${pair}（${char}宿）` };
}

function polarityBadgeTone(polarity: keyof typeof SANJIU_POLARITY_LABELS): 'good' | 'bad' | 'neutral' {
  if (polarity === 'auspicious') return 'good';
  if (polarity === 'inauspicious' || polarity === 'extreme_inauspicious') return 'bad';
  return 'neutral';
}

function buildSuyaoWheelSection(
  person1: UnknownRecord,
  person2: UnknownRecord | undefined,
  synastry: UnknownRecord | undefined,
  targetDay: UnknownRecord | undefined,
): HTMLElement | null {
  const p1Lunar = asRecord(person1.lunarMansion);
  const p1LunarIdx = asNumber(p1Lunar?.index27);
  if (p1LunarIdx === undefined) return null;

  const p1Sidereal = asRecord(person1.siderealMansion);
  const p1SiderealIdx = asNumber(p1Sidereal?.index27);
  const p1Duty = asRecord(person1.dutyMansion);
  const p1DutyIdx = asNumber(p1Duty?.mergedIndex27) ?? asNumber(p1Duty?.index27);
  const p1Weekday = asRecord(person1.weekday);

  const p2Lunar = asRecord(person2?.lunarMansion);
  const p2LunarIdx = asNumber(p2Lunar?.index27);
  const tDuty = asRecord(targetDay?.dutyMansion);
  const tDutyIdx = asNumber(tDuty?.mergedIndex27) ?? asNumber(tDuty?.index27);

  const activeDutyIdx = tDutyIdx ?? p1DutyIdx;
  const lunarRel = asRecord(synastry?.lunarRelation);

  const section = el('section', { className: 'suyao-wheel-card' });

  const cx = 210;
  const cy = 210;
  const rArc = 200;
  const rOut = 191;
  const rMid = 148;
  const rIn = 112;
  const rCore = 70;
  const stepDeg = 360 / 27;

  const svg = svgEl('svg', {
    class: 'suyao-wheel-svg',
    viewBox: '0 0 420 420',
    role: 'img',
    'aria-label': '宿曜二十七宿三九星宿盘',
  });

  for (const q of QUADRANT_RANGES) {
    const startDeg = q.startIdx * stepDeg - stepDeg / 2 + 1.2;
    const endDeg = (q.endIdx + 1) * stepDeg - stepDeg / 2 - 1.2;
    svg.append(
      svgEl('path', {
        d: buildArcPath(cx, cy, rArc, startDeg, endDeg),
        class: `suyao-quad-arc is-${q.cls}`,
      }),
    );
  }

  svg.append(
    svgEl('circle', { cx, cy, r: rOut, class: 'suyao-ring-outer' }),
    svgEl('circle', { cx, cy, r: rMid, class: 'suyao-ring-mid' }),
    svgEl('circle', { cx, cy, r: rIn, class: 'suyao-ring-inner' }),
    svgEl('circle', { cx, cy, r: rCore, class: 'suyao-ring-core' }),
  );

  if (p2LunarIdx !== undefined && p2LunarIdx !== p1LunarIdx) {
    const deg1 = p1LunarIdx * stepDeg;
    const deg2 = p2LunarIdx * stepDeg;
    const [x1, y1] = polarXY(cx, cy, rIn - 16, deg1);
    const [x2, y2] = polarXY(cx, cy, rIn - 16, deg2);
    svg.append(
      svgEl('path', {
        d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx} ${cy} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        class: 'suyao-synastry-chord',
      }),
    );
  }

  const sectorByIndex = new Map<number, SVGGElement>();
  const detailBox = el('div', { className: 'suyao-wheel-detail' });
  detailBox.setAttribute('aria-live', 'polite');

  const updateDetail = (idx: number) => {
    const info = SUYAO_27_MANSIONS[idx];
    if (!info) return;
    for (const [sectorIdx, g] of sectorByIndex) {
      g.classList.toggle('is-selected', sectorIdx === idx);
    }

    const tags: string[] = [];
    if (idx === p1LunarIdx) tags.push(`${asString(person1.name) ?? '命主'}农历命宿`);
    if (!person2 && idx === p1SiderealIdx) tags.push('恒星真宿');
    if (person2 && idx === p2LunarIdx) tags.push(`${asString(person2.name) ?? '命主二'}农历命宿`);
    if (idx === activeDutyIdx) tags.push(targetDay ? '目标值日宿' : '出生值日宿');

    const rel = describeSanjiuStep(p1LunarIdx, idx);
    detailBox.replaceChildren(
      el(
        'div',
        { className: 'suyao-wheel-detail-head' },
        el('strong', { className: 'suyao-wheel-detail-title', text: info.fullName }),
        el('span', {
          className: 'suyao-wheel-detail-sub',
          text: `${info.quadrant} · ${info.category7}宿 · 象意「${info.imageMetaphor}」`,
        }),
      ),
      tags.length > 0
        ? el(
            'div',
            { className: 'suyao-wheel-detail-tags' },
            ...tags.map((text, bIdx) =>
              el('span', { className: `board-chip${bIdx === 0 ? ' is-accent' : ''}`, text }),
            ),
          )
        : '',
      el('div', {
        className: 'suyao-wheel-detail-text',
        text: `${person2 ? `相对${asString(person1.name) ?? '命主一'}` : '三九秘法'}：${rel.fullLabel} · 印占对照 ${info.nakshatraSanskrit}`,
      }),
    );
  };

  for (const mansion of SUYAO_27_MANSIONS) {
    const idx = mansion.index27;
    const centerDeg = idx * stepDeg;
    const startDeg = centerDeg - stepDeg / 2;
    const endDeg = centerDeg + stepDeg / 2;
    const isP1Lunar = idx === p1LunarIdx;
    const isP1Sidereal = !person2 && p1SiderealIdx !== undefined && idx === p1SiderealIdx && idx !== p1LunarIdx;
    const isP2Lunar = person2 !== undefined && idx === p2LunarIdx;
    const isDuty = activeDutyIdx !== undefined && idx === activeDutyIdx;

    const g = svgEl('g', {
      class: [
        'suyao-sector',
        isP1Lunar ? 'is-natal' : '',
        isP1Sidereal ? 'is-sidereal' : '',
        isP2Lunar ? 'is-partner' : '',
        isDuty ? 'is-duty' : '',
      ]
        .filter(Boolean)
        .join(' '),
      tabindex: '0',
      role: 'button',
      'aria-label': `${mansion.fullName}（${mansion.quadrant}）`,
    });

    g.append(
      svgEl('path', {
        d: buildWedgePath(cx, cy, rIn, rOut, startDeg, endDeg),
        class: 'suyao-sector-wedge',
      }),
    );

    const [sx1, sy1] = polarXY(cx, cy, rIn, startDeg);
    const [sx2, sy2] = polarXY(cx, cy, rOut, startDeg);
    g.append(
      svgEl('line', {
        x1: sx1.toFixed(1),
        y1: sy1.toFixed(1),
        x2: sx2.toFixed(1),
        y2: sy2.toFixed(1),
        class: 'suyao-spoke',
      }),
    );

    const [tx, ty] = polarXY(cx, cy, (rOut + rMid) / 2, centerDeg);
    const quadCls = QUADRANT_CLASS[mansion.quadrant];
    g.append(
      svgEl(
        'text',
        {
          x: tx.toFixed(1),
          y: ty.toFixed(1),
          class: `suyao-mansion-name is-${quadCls}`,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
        },
        mansion.name,
      ),
    );

    const role = describeSanjiuStep(p1LunarIdx, idx);
    const [rx, ry] = polarXY(cx, cy, (rMid + rIn) / 2, centerDeg);
    g.append(
      svgEl(
        'text',
        {
          x: rx.toFixed(1),
          y: ry.toFixed(1),
          class: `suyao-role-char${idx === p1LunarIdx ? ' is-self' : ''}`,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
        },
        role.shortChar,
      ),
    );

    const markerClasses: string[] = [];
    if (isP1Lunar) markerClasses.push('is-natal');
    if (isP2Lunar) markerClasses.push('is-partner');
    if (isP1Sidereal) markerClasses.push('is-sidereal');
    if (isDuty) markerClasses.push('is-duty');
    appendSectorMarkers(g, cx, cy, rIn - 8, centerDeg, markerClasses);

    g.addEventListener('click', () => updateDetail(idx));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        updateDetail(idx);
      }
    });
    sectorByIndex.set(idx, g);
    svg.append(g);
  }

  const centerTop = person2 && lunarRel
    ? `${asString(lunarRel.relationType) ?? '关系'}`
    : `${asString(p1Lunar?.fullName) ?? ''}`;
  const centerMid = person2 && lunarRel
    ? `${asString(lunarRel.distance) ?? '三九关系'}`
    : `${asString(p1Lunar?.quadrant) ?? ''} · ${asString(p1Lunar?.category7) ?? ''}`;
  const centerSub = person2
    ? `${asString(p1Lunar?.name) ?? ''}宿 ↔ ${asString(p2Lunar?.name) ?? ''}宿`
    : `${asString(p1Weekday?.yaoName) ?? ''}${p1Duty?.name28 ? ` · 值日${asString(p1Duty.name28)}` : ''}`;

  svg.append(
    svgEl('text', { x: cx, y: cy - 16, class: 'suyao-core-title', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, centerTop),
    svgEl('text', { x: cx, y: cy + 4, class: 'suyao-core-sub', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, centerMid),
    svgEl('text', { x: cx, y: cy + 22, class: 'suyao-core-meta', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, centerSub),
  );

  const legend = el('div', { className: 'suyao-wheel-legend' });
  const legendItems: Array<{ cls: string; text: string }> = [
    { cls: 'is-natal', text: `${person2 ? (asString(person1.name) ?? '命主一') : '本命'}农历宿` },
    ...(person2 && p2LunarIdx !== undefined
      ? [{ cls: 'is-partner', text: `${asString(person2.name) ?? '命主二'}宿` }]
      : []),
    ...(!person2 && p1SiderealIdx !== undefined && p1SiderealIdx !== p1LunarIdx
      ? [{ cls: 'is-sidereal', text: '恒星对照宿' }]
      : []),
    ...(activeDutyIdx !== undefined ? [{ cls: 'is-duty', text: targetDay ? '目标值日宿' : '出生值日宿' }] : []),
  ];
  for (const item of legendItems) {
    legend.append(
      el('span', { className: 'suyao-legend-item' }, el('span', { className: `suyao-legend-dot ${item.cls}` }), el('span', { text: item.text })),
    );
  }

  section.append(svg, legend, detailBox);
  updateDetail(p1LunarIdx);
  return section;
}

function renderSingleCard(person: UnknownRecord) {
  const lunar = asRecord(person.lunarMansion);
  const sidereal = asRecord(person.siderealMansion);
  const weekday = asRecord(person.weekday);
  const duty = asRecord(person.dutyMansion);
  const lunarDate = asRecord(person.lunarDate);
  const match = Boolean(person.dualCaliberMatch);
  const clockProvided = person.clockProvided !== false;
  const lunarIdx = asNumber(lunar?.index27);
  const siderealIdx = asNumber(sidereal?.index27);
  const diffRaw =
    lunarIdx !== undefined && siderealIdx !== undefined
      ? (siderealIdx - lunarIdx + 27) % 27
      : undefined;
  const minDiff = diffRaw !== undefined ? Math.min(diffRaw, 27 - diffRaw) : undefined;
  const tags = asArray(person.specialDayTags).map(asString).filter((x): x is string => Boolean(x));

  const card = el('div', { className: 'wb-card suyao-person-card' });
  const title = `${asString(person.name) ?? '命主'} · ${asString(person.solarDate) ?? ''}`;
  const lunarText = lunarDate
    ? `农历${lunarDate.isLeapMonth ? '闰' : ''}${asNumber(lunarDate.effectiveMonth) ?? ''}月${asNumber(lunarDate.day) ?? ''}日`
    : '';
  const badgeText = match
    ? '农历与恒星同宿'
    : !clockProvided
      ? '农历查表为主 · 恒星正午估算'
      : `农历查表为主 · 恒星差 ${minDiff ?? 1} 宿`;
  const head = el(
    'div',
    { className: 'suyao-person-head' },
    el('strong', { text: title }),
    el('span', {
      className: `wb-badge ${match ? 'wb-badge-good' : 'wb-badge-neutral'}`,
      text: badgeText,
    }),
  );
  card.append(head);

  const grid = createMetaGrid([
    ['农历查表宿（主流）', lunar ? `${asString(lunar.fullName) ?? ''}（${asString(lunar.quadrant) ?? ''} · ${asString(lunar.category7) ?? ''}）` : undefined],
    ['恒星月亮真宿（对照）', sidereal ? `${asString(sidereal.fullName) ?? ''}（${asString(sidereal.nakshatraSanskrit) ?? ''} Pada ${asNumber(sidereal.pada) ?? ''}）` : undefined],
    ['本命七曜 / 出生值日', `${asString(weekday?.yaoName) ?? ''} · ${asString(duty?.name28) ?? ''}${duty?.isOxMansion ? `（归并${asString(duty.mergedName27) ?? ''}）` : ''}`],
    ['农历换算', lunarText || undefined],
    ['特殊日象', tags.join('、') || undefined],
  ]);
  if (grid) card.append(grid);
  if (!match) {
    card.append(
      el('div', {
        className: 'suyao-caliber-note',
        text: '传统宿曜以农历查表宿为准；天文月亮因变速与闰月常差 1 宿，属正常口径差异。',
      }),
    );
  }
  return card;
}

type SuyaoData = Awaited<ReturnType<typeof calculateSuyaoData>>;

function renderSuyaoCycles(timing: SuyaoData['timing'], natalIndex: number): HTMLElement {
  const card = el('section', { className: 'wb-card suyao-cycle-card', ariaLabel: '三九流年流月' });
  const head = el('div', { className: 'suyao-cycle-head' });
  const headTitle = el('strong', { text: '三九流年流月' });
  const headStatus = el('span', { className: 'board-chip' });
  head.append(headTitle, headStatus);

  const yearStrip = el('div', { className: 'suyao-cycle-strip', role: 'group', ariaLabel: '选择农历流年' });
  const monthStrip = el('div', { className: 'suyao-cycle-strip', role: 'group', ariaLabel: '选择农历流月' });
  const summary = el('div', { className: 'suyao-cycle-summary' });
  summary.setAttribute('aria-live', 'polite');

  const referenceYear = timing.year.lunarYear;
  const cycleStart = referenceYear - ((referenceYear - 2009) % 28 + 28) % 28;
  let selectedYear = referenceYear;
  let selectedMonth = timing.month.lunarMonth;

  const yearButtons = Array.from({ length: 28 }, (_, index) => {
    const year = cycleStart + index;
    const flow = calculateSuyaoYearFlow(year, natalIndex);
    const tone = polarityBadgeTone(flow.relation.polarity);
    return el(
      'button',
      {
        type: 'button',
        className: `suyao-cycle-btn${year === referenceYear ? ' is-today' : ''}`,
        onClick: () => {
          selectedYear = year;
          update();
        },
      },
      el('span', { className: 'suyao-cycle-time', text: `${year}年` }),
      el('strong', { className: 'suyao-cycle-mansion', text: flow.mansion.fullName }),
      el('span', { className: `suyao-cycle-tag is-${tone}`, text: `${flow.relation.relation} · ${flow.relation.distanceTier}` }),
    );
  });

  const buildMonthButton = (monthNum: number, mansionIdx: number) => {
    const rel = evaluateSanKuWithRyohan(mansionIdx - natalIndex, false);
    const tone = polarityBadgeTone(rel.polarity);
    return el(
      'button',
      {
        type: 'button',
        className: `suyao-cycle-btn${monthNum === timing.month.lunarMonth ? ' is-today' : ''}`,
        onClick: () => {
          selectedMonth = monthNum;
          update();
        },
      },
      el('span', { className: 'suyao-cycle-time', text: `${monthNum}月` }),
      el('strong', { className: 'suyao-cycle-mansion', text: SUYAO_27_MANSIONS[mansionIdx].fullName }),
      el('span', { className: `suyao-cycle-tag is-${tone}`, text: `${rel.relation} · ${rel.distanceTier}` }),
    );
  };

  const monthButtons = LUNAR_MONTH_MANSION_IDX.map((mansionIdx, index) => buildMonthButton(index + 1, mansionIdx));

  function update() {
    for (const [buttons, selected] of [[yearButtons, selectedYear - cycleStart], [monthButtons, selectedMonth - 1]] as const) {
      buttons.forEach((button, i) => {
        button.classList.toggle('is-selected', i === selected);
        button.setAttribute('aria-pressed', String(i === selected));
      });
    }
    const isReferenceMonth = selectedYear === referenceYear && selectedMonth === timing.month.lunarMonth;
    const year = calculateSuyaoYearFlow(selectedYear, natalIndex);
    const month = isReferenceMonth ? timing.month : calculateSuyaoMonthFlow(selectedYear, selectedMonth, natalIndex);

    headStatus.textContent = `${year.lunarYear}年 · ${month.isLeapMonth ? '闰' : ''}${month.lunarMonth}月${month.ryohan ? ' · 含凌犯' : ''}`;

    const yearStat = el(
      'div',
      { className: 'suyao-cycle-stat' },
      el('span', { className: 'suyao-cycle-stat-k', text: `${year.lunarYear} 流年值宿` }),
      el('strong', { className: 'suyao-cycle-stat-v', text: `${year.mansion.fullName} · ${year.relation.relation}（${year.relation.distanceTier}）` }),
      el('small', {
        className: 'suyao-cycle-stat-sub',
        text: `${year.mansion.quadrant} · ${year.mansion.category7}宿 · ${SANJIU_POLARITY_LABELS[year.relation.polarity]}`,
      }),
    );

    const monthStat = el(
      'div',
      { className: 'suyao-cycle-stat' },
      el('span', { className: 'suyao-cycle-stat-k', text: `${month.isLeapMonth ? '闰' : ''}${month.lunarMonth} 月值宿` }),
      el('strong', { className: 'suyao-cycle-stat-v', text: `${month.mansion.fullName} · ${month.relation.relation}（${month.relation.distanceTier}）` }),
      el('small', {
        className: 'suyao-cycle-stat-sub',
        text: `${month.mansion.quadrant} · ${month.mansion.category7}宿 · ${SANJIU_POLARITY_LABELS[month.relation.polarity]}`,
      }),
    );

    const ryohanText = month.ryohan
      ? `凌犯期：农历 ${month.ryohan.startLunarDay}–${month.ryohan.endLunarDay} 日，三九吉凶反转`
      : '本月无凌犯反转期';

    const refDayRel = isReferenceMonth ? timing.day.relation : undefined;
    const hasAlert = Boolean(month.ryohan || refDayRel?.rokugai || (isReferenceMonth && timing.day.isRyohan));
    const dayStat = el(
      'div',
      { className: `suyao-cycle-stat${hasAlert ? ' is-alert' : ''}` },
      el('span', { className: 'suyao-cycle-stat-k', text: isReferenceMonth ? '参考日与凌犯提示' : '凌犯期间提示' }),
      el('strong', {
        className: 'suyao-cycle-stat-v',
        text: isReferenceMonth
          ? `${timing.day.mansion.fullName} · ${SANJIU_POLARITY_LABELS[timing.day.relation.polarity]}`
          : month.ryohan
            ? `农历 ${month.ryohan.startLunarDay}–${month.ryohan.endLunarDay} 日凌犯`
            : '本月平稳无凌犯',
      }),
      el('small', {
        className: 'suyao-cycle-stat-sub',
        text: refDayRel?.rokugai ? `${ryohanText}｜六害${refDayRel.rokugai}：${refDayRel.note}` : ryohanText,
      }),
    );

    summary.replaceChildren(yearStat, monthStat, dayStat);
  }

  yearStrip.append(...yearButtons);
  monthStrip.append(...monthButtons);
  card.append(
    head,
    el('div', { className: 'suyao-cycle-row-label', text: '二十八年流年循环' }),
    yearStrip,
    el('div', { className: 'suyao-cycle-row-label', text: '农历十二月流月' }),
    monthStrip,
    summary,
  );
  update();

  requestAnimationFrame(() => {
    for (const strip of [yearStrip, monthStrip]) {
      const active = strip.querySelector<HTMLElement>('.is-selected');
      if (active) {
        strip.scrollLeft = Math.max(0, active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2);
      }
    }
  });
  return card;
}

function buildMansions28WheelSection(
  data: SuyaoData['mansions28'],
  people: Array<UnknownRecord | null | undefined>,
  dateLabel?: string,
): HTMLElement {
  const p1 = people[0];
  const p2 = people[1];
  const p1Name = asString(p1?.name) ?? (p2 ? '甲方' : '命主');
  const p2Name = asString(p2?.name) ?? '乙方';

  const p1DutyIdx = data.person1.duty.index28;
  const p1SunIdx = data.person1.astronomical.sun.mansion.index28;
  const p1MoonIdx = data.person1.astronomical.moon.mansion.index28;
  const p2DutyIdx = data.person2?.duty.index28;
  const targetDutyIdx = data.targetDuty.index28;

  const section = el('section', { className: 'suyao-wheel-card' });
  const cx = 210;
  const cy = 210;
  const rArc = 200;
  const rOut = 191;
  const rMid = 148;
  const rIn = 112;
  const rCore = 70;
  const stepDeg = 360 / 28;

  const svg = svgEl('svg', {
    class: 'suyao-wheel-svg',
    viewBox: '0 0 420 420',
    role: 'img',
    'aria-label': '中国传统二十八星宿演禽盘',
  });

  for (const q of QUADRANT28_RANGES) {
    const startDeg = q.startIdx * stepDeg - stepDeg / 2 + 1.1;
    const endDeg = (q.endIdx + 1) * stepDeg - stepDeg / 2 - 1.1;
    svg.append(
      svgEl('path', {
        d: buildArcPath(cx, cy, rArc, startDeg, endDeg),
        class: `suyao-quad-arc is-${q.cls}`,
      }),
    );
  }

  svg.append(
    svgEl('circle', { cx, cy, r: rOut, class: 'suyao-ring-outer' }),
    svgEl('circle', { cx, cy, r: rMid, class: 'suyao-ring-mid' }),
    svgEl('circle', { cx, cy, r: rIn, class: 'suyao-ring-inner' }),
    svgEl('circle', { cx, cy, r: rCore, class: 'suyao-ring-core' }),
  );

  if (p2DutyIdx !== undefined && p2DutyIdx !== p1DutyIdx) {
    const deg1 = p1DutyIdx * stepDeg;
    const deg2 = p2DutyIdx * stepDeg;
    const [x1, y1] = polarXY(cx, cy, rIn - 16, deg1);
    const [x2, y2] = polarXY(cx, cy, rIn - 16, deg2);
    svg.append(
      svgEl('path', {
        d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx} ${cy} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        class: 'suyao-synastry-chord',
      }),
    );
  }

  const sectorByIndex = new Map<number, SVGGElement>();
  const detailBox = el('div', { className: 'suyao-wheel-detail' });
  detailBox.setAttribute('aria-live', 'polite');

  const updateDetail = (idx: number) => {
    const m = TRADITIONAL_MANSIONS_28[idx];
    if (!m) return;
    for (const [sectorIdx, g] of sectorByIndex) {
      g.classList.toggle('is-selected', sectorIdx === idx);
    }

    const tags: string[] = [];
    if (idx === p1DutyIdx) tags.push(`${p1Name}出生值日`);
    if (p2DutyIdx !== undefined && idx === p2DutyIdx) tags.push(`${p2Name}出生值日`);
    if (p2DutyIdx === undefined && idx === p1SunIdx) tags.push(`太阳距星（${data.person1.astronomical.sun.degreeInMansion.toFixed(1)}°）`);
    if (p2DutyIdx === undefined && idx === p1MoonIdx) tags.push(`月亮距星（${data.person1.astronomical.moon.degreeInMansion.toFixed(1)}°）`);
    if (idx === targetDutyIdx) tags.push(dateLabel ? `${dateLabel}值日` : '参考日值日');
    if (m.name === '牛') tags.push('二十八宿含牛位');

    const luckCls = m.luck === '吉' ? 'suyao-luck-pill is-good' : 'suyao-luck-pill is-bad';
    detailBox.replaceChildren(
      el(
        'div',
        { className: 'suyao-wheel-detail-head' },
        el('strong', { className: 'suyao-wheel-detail-title', text: m.fullName }),
        el('span', { className: luckCls, text: `${m.luck}宿` }),
        el('span', {
          className: 'suyao-wheel-detail-sub',
          text: `${m.quadrant} · ${m.yaoName}${m.planet} · 禽${m.animal}属${m.animalElement}`,
        }),
      ),
      tags.length > 0
        ? el(
            'div',
            { className: 'suyao-wheel-detail-tags' },
            ...tags.map((text, bIdx) =>
              el('span', { className: `board-chip${bIdx === 0 ? ' is-accent' : ''}`, text }),
            ),
          )
        : '',
      el('div', {
        className: 'suyao-wheel-detail-text',
        text: `择日象意：${m.dateSelectionImage}`,
      }),
    );
  };

  for (const m of TRADITIONAL_MANSIONS_28) {
    const idx = m.index28;
    const centerDeg = idx * stepDeg;
    const startDeg = centerDeg - stepDeg / 2;
    const endDeg = centerDeg + stepDeg / 2;
    const isP1Duty = idx === p1DutyIdx;
    const isP2Duty = p2DutyIdx !== undefined && idx === p2DutyIdx;
    const isSun = p2DutyIdx === undefined && idx === p1SunIdx;
    const isMoon = p2DutyIdx === undefined && idx === p1MoonIdx;
    const isTarget = idx === targetDutyIdx;

    const g = svgEl('g', {
      class: [
        'suyao-sector',
        isP1Duty ? 'is-natal' : '',
        isP2Duty ? 'is-partner' : '',
        isTarget ? 'is-duty' : '',
        m.name === '牛' ? 'is-ox' : '',
      ]
        .filter(Boolean)
        .join(' '),
      tabindex: '0',
      role: 'button',
      'aria-label': `${m.fullName}（${m.quadrant}）`,
    });

    g.append(
      svgEl('path', {
        d: buildWedgePath(cx, cy, rIn, rOut, startDeg, endDeg),
        class: 'suyao-sector-wedge',
      }),
    );

    const [sx1, sy1] = polarXY(cx, cy, rIn, startDeg);
    const [sx2, sy2] = polarXY(cx, cy, rOut, startDeg);
    g.append(
      svgEl('line', {
        x1: sx1.toFixed(1),
        y1: sy1.toFixed(1),
        x2: sx2.toFixed(1),
        y2: sy2.toFixed(1),
        class: 'suyao-spoke',
      }),
    );

    const [tx, ty] = polarXY(cx, cy, (rOut + rMid) / 2, centerDeg);
    const quadCls = QUADRANT28_CLASS[m.quadrant];
    g.append(
      svgEl(
        'text',
        {
          x: tx.toFixed(1),
          y: ty.toFixed(1),
          class: `suyao-mansion-name is-28 is-${quadCls}`,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
        },
        m.name,
      ),
    );

    const [ax, ay] = polarXY(cx, cy, (rMid + rIn) / 2, centerDeg);
    g.append(
      svgEl(
        'text',
        {
          x: ax.toFixed(1),
          y: ay.toFixed(1),
          class: `suyao-role-char is-28${isP1Duty ? ' is-self' : ''}`,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
        },
        m.animal,
      ),
    );

    const markerClasses: string[] = [];
    if (isP1Duty) markerClasses.push('is-natal');
    if (isP2Duty) markerClasses.push('is-partner');
    if (isSun) markerClasses.push('is-sun');
    if (isMoon) markerClasses.push('is-moon');
    if (isTarget) markerClasses.push('is-duty');
    appendSectorMarkers(g, cx, cy, rIn - 8, centerDeg, markerClasses);

    g.addEventListener('click', () => updateDetail(idx));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        updateDetail(idx);
      }
    });
    sectorByIndex.set(idx, g);
    svg.append(g);
  }

  const centerTop = data.pair
    ? `${data.pair.quadrantRelation}`
    : data.person1.duty.fullName;
  const centerMid = data.pair
    ? `禽${data.pair.animalRelation} · 七曜${data.pair.yaoRelation}`
    : `${data.person1.duty.quadrant} · ${data.person1.duty.luck}`;
  const centerSub = data.pair
    ? `${data.pair.person1.name}宿 ↔ ${data.pair.person2.name}宿`
    : `${data.person1.duty.yaoName}${data.person1.duty.planet} · 禽属${data.person1.duty.animalElement}`;

  svg.append(
    svgEl('text', { x: cx, y: cy - 16, class: 'suyao-core-title', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, centerTop),
    svgEl('text', { x: cx, y: cy + 4, class: 'suyao-core-sub', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, centerMid),
    svgEl('text', { x: cx, y: cy + 22, class: 'suyao-core-meta', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, centerSub),
  );

  const legend = el('div', { className: 'suyao-wheel-legend' });
  const legendItems: Array<{ cls: string; text: string }> = [
    { cls: 'is-natal', text: `${p2 ? p1Name : '出生'}值日宿` },
    ...(p2DutyIdx !== undefined ? [{ cls: 'is-partner', text: `${p2Name}值日宿` }] : []),
    ...(p2DutyIdx === undefined ? [{ cls: 'is-sun', text: '太阳距星宿' }, { cls: 'is-moon', text: '月亮距星宿' }] : []),
    { cls: 'is-duty', text: dateLabel ? `${dateLabel}值日` : '参考日值日' },
  ];
  for (const item of legendItems) {
    legend.append(
      el('span', { className: 'suyao-legend-item' }, el('span', { className: `suyao-legend-dot ${item.cls}` }), el('span', { text: item.text })),
    );
  }

  section.append(svg, legend, detailBox);
  updateDetail(p1DutyIdx);
  return section;
}

function renderMansions28InfoCol(
  data: SuyaoData['mansions28'],
  people: Array<UnknownRecord | null | undefined>,
  dateLabel?: string,
): HTMLElement {
  const infoCol = el('div', { className: 'suyao-info-col' });
  const cardsWrap = el('div', { className: 'suyao-cards-wrap' });

  if (data.pair) {
    const pairCard = el('div', { className: 'wb-card suyao-person-card' });
    pairCard.append(
      el(
        'div',
        { className: 'suyao-person-head' },
        el('strong', { text: '双人演禽合参' }),
        el('span', {
          className: `wb-badge ${data.pair.yaoSupports ? 'wb-badge-good' : 'wb-badge-neutral'}`,
          text: `${data.pair.quadrantRelation} · 七曜${data.pair.yaoRelation}`,
        }),
      ),
      createMetaGrid([
        ['双方值日星宿', `${data.pair.person1.fullName} × ${data.pair.person2.fullName}`],
        ['演禽五行生克', `${data.pair.person1.animal}（${data.pair.person1.animalElement}）与 ${data.pair.person2.animal}（${data.pair.person2.animalElement}）：${data.pair.animalRelation}`],
        ['四象方位与七曜', `${data.pair.quadrantRelation}｜${data.pair.person1.yaoName}与${data.pair.person2.yaoName}：${data.pair.yaoRelation}`],
      ]) ?? '',
    );
    cardsWrap.append(pairCard);
  }

  const natalList = [data.person1, data.person2];
  natalList.forEach((natal, index) => {
    if (!natal) return;
    const person = people[index];
    const name = asString(person?.name) ?? (data.person2 ? (index === 0 ? '甲方' : '乙方') : '命主');
    const { sun, moon } = natal.astronomical;
    const duty = natal.duty;
    const luckClass = duty.luck === '吉' ? 'wb-badge-good' : 'suyao-luck-pill is-bad';
    const card = el('div', { className: 'wb-card suyao-person-card' });
    card.append(
      el(
        'div',
        { className: 'suyao-person-head' },
        el('strong', { text: `${name} · 出生值日 ${duty.fullName}` }),
        el('span', { className: duty.luck === '吉' ? `wb-badge ${luckClass}` : luckClass, text: `${duty.quadrant} · ${duty.luck}` }),
      ),
      createMetaGrid([
        ['值日七曜与演禽', `${duty.yaoName}（${duty.planet}）｜禽${duty.animal}属${duty.animalElement}`],
        ['太阳距星宿位', `${sun.mansion.fullName} ${sun.degreeInMansion.toFixed(2)}°`],
        ['月亮距星宿位', `${moon.mansion.fullName} ${moon.degreeInMansion.toFixed(2)}°${person?.clockProvided ? '' : '（正午估算）'}`],
        ['择日象意', duty.dateSelectionImage],
      ]) ?? '',
    );
    cardsWrap.append(card);
  });

  const targetDuty = data.targetDuty;
  const targetCard = el('div', { className: 'wb-card suyao-person-card' });
  targetCard.append(
    el(
      'div',
      { className: 'suyao-person-head' },
      el('strong', { text: `${dateLabel ? `${dateLabel} 值日` : '参考日值日'} · ${targetDuty.fullName}` }),
      el('span', {
        className: targetDuty.luck === '吉' ? 'wb-badge wb-badge-good' : 'suyao-luck-pill is-bad',
        text: `${targetDuty.quadrant} · ${targetDuty.luck}`,
      }),
    ),
    createMetaGrid([
      ['七曜与演禽', `${targetDuty.yaoName}（${targetDuty.planet}）｜禽${targetDuty.animal}属${targetDuty.animalElement}`],
      ['传统择日象意', targetDuty.dateSelectionImage],
    ]) ?? '',
  );
  cardsWrap.append(targetCard);

  infoCol.append(cardsWrap);
  return infoCol;
}

export function renderSuyaoBoard(container: HTMLElement, value: unknown): boolean {
  const data = unwrapBoardData(value);
  if (!data || !data.person1) return false;

  const person1 = asRecord(data.person1);
  if (!person1) return false;
  const person2 = asRecord(data.person2);
  const synastry = asRecord(data.synastry);
  const targetDay = asRecord(data.targetDay);

  const shell = el('div', { className: 'wb-shell suyao-board-shell' });
  const lunarRel = asRecord(synastry?.lunarRelation);
  const siderealRel = asRecord(synastry?.siderealRelation);

  shell.append(
    createBoardHeader(
      '宿曜占星 · 二十七宿与二十八星宿',
      person2 ? '三九秘法与演禽合参' : '东亚宿曜与传统演禽对照',
      [
        ...(lunarRel
          ? [{ text: `农历：${asString(lunarRel.distance) ?? ''}${asString(lunarRel.relationType) ?? ''}`, tone: 'accent' as const }]
          : []),
        ...(siderealRel
          ? [{ text: `恒星：${asString(siderealRel.distance) ?? ''}${asString(siderealRel.relationType) ?? ''}`, tone: 'good' as const }]
          : []),
      ],
    ),
  );

  const view27 = el('div', { className: 'suyao-system-view' });
  const wheel = buildSuyaoWheelSection(person1, person2 ?? undefined, synastry ?? undefined, targetDay ?? undefined);
  const infoCol = el('div', { className: 'suyao-info-col' });

  if (synastry && lunarRel && siderealRel) {
    const relGrid = createMetaGrid([
      ['农历口径判定', asString(lunarRel.directionSummary)],
      ['恒星口径判定', asString(siderealRel.directionSummary)],
      ['关系基调', asString(lunarRel.classicalNote)],
    ]);
    if (relGrid) infoCol.append(relGrid);
  }

  const cardsWrap = el('div', { className: 'suyao-cards-wrap' });
  cardsWrap.append(renderSingleCard(person1));
  if (person2) cardsWrap.append(renderSingleCard(person2));
  infoCol.append(cardsWrap);

  if (targetDay) {
    const tDuty = asRecord(targetDay.dutyMansion);
    const tRelL = asRecord(targetDay.relationToLunarNatal);
    const tRelS = asRecord(targetDay.relationToSiderealNatal);
    const tGrid = createMetaGrid([
      [`目标日（${asString(targetDay.date) ?? ''}）`, `${asString(asRecord(targetDay.weekday)?.yaoName) ?? ''} · ${asString(tDuty?.name28) ?? ''}`],
      ['对农历本命宿', asString(tRelL?.directionSummary)],
      ['对恒星本命宿', asString(tRelS?.directionSummary)],
    ]);
    if (tGrid) infoCol.append(tGrid);
  }

  if (wheel) {
    const layout = el('div', { className: 'suyao-layout' });
    layout.append(wheel, infoCol);
    view27.append(layout);
  } else {
    view27.append(infoCol);
  }

  const natalIndex = asNumber(asRecord(person1.lunarMansion)?.index27);
  const timing = asRecord(data.timing) ? (data.timing as SuyaoData['timing']) : undefined;
  if (timing && natalIndex !== undefined) {
    view27.append(renderSuyaoCycles(timing, natalIndex));
  }

  const mansions28Data = asRecord(data.mansions28) ? (data.mansions28 as SuyaoData['mansions28']) : undefined;
  if (mansions28Data) {
    const ref = timing?.referenceDate;
    const dateLabel = ref ? `${ref.year}年${ref.month}月${ref.day}日` : undefined;
    const view28 = el('div', { className: 'suyao-system-view' });
    view28.hidden = true;
    const layout28 = el('div', { className: 'suyao-layout' });
    layout28.append(
      buildMansions28WheelSection(mansions28Data, [person1, person2], dateLabel),
      renderMansions28InfoCol(mansions28Data, [person1, person2], dateLabel),
    );
    view28.append(layout28);

    const tabsBar = el('div', { className: 'suyao-mode-tabs', role: 'tablist', ariaLabel: '宿曜体系视图切换' });
    const btn27 = el('button', {
      type: 'button',
      className: 'suyao-mode-tab is-active',
      role: 'tab',
      text: '二十七宿 · 宿曜三九',
    });
    btn27.setAttribute('aria-selected', 'true');
    const btn28 = el('button', {
      type: 'button',
      className: 'suyao-mode-tab',
      role: 'tab',
      text: '二十八星宿 · 传统演禽',
    });
    btn28.setAttribute('aria-selected', 'false');

    const switchMode = (target: '27' | '28') => {
      const show27 = target === '27';
      view27.hidden = !show27;
      view28.hidden = show27;
      btn27.classList.toggle('is-active', show27);
      btn27.setAttribute('aria-selected', String(show27));
      btn28.classList.toggle('is-active', !show27);
      btn28.setAttribute('aria-selected', String(!show27));
    };

    btn27.addEventListener('click', () => switchMode('27'));
    btn28.addEventListener('click', () => switchMode('28'));
    tabsBar.append(btn27, btn28);
    shell.append(tabsBar, view27, view28);
  } else {
    shell.append(view27);
  }

  container.replaceChildren(shell);
  container.hidden = false;
  return true;
}
