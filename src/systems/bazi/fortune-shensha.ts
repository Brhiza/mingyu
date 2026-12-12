import { pillarLabels } from './pillar-labels';
import tables from './data/fortune-shensha-tables.json';
import type { BaziPillar, PillarName } from './pillars';
import { calculateBaziShensha, RARE_BAZI_SHENSHA_IN_COMPACT, ROMANTIC_BAZI_SHENSHA, type BaziShenshaOptions } from './shensha';

type Pillars = Record<PillarName, BaziPillar>;
type Layer = { id: 'dayun' | 'year' | 'month' | 'day' | 'hour'; pillar: BaziPillar };
/**
 * 这些查法的起例仅使用本命年、月、日柱及性别。逐一将岁运柱作为目标复用同一规则，
 * 只取列明的逐柱命中，丢弃本命时柱专用与整局规则；输出只列实际岁运层级。
 */
export function calculateFortuneShensha(pillars: Pillars, active: Layer[], gender?: 'male' | 'female', options?: BaziShenshaOptions) {
  const included = tables.included.filter((name) => gender || name !== '元辰');
  const supported = new Set(included);
  const layers = active.map(({ id, pillar }) => {
    const checked = calculateBaziShensha(pillars, gender, pillar, options);
    const entries = checked.entries.filter((entry) => entry.position === 'hour' && supported.has(entry.name)).map(({ position: _position, ...entry }) => entry);
    return { id, ganZhi: pillar.ganZhi, entries };
  });
  return { included, layers,
    rule: '将各岁运干支作为查找目标；起例仍使用实际本命年、月、日柱及性别，不替换本命年柱。',
    limitation: `仅核对所列可按固定本命起例的神煞；不将日柱专属、时柱专属或整局规则套作岁运神煞，未命中也不代表吉凶。不同流派的岁运查法尚未核验。${gender ? '' : '元辰因未提供性别未计算。'}` };
}

const layerLabels: Record<Layer['id'], string> = tables.layerLabels;
export function formatFortuneShensha(
  value: ReturnType<typeof calculateFortuneShensha>,
  layers: readonly Layer['id'][],
  includeBasis = false,
  includeRuleAndLimitation = true,
  commonOnly = false,
  excludeRomantic = false,
) {
  const selected = value.layers.filter((layer) => layers.includes(layer.id));
  if (!selected.length) return '';
  const text = selected.map((layer) => {
    const visible = layer.entries.filter((item) =>
      (!commonOnly || !RARE_BAZI_SHENSHA_IN_COMPACT.has(item.name))
      && (!excludeRomantic || !ROMANTIC_BAZI_SHENSHA.has(item.name)));
    return `${layerLabels[layer.id]}${layer.ganZhi}：${visible.map((item) => `${item.target}${item.name}${includeBasis ? `（${item.basis.map((basis) => `${pillarLabels[basis.pillar]}${basis.kind}${basis.value}查${basis.target}`).join('、')}）` : ''}`).join('；') || '常用神煞未命中'}`;
  }).join('\n');
  return includeRuleAndLimitation ? `${text}\n${value.rule}\n${value.limitation}` : text;
}
