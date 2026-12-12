import tables from './data/pattern-paths.json';
import { pillarPositions as positions } from './pillar-labels';
import type { BaziPillar, PillarName } from './pillars';
import { ordinaryPatternRuleFromLabel, type OrdinaryPatternRule } from './pattern';
import { collectTraditionalRoots } from './strength';

type Pillars = Record<PillarName, BaziPillar>;
type Endpoint = { position: PillarName; stem: string; tenGod: string; rooted: boolean; actionable: boolean; monthControlled: boolean; effective: boolean };
type Node = Pick<Endpoint, 'position' | 'stem' | 'tenGod'>;
type Pair = { source: Node; target: Node; via?: Node };
type Status = '满足' | '不满足' | '暗藏待透' | '遥隔力缓' | '根浅受制';
type Path = { key: string; label: string; status: Status; reason: string; pairs: Pair[] };
const pathsByPattern = new Map(tables.patterns.flatMap((rule) => rule.names.map((name) => [name, rule])));
const groups: Record<string, string[]> = tables.groups;
type PatternPath = { label: string; from: string; to: string; visible?: string };
type PatternChain = { label: string; chain: readonly string[] };
const pathSpecs: Record<string, PatternPath | PatternChain> = tables.paths;

/** 普通格局的已列制化路径；有向链必须由同一柱位的中间干承接。 */
export function buildPatternPaths(pillars: Pillars, pattern: string, source: string, visible: Endpoint[], harmonies: Array<{ participants: Array<{ position: PillarName }>; blocked: boolean }>, rule?: OrdinaryPatternRule) {
  if (source !== '普通月令取格候选') return [];
  const name = rule ?? ordinaryPatternRuleFromLabel(pattern);
  const table = name && pathsByPattern.get(name);
  if (!name || !table) return [];
  const godsFor = (nameOrGroup: string) => groups[nameOrGroup] ?? [nameOrGroup === 'pattern' ? name : nameOrGroup];
  const day = (): Endpoint => {
    const roots = collectTraditionalRoots(pillars, pillars.day.stemElement);
    const actionable = roots.some((root) => root.actionable && root.kind !== '弱藏');
    return { position: 'day', stem: pillars.day.gan, tenGod: '日主', rooted: roots.length > 0, actionable, monthControlled: false,
      effective: actionable && !harmonies.some((h) => h.blocked && h.participants.some((p) => p.position === 'day')) };
  };
  const hasVisible = (gods: string[]) => visible.some((item) => gods.includes(item.tenGod));
  if (table.visible && !hasVisible(godsFor(table.visible))) return [];
  const group = (gods: string[]) => {
    const items = [...visible.filter((item) => gods.includes(item.tenGod)), ...(gods.includes('日主') ? [day()] : [])];
    const exists = items.length > 0 || positions.some((position) => pillars[position].hiddenStems.some((item) => gods.includes(item.tenGod)));
    const rooted = items.filter((item) => item.actionable);
    const uncertain = items.some((item) => item.rooted && !item.actionable && item.monthControlled);
    return { items, exists, rooted, uncertain, failed: items.length > 0 && rooted.length === 0 && !uncertain, available: rooted.filter((item) => item.effective) };
  };
  const endpoint = ({ position, stem, tenGod }: Endpoint) => ({ position, stem, tenGod });
  const path = (key: string, label: string, from: string[], to: string[]): Path => {
    const a = group(from), b = group(to);
    const result = (status: Status, reason: string, pairs: Pair[] = []): Path => ({ key, label, status, reason, pairs });
    if (!a.exists || !b.exists) return result('不满足', `缺少${!a.exists ? '来源' : '作用对象'}`);
    if ((!a.items.length || !b.items.length) && !a.failed && !b.failed) return result('暗藏待透', '存在仅藏不透的作用端');
    if (!a.rooted.length || !b.rooted.length) return result(a.failed || b.failed ? '不满足' : '根浅受制', '作用端缺少可用根气或受月令本气克制减力');
    if (!a.available.length || !b.available.length) return result('不满足', '作用端被合绊阻断');
    const pairs = a.available.flatMap((left) => b.available.filter((right) => Math.abs(positions.indexOf(left.position) - positions.indexOf(right.position)) === 1)
      .map((right) => ({ source: endpoint(left), target: endpoint(right) })));
    return pairs.length ? result('满足', '两端透干、有可用根气、紧贴且未被合绊阻断', pairs) : result('遥隔力缓', '两端可用但未见紧贴柱位');
  };
  const chain = (key: string, label: string, first: Path, second: Path): Path => {
    const pairs = first.pairs.flatMap((a) => second.pairs.filter((b) => a.target.position === b.source.position && a.target.stem === b.source.stem)
      .map((b) => ({ source: a.source, via: a.target, target: b.target })));
    const weakOrder: Status[] = ['根浅受制', '暗藏待透', '遥隔力缓'];
    const weakStatus = weakOrder.find((s) => first.status === s || second.status === s);
    const status: Status = first.status === '不满足' || second.status === '不满足' ? '不满足'
      : weakStatus ?? (pairs.length ? '满足' : '不满足');
    return { key, label, status, reason: `${first.label}：${first.status}；${second.label}：${second.status}${status === '不满足' && first.status === '满足' && second.status === '满足' ? '；两段未由同一柱位的中间干承接' : ''}`, pairs: status === '满足' ? pairs : [] };
  };
  const matched = new Map<string, Path>();
  const requiredVisible: Readonly<Record<string, string | undefined>> = table.requireVisible ?? {};
  for (const key of table.paths) {
    const spec = pathSpecs[key];
    const visibility = requiredVisible[key] ?? (!('chain' in spec) ? spec.visible : undefined);
    if (visibility && !hasVisible(godsFor(visibility))) continue;
    if ('chain' in spec) {
      const [first, second] = spec.chain.map((step) => matched.get(step)!);
      matched.set(key, chain(key, spec.label, first, second));
      continue;
    }
    matched.set(key, path(key, spec.label, godsFor(spec.from), godsFor(spec.to)));
  }
  return [...matched.values()];
}
