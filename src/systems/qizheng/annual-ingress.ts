import { getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
import type { QizhengData } from '../qizheng';
import { formatSkyInstant } from '../shared/sky-clock';
import { resolveFlowWindow } from './flow-time';
import { prepareWindow, refinePeriodStations } from './period-events';
import { QIZHENG_SIGN_BRANCHES as signs } from './sign-order';

const node = '罗睺(火余)', opposite = '计都(土余)';
const ordered = ['岁星(木)', '镇星(土)', node, opposite, '紫炁(木余)', '月孛(水余)'];
type Hit = { at: number; sign: number; previousSign: number };
type NodeOptions = { nodeModel?: 'true' | 'mean' };

/** 未请求周期事件时仍对完整流年按停逆分段，不用固定距离预排除宫界。
 * 只按两端宫位判断会漏掉真交点折返。2007 年 12 月罗睺在五天内换宫三次。 */
let ingressCacheEpoch = getEmbeddedEphemerisEpoch();
const ingressCache = new Map<string, Hit[]>();
function supplementalHits(start: number, end: number, name: string, options: NodeOptions) {
  const epoch = getEmbeddedEphemerisEpoch();
  if (ingressCacheEpoch !== epoch) {
    ingressCache.clear();
    ingressCacheEpoch = epoch;
  }
  const key = [start, end, name, options.nodeModel ?? 'true'].join(':');
  const cached = ingressCache.get(key);
  if (cached) return cached.map((hit) => ({ ...hit }));
  const hits: Hit[] = [];
  const input = { ...options, mode: 'yearly' as const, startUtcMs: start, endUtcMs: end, bodies: [name] };
  const window = refinePeriodStations(prepareWindow(input), input);
  for (const { ingress } of window.segments) {
    if (ingress && ingress.at < end && hits.at(-1)?.sign !== ingress.sign) hits.push({ ...ingress });
  }
  if (ingressCache.size >= 40) ingressCache.delete(ingressCache.keys().next().value!);
  ingressCache.set(key, hits);
  return hits.map((hit) => ({ ...hit }));
}

export function formatSlowIngresses(data: QizhengData, flowing: QizhengData['flowing']) {
  if (flowing?.time.kind !== 'year' || !flowing.time.flowYear) return '';
  const { startUtcMs, endUtcMs } = resolveFlowWindow({ kind: 'year', year: flowing.time.flowYear }, data.input.birth, flowing.time);
  const options = { nodeModel: data.input.options?.nodeModel };
  const period = flowing.period?.mode === 'yearly' && flowing.period.startUtcMs === startUtcMs && flowing.period.endUtcMs === endUtcMs
    ? flowing.period : undefined;
  const byStar = new Map<string, Hit[]>();
  for (const name of ordered) {
    if (name === opposite) {
      byStar.set(name, byStar.get(node)!.map(({ at, sign, previousSign }) => ({
        at, sign: (sign + 6) % 12, previousSign: (previousSign + 6) % 12,
      })));
    } else if (period?.movingStars.includes(name)) {
      byStar.set(name, period.events.flatMap(e => e.kind === '换宫' && e.movingStar === name && e.signBranch && e.previousSignBranch
        ? [{ at: e.utcTimestamp, sign: signs.indexOf(e.signBranch), previousSign: signs.indexOf(e.previousSignBranch) }] : []));
    } else {
      byStar.set(name, supplementalHits(startUtcMs, endUtcMs, name, options));
    }
  }
  const palace = new Map(data.twelvePalaces.map(p => [p.signIndex, p.palace]));
  const hits = ordered.flatMap(name => byStar.get(name)!.map(({ at, sign, previousSign }) => {
    const time = formatSkyInstant(new Date(Math.floor(at / 1000) * 1000), data.input.birth);
    return time + ' ' + name + signs[previousSign] + '→' + signs[sign] + '宫(' + (palace.get(sign) ?? '') + ')';
  }));
  if (!hits.length) return '';
  return hits.length > 2
    ? '年度慢星过宫移位：\n' + hits.map(h => '- ' + h).join('\n')
    : '年度慢星过宫移位：' + hits.join('；') + '。';
}
