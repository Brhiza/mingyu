import { formatCappedList } from './shared/list-format';
import { resolveHiddenCombinePalace } from './ziwei/palace-utils';
import type { ZiweiExactData } from './ziwei';

type Natal = ZiweiExactData['natal'];
type PersonId = 'person1' | 'person2';

/** 将一方宫干化星定位到另一方本命盘，同时标记目标宫离心自化（禄出/破禄/叠忌）与暗合宫跨盘联动。 */
function direction(from: PersonId, to: PersonId, source: Natal, target: Natal) {
  const stars = new Map<string, Natal['palaces']>();
  for (const palace of target.palaces) for (const star of [...palace.majorStars, ...palace.minorStars]) {
    const matches = stars.get(star.name) ?? [];
    if (!matches.some((item) => item.index === palace.index)) matches.push(palace);
    stars.set(star.name, matches);
  }
  const paths = [], gaps = [];
  for (const palace of source.palaces) for (const flying of palace.flyingTransformations) {
    const matches = stars.get(flying.star) ?? [];
    const common = { sourcePerson: from, targetPerson: to, sourcePalace: palace.name, sourceBranch: palace.earthlyBranch,
      sourceStem: palace.heavenlyStem, mutagen: flying.mutagen, star: flying.star };
    if (matches.length === 1) {
      const match = matches[0]!;
      const targetSelfLu = flying.mutagen === '禄' && (match.flyingTransformations ?? []).some((ft) => ft.relation === 'self' && ft.mutagen === '禄');
      const targetSelfJi = (flying.mutagen === '禄' || flying.mutagen === '忌') && (match.flyingTransformations ?? []).some((ft) => ft.relation === 'self' && ft.mutagen === '忌');
      const hiddenPartner = resolveHiddenCombinePalace(target.palaces, match);
      const isHiddenLink = Boolean(hiddenPartner && hiddenPartner.earthlyBranch === palace.earthlyBranch);
      paths.push({
        ...common,
        targetPalace: match.name,
        targetBranch: match.earthlyBranch,
        targetBody: match.isBodyPalace,
        ...(targetSelfLu ? { targetSelfLuOut: true as const } : {}),
        ...(targetSelfJi ? { targetSelfJiBreak: true as const } : {}),
        ...(isHiddenLink ? { hiddenCombineCross: true as const } : {}),
      });
    } else {
      gaps.push({ ...common, reason: matches.length ? '目标盘同名星曜落宫不唯一' : '目标盘缺少同名星曜',
        candidatePalaces: matches.map((match) => `${match.name}（${match.earthlyBranch}）`) });
    }
  }
  return { paths, gaps };
}

export function locateCrossFlying(first: Natal, second: Natal) {
  const a = direction('person1', 'person2', first, second);
  const b = direction('person2', 'person1', second, first);
  return { paths: [...a.paths, ...b.paths], gaps: [...a.gaps, ...b.gaps] };
}

/** 扫描跨盘 2 步互飞闭环（A宫→B宫→A宫）、禄转忌/忌转忌链与禄入对方自化禄出点。 */
export function findCrossFlyingChains(
  flying: ReturnType<typeof locateCrossFlying>,
  people: Record<PersonId, string>,
) {
  const focus = new Set(['命宫', '夫妻', '财帛', '官禄', '福德', '田宅']);
  const bySource = new Map<string, ReturnType<typeof locateCrossFlying>['paths']>();
  for (const path of flying.paths) {
    const key = `${path.sourcePerson}:${path.sourcePalace}`;
    const list = bySource.get(key) ?? [];
    list.push(path);
    bySource.set(key, list);
  }
  const mutualLoops: string[] = [];
  const seenLoops = new Set<string>();
  const luJiChains: string[] = [];
  const seenChains = new Set<string>();
  const luSelfOut: string[] = [];

  for (const step1 of flying.paths) {
    if (!focus.has(step1.sourcePalace) && !focus.has(step1.targetPalace)) continue;
    if (step1.mutagen === '禄' && ('targetSelfLuOut' in step1 || 'targetSelfJiBreak' in step1)) {
      const note = 'targetSelfLuOut' in step1 ? '目标宫自化禄(禄出流失)' : '目标宫自化忌(破禄増耗)';
      luSelfOut.push(`${people[step1.sourcePerson]}${step1.sourcePalace}禄(${step1.star})→${people[step1.targetPerson]}${step1.targetPalace}［${note}］`);
    }
    const nexts = bySource.get(`${step1.targetPerson}:${step1.targetPalace}`) ?? [];
    for (const step2 of nexts) {
      if (step2.targetPalace === step1.sourcePalace && step2.mutagen === step1.mutagen) {
        const key = [
          `${step1.sourcePerson}:${step1.sourcePalace}:${step1.mutagen}`,
          `${step2.sourcePerson}:${step2.sourcePalace}:${step2.mutagen}`,
        ].sort().join('<->');
        if (!seenLoops.has(key)) {
          seenLoops.add(key);
          mutualLoops.push(`${people[step1.sourcePerson]}${step1.sourcePalace}↔${people[step2.sourcePerson]}${step2.sourcePalace}互飞${step1.mutagen}(${step1.star}/${step2.star})`);
        }
      } else if ((step1.mutagen === '禄' && step2.mutagen === '忌') || (step1.mutagen === '忌' && step2.mutagen === '忌')) {
        const key = `${step1.sourcePerson}:${step1.sourcePalace}:${step1.mutagen}->${step2.sourcePerson}:${step2.sourcePalace}:${step2.mutagen}->${step2.targetPalace}`;
        if (!seenChains.has(key) && focus.has(step1.sourcePalace) && focus.has(step2.targetPalace)) {
          seenChains.add(key);
          const tag = step1.mutagen === '禄' ? '跨盘禄转忌' : '跨盘忌转忌';
          luJiChains.push(`${tag}：${people[step1.sourcePerson]}${step1.sourcePalace}(${step1.star})→${people[step2.sourcePerson]}${step2.sourcePalace}(${step2.star})→${people[step2.targetPerson]}${step2.targetPalace}`);
        }
      }
    }
  }
  return { mutualLoops, luJiChains, luSelfOut };
}

export function formatCrossFlying(flying: ReturnType<typeof locateCrossFlying>, people: Record<PersonId, string>) {
  const grouped = new Map<string, { prefix: string; paths: string[] }>();
  for (const path of [...flying.paths, ...flying.gaps]) {
    const key = `${path.sourcePerson}/${path.sourceBranch}`;
    const group = grouped.get(key) ?? { prefix: `${people[path.sourcePerson]}${path.sourcePalace}（${path.sourceStem}${path.sourceBranch}）→${people[path.targetPerson]}`, paths: [] };
    const extraTags = 'targetPalace' in path
      ? [
          'targetSelfLuOut' in path && path.targetSelfLuOut ? '对方自化禄出' : '',
          'targetSelfJiBreak' in path && path.targetSelfJiBreak ? '对方自化忌' : '',
          'hiddenCombineCross' in path && path.hiddenCombineCross ? '暗合宫' : '',
        ].filter(Boolean)
      : [];
    group.paths.push('targetPalace' in path
      ? `化${path.mutagen}${path.star}→${path.targetPalace}（${path.targetBranch}${path.targetBody ? '，身宫' : ''}${extraTags.length ? `，${extraTags.join('/')}` : ''}）`
      : `化${path.mutagen}${path.star}→${path.reason}${path.candidatePalaces.length ? `（${path.candidatePalaces.join('、')}）` : ''}`);
    grouped.set(key, group);
  }
  const chains = findCrossFlyingChains(flying, people);
  const chainBlocks = [
    chains.mutualLoops.length ? `跨盘互飞闭环：${formatCappedList(chains.mutualLoops, 6)}` : '',
    chains.luJiChains.length ? `跨盘连环转忌：${formatCappedList(chains.luJiChains, 6)}` : '',
    chains.luSelfOut.length ? `飞禄遇对方自化：${formatCappedList(chains.luSelfOut, 6)}` : '',
  ].filter(Boolean);
  return [...[...grouped.values()].map((group) => `${group.prefix}：${group.paths.join('；')}`), ...chainBlocks].join('\n');
}
