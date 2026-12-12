import tables from './data/pattern-paths.json';
import { pillarPositions as positions } from './pillar-labels';
import { LU_SHEN as lu, YANG_REN } from '../shared/shensha-tables';
import { getStemYinYang, getTenStar, KE_MAP } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';
import type { buildPatternPaths } from './pattern-paths';
import { collectTraditionalRoots } from './strength';

type Pillars = Record<PillarName, BaziPillar>;
type Stem = { position: PillarName; stem: string; tenGod: string; rooted: boolean; actionable: boolean; effective: boolean };
type Condition = '满足' | '不满足' | '暗藏待透' | '透而减力' | '暗藏或遥隔待引';
type Decision = '成格' | '破格' | '破而复成' | '平常' | '格成待扶承财' | '轻度破格偏破' | '破格有救意' | '格神暗藏待透' | '偏成待运引透';

/** 已列普通格局条件的有限模型；不推断未列的流派规则或最终用神。 */
export function decideOrdinaryPattern(pillars: Pillars, pattern: string, source: string, commander: string, visible: Stem[], paths: ReturnType<typeof buildPatternPaths>, strength?: string) {
  if (source !== '普通月令取格候选') return null;
  const name = pattern.replace(/^杂气/, '').replace(/^偏官/, '七杀');
  const target = ['正官', '七杀', '正财', '偏财', '正印', '偏印', '食神', '伤官', '比肩', '劫财'].find((god) => name.includes(god));
  const isLu = name.includes('建禄'), isBlade = name.includes('月刃');
  if (!target && !isLu && !isBlade) return null;
  const commanderGod = getTenStar(pillars.day.gan, commander);
  const monthGate = isLu ? pillars.month.zhi === lu[pillars.day.gan] : isBlade ? getStemYinYang(pillars.day.gan) === '阳' && pillars.month.zhi === YANG_REN[pillars.day.gan]
    : pillars.month.hiddenStems.some((item) => item.tenGod === target) || commanderGod === target;
  const itemsFor = (gods: string[]) => visible.filter((item) => gods.includes(item.tenGod));
  const usable = (gods: string[]) => {
    const items = itemsFor(gods), effective = items.filter((item) => item.effective);
    const uncertain = items.some((item) => !item.actionable);
    const status: Condition = !items.length ? '不满足' : effective.length ? uncertain ? '透而减力' : '满足' : uncertain ? '透而减力' : '不满足';
    return { status, effective: effective.length > 0, uncertain, stems: effective.map(({ position, stem, tenGod }) => ({ position, stem, tenGod })) };
  };
  const exists = (god: string) => itemsFor([god]).length > 0 || positions.some((position) => pillars[position].hiddenStems.some((item) => item.tenGod === god));
  const targetItems = target ? itemsFor([target]) : [];
  let targetCondition: Condition = isLu || isBlade ? monthGate ? '满足' : '不满足'
    : !target || !exists(target) ? '不满足' : !targetItems.length ? '暗藏待透'
      : !targetItems.some((item) => item.rooted) ? '不满足'
        : targetItems.some((item) => item.effective) ? '满足' : usable([target]).status;
  if (target === '比肩' || target === '劫财') {
    const roots = collectTraditionalRoots(pillars, pillars.day.stemElement);
    const active = roots.filter((root) => root.actionable && root.kind !== '弱藏');
    const controls: Record<string, string> = KE_MAP;
    const hidden = positions.flatMap((position) => pillars[position].hiddenStems.filter((item) => item.tenGod === target).map((item) => ({ position, stem: item.stem })));
    const hiddenActionable = hidden.some((item) => active.length > 0 && (item.position !== 'month' || item.stem === pillars.month.hiddenStems[0].stem || controls[pillars.month.branchElement] !== pillars.day.stemElement || active.some((root) => root.kind === '本气')));
    targetCondition = !exists(target) || !roots.length ? '不满足' : (targetItems.length ? targetItems.some((item) => item.actionable) : hiddenActionable) ? '满足' : '暗藏待透';
  }
  const byKey = (key: string) => paths.find((path) => path.key === key);
  const specs = tables.breakers.find(({ patterns }) => patterns.some((pattern) => name.includes(pattern)))?.specs ?? [];
  const breakers = specs.map(({ label, gods, repairs }) => {
    const state = usable(gods), repairPaths = repairs.map(byKey).filter((p) => p !== undefined);
    const repairStatus: Condition = repairPaths.some((p) => p.status === '满足') ? '满足'
      : repairPaths.some((p) => p.status !== '满足' && p.status !== '不满足') ? '暗藏或遥隔待引' : '不满足';
    return { label, ...state, repairStatus, repairPaths: repairPaths.map((p) => p.key) };
  });
  const pathsStatus = (keys: readonly string[]): Decision => {
    const candidates = keys.map(byKey).filter((path) => path !== undefined);
    return candidates.some(({ status }) => status === '满足') ? '成格'
      : candidates.some(({ status }) => status !== '满足' && status !== '不满足') ? '偏成待运引透' : '破格';
  };
  let status: Decision, reason: string;
  let activeBreakers = breakers;
  if (!monthGate) { status = '平常'; reason = '月令及司权未满足当前格局条件'; }
  else if (isLu || isBlade || target === '比肩' || target === '劫财') {
    status = pathsStatus(isBlade ? ['官杀制比劫', '食伤泄秀'] : ['官杀制比劫', '食伤泄秀', '财星承禄劫']);
    reason = isBlade ? '按官杀驾刃或食伤泄秀路径核对' : '按官杀制身、食伤泄秀或财星承载路径核对';
  } else if (targetCondition !== '满足') {
    status = targetCondition === '暗藏待透' ? '格神暗藏待透' : '破格'; reason = `格神条件${targetCondition}`;
  } else if (target === '七杀') {
    const zhiShaSatisfied = byKey('食神制杀')?.status === '满足';
    const huaShaSatisfied = byKey('印化杀')?.status === '满足';
    const xiaoState = usable(['偏印']);
    const wealthRepair = usable(['正财', '偏财']);
    if (!huaShaSatisfied && zhiShaSatisfied && xiaoState.effective && !wealthRepair.effective) {
      status = '破格';
      reason = '食神制杀遇偏印明透有效夺食且无财星救应，按破格论';
    } else {
      status = pathsStatus(['食神制杀', '印化杀']);
      reason = '按食神制杀或七杀生印、印星生身的连续路径核对';
    }
  } else {
    const strongSealExempt =
      (target === '正印' || target === '偏印')
      && ['极强', '身强', '偏强'].includes(strength ?? '');
    const metalWaterShangGuanExempt =
      target === '伤官'
      && pillars.day.stemElement === '金'
      && pillars.month.branchElement === '水';
    const effectiveBreakers = breakers.filter((item) => {
      if (strongSealExempt && item.label === '财星破印') return false;
      if (metalWaterShangGuanExempt && item.label === '伤官见官') return false;
      return true;
    });
    activeBreakers = effectiveBreakers;
    const active = effectiveBreakers.filter((item) => item.effective);
    if (active.some((item) => item.repairStatus === '不满足')) { status = '破格'; reason = '存在有效破格项且未见有效救应'; }
    else if (effectiveBreakers.some((item) => item.uncertain && item.repairStatus !== '满足')) { status = '轻度破格偏破'; reason = '破格项透出但根气受冲或受月令克制减力且未见完整救应，按轻度破格偏破论（岁运扶助易转实破）'; }
    else if (!active.length) {
      status = '成格';
      reason = strongSealExempt && breakers.some((item) => item.label === '财星破印' && item.effective)
        ? '身强印旺见财星抑太过，不以破印论'
        : metalWaterShangGuanExempt && breakers.some((item) => item.label === '伤官见官' && item.effective)
          ? '金水伤官见官暖局调候，不按普通伤官见官破格'
          : '格神可用且未见有效明透破格项';
    }
    else if (active.some((item) => item.repairStatus === '暗藏或遥隔待引')) { status = '破格有救意'; reason = '有效破格项存在潜在救应但仅藏不透或隔位未紧贴，按破格有救意（岁运引出救应可复成）论'; }
    else { status = '破而复成'; reason = '各有效破格项均有列出的有效救应路径'; }
  }
  const wealthBearing: Condition | null = target === '正财' || target === '偏财'
    ? ['极强', '身强', '偏强', '中和'].includes(strength ?? '') ? '满足' : '不满足' : null;
  if (wealthBearing && wealthBearing !== '满足' && (status === '成格' || status === '破而复成')) {
    reason = `有限格神结构为${status}，须岁运比印扶身承财；${reason}`; status = '格成待扶承财';
  }
  return { status, reason, monthGate: monthGate ? '满足' as const : '不满足' as const, target: target ?? (isLu ? '建禄' : '月刃'), targetCondition, breakers: activeBreakers, wealthBearing,
    limitation: '仅为当前列出条件下的普通格局模型，不代表其他流派或最终用神；旧规则对照不等于独立文献核验。' };
}
