import { formatCappedList } from './shared/list-format';
import { HEAVENLY_STEMS, MUTAGEN_LABELS, STEM_MUTAGENS_BY_SCHOOL, TIGER_RULE } from './ziwei/constants';
import { resolveHiddenCombinePalace, resolveOppositePalaceIndex } from './ziwei/palace-utils';
import type { HeavenlyStem, MutagenSchool } from './ziwei/types';

export {
  buildThreeTierMutagenOverlay,
  formatThreeTierMutagenOverlay,
  type ThreeTierMutagenHit,
  type ThreeTierOverlayItem,
} from './ziwei/mutagen-overlay';

export {
  buildZiweiFocusPalaceSummary,
  buildZiweiStructureHighlights,
  formatZiweiFocusPalaceSummary,
  type ZiweiFocusPalaceSummaryItem,
} from './ziwei/structure-highlights';

type FlyingPalace = {
  index?: number;
  name: string;
  earthlyBranch?: string;
  heavenlyStem: string;
  majorStars?: readonly { name: string; mutagen?: string }[];
  minorStars?: readonly { name: string; mutagen?: string }[];
  flyingTransformations: readonly { mutagen: string; star: string; targetIndex?: number; targetName: string; targetBranch: string; relation: string }[];
};

type NatalPalace = { index: number; name: string; earthlyBranch: string; majorStars: readonly { name: string }[]; minorStars: readonly { name: string }[] };
type ScopeLayer = { name: string; heavenlyStem: string; mutagen: readonly string[]; palaceNames: readonly string[] };
type ScopeFlyingPalace = Omit<FlyingPalace, 'flyingTransformations'> & { index: number; earthlyBranch: string; flyingTransformations: readonly { mutagen: string; star: string; targetIndex: number; targetName: string; targetBranch: string; relation: string }[] };

/** 按当前运限四化星名定位本命物理宫位及该层动态宫名。 */
export function locateScopeMutagens(palaces: readonly NatalPalace[], layer: ScopeLayer) {
  if (layer.mutagen.length !== 4 || layer.palaceNames.length !== 12) throw new Error(`紫微${layer.name}四化或宫序数据不完整。`);
  return MUTAGEN_LABELS.map((mutagen, index) => {
    const star = layer.mutagen[index];
    const matches = palaces.filter((palace) => [...palace.majorStars, ...palace.minorStars].some((item) => item.name === star));
    if (matches.length !== 1) throw new Error(`紫微${layer.name}化${mutagen}${star}落宫无法确认。`);
    const target = matches[0], scopePalace = layer.palaceNames[target.index];
    if (!scopePalace) throw new Error(`紫微${layer.name}化${mutagen}的运限宫名缺失。`);
    return { mutagen, star, targetIndex: target.index, natalPalace: target.name, targetBranch: target.earthlyBranch, scopePalace };
  });
}

export function formatScopeMutagens(items: ReturnType<typeof locateScopeMutagens>, scopeLabel = '该运限') {
  return items.map((item) => `化${item.mutagen}${item.star}→本命${item.natalPalace}（${item.targetBranch}），${scopeLabel}${item.scopePalace}`).join('；');
}

/** 构建指定运限十二宫的逐宫飞化结构（每宫以所在宫干飞禄权科忌，同时标注本命宫名与运限动态宫名）。 */
export function buildScopePalaceFlying(palaces: readonly ScopeFlyingPalace[], palaceNames: readonly string[]) {
  if (palaces.length !== 12 || palaceNames.length !== 12 || new Set(palaceNames).size !== 12) throw new Error('紫微运限宫序数据不完整。');
  return palaces.map((palace) => {
    const scopePalace = palaceNames[palace.index];
    if (!scopePalace || palace.flyingTransformations.length !== 4) throw new Error('紫微运限来源宫位资料不完整。');
    const transformations = palace.flyingTransformations.map((item) => {
      const targetScopePalace = palaceNames[item.targetIndex];
      if (!targetScopePalace) throw new Error('紫微运限飞化目标宫位缺失。');
      return {
        mutagen: item.mutagen,
        star: item.star,
        targetIndex: item.targetIndex,
        targetNatalPalace: item.targetName,
        targetScopePalace,
        targetBranch: item.targetBranch,
        relation: item.relation,
      };
    });
    return {
      index: palace.index,
      scopePalace,
      natalPalace: palace.name,
      heavenlyStem: palace.heavenlyStem,
      earthlyBranch: palace.earthlyBranch,
      transformations,
    };
  });
}

/** 同一本命宫干飞化按运限宫序重新标注，不另起宫干或计算流曜飞化。 */
export function formatScopeFlying(
  palaces: readonly ScopeFlyingPalace[],
  palaceNames: readonly string[],
  options?: { onlyScopePalaces?: ReadonlySet<string>; compact?: boolean },
) {
  const compact = Boolean(options?.compact);
  return buildScopePalaceFlying(palaces, palaceNames)
    .filter((palace) => !options?.onlyScopePalaces || options.onlyScopePalaces.has(palace.scopePalace))
    .map((palace) => {
      const targets = palace.transformations.map((item) => {
        const relation = item.relation === 'self' ? '，自化' : item.relation === 'opposite' ? '，对宫' : '';
        return compact
          ? `${item.mutagen}${item.star}→${item.targetScopePalace}(本${item.targetNatalPalace}·${item.targetBranch}${relation})`
          : `化${item.mutagen}${item.star}→${item.targetScopePalace}（本命${item.targetNatalPalace}·${item.targetBranch}${relation}）`;
      });
      return compact
        ? `${palace.scopePalace}(本${palace.natalPalace}·${palace.earthlyBranch}，${palace.heavenlyStem})：${targets.join('；')}`
        : `${palace.scopePalace}（本命${palace.natalPalace}·${palace.earthlyBranch}，${palace.heavenlyStem}干）：${targets.join('；')}`;
    }).join('\n');
}

/** 格式化已计算的本命宫干四化；不补充跨盘或运限飞化。 */
export function formatNatalFlying(palaces: readonly FlyingPalace[], compact = false) {
  // 仅完整十二宫才可把干支放在行首、用列名代替每一项的化星标签。
  if (compact && palaces.length === 12) {
    const branches = new Map(palaces.map(p => [p.name, p.earthlyBranch]));
    if (branches.size === 12 && palaces.every(p => p.earthlyBranch && p.flyingTransformations.length === MUTAGEN_LABELS.length
      && p.flyingTransformations.every((item, i) => item.mutagen === MUTAGEN_LABELS[i] && branches.get(item.targetName) === item.targetBranch))) {
      const rows = palaces.map(p => `${p.name}${p.heavenlyStem}${p.earthlyBranch}：${p.flyingTransformations.map(item =>
        `${item.star}→${item.targetName}${item.relation === 'self' ? '（自化）' : item.relation === 'opposite' ? '（对宫）' : ''}`).join('/')}`);
      return [`宫干支：${MUTAGEN_LABELS.join('/')}（星→宫）`, ...rows].join('\n');
    }
  }
  return palaces.map((palace) => `${palace.name}${palace.heavenlyStem}干：${palace.flyingTransformations.map((item) =>
    `化${item.mutagen}${item.star}→${item.targetName}${item.targetBranch}宫${item.relation === 'self' ? '（自化）' : item.relation === 'opposite' ? '（对宫）' : ''}`).join('；')}`).join('\n');
}

/** 按运限天干五虎遁真正起十二宫宫干，计算该运限层逐宫飞化及与本命生年四化的跨层引动链。 */
export function buildDynamicScopeFlying(
  palaces: readonly ScopeFlyingPalace[],
  scopeStem: HeavenlyStem,
  palaceNames: readonly string[],
  scopeLabel: string,
  mutagenSchool: MutagenSchool = 'default',
) {
  if (palaces.length !== 12 || palaceNames.length !== 12) throw new Error('紫微动态运限飞化宫序数据不完整。');
  const startStemIdx = HEAVENLY_STEMS.indexOf(TIGER_RULE[scopeStem]);
  const starTarget = new Map<string, ScopeFlyingPalace>();
  const natalMutagens = new Map<string, string>();
  for (const p of palaces) {
    for (const s of [...(p.majorStars ?? []), ...(p.minorStars ?? [])]) {
      starTarget.set(s.name, p);
      if (s.mutagen) natalMutagens.set(`${p.index}:${s.name}`, s.mutagen);
    }
  }
  const mutagenRow = STEM_MUTAGENS_BY_SCHOOL[mutagenSchool] ?? STEM_MUTAGENS_BY_SCHOOL.default;
  const scopePalaces = palaces.map((palace) => {
    const scopePalace = palaceNames[palace.index]!;
    const dynamicStem = HEAVENLY_STEMS[(startStemIdx + palace.index) % 10]!;
    const stars = mutagenRow[dynamicStem];
    const transformations = MUTAGEN_LABELS.flatMap((mutagen, idx) => {
      const star = stars[idx];
      const target = starTarget.get(star);
      if (!target) return [];
      const relation = target.index === palace.index ? 'self' : target.index === resolveOppositePalaceIndex(palace.index) ? 'opposite' : 'other';
      const birthMutagen = natalMutagens.get(`${target.index}:${star}`);
      return [{
        mutagen,
        star,
        targetIndex: target.index,
        targetNatalPalace: target.name,
        targetScopePalace: palaceNames[target.index]!,
        targetBranch: target.earthlyBranch,
        relation,
        ...(birthMutagen ? { birthMutagen } : {}),
      }];
    });
    return { index: palace.index, scopePalace, natalPalace: palace.name, dynamicStem, earthlyBranch: palace.earthlyBranch, transformations };
  });
  const byScopeIdx = new Map(scopePalaces.map((p) => [p.index, p]));
  const crossLayerChains: string[] = [];
  for (const p of scopePalaces) {
    if (!['命宫', '财帛', '官禄', '迁移', '夫妻', '福德'].includes(p.scopePalace)) continue;
    const lu = p.transformations.find((t) => t.mutagen === '禄');
    const ji = p.transformations.find((t) => t.mutagen === '忌');
    if (lu && lu.targetIndex !== p.index) {
      const nextJi = byScopeIdx.get(lu.targetIndex)?.transformations.find((t) => t.mutagen === '忌');
      if (nextJi) {
        const luTarget = byScopeIdx.get(lu.targetIndex)!;
        crossLayerChains.push(`${scopeLabel}${p.scopePalace}(${p.dynamicStem})禄${lu.star}→${luTarget.scopePalace}转忌${nextJi.star}→${nextJi.targetScopePalace}`);
      }
    }
    if (ji) {
      if (ji.birthMutagen === '忌') {
        crossLayerChains.push(`${scopeLabel}${p.scopePalace}(${p.dynamicStem})忌${ji.star}引动本命${ji.targetNatalPalace}生年忌`);
      } else if (ji.birthMutagen === '禄') {
        crossLayerChains.push(`${scopeLabel}${p.scopePalace}(${p.dynamicStem})忌${ji.star}逢本命${ji.targetNatalPalace}生年禄（禄忌交战）`);
      }
      if (ji.targetIndex !== p.index) {
        const nextJi = byScopeIdx.get(ji.targetIndex)?.transformations.find((t) => t.mutagen === '忌');
        if (nextJi && nextJi.targetIndex !== ji.targetIndex) {
          crossLayerChains.push(`${scopeLabel}${p.scopePalace}忌${ji.star}→${scopeLabel}${byScopeIdx.get(ji.targetIndex)!.scopePalace}追忌${nextJi.star}→本命${nextJi.targetNatalPalace}`);
        }
      }
    }
  }
  return { scopeLabel, scopeStem, scopePalaces, crossLayerChains: [...new Set(crossLayerChains)] };
}

export function formatDynamicScopeFlying(
  dynamic: ReturnType<typeof buildDynamicScopeFlying>,
  options?: { onlyScopePalaces?: ReadonlySet<string>; compact?: boolean },
): string {
  const compact = Boolean(options?.compact);
  const rows = dynamic.scopePalaces
    .filter((p) => !options?.onlyScopePalaces || options.onlyScopePalaces.has(p.scopePalace))
    .map((p) => {
      const list = p.transformations.map((t) => {
        const rel = t.relation === 'self' ? '·自' : t.relation === 'opposite' ? '·冲' : '';
        const birth = t.birthMutagen ? `·生${t.birthMutagen}` : '';
        if (compact) {
          return `${t.mutagen}${t.star}→${t.targetScopePalace}${rel}${birth}`;
        }
        const relFull = t.relation === 'self' ? '·自化' : t.relation === 'opposite' ? '·对宫' : '';
        const birthFull = t.birthMutagen ? `·叠生年${t.birthMutagen}` : '';
        return `化${t.mutagen}${t.star}→${t.targetScopePalace}(本${t.targetNatalPalace}${relFull}${birthFull})`;
      }).join(compact ? ' ' : '；');
      return `${dynamic.scopeLabel}${p.scopePalace}(${p.dynamicStem}${p.earthlyBranch}${compact ? '' : `·本${p.natalPalace}`})：${list}`;
    });
  const chainCap = compact ? 3 : 6;
  const chainLine = dynamic.crossLayerChains.length
    ? `\n跨层连环：${dynamic.crossLayerChains.slice(0, chainCap).join('；')}${dynamic.crossLayerChains.length > chainCap ? `（共${dynamic.crossLayerChains.length}条，列前${chainCap}条）` : ''}`
    : '';
  return `${rows.join('\n')}${chainLine}`;
}

/** 提炼本命十二宫的离心自化、对宫飞入向心（明确区分发射宫与受入宫）、
 * 生年四化与自化/向心交汇、暗合宫联动及多宫集禄/集忌、同宫禄忌交战、双忌冲本宫与三方四正汇入焦点。 */
export function formatFeixingHighlights(palaces: readonly FlyingPalace[], options?: { compact?: boolean }): string {
  const compact = Boolean(options?.compact);
  const selfItems: string[] = [];
  const centripetalIncoming: string[] = [];
  const natalSelfLinks: string[] = [];
  const natalCentripetalLinks: string[] = [];
  const hiddenLinks: string[] = [];
  const luTargets = new Map<string, string[]>();
  const jiTargets = new Map<string, string[]>();

  const indexed = palaces.map((p, idx) => ({ ...p, index: p.index ?? idx }));
  const natalMutagensByIndex = new Map<number, Map<string, string>>();
  for (const palace of indexed) {
    const map = new Map<string, string>();
    for (const star of [...(palace.majorStars ?? []), ...(palace.minorStars ?? [])]) {
      if (star.mutagen) map.set(star.name, star.mutagen);
    }
    natalMutagensByIndex.set(palace.index, map);
  }

  for (const palace of indexed) {
    const natalMutagens = natalMutagensByIndex.get(palace.index)!;
    const hiddenOpp = resolveHiddenCombinePalace(indexed, palace);
    const oppIdx = resolveOppositePalaceIndex(palace.index);
    for (const item of palace.flyingTransformations) {
      const targetIdx = item.targetIndex ?? indexed.find((p) => p.name === item.targetName)?.index;
      if (item.relation === 'self') {
        selfItems.push(`${palace.name}离心自化${item.mutagen}（${item.star}）`);
        const natalMut = natalMutagens.get(item.star);
        if (natalMut) {
          natalSelfLinks.push(`${palace.name}${item.star}生年化${natalMut}兼离心自化${item.mutagen}`);
        }
      } else if (item.relation === 'opposite' || targetIdx === oppIdx) {
        centripetalIncoming.push(
          `对宫${palace.name}化${item.mutagen}${item.star}飞入${item.targetName}（${item.targetName}向心${item.mutagen}·${item.mutagen === '忌' ? `反冲${palace.name}` : `照冲${palace.name}`}）`,
        );
        if (targetIdx !== undefined) {
          const targetNatalMut = natalMutagensByIndex.get(targetIdx)?.get(item.star);
          if (targetNatalMut) {
            natalCentripetalLinks.push(`${item.targetName}${item.star}生年化${targetNatalMut}受对宫${palace.name}向心化${item.mutagen}`);
          }
        }
      }
      if (hiddenOpp && (targetIdx === hiddenOpp.index || item.targetName === hiddenOpp.name) && (item.mutagen === '禄' || item.mutagen === '忌')) {
        hiddenLinks.push(`${palace.name}化${item.mutagen}${item.star}→暗合${hiddenOpp.name}`);
      }
      if (item.mutagen === '禄') {
        const list = luTargets.get(item.targetName) ?? [];
        list.push(`${palace.name}化禄${item.star}`);
        luTargets.set(item.targetName, list);
      } else if (item.mutagen === '忌') {
        const list = jiTargets.get(item.targetName) ?? [];
        list.push(`${palace.name}化忌${item.star}`);
        jiTargets.set(item.targetName, list);
      }
    }
  }

  const multiLu = [...luTargets.entries()]
    .filter(([, sources]) => sources.length >= 2)
    .map(([target, sources]) => `${target}（${sources.join('、')}）`);
  const multiJi = [...jiTargets.entries()]
    .filter(([, sources]) => sources.length >= 2)
    .map(([target, sources]) => `${target}（${sources.join('、')}）`);
  const luJiConflicts = [...luTargets.entries()]
    .filter(([target]) => jiTargets.has(target))
    .map(([target, luSources]) => `${target}（禄[${luSources.join('、')}]×忌[${jiTargets.get(target)!.join('、')}]）`);
  const jiClashCounts = new Map<string, string[]>();
  for (const palace of indexed) {
    for (const item of palace.flyingTransformations) {
      if (item.mutagen !== '忌') continue;
      const tIdx = item.targetIndex ?? indexed.find((p) => p.name === item.targetName)?.index;
      if (tIdx === undefined) continue;
      const oppPal = indexed.find((p) => p.index === resolveOppositePalaceIndex(tIdx));
      if (!oppPal) continue;
      const list = jiClashCounts.get(oppPal.name) ?? [];
      list.push(`${palace.name}忌${item.star}→${item.targetName}`);
      jiClashCounts.set(oppPal.name, list);
    }
  }
  const doubleJiClashes = [...jiClashCounts.entries()]
    .filter(([, list]) => list.length >= 2)
    .map(([oppName, list]) => `${oppName}受${list.length}忌反冲（${list.join('、')}）`);
  const triadNet = ['命宫', '财帛', '官禄', '夫妻'].flatMap((name) => {
    const p = indexed.find((item) => item.name === name);
    if (!p) return [];
    const triadNames = new Set([p.index, (p.index + 4) % 12, (p.index + 8) % 12, resolveOppositePalaceIndex(p.index)]
      .map((idx) => indexed.find((item) => item.index === idx)?.name)
      .filter((x): x is string => Boolean(x)));
    const luIn = [...triadNames].reduce((sum, n) => sum + (luTargets.get(n)?.length ?? 0), 0);
    const jiIn = [...triadNames].reduce((sum, n) => sum + (jiTargets.get(n)?.length ?? 0), 0);
    return [`${name}三方禄${luIn}/忌${jiIn}`];
  });

  if (compact) {
    const cap = (items: string[], limit = 2) => items.length ? formatCappedList(items, limit) : '无';
    const shortNet = triadNet.map((s) => s.replace(/宫?三方禄/u, '').replace('/忌', '/'));
    const compactSelf = selfItems.map((s) => s.replace('离心自化', ''));
    const compactIn = centripetalIncoming.map((s) => s.replace(/^对宫/, '').replace(/（[^）]+）$/, ''));
    const compactLuJi = [...luTargets.entries()]
      .filter(([target]) => jiTargets.has(target))
      .map(([target, luSources]) => `${target}(禄${luSources.length}×忌${jiTargets.get(target)!.length})`);
    const compactDoubleJi = [...jiClashCounts.entries()]
      .filter(([, list]) => list.length >= 2)
      .map(([oppName, list]) => `${oppName}受${list.length}忌冲`);
    return [
      `离心自化：${cap(compactSelf, 2)}`,
      `生年四化叠自化：${cap(natalSelfLinks, 1)}`,
      `对宫射入：${cap(compactIn, 1)}`,
      ...(hiddenLinks.length ? [`暗合：${cap(hiddenLinks, 1)}`] : []),
      ...(compactLuJi.length ? [`禄忌交战：${cap(compactLuJi, 1)}`] : []),
      ...(compactDoubleJi.length ? [`双忌反冲：${cap(compactDoubleJi, 1)}`] : []),
      `三方净计：${shortNet.join(' ')}`,
    ].join('\n');
  }
  return [
    `离心自化：${selfItems.join('；') || '无'}`,
    `生年四化叠自化：${natalSelfLinks.join('；') || '无'}`,
    ...(natalCentripetalLinks.length ? [`生年四化受向心：${natalCentripetalLinks.join('；')}`] : []),
    `对宫射入（受入宫向心/相冲）：${centripetalIncoming.length > 4 ? `\n- ${centripetalIncoming.join('\n- ')}` : (centripetalIncoming.join('；') || '无')}`,
    `暗合宫禄忌联动：${hiddenLinks.join('；') || '无'}`,
    `多宫集禄焦点（>=2宫化禄入）：${multiLu.join('；') || '无'}`,
    `多宫集忌焦点（>=2宫化忌入）：${multiJi.join('；') || '无'}`,
    `同宫禄忌交战：${luJiConflicts.join('；') || '无'}`,
    `双忌及以上反冲对宫：${doubleJiClashes.join('；') || '无'}`,
    `核心三方四正汇入净计：${triadNet.join('；')}`,
  ].join('\n');
}

const KEY_NATAL_TARGETS = new Set(['命宫', '夫妻', '财帛', '官禄', '福德', '田宅']);

/** 提炼运限命宫及三方四正在所选运限内以所在宫干飞化冲照本命核心宫位的重点脉络。 */
export function formatScopeFlyingHighlights(
  palaces: readonly ScopeFlyingPalace[],
  scopeLabel: string,
  palaceNames: readonly string[],
  options?: { compact?: boolean },
): string {
  const focusPalaces = new Set(['命宫', '财帛', '官禄', '迁移']);
  const hits: string[] = [];
  for (const palace of palaces) {
    const scopePalace = palaceNames[palace.index];
    if (!scopePalace || !focusPalaces.has(scopePalace)) continue;
    for (const item of palace.flyingTransformations) {
      const targetScope = palaceNames[item.targetIndex];
      if (
        (item.mutagen === '禄' || item.mutagen === '忌')
        && (KEY_NATAL_TARGETS.has(item.targetName) || (targetScope !== undefined && KEY_NATAL_TARGETS.has(targetScope)))
      ) {
        hits.push(
          options?.compact
            ? `${scopeLabel}${scopePalace}(${palace.heavenlyStem})化${item.mutagen}${item.star}→${item.targetName}`
            : `${scopeLabel}${scopePalace}（本命${palace.name}·${palace.heavenlyStem}干）化${item.mutagen}${item.star}→本命${item.targetName}（${scopeLabel}${targetScope}）`,
        );
      }
    }
  }
  if (!hits.length) return '未命中重点宫位禄忌引动';
  if (options?.compact) return formatCappedList(hits, 2);
  return hits.length > 2 ? `\n- ${hits.join('\n- ')}` : hits.join('；');
}
