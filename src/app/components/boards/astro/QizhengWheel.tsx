import { Fragment, useMemo } from 'react';
import { qizhengStarName } from '../../../../systems/qizheng/tradition';
import { QIZHENG_SIGN_BRANCHES as SIGN_BRANCHES } from '../../../../systems/qizheng/sign-order';
import { normalizeLongitude, signedLongitudeOffset } from '../../../../systems/astronomy/circle-math';
import type { MethodData } from '../shared/method-types';
import { buildWedgePath, polarXY, svgButton, WheelRings } from '../shared/WheelSvg';
import { asNumber, asString, records, strings, type UnknownRecord } from '../shared/types';

export type QizhengData = MethodData<'qizheng'>;
export type QizhengStar = QizhengData['stars'][number];
export type QizhengPalace = QizhengData['twelvePalaces'][number];
export type QizhengSelection = { star: number } | { palace: number } | null;
export type QizhengRoles = ReturnType<typeof getRoles>;

export { SIGN_BRANCHES };
const QUADRANTS = [
  ['east', '角亢氐房心尾箕'], ['north', '斗牛女虚危室壁'],
  ['west', '奎娄胃昴毕觜参'], ['south', '井鬼柳星张翼轸'],
] as const;

export function getRoles(enNan: QizhengData['enNan'] | undefined) {
  return ([
    { key: 'en', label: '恩', list: enNan?.enStars },
    { key: 'nan', label: '难', list: enNan?.nanStars },
    { key: 'yong', label: '用', list: enNan?.yongStars },
    { key: 'chou', label: '仇', list: enNan?.chouStars },
  ] as const).map(({ key, label, list }) => ({
    key,
    label,
    names: new Set(strings(list)),
  }));
}

export function starRole(star: QizhengStar, roles: QizhengRoles) {
  const name = asString(star.name) ?? '';
  return roles.find(({ names }) => names.has(qizhengStarName(name) ?? name));
}

export function starPosition(star: QizhengStar) {
  const xiu = asString(star.xiu);
  const degree = asNumber(star.xiuDegree);
  return xiu ? `${xiu}宿${degree === undefined ? '' : ` ${degree.toFixed(1)}°`}` : '—';
}

export function starSignIndex(star: QizhengStar) {
  return asNumber(star.signIndex) ?? SIGN_BRANCHES.findIndex((branch) => branch === star.signBranch);
}

const CENTER = 220;
const R_MANSION = 208;
const R_OUTER = 178;
const R_MIDDLE = 142;
const R_INNER = 104;
const R_CORE = 52;

function wheelPoint(radius: number, longitude: number) {
  return polarXY(CENTER, CENTER, radius, longitude);
}

function wheelLine(longitude: number, from: number, to: number) {
  const [x1, y1] = wheelPoint(from, longitude);
  const [x2, y2] = wheelPoint(to, longitude);
  return { x1, y1, x2, y2 };
}

function spacedMansions(boundaries: UnknownRecord[]) {
  const entries = boundaries.flatMap((row) => {
    const longitude = asNumber(row.longitude);
    const width = asNumber(row.widthDegrees);
    const name = asString(row.mansion);
    return longitude === undefined || width === undefined || !name
      ? [] : [{ name, longitude, label: normalizeLongitude(longitude + width / 2) }];
  }).sort((a, b) => a.label - b.label);

  for (let pass = 0; pass < 3 && entries.length > 1; pass += 1) {
    entries.forEach((entry, index) => {
      const next = entries[(index + 1) % entries.length];
      const distance = normalizeLongitude(next.label - entry.label);
      if (distance >= 7.2) return;
      const push = (7.2 - distance) / 2;
      entry.label = normalizeLongitude(entry.label - push);
      next.label = normalizeLongitude(next.label + push);
    });
  }
  return entries;
}

function spacedStars(stars: readonly QizhengStar[]) {
  const entries = stars.flatMap((star, index) => {
    const value = asNumber(star.longitude);
    if (value === undefined) return [];
    const longitude = normalizeLongitude(value);
    return [{ star, index, longitude, label: longitude }];
  }).sort((a, b) => a.longitude - b.longitude);

  for (let pass = 0; pass < 100; pass += 1) {
    let moved = false;
    for (const [index, entry] of entries.entries()) {
      for (let j = index + 1; j < entries.length; j += 1) {
        const other = entries[j];
        const delta = signedLongitudeOffset(other.label, entry.label);
        const overlap = 14 - Math.abs(delta);
        if (overlap < 0.01) continue;
        const push = (delta < 0 ? -overlap : overlap) / 2;
        entry.label = normalizeLongitude(entry.label - push);
        other.label = normalizeLongitude(other.label + push);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return entries;
}

export function QizhengWheel({ chart, stars, palaces, roles, selection, onSelect }: {
  chart: QizhengData;
  stars: readonly QizhengStar[];
  palaces: readonly QizhengPalace[];
  roles: QizhengRoles;
  selection: QizhengSelection;
  onSelect: (selection: QizhengSelection) => void;
}) {
  const mingDu = chart.mingDu;
  const mingDuLon = asNumber(mingDu?.longitude);
  const mingZhu = asString(chart.mingZhu);
  const sect = asString(chart.enNan?.sect);
  const moonName = asString(chart.moonPhase?.eightPhaseName);
  const activeStarIndex = selection && 'star' in selection ? selection.star : undefined;
  const activeStar = activeStarIndex === undefined ? undefined : stars[activeStarIndex];
  const activePalace = selection && 'palace' in selection ? selection.palace : undefined;
  const mansionEntries = useMemo(() => spacedMansions(records(chart.mansionBoundaries)), [chart.mansionBoundaries]);
  const starEntries = useMemo(() => spacedStars(stars), [stars]);
  const activePalaceName = activePalace === undefined ? undefined : [
    SIGN_BRANCHES[activePalace],
    asString(palaces.find((item) => asNumber(item.signIndex) === activePalace)?.palace),
  ].filter(Boolean).join('');
  const activePalaceStars = activePalace === undefined ? undefined : stars
    .filter((star) => starSignIndex(star) === activePalace)
    .map((star) => asString(star.name)).filter(Boolean).join('、');

  return <div className="qizheng-wheel-box flex flex-col justify-center items-center min-w-0">
    <svg viewBox="0 0 440 440" className="qizheng-svg mx-auto block h-auto w-full max-w-[440px]" role="group" aria-label="七政四余二十八宿十二宫星盘">
      <WheelRings cx={CENTER} cy={CENTER} prefix="qizheng" rings={{
        mansion: R_MANSION, outer: R_OUTER, mid: R_MIDDLE, inner: R_INNER, core: R_CORE,
      }} />
      {mansionEntries.map(({ name, longitude, label }) => {
        const [x, y] = wheelPoint((R_OUTER + R_MANSION) / 2, label);
        const quadrant = QUADRANTS.find(([, names]) => names.includes(name))?.[0] ?? 'east';
        return <Fragment key={name}>
          <line {...wheelLine(longitude, R_OUTER, R_MANSION)} className="qizheng-mansion-spoke stroke-(--border-soft) stroke-[0.7]" />
          <text x={x} y={y} textAnchor="middle" dominantBaseline="central"
            className={`qizheng-mansion-text is-quad-${quadrant} fill-(--text-secondary)`}>{name}</text>
        </Fragment>;
      })}
      {SIGN_BRANCHES.map((fallbackBranch, index) => {
        const palace = palaces.find((item) => asNumber(item.signIndex) === index);
        const branch = asString(palace?.signBranch) ?? fallbackBranch;
        const name = asString(palace?.palace);
        const isMing = chart.mingGong === index;
        const isShen = chart.shenGong === index;
        const selected = activePalace === index;
        const highlighted = selected || (activeStar && starSignIndex(activeStar) === index);
        const start = index * 30;
        const [bx, by] = wheelPoint((R_OUTER + R_MIDDLE) / 2, start + 15);
        const [px, py] = wheelPoint((R_MIDDLE + R_INNER) / 2, start + 15);
        return <g key={branch} className={`qizheng-palace-sector${highlighted ? ' is-active' : ''}`}
          {...svgButton(`${branch}${name ?? '宫'}`, selected, () => onSelect(selected ? null : { palace: index }))}>
          <path d={buildWedgePath(CENTER, CENTER, R_INNER, R_OUTER, start, start + 30)} className="qizheng-palace-hit fill-transparent" />
          <line {...wheelLine(start, R_INNER, R_OUTER)} className="qizheng-spoke stroke-(--border-soft) stroke-[1]" />
          <text x={bx} y={by} textAnchor="middle" dominantBaseline="central"
            className={`qizheng-branch-text${isMing ? ' is-ming' : ''} fill-(--text-strong)`}>{branch}</text>
          {name && <text x={px} y={py} textAnchor="middle" dominantBaseline="central"
            className={`qizheng-palace-text${isMing ? ' is-ming' : isShen ? ' is-shen' : ''} fill-(--text-secondary)`}>{name}</text>}
        </g>;
      })}
      {mingDuLon !== undefined && <line {...wheelLine(mingDuLon, R_CORE, R_MANSION)} className="qizheng-mingdu-ray stroke-(--accent) stroke-[1.1] [stroke-dasharray:3_2] opacity-[0.7]" />}
      {starEntries.map(({ star, index, longitude, label }) => {
        const name = asString(star.name) ?? '星';
        const key = asString(star.key) ?? name.slice(0, 1);
        const retrograde = star.retrograde === true;
        const role = starRole(star, roles);
        const roleClass = role ? `is-${role.key}` : '';
        const [x, y] = wheelPoint(78, label);
        const [dotX, dotY] = wheelPoint(R_INNER - 3, longitude);
        const selected = index === activeStarIndex;
        const highlighted = selected || starSignIndex(star) === activePalace;
        const description = `${name}${retrograde ? ' 逆行' : ''} · ${asString(star.signBranch) ?? ''}${asString(star.palace) ?? ''} · ${starPosition(star)}`;
        return <g key={index} className={`qizheng-star-marker${highlighted ? ' is-active' : ''}`}
          {...svgButton(description, selected, () => onSelect(selected ? null : { star: index }))}>
          <title>{description}</title>
          <circle cx={dotX} cy={dotY} r={2.8} className={`qizheng-star-dot ${roleClass} fill-(--accent-strong)`} />
          <circle cx={x} cy={y} r={9} className="qizheng-star-hit fill-transparent" />
          <text x={x} y={y} textAnchor="middle" dominantBaseline="central"
            className={`qizheng-star-text ${roleClass}${retrograde ? ' is-retro' : ''} fill-(--text-primary)`}>{key}{retrograde ? '℞' : ''}</text>
        </g>;
      })}
      <text x={CENTER} y={CENTER - 12} className="qizheng-core-title fill-(--text-strong)" textAnchor="middle">{mingZhu ? `命主 ${mingZhu}` : '七政四余'}</text>
      <text x={CENTER} y={CENTER + 6} className="qizheng-core-sub fill-(--text-muted)" textAnchor="middle">{sect}</text>
      <text x={CENTER} y={CENTER + 22} className="qizheng-core-sub fill-(--text-muted)" textAnchor="middle">
        {asString(mingDu?.xiu) ? `命度 ${asString(mingDu?.xiu)}宿` : moonName}
      </text>
    </svg>
    {(activeStar || activePalace !== undefined) && (
      <p className="qizheng-selection wb-note-box text-xs" aria-live="polite">
        {activeStar
          ? `${asString(activeStar.name)} · ${starPosition(activeStar)}`
          : `${activePalaceName} · ${activePalaceStars || '空宫'}`}
      </p>
    )}
  </div>;
}
