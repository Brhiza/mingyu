import { polarXY } from './wheel-svg';
import type { BoardFrameScheduler } from './disposer';
import { qizhengAnnualMinorLimit, resolveDongweiMajorLimit, type QizhengMajorLimit } from '../systems/qizheng/time-lords';
import { qizhengStarName } from '../systems/qizheng/tradition';
import type { QizhengMansionBoundary } from '../systems/qizheng/mansions';
import { createTermChipsBar } from './shared';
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

const SIGN_BRANCHES = ['戌', '酉', '申', '未', '午', '巳', '辰', '卯', '寅', '丑', '子', '亥'] as const;

const MANSION_QUADRANT: Record<string, 'east' | 'north' | 'west' | 'south'> = {
  角: 'east', 亢: 'east', 氐: 'east', 房: 'east', 心: 'east', 尾: 'east', 箕: 'east',
  斗: 'north', 牛: 'north', 女: 'north', 虚: 'north', 危: 'north', 室: 'north', 壁: 'north',
  奎: 'west', 娄: 'west', 胃: 'west', 昴: 'west', 毕: 'west', 觜: 'west', 参: 'west',
  井: 'south', 鬼: 'south', 柳: 'south', 星: 'south', 张: 'south', 翼: 'south', 轸: 'south',
};

function buildQizhengWheel(
  stars: UnknownRecord[],
  twelvePalaces: UnknownRecord[],
  mansionBoundaries: UnknownRecord[],
  mingGong: number | undefined,
  shenGong: number | undefined,
  mingZhu: string | undefined,
  mingDu: UnknownRecord | undefined,
  sect: string | undefined,
  moonName: string | undefined,
  roleSets: { en: Set<string>; nan: Set<string>; yong: Set<string>; chou: Set<string> },
): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 440 440',
    class: 'qz-svg',
    role: 'img',
    'aria-label': '七政四余二十八宿十二宫星盘',
  });

  const cx = 220;
  const cy = 220;
  const rMansionOuter = 208;
  const rOuter = 178;
  const rMid = 142;
  const rInner = 104;
  const rCore = 52;

  // Concentric rings
  svg.append(
    svgEl('circle', { cx, cy, r: rMansionOuter, class: 'qz-ring-mansion' }),
    svgEl('circle', { cx, cy, r: rOuter, class: 'qz-ring-outer' }),
    svgEl('circle', { cx, cy, r: rMid, class: 'qz-ring-mid' }),
    svgEl('circle', { cx, cy, r: rInner, class: 'qz-ring-inner' }),
    svgEl('circle', { cx, cy, r: rCore, class: 'qz-ring-core' }),
  );

  // Outer Layer: 28 Mansions (二十八宿精确刻度环)
  const mansionEntries: Array<{ lon: number; width: number; name: string; labelLon: number }> = [];
  for (const m of mansionBoundaries) {
    const lon = asNumber(m.longitude);
    const width = asNumber(m.widthDegrees);
    const name = asString(m.mansion) ?? '';
    if (lon === undefined || width === undefined || !name) continue;
    const [x1, y1] = polarXY(cx, cy, rOuter, lon);
    const [x2, y2] = polarXY(cx, cy, rMansionOuter, lon);
    svg.append(svgEl('line', { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1), class: 'qz-mansion-spoke' }));
    mansionEntries.push({ lon, width, name, labelLon: (lon + width / 2) % 360 });
  }

  mansionEntries.sort((a, b) => a.labelLon - b.labelLon);
  const minSep = 7.2;
  for (let pass = 0; pass < 3; pass += 1) {
    for (let i = 0; i < mansionEntries.length; i += 1) {
      const nextIdx = (i + 1) % mansionEntries.length;
      const cur = mansionEntries[i]!;
      const nxt = mansionEntries[nextIdx]!;
      const diff = (nxt.labelLon - cur.labelLon + 360) % 360;
      if (diff < minSep) {
        const push = (minSep - diff) / 2;
        cur.labelLon = (cur.labelLon - push + 360) % 360;
        nxt.labelLon = (nxt.labelLon + push) % 360;
      }
    }
  }

  for (const entry of mansionEntries) {
    const [mx, my] = polarXY(cx, cy, (rOuter + rMansionOuter) / 2, entry.labelLon);
    const quad = MANSION_QUADRANT[entry.name] ?? 'east';
    const label = svgEl('text', {
      x: mx.toFixed(1),
      y: my.toFixed(1),
      class: `qz-mansion-text is-quad-${quad}`,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
    });
    label.textContent = entry.name;
    svg.append(label);
  }

  // Middle Layer: 12 Branches & 12 Palaces
  const palaceBySign = new Map<number, UnknownRecord>();
  for (const p of twelvePalaces) {
    const idx = asNumber(p.signIndex);
    if (idx !== undefined) palaceBySign.set(idx, p);
  }

  for (let i = 0; i < 12; i += 1) {
    const startDeg = i * 30;
    const midDeg = startDeg + 15;
    const [x1, y1] = polarXY(cx, cy, rInner, startDeg);
    const [x2, y2] = polarXY(cx, cy, rOuter, startDeg);
    svg.append(svgEl('line', { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1), class: 'qz-spoke' }));

    const pInfo = palaceBySign.get(i);
    const branch = asString(pInfo?.signBranch) ?? SIGN_BRANCHES[i];
    const palaceName = asString(pInfo?.palace) ?? '';
    const isMing = mingGong === i;
    const isShen = shenGong === i;

    const [bx, by] = polarXY(cx, cy, (rOuter + rMid) / 2, midDeg);
    const branchLabel = svgEl('text', {
      x: bx.toFixed(1),
      y: by.toFixed(1),
      class: `qz-branch-text${isMing ? ' is-ming' : ''}`,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
    });
    branchLabel.textContent = branch;
    svg.append(branchLabel);

    if (palaceName) {
      const [px, py] = polarXY(cx, cy, (rMid + rInner) / 2, midDeg);
      const palLabel = svgEl('text', {
        x: px.toFixed(1),
        y: py.toFixed(1),
        class: `qz-palace-text${isMing ? ' is-ming' : isShen ? ' is-shen' : ''}`,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      });
      palLabel.textContent = palaceName;
      svg.append(palLabel);
    }
  }

  // 命度指针
  const mingDuLon = asNumber(mingDu?.longitude);
  if (mingDuLon !== undefined) {
    const [mx1, my1] = polarXY(cx, cy, rCore, mingDuLon);
    const [mx2, my2] = polarXY(cx, cy, rMansionOuter, mingDuLon);
    svg.append(
      svgEl('line', {
        x1: mx1.toFixed(1),
        y1: my1.toFixed(1),
        x2: mx2.toFixed(1),
        y2: my2.toFixed(1),
        class: 'qz-mingdu-ray',
      }),
    );
  }

  // Inner Layer: 11 Stars colored by 恩/难/用/仇
  const sortedStars = [...stars]
    .map((s) => {
      const lon = ((asNumber(s.longitude) ?? 0) % 360 + 360) % 360;
      return { raw: s, lon, angle: lon };
    })
    .sort((a, b) => a.lon - b.lon);

  // Relax labels in both directions along the shortest arc, including across 0°.
  for (let pass = 0; pass < 100; pass += 1) {
    let moved = false;
    for (const [index, star] of sortedStars.entries()) {
      for (let i = index + 1; i < sortedStars.length; i += 1) {
        const other = sortedStars[i]!;
        const delta = (other.angle - star.angle + 540) % 360 - 180;
        const overlap = 14 - Math.abs(delta);
        if (overlap < 0.01) continue;
        const push = (delta < 0 ? -overlap : overlap) / 2;
        star.angle = (star.angle - push + 360) % 360;
        other.angle = (other.angle + push + 360) % 360;
        moved = true;
      }
    }
    if (!moved) break;
  }

  for (const item of sortedStars) {
    const fullName = asString(item.raw.name) ?? '';
    const key = asString(item.raw.key) ?? fullName.slice(0, 1) ?? '星';
    const retro = item.raw.retrograde === true;
    const [sx, sy] = polarXY(cx, cy, 78, item.angle);
    const [dotX, dotY] = polarXY(cx, cy, rInner - 3, item.lon);

    const roleName = qizhengStarName(fullName) ?? fullName;
    const roleClass = roleSets.en.has(roleName)
      ? 'is-en'
      : roleSets.nan.has(roleName)
        ? 'is-nan'
        : roleSets.yong.has(roleName)
          ? 'is-yong'
          : roleSets.chou.has(roleName)
            ? 'is-chou'
            : '';

    svg.append(
      svgEl('circle', {
        cx: dotX.toFixed(1),
        cy: dotY.toFixed(1),
        r: 2.8,
        class: `qz-star-dot ${roleClass}`.trim(),
      }),
    );

    const starText = svgEl('text', {
      x: sx.toFixed(1),
      y: sy.toFixed(1),
      class: `qz-star-text ${roleClass}${retro ? ' is-retro' : ''}`.trim(),
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
    });
    const titleEl = svgEl('title');
    titleEl.textContent = `${fullName}${retro ? ' 逆行' : ''} · ${asString(item.raw.signBranch) ?? ''} ${asString(item.raw.palace) ?? ''} · ${asString(item.raw.xiu) ?? ''}宿${asNumber(item.raw.xiuDegree)?.toFixed(1) ?? ''}°`;
    starText.append(titleEl);
    starText.append(document.createTextNode(retro ? `${key}℞` : key));
    svg.append(starText);
  }

  // Center core text
  const c1 = svgEl('text', { x: cx, y: cy - 12, class: 'qz-core-title', 'text-anchor': 'middle' });
  c1.textContent = mingZhu ? `命主 ${mingZhu}` : '七政四余';
  const c2 = svgEl('text', { x: cx, y: cy + 6, class: 'qz-core-sub', 'text-anchor': 'middle' });
  c2.textContent = sect ?? '';
  const c3 = svgEl('text', { x: cx, y: cy + 22, class: 'qz-core-sub', 'text-anchor': 'middle' });
  c3.textContent = mingDu && asString(mingDu.xiu) ? `命度 ${asString(mingDu.xiu)}宿` : moonName ?? '';
  svg.append(c1, c2, c3);

  return svg;
}

function buildQizhengFortuneCard(data: UnknownRecord, twelvePalaces: UnknownRecord[], scheduleFrame: BoardFrameScheduler) {
  const timeLords = asRecord(data.timeLords);
  const birthYear = asNumber(asRecord(asRecord(data.input)?.birth)?.year);
  const birthGanZhi = asString(asRecord(asRecord(data.shensha)?.basis)?.yearGanZhi);
  const mingDegree = asNumber(timeLords?.mingDegree);
  const cycleYears = asNumber(timeLords?.totalCycleYears);
  // 来自同一排盘结果的宫位、宿界与大限数据。
  const limits = asArray(timeLords?.majorLimits) as QizhengMajorLimit[];
  const boundaries = asArray(data.mansionBoundaries) as QizhengMansionBoundary[];
  const palaces = twelvePalaces.flatMap((item) => {
    const palace = asString(item.palace), signIndex = asNumber(item.signIndex), signBranch = asString(item.signBranch);
    return palace && signIndex !== undefined && signBranch ? [{ palace, signIndex, signBranch }] : [];
  });
  if (birthYear === undefined || !birthGanZhi || mingDegree === undefined || !cycleYears ||
    limits.length !== 12 || boundaries.length !== 28 || palaces.length !== 12) return;

  const current = asRecord(timeLords?.currentMajorLimit);
  const currentYear = asNumber(asRecord(asRecord(data.flowing)?.time)?.flowYear);
  const currentAge = currentYear === undefined ? undefined : asNumber(timeLords?.nominalAge);
  const cycle = asNumber(timeLords?.cycleNumber) ?? 1;
  const cycleOffset = (cycle - 1) * cycleYears;
  const currentIndex = limits.findIndex((limit) => limit.signIndex === asNumber(current?.signIndex));
  let selectedIndex = Math.max(0, currentIndex);
  let selectedAge = currentAge ?? 1;

  const card = el('section', 'bazi-fortune-card');
  const title = cycle > 1 ? `洞微大限 · 第${cycle}轮` : '洞微大限';
  card.setAttribute('aria-label', title);
  const details = el('div', 'bazi-fortune-detail');
  details.setAttribute('aria-live', 'polite');

  function stripRow(label: string) {
    const row = el('div', 'bazi-fortune-row');
    const strip = el('div', 'bazi-fortune-strip');
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', label);
    row.append(el('div', 'bazi-fortune-row-title', label), strip);
    card.append(row);
    return strip;
  }
  const majorStrip = stripRow(title);
  const yearStrip = stripRow('小限年份对照');
  card.append(details);

  function choice(strip: HTMLElement, title: string, subtitle: string, isCurrent: boolean, select: () => void) {
    const button = el('button', `bazi-fortune-item${isCurrent ? ' is-today' : ''}`);
    button.type = 'button';
    button.style.cssText = 'flex-basis: 76px;';
    button.append(el('span', 'bazi-fortune-top', title), el('span', 'bazi-fortune-sub', subtitle));
    button.addEventListener('click', select);
    strip.append(button);
    return button;
  }
  function highlight(buttons: readonly HTMLButtonElement[], selected: number) {
    buttons.forEach((button, index) => {
      button.classList.toggle('is-selected', index === selected);
      button.setAttribute('aria-pressed', String(index === selected));
    });
  }
  const firstAge = (limit: QizhengMajorLimit) => Math.ceil(cycleOffset + limit.startAge + 1);
  const hasBirthdayMinorLimit = Boolean(
    asString(timeLords?.minorLimitBasis) ||
      asNumber(asRecord(timeLords?.currentMinorLimit)?.completedAge) !== undefined,
  );
  function minorAt(age: number) {
    const annual = qizhengAnnualMinorLimit(palaces, birthYear!, birthGanZhi!, birthYear! + age - 1);
    const reference = age === currentAge ? asRecord(timeLords?.currentMinorLimit) : undefined;
    return {
      palace: asString(reference?.palace) ?? annual.palace,
      signBranch: asString(reference?.signBranch) ?? annual.signBranch,
      basis: reference && hasBirthdayMinorLimit ? '生日小限' : '立春年支对照',
    };
  }
  function showYear() {
    const limit = resolveDongweiMajorLimit(limits, mingDegree!, boundaries, selectedAge);
    const minor = minorAt(selectedAge);
    details.textContent = `${birthYear! + selectedAge - 1}年 · 虚岁${selectedAge} · ${minor.basis}${minor.signBranch}${minor.palace} · 限度${limit.limitXiu}${limit.limitXiuDegree.toFixed(1)}° · ${qizhengStarName(limit.limitDuZhu) ?? limit.limitDuZhu}`;
  }
  function showYears() {
    const limit = limits[selectedIndex];
    const start = firstAge(limit);
    yearStrip.replaceChildren();
    const buttons: HTMLButtonElement[] = [];
    for (let age = start; age < Math.ceil(cycleOffset + limit.endAge + 1); age += 1) {
      const minor = minorAt(age);
      buttons.push(choice(yearStrip, `${birthYear! + age - 1}年`, `${minor.signBranch}${minor.palace}`, age === currentAge, () => {
        selectedAge = age;
        highlight(buttons, age - start);
        showYear();
      }));
    }
    const selected = selectedAge - start;
    highlight(buttons, selected);
    scheduleFrame(card, () => {
      majorStrip.scrollLeft = majorButtons[selectedIndex]?.offsetLeft ?? 0;
      yearStrip.scrollLeft = buttons[selected]?.offsetLeft ?? 0;
    });
    showYear();
  }
  const majorButtons = limits.map((limit, index) => {
    const start = Number((limit.startNominalAge + cycleOffset).toFixed(1));
    const end = Number((limit.endNominalAge + cycleOffset).toFixed(1));
    return choice(majorStrip, `${limit.signBranch}${limit.palace}`, `${start}–${end}岁`, currentYear !== undefined && index === currentIndex, () => {
      if (selectedIndex === index) return;
      selectedIndex = index;
      selectedAge = index === currentIndex && currentAge !== undefined ? currentAge : firstAge(limit);
      highlight(majorButtons, index);
      showYears();
    });
  });
  highlight(majorButtons, selectedIndex);
  showYears();
  return card;
}

export function renderQizhengBoard(
  container: HTMLElement, _method: string, rawData: unknown,
  scheduleFrame: BoardFrameScheduler = (_, draw) => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(draw); },
): boolean {
  const data = asRecord(rawData);
  if (!data) return false;

  const stars = asArray(data.stars).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const twelvePalaces = asArray(data.twelvePalaces).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (stars.length === 0 && twelvePalaces.length === 0) return false;

  const mansionBoundaries = asArray(data.mansionBoundaries).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const mingGong = asNumber(data.mingGong);
  const shenGong = asNumber(data.shenGong);
  const mingZhu = asString(data.mingZhu);
  const mingDu = asRecord(data.mingDu);
  const enNan = asRecord(data.enNan);
  const moonPhase = asRecord(data.moonPhase);
  const illumination = asRecord(data.illumination);
  const sect = asString(enNan?.sect);
  const moonName = asString(moonPhase?.eightPhaseName);

  const mingPalaceObj = twelvePalaces.find((p) => asNumber(p.signIndex) === mingGong);
  const shenPalaceObj = twelvePalaces.find((p) => asNumber(p.signIndex) === shenGong);

  const enSet = new Set(asArray(enNan?.enStars).map(asString).filter((x): x is string => Boolean(x)));
  const nanSet = new Set(asArray(enNan?.nanStars).map(asString).filter((x): x is string => Boolean(x)));
  const chouSet = new Set(asArray(enNan?.chouStars).map(asString).filter((x): x is string => Boolean(x)));
  const yongSet = new Set(asArray(enNan?.yongStars).map(asString).filter((x): x is string => Boolean(x)));

  const badges: Array<{ text: string; tone?: 'accent' | 'neutral' | 'good' | 'warn' }> = [];
  if (sect) badges.push({ text: sect, tone: 'neutral' });
  if (mingZhu) badges.push({ text: `命主 ${mingZhu}`, tone: 'accent' });
  if (mingPalaceObj && asString(mingPalaceObj.signBranch)) {
    badges.push({ text: `命宫 ${asString(mingPalaceObj.signBranch)}`, tone: 'good' });
  }
  if (shenPalaceObj && asString(shenPalaceObj.signBranch)) {
    badges.push({ text: `身宫 ${asString(shenPalaceObj.signBranch)}`, tone: 'neutral' });
  }
  if (mingDu && asString(mingDu.xiu)) {
    badges.push({ text: `命度 ${asString(mingDu.xiu)}宿${asNumber(mingDu.xiuDegree)?.toFixed(1) ?? ''}°`, tone: 'accent' });
  }
  if (moonName) badges.push({ text: moonName, tone: 'neutral' });

  container.append(createBoardHeader('七政四余星盘', asString(enNan?.sectSummary), badges));

  // Main layout: 440x440 SVG wheel + Star Palace Table
  const mainGrid = el('div', 'qz-main-grid');
  const wheelBox = el('div', 'qz-wheel-box');
  wheelBox.append(
    buildQizhengWheel(stars, twelvePalaces, mansionBoundaries, mingGong, shenGong, mingZhu, mingDu, sect, moonName, {
      en: enSet,
      nan: nanSet,
      yong: yongSet,
      chou: chouSet,
    }),
  );
  mainGrid.append(wheelBox);

  const starTableWrap = el('div', 'qz-table-wrap');
  const table = el('table', 'qz-table');
  const thead = el('thead');
  const headRow = el('tr');
  for (const h of ['星曜', '宫位', '宿度', '庙旺', '恩难']) {
    headRow.append(el('th', undefined, h));
  }
  thead.append(headRow);
  table.append(thead);

  const tbody = el('tbody');
  for (const s of stars) {
    const name = asString(s.name) ?? '—';
    const branch = asString(s.signBranch) ?? '';
    const palace = asString(s.palace) ?? '';
    const xiu = asString(s.xiu) ?? '';
    const xiuDeg = asNumber(s.xiuDegree);
    const dignity = asString(s.dignity) ?? '平';
    const retro = s.retrograde === true;

    let role = '—';
    const roleName = qizhengStarName(name) ?? name;
    if (enSet.has(roleName)) role = '恩星';
    else if (nanSet.has(roleName)) role = '难星';
    else if (chouSet.has(roleName)) role = '仇星';
    else if (yongSet.has(roleName)) role = '用星';

    const tr = el('tr');
    tr.append(el('td', 'qz-td-star', `${name}${retro ? ' ℞' : ''}`));
    tr.append(el('td', undefined, `${branch} · ${palace}`));
    tr.append(el('td', 'qz-td-mono', xiu ? `${xiu}${xiuDeg !== undefined ? ` ${xiuDeg.toFixed(1)}°` : ''}` : '—'));
    tr.append(el('td', undefined, dignity));
    tr.append(el('td', role === '恩星' ? 'qz-role-good' : role === '难星' ? 'qz-role-warn' : undefined, role));
    tbody.append(tr);
  }
  table.append(tbody);
  starTableWrap.append(table);
  mainGrid.append(starTableWrap);
  container.append(mainGrid);
  const fortuneCard = buildQizhengFortuneCard(data, twelvePalaces, scheduleFrame);
  if (fortuneCard) container.append(fortuneCard);

  // 恩难用仇 + 命度 + 昼夜天文基准
  const sunCrossings = asArray(asRecord(illumination?.sunriseSunset)?.crossings)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));
  const sunriseText = sunCrossings
    .map((c) => {
      const dir = asString(c.direction);
      const label = dir === 'rise' || dir === '上行' ? '日出' : '日没';
      return `${label} ${asString(c.localDateTime)?.slice(11, 16) ?? ''}`;
    })
    .filter(Boolean)
    .join(' · ');

  const shensha = asRecord(data.shensha);
  const shenshaStars = [...asArray(shensha?.stars), ...asArray(shensha?.extendedStars)].map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const qzAspects = asArray(data.aspects).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const huaYao = asArray(asRecord(data.tenStemTransforms)?.transforms);
  const patternBadges = el('div', 'wb-chip-wrap');
  patternBadges.setAttribute('role', 'group');
  patternBadges.setAttribute('aria-label', '古典格局');
  for (const item of asArray(data.patterns).map(asRecord)) {
    const name = asString(item?.name);
    if (!name) continue;
    const badge = el('span', `wb-badge wb-badge-${item?.category === 'malefic' ? 'warn' : 'good'}`, name);
    badge.title = asArray(item?.evidence).map(asString).filter(Boolean).join('；');
    patternBadges.append(badge);
  }
  if (patternBadges.childElementCount) container.append(patternBadges);

  const transformationBadges = el('div', 'wb-chip-wrap');
  transformationBadges.setAttribute('role', 'group');
  transformationBadges.setAttribute('aria-label', '十干化曜');
  for (const item of huaYao.map(asRecord)) {
    const role = asString(item?.role), star = asString(item?.star);
    if (!role || !star) continue;
    const tone = item?.harmsMing ? 'warn' : item?.protectsMing ? 'good' : 'neutral';
    const badge = el('span', `wb-badge wb-badge-${tone}`, `${role}${star} · ${asString(item?.signBranch) ?? ''}`);
    badge.title = [asString(item?.palace), asString(item?.palaceStrength), `命主 ${asString(item?.relToMingZhu) ?? '—'}`, `度主 ${asString(item?.relToDuZhu) ?? '—'}`].filter(Boolean).join(' · ');
    transformationBadges.append(badge);
  }
  if (transformationBadges.childElementCount) container.append(transformationBadges);

  const mingBranch = asString(mingPalaceObj?.signBranch);
  const shenBranch = asString(shenPalaceObj?.signBranch);
  const shenshaBadges = el('div', 'wb-chip-wrap');
  shenshaBadges.setAttribute('role', 'group');
  shenshaBadges.setAttribute('aria-label', '命身宫神煞');
  for (const item of shenshaStars) {
    const name = asString(item.name), value = asString(item.value);
    if (name && value && (mingBranch && value.includes(mingBranch) || shenBranch && value.includes(shenBranch))) {
      shenshaBadges.append(el('span', 'wb-badge wb-badge-neutral', `${name}${value}`));
    }
  }
  if (shenshaBadges.childElementCount) container.append(shenshaBadges);
  const illumFrac = asNumber(moonPhase?.illuminationFraction);

  if (enNan || mingDu) {
    const enNanMeta = createMetaGrid([
      ['恩用仇难', [
        Array.from(enSet).length ? `恩:${Array.from(enSet).join('、')}` : '',
        Array.from(yongSet).length ? `用:${Array.from(yongSet).join('、')}` : '',
        Array.from(chouSet).length ? `仇:${Array.from(chouSet).join('、')}` : '',
        Array.from(nanSet).length ? `难:${Array.from(nanSet).join('、')}` : '',
      ].filter(Boolean).join(' · ') || '无'],
      [
        '立命宿度',
        mingDu
          ? `${asString(mingDu.signBranch) ?? ''}宫 ${asString(mingDu.xiu) ?? ''}宿${asNumber(mingDu.xiuDegree)?.toFixed(2) ?? ''}°（度主 ${asString(mingDu.duZhu) ?? ''}）`
          : undefined,
      ],
    ]);
    if (enNanMeta) {
      enNanMeta.classList.add('qz-meta-grid');
      container.append(enNanMeta);
    }
    container.append(
      createTermChipsBar(['恩用仇难', '命度', '身度', '洞微大限', '罗睺', '计都', '紫炁', '月孛'], '七政宿曜'),
    );
  }

  const shenshaAspectCount = shenshaStars.length + qzAspects.length;
  const shenshaAspectTrigger =
    shenshaAspectCount > 0
      ? createBoardModalTrigger(
          '神煞与天星相位',
          '七政神煞与天星相位明细',
          () => {
            const frag = document.createDocumentFragment();
            if (shenshaStars.length > 0) {
              const sec = el('div', 'lr-section');
              sec.append(el('h4', 'lr-section-title', `星盘神煞（共 ${shenshaStars.length} 项）`));
              const wrap = el('div', 'wb-chip-wrap');
              for (const st of shenshaStars) {
                const n = asString(st.name) ?? '';
                const v = asString(st.value) ?? '';
                if (n) wrap.append(el('span', 'wb-badge wb-badge-neutral', `${n}：${v}`));
              }
              sec.append(wrap);
              frag.append(sec);
            }
            if (qzAspects.length > 0) {
              const sec = el('div', 'lr-section');
              sec.append(el('h4', 'lr-section-title', `天星相位（共 ${qzAspects.length} 条）`));
              const wrap = el('div', 'wb-chip-wrap');
              for (const asp of qzAspects) {
                const s1 = asString(asp.star1) ?? '';
                const s2 = asString(asp.star2) ?? '';
                const tp = asString(asp.type) ?? '';
                const orb = asNumber(asp.orb);
                const cls = asString(asp.closeness);
                const txt = `${s1} ${tp} ${s2}${orb !== undefined ? ` (${orb.toFixed(1)}°` : ''}${cls ? ` · ${cls})` : orb !== undefined ? ')' : ''}`;
                wrap.append(el('span', `wb-badge ${cls === '紧密' ? 'wb-badge-accent' : 'wb-badge-neutral'}`, txt));
              }
              sec.append(wrap);
              frag.append(sec);
            }
            return frag;
          },
          `${shenshaAspectCount}项`,
        )
      : undefined;

  const astroBasisPairs: Array<[string, string | undefined]> = [
    ['恩星', Array.from(enSet).join('、') || '无'],
    ['难星', Array.from(nanSet).join('、') || '无'],
    ['用星', Array.from(yongSet).join('、') || '无'],
    ['仇星', Array.from(chouSet).join('、') || '无'],
    [
      '立命口径',
      mingDu
        ? `${asString(mingDu.method) ?? '命度'}：${asString(mingDu.signBranch) ?? ''}宫 ${asString(mingDu.xiu) ?? ''}宿${asNumber(mingDu.xiuDegree)?.toFixed(2) ?? ''}°`
        : undefined,
    ],
    [
      '天文昼夜',
      illumination
        ? `${illumination.daylight === true ? '昼生' : '夜生'}${sunriseText ? ` · ${sunriseText}` : ''}`
        : undefined,
    ],
    [
      '月相节律',
      moonPhase
        ? [
            moonName,
            illumFrac !== undefined ? `照度 ${Math.round(illumFrac * 100)}%` : '',
            asNumber(moonPhase.approximateMoonAgeDays) !== undefined
              ? `月龄 ${asNumber(moonPhase.approximateMoonAgeDays)?.toFixed(1)}日`
              : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : undefined,
    ],
  ];
  const astroBasisTrigger = astroBasisPairs.some((p) => Boolean(p[1]))
    ? createBoardModalTrigger(
        '昼夜月相与宿度依据',
        '七政四余天文昼夜、月相与恩用仇难依据',
        () => createMetaGrid(astroBasisPairs) ?? el('div'),
      )
    : undefined;

  const qzBar = createBoardDetailBar([shenshaAspectTrigger, astroBasisTrigger]);
  if (qzBar) container.append(qzBar);

  return true;
}
