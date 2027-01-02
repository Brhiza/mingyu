import {
  antipodalMidpoint,
  formatOrb,
  normalizeDegrees,
  shortestArcDegrees,
  zodiacSignIndex,
} from '../astronomy/circle-math';
import { CLASSICAL_PLANETS, WESTERN_SIGNS_ZH } from '../astrology/constants';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { HORARY_OOB_LIMIT_DEG } from '../horary/radicality-dignity';

type ExtraPoint = { id: string; name: string; longitude: number };

const MIDPOINT_PAIRS: ReadonlyArray<readonly [string, string, string]> = [
  ['sun', 'moon', '日/月'],
  ['asc', 'mc', '上升/天顶'],
  ['venus', 'mars', '金/火'],
];

/** 渲染期计算本命映点/反映点、赤纬出界与平行/反平行及核心中点（不改序列化快照）。 */
export function buildAstrolabeClassicalExtras(
  jdUt: number,
  points: readonly ExtraPoint[],
  angles: readonly ExtraPoint[],
  detailed: boolean,
): string {
  if (!detailed) return '';
  const all = [
    ...points.filter((p) => (CLASSICAL_PLANETS as readonly string[]).includes(p.id)),
    ...angles.filter((a) => a.id === 'asc' || a.id === 'mc'),
  ];
  const byId = new Map(all.map((p) => [p.id, p]));
  const lines: string[] = [];

  // 1. 映点 / 反映点（<= 1°）
  const mirrors: string[] = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i]!;
      const b = all[j]!;
      if ((a.id === 'asc' || a.id === 'mc') && (b.id === 'asc' || b.id === 'mc')) continue;
      for (const [axis, label] of [[180, '映点'], [360, '反映点']] as const) {
        const mLon = normalizeDegrees(axis - a.longitude);
        const orb = shortestArcDegrees(mLon, b.longitude);
        if (orb <= 1.0) {
          mirrors.push(`${a.name}${label}${b.name}(${formatOrb(orb, 2)}°)`);
        }
      }
    }
  }
  if (mirrors.length) lines.push(`映点/反映点（≤1°）：${mirrors.slice(0, 10).join('、')}${mirrors.length > 10 ? `（共${mirrors.length}组，列前10组）` : ''}`);

  // 2. 赤纬出界（OOB）与平行 / 反平行（<= 1°）
  const decItems = points
    .filter((p) => (CLASSICAL_PLANETS as readonly string[]).includes(p.id))
    .map((p) => ({ ...p, dec: embeddedEphemeris.position(p.id, jdUt).dec }))
    .filter((p) => Number.isFinite(p.dec));
  const oob = decItems
    .filter((p) => Math.abs(p.dec) > HORARY_OOB_LIMIT_DEG)
    .map((p) => `${p.name}(${p.dec > 0 ? '+' : ''}${p.dec.toFixed(2)}°)`);
  const parallels: string[] = [];
  for (let i = 0; i < decItems.length; i++) {
    for (let j = i + 1; j < decItems.length; j++) {
      const a = decItems[i]!;
      const b = decItems[j]!;
      const pOrb = Math.abs(a.dec - b.dec);
      const cpOrb = Math.abs(a.dec + b.dec);
      if (pOrb <= 1.0) parallels.push(`${a.name}平行${b.name}(${formatOrb(pOrb, 2)}°)`);
      else if (cpOrb <= 1.0) parallels.push(`${a.name}反平行${b.name}(${formatOrb(cpOrb, 2)}°)`);
    }
  }
  if (oob.length) lines.push(`赤纬出界（>|${HORARY_OOB_LIMIT_DEG}°|）：${oob.join('、')}`);
  if (parallels.length) lines.push(`赤纬平行/反平行（≤1°）：${parallels.slice(0, 8).join('、')}${parallels.length > 8 ? `（共${parallels.length}组，列前8组）` : ''}`);

  // 3. 核心中点（<= 1°，含合相与硬相 90°/180°）
  const midHits: string[] = [];
  for (const [idA, idB, label] of MIDPOINT_PAIRS) {
    const a = byId.get(idA);
    const b = byId.get(idB);
    if (!a || !b) continue;
    const mid = antipodalMidpoint(a.longitude, b.longitude, 1e-9);
    for (const target of all) {
      if (target.id === idA || target.id === idB) continue;
      const dist = shortestArcDegrees(mid, target.longitude);
      const hit = [0, 90, 180].map((ang) => ({ ang, orb: Math.abs(dist - ang) })).sort((x, y) => x.orb - y.orb)[0]!;
      if (hit.orb <= 1.0) {
        const sign = WESTERN_SIGNS_ZH[zodiacSignIndex(mid)];
        const typeLabel = hit.ang === 0 ? '合' : hit.ang === 90 ? '刑' : '冲';
        midHits.push(`${label}中点(${sign}) ${typeLabel}${target.name}(${formatOrb(hit.orb, 2)}°)`);
      }
    }
  }
  if (midHits.length) lines.push(`核心中点（≤1°）：${midHits.slice(0, 8).join('、')}${midHits.length > 8 ? `（共${midHits.length}组，列前8组）` : ''}`);

  return lines.length ? `【古典几何补充（映点/赤纬/中点）】\n${lines.join('\n')}` : '';
}

/** 从黄道释放 LB 事件列表中选取当前参考日附近的前 1 次＋后 3 次窗口，避免出生早期条目挤掉近期转折。 */
export function selectWindowLoosingOfBond<T extends { lbJumpDate: string }>(
  events: readonly T[],
  targetYmd: string | undefined,
  beforeCount = 1,
  afterCount = 3,
): { shown: T[]; total: number } {
  const total = events.length;
  if (!total) return { shown: [], total: 0 };
  if (!targetYmd) return { shown: events.slice(0, beforeCount + afterCount), total };
  const idx = events.findIndex((e) => e.lbJumpDate >= targetYmd);
  if (idx < 0) {
    return { shown: events.slice(Math.max(0, total - (beforeCount + afterCount))), total };
  }
  const start = Math.max(0, idx - beforeCount);
  const end = Math.min(total, idx + afterCount);
  return { shown: events.slice(start, end), total };
}
