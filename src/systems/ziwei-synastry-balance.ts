import catalog from './ziwei/data/independent-ziwei-synastry-catalog.json';
import { indexBy } from './shared/declarative';
import { normalizeZiweiPalaceName, resolveEffectivePalaceMajorStars } from './ziwei/index';
import type { ZiweiExactData } from './ziwei';
import { locateCrossFlying } from './ziwei-cross-flying';

type PersonId = 'person1' | 'person2';
type Natal = ZiweiExactData['natal'];
type RelationshipKey = keyof typeof catalog.roles;

const stars = (palace: Natal['palaces'][number]) => [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars];
const AUSPICIOUS_RELIEF_STARS = new Set(catalog.AUSPICIOUS_RELIEF_STARS);
const MALEFIC_STARS = new Set(catalog.maleficStars);
const SELF_KEY_PALACES = new Set(catalog.SELF_KEY_PALACES);
const RELATION_FOCUS_PALACES: Record<RelationshipKey, string[]> = catalog.RELATION_FOCUS_PALACES as Record<RelationshipKey, string[]>;
const VOID_STARS = new Set(['地空', '地劫', '截空', '旬空', '空亡']);
export const MARRIAGE_MOBILITY_RE = /(?:异地|跨城|同城|定居|搬迁|迁居|两地|出差|出海)/u;

export interface ZiweiSynastryJiModulation {
  direction: 'person1->person2' | 'person2->person1';
  sourceType: '宫干飞忌' | '生年化忌';
  sourcePalace: string;
  star: string;
  targetPalace: string;
  oppClashTarget?: string;
  targetBranch: string;
  targetBody: boolean;
  status: '有缓冲' | '吉煞并见（须防叠忌/交战）' | '叠忌承压' | '无明解';
  reliefFactors: string[];
  aggravationFactors?: string[];
}

export interface ZiweiSynastryFlyingBalance {
  relationship: RelationshipKey;
  luPattern: '双向互禄' | '单向飞禄牵引（第一人→第二人）' | '单向飞禄牵引（第二人→第一人）' | '未见核心宫位互禄';
  p1ToP2Lu: string[];
  p2ToP1Lu: string[];
  jiModulations: ZiweiSynastryJiModulation[];
  coreOverlays: string[];
  coreOverlayQuality?: Record<string, number>;
}

export function buildZiweiSynastryFlyingBalance(
  first: Natal,
  second: Natal,
  relationship: RelationshipKey,
  crossFlyingInput?: ReturnType<typeof locateCrossFlying>,
  crossMutagensInput?: Array<{
    sourcePerson: PersonId;
    targetPerson: PersonId;
    star: string;
    mutagen: string;
    sourcePalace: string;
    sourceBody: boolean;
    targetPalace: string;
    targetBody: boolean;
    targetEarthlyBranch: string;
  }>,
  question?: string,
): ZiweiSynastryFlyingBalance {
  const crossFlying = crossFlyingInput ?? locateCrossFlying(first, second);
  const crossMutagens = crossMutagensInput ?? [];
  const focusSet = new Set(RELATION_FOCUS_PALACES[relationship] ?? ['命', '夫妻']);
  if (relationship === 'marriage' && MARRIAGE_MOBILITY_RE.test(question ?? '')) {
    focusSet.add('迁移');
    focusSet.add('田宅');
  }
  const targetKeySet = new Set([...SELF_KEY_PALACES, ...focusSet]);
  const natals: Record<PersonId, Natal> = { person1: first, person2: second };

  const isSourceFocus = (palaceName: string, person: PersonId) => {
    const norm = normalizeZiweiPalaceName(palaceName);
    if (SELF_KEY_PALACES.has(norm) || focusSet.has(norm)) return true;
    const palace = natals[person].palaces.find((p) => normalizeZiweiPalaceName(p.name) === norm);
    return Boolean(palace?.isBodyPalace);
  };

  const isTargetKey = (palaceName: string, isBody: boolean) =>
    isBody || targetKeySet.has(normalizeZiweiPalaceName(palaceName));

  const locateOppositeTarget = (targetPerson: PersonId, targetBranch: string) => {
    const targetPalaces = natals[targetPerson].palaces;
    const idx = targetPalaces.findIndex((p) => p.earthlyBranch === targetBranch);
    if (idx < 0) return undefined;
    return targetPalaces[(idx + 6) % 12];
  };

  const originPalaces = {
    person1: new Set(natals.person1.palaces.filter((p) => p.isOriginalPalace).map((p) => normalizeZiweiPalaceName(p.name))),
    person2: new Set(natals.person2.palaces.filter((p) => p.isOriginalPalace).map((p) => normalizeZiweiPalaceName(p.name))),
  };
  const flyingHits = crossFlying.paths.map((path) => {
    const opp = path.mutagen === '忌' ? locateOppositeTarget(path.targetPerson, path.targetBranch) : undefined;
    const hitsOpp = Boolean(opp && isTargetKey(opp.name, opp.isBodyPalace));
    const isOriginPalace = originPalaces[path.sourcePerson].has(normalizeZiweiPalaceName(path.sourcePalace));
    return {
      ...path,
      isOriginPalace,
      sourceType: path.mutagen === '忌' ? ('宫干飞忌' as const) : ('宫干飞禄' as const),
      label: `${path.sourcePalace}飞${path.mutagen}(${path.star})→${path.targetPalace}`,
      isFocused: isSourceFocus(path.sourcePalace, path.sourcePerson),
      oppClashTarget: hitsOpp && opp ? `${opp.name}${opp.majorStars.length === 0 ? '(空宫借星)' : ''}` : undefined,
    };
  });
  const birthHits = crossMutagens.map((item) => {
    const opp = item.mutagen === '忌' ? locateOppositeTarget(item.targetPerson, item.targetEarthlyBranch) : undefined;
    const hitsOpp = Boolean(opp && isTargetKey(opp.name, opp.isBodyPalace));
    return {
      ...item,
      isOriginPalace: false,
      targetBranch: item.targetEarthlyBranch,
      sourceType: item.mutagen === '忌' ? ('生年化忌' as const) : ('生年化禄' as const),
      label: `生年化${item.mutagen}(${item.star})入${item.targetPalace}`,
      isFocused: true,
      oppClashTarget: hitsOpp && opp ? `${opp.name}${opp.majorStars.length === 0 ? '(空宫借星)' : ''}` : undefined,
    };
  });
  const allHits = [...flyingHits, ...birthHits];
  const coreHits = allHits.filter((item) =>
    item.isFocused && (isTargetKey(item.targetPalace, item.targetBody) || Boolean(item.oppClashTarget)));
  const luFor = (person: PersonId) => coreHits.filter((hit) => hit.mutagen === '禄' && hit.sourcePerson === person && isTargetKey(hit.targetPalace, hit.targetBody))
    .map((hit) => hit.label + (hit.targetBody ? '(身)' : ''));
  const p1ToP2Lu = luFor('person1');
  const p2ToP1Lu = luFor('person2');

  const luDirection = p1ToP2Lu.length ? (p2ToP1Lu.length ? 'both' : 'first') : p2ToP1Lu.length ? 'second' : 'neither';
  const luPattern = catalog.luPatterns[luDirection] as ZiweiSynastryFlyingBalance['luPattern'];

  const originJiKeys = new Set(
    coreHits
      .filter((h) => h.mutagen === '忌' && h.sourceType === '宫干飞忌' && h.isOriginPalace)
      .map((h) => `${h.sourcePerson}:${h.targetPerson}:${h.star}:${h.targetBranch}`),
  );
  const jiHitKey = (hit: (typeof coreHits)[number]) =>
    hit.sourceType === '宫干飞忌'
      ? (hit.isOriginPalace
        ? `origin:${hit.sourcePerson}:${hit.targetPerson}:${hit.star}:${hit.targetBranch}`
        : `fly:${hit.sourcePerson}:${hit.sourcePalace}:${hit.star}:${hit.targetBranch}`)
      : (originJiKeys.has(`${hit.sourcePerson}:${hit.targetPerson}:${hit.star}:${hit.targetBranch}`)
        ? `origin:${hit.sourcePerson}:${hit.targetPerson}:${hit.star}:${hit.targetBranch}`
        : `birth:${hit.sourcePerson}:${hit.star}:${hit.targetBranch}`);

  const uniqueCoreJiHits: (typeof coreHits)[number][] = [];
  const seenCoreJi = new Map<string, number>();
  for (const hit of coreHits) {
    if (hit.mutagen !== '忌') continue;
    const key = jiHitKey(hit);
    const existingIdx = seenCoreJi.get(key);
    if (existingIdx !== undefined) {
      const existing = uniqueCoreJiHits[existingIdx]!;
      if (!existing.sourcePalace.includes('同源') && (existing.isOriginPalace || hit.isOriginPalace)) {
        const pal = existing.isOriginPalace ? existing.sourcePalace : hit.sourcePalace;
        uniqueCoreJiHits[existingIdx] = {
          ...(existing.isOriginPalace ? existing : hit),
          sourcePalace: `${pal}(来因同源生年)`,
        };
      }
      continue;
    }
    seenCoreJi.set(key, uniqueCoreJiHits.length);
    uniqueCoreJiHits.push(hit);
  }

  const findTargetPalaceModulation = (
    sourcePerson: PersonId,
    targetPerson: PersonId,
    targetPalaceName: string,
    targetBranch: string,
    currentKey: string,
    jiStar: string,
  ) => {
    const factors: string[] = [];
    const severeAggravations: string[] = [];
    const minorAggravations: string[] = [];
    const targetNorm = normalizeZiweiPalaceName(targetPalaceName);
    const fromOwner = sourcePerson === 'person1' ? '第一人' : '第二人';
    const toOwner = targetPerson === 'person1' ? '第一人' : '第二人';

    const sameStarLuJiFactors: string[] = [];
    for (const hit of allHits) {
      if (!hit.isFocused || hit.targetPerson !== targetPerson || hit.targetBranch !== targetBranch
        || (hit.mutagen !== '禄' && hit.mutagen !== '科')) continue;
      const hitFrom = hit.sourcePerson === 'person1' ? '第一人' : '第二人';
      const origin = hit.sourceType.startsWith('宫干') ? `${hit.sourcePalace}飞` : '生年化';
      const sameStarLuJi = hit.mutagen === '禄' && hit.star === jiStar;
      if (!sameStarLuJi) {
        factors.push(`${hitFrom}${origin}${hit.mutagen}(${hit.star})同宫缓解`);
      } else {
        sameStarLuJiFactors.push(`${hitFrom}${origin}禄(${hit.star})`);
      }
      if (hit.mutagen === '禄') {
        minorAggravations.push(sameStarLuJi
          ? `同宫${hitFrom}${origin}禄(${hit.star})与忌同星（禄忌交战）`
          : `同宫${hitFrom}${origin}禄(${hit.star})与${jiStar}忌同宫（吉煞交错/禄忌交战）`);
      }
    }
    const otherSameTargetJi = uniqueCoreJiHits
      .filter((hit) => hit.sourcePerson === sourcePerson && hit.targetPerson === targetPerson
        && hit.targetBranch === targetBranch && jiHitKey(hit) !== currentKey)
      .map((hit) => (hit.sourceType === '宫干飞忌' ? `${hit.sourcePalace}飞忌(${hit.star})` : `生年化忌(${hit.star})`));
    if (otherSameTargetJi.length > 0) {
      severeAggravations.push(`${fromOwner}多路化忌同入（另见${otherSameTargetJi.join('、')}，形成跨盘叠忌）`);
    }
    const targetPalaces = natals[targetPerson].palaces;
    const palace = targetPalaces.find(
      (p) => p.earthlyBranch === targetBranch || normalizeZiweiPalaceName(p.name) === targetNorm,
    );
    if (palace) {
      const allStars = stars(palace);
      for (const s of allStars) {
        if (s.mutagen === '忌') severeAggravations.push(`${toOwner}本命${s.name}化忌（形成叠忌）`);
        else if (s.mutagen === '禄') {
          const sameStarNatalLuJi = s.name === jiStar;
          if (!sameStarNatalLuJi) factors.push(`${toOwner}本命${s.name}化禄`);
          else sameStarLuJiFactors.push(`${toOwner}本命${s.name}化禄`);
          minorAggravations.push(sameStarNatalLuJi
            ? `同宫${toOwner}本命${s.name}化禄与忌同星（禄忌交战）`
            : `同宫${toOwner}本命${s.name}化禄与${jiStar}忌同宫（吉煞交错/禄忌交战）`);
        } else if (s.mutagen === '权' || s.mutagen === '科') {
          factors.push(`${toOwner}本命${s.name}化${s.mutagen}`);
        } else if (AUSPICIOUS_RELIEF_STARS.has(s.name) && s.name !== jiStar) {
          const skipBrokenLuCun = s.name === '禄存' && allStars.some((x) => VOID_STARS.has(x.name) || x.mutagen === '忌');
          if (!skipBrokenLuCun) factors.push(`${toOwner}本命${s.name}`);
        }
        if (MALEFIC_STARS.has(s.name)) minorAggravations.push(`${toOwner}本命${s.name}`);
      }
      for (const ft of palace.flyingTransformations ?? []) {
        if (ft.relation === 'self' && ft.mutagen === '忌') {
          severeAggravations.push(
            ft.star === jiStar
              ? `${toOwner}本宫同星自化忌(${ft.star})（忌出/拆解）`
              : `${toOwner}本宫异星自化忌(${ft.star})（双忌碰撞）`,
          );
        } else if (ft.relation === 'self' && ft.mutagen === '禄') {
          minorAggravations.push(`${toOwner}本宫自化禄(${ft.star})（禄出易散，逢飞忌增耗）`);
        }
      }
      // 核查目标宫邻宫羊陀夹忌与对宫双忌反冲 / 空宫借对宫四化
      const prev = targetPalaces[(palace.index + 11) % 12];
      const next = targetPalaces[(palace.index + 1) % 12];
      if (prev && next) {
        const prevNames = new Set(stars(prev).map((s) => s.name));
        const nextNames = new Set(stars(next).map((s) => s.name));
        if ((prevNames.has('擎羊') && nextNames.has('陀罗')) || (prevNames.has('陀罗') && nextNames.has('擎羊'))) {
          severeAggravations.push(`${toOwner}邻宫羊陀夹制（形成羊陀夹忌叠忌）`);
        }
      }
      const opp = targetPalaces[(palace.index + 6) % 12];
      if (opp) {
        for (const oppStar of [...opp.majorStars, ...opp.minorStars]) {
          if (oppStar.mutagen === '忌') {
            severeAggravations.push(`${toOwner}对宫${opp.name}${oppStar.name}化忌反冲（形成对宫叠忌）`);
          }
        }
        for (const ft of opp.flyingTransformations ?? []) {
          if (ft.relation === 'opposite' && ft.mutagen === '忌') {
            severeAggravations.push(`${toOwner}对宫${opp.name}向心飞忌(${ft.star})冲入（形成对宫叠忌）`);
          }
        }
        if (palace.majorStars.length === 0) {
          for (const oppMajor of opp.majorStars) {
            if (oppMajor.mutagen === '权' || oppMajor.mutagen === '科') {
              factors.push(`${toOwner}空宫借对宫${opp.name}${oppMajor.name}化${oppMajor.mutagen}`);
            } else if (oppMajor.mutagen === '禄' && oppMajor.name !== jiStar) {
              factors.push(`${toOwner}空宫借对宫${opp.name}${oppMajor.name}化禄`);
              minorAggravations.push(`空宫借对宫${oppMajor.name}化禄与${jiStar}忌交战`);
            }
          }
        }
      }
    }

    if (!factors.length && sameStarLuJiFactors.length) {
      factors.push(`仅同星禄忌交战(${sameStarLuJiFactors.join('、')}，不作纯缓冲论)`);
    }

    return {
      reliefFactors: [...new Set(factors)],
      aggravationFactors: [...new Set([...severeAggravations, ...minorAggravations])],
    };
  };

  const resolveJiModulationStatus = (
    reliefFactors: readonly string[],
    aggravationFactors: readonly string[],
  ): ZiweiSynastryJiModulation['status'] => {
    const hasRelief = reliefFactors.some((f) => !f.startsWith('仅同星禄忌交战'));
    const hasHeavyStack = aggravationFactors.some((f) => /叠忌|自化忌/.test(f));
    const hasAggravation = aggravationFactors.length > 0 || reliefFactors.some((f) => f.includes('禄忌交战'));
    if (hasHeavyStack && hasRelief) return '吉煞并见（须防叠忌/交战）';
    if (hasHeavyStack) return '叠忌承压';
    if (hasRelief && hasAggravation) return '吉煞并见（须防叠忌/交战）';
    if (hasRelief) return '有缓冲';
    return '无明解';
  };

  const jiModulations: ZiweiSynastryJiModulation[] = [];
  for (const hit of uniqueCoreJiHits) {
    const { sourceType, sourcePerson, sourcePalace, targetPerson, star, targetPalace, targetBranch, targetBody, oppClashTarget } = hit;
    const key = jiHitKey(hit);
    const { reliefFactors, aggravationFactors } = findTargetPalaceModulation(
      sourcePerson, targetPerson, targetPalace, targetBranch, key, star,
    );
    jiModulations.push({
      direction: sourcePerson === 'person1' ? 'person1->person2' : 'person2->person1',
      sourceType: sourceType === '生年化忌' ? '生年化忌' : '宫干飞忌', sourcePalace, star, targetPalace,
      ...(oppClashTarget ? { oppClashTarget } : {}),
      targetBranch, targetBody,
      status: resolveJiModulationStatus(reliefFactors, aggravationFactors),
      reliefFactors,
      ...(aggravationFactors.length ? { aggravationFactors } : {}),
    });
  }

  // 3. 关系核心宫位同支叠合呼应（含空宫借对宫主星及来因宫标注）
  const byBranchSecond = indexBy(second.palaces, (palace) => palace.earthlyBranch);
  const formatOverlayMajors = (palaces: Natal['palaces'], p: Natal['palaces'][number]) => {
    if (p.majorStars.length > 0) return p.majorStars.map((s) => s.name).join('、');
    const eff = resolveEffectivePalaceMajorStars(palaces, p);
    return eff.isBorrowed ? `空宫借${eff.stars.map((s) => s.name).join('、')}` : '空宫';
  };
  const scorePalaceStars = (palace: Natal['palaces'][number]) => {
    const allStars = stars(palace);
    const breaksLuCun = allStars.some((s) => VOID_STARS.has(s.name) || s.mutagen === '忌');
    let delta = 0;
    for (const s of allStars) {
      if (s.mutagen === '禄') delta += 2;
      else if (s.mutagen === '权' || s.mutagen === '科') delta += 1;
      else if (s.mutagen === '忌') delta -= 2;
      if (AUSPICIOUS_RELIEF_STARS.has(s.name) && !(s.name === '禄存' && breaksLuCun)) delta += 1;
      if (MALEFIC_STARS.has(s.name)) delta -= 1;
    }
    return delta;
  };
  const coreOverlays: string[] = [];
  const coreOverlayQuality: Record<string, number> = {};
  for (const p1 of first.palaces) {
    const p2 = byBranchSecond.get(p1.earthlyBranch);
    if (!p2) continue;
    const hit1 = focusSet.has(normalizeZiweiPalaceName(p1.name)) || p1.isBodyPalace;
    const hit2 = focusSet.has(normalizeZiweiPalaceName(p2.name)) || p2.isBodyPalace;
    if (!hit1 && !hit2) continue;
    const s1 = formatOverlayMajors(first.palaces, p1);
    const s2 = formatOverlayMajors(second.palaces, p2);
    const tag1 = [p1.isBodyPalace ? '身' : '', p1.isOriginalPalace ? '来因' : ''].filter(Boolean).join('/');
    const tag2 = [p2.isBodyPalace ? '身' : '', p2.isOriginalPalace ? '来因' : ''].filter(Boolean).join('/');
    const label = `第一人${p1.name}${tag1 ? `(${tag1})` : ''}（${s1}）叠第二人${p2.name}${tag2 ? `(${tag2})` : ''}（${s2}）于${p1.earthlyBranch}宫`;
    coreOverlays.push(label);
    const net = scorePalaceStars(p1) + scorePalaceStars(p2);
    coreOverlayQuality[label] = Math.max(-2, Math.min(5, 2 + Math.trunc(net / 2)));
  }

  return { relationship, luPattern, p1ToP2Lu, p2ToP1Lu, jiModulations, coreOverlays, coreOverlayQuality };
}

/** 紫微合盘规则分，按百分制展示，限幅至 20–98（既有公式严禁改动）。 */
export function scoreZiweiSynastry(balance: ZiweiSynastryFlyingBalance) {
  const base = 55, floor = 20, ceiling = 98;
  const luScore = Math.min(25, balance.p1ToP2Lu.length * 4 + balance.p2ToP1Lu.length * 4 + (balance.luPattern === '双向互禄' ? 8 : 0));
  const overlayRaw = balance.coreOverlays.reduce(
    (sum, item) => sum + (balance.coreOverlayQuality && Object.hasOwn(balance.coreOverlayQuality, item) ? balance.coreOverlayQuality[item]! : 3),
    0,
  );
  const overlayScore = Math.max(-10, Math.min(15, overlayRaw));
  const overlayLabel = overlayScore >= 0 ? `+${overlayScore}` : `${overlayScore}`;
  const relief = balance.jiModulations.filter((j) => j.status === '有缓冲').length * 2;
  const rawJiPenalty = balance.jiModulations.reduce((sum, j) => sum + (j.status === '叠忌承压' ? 9 : j.status === '无明解' ? 6 : j.status === '吉煞并见（须防叠忌/交战）' ? 4 : 1), 0);
  const raw = base + luScore + overlayScore + relief - rawJiPenalty;
  const score = Math.max(floor, Math.min(ceiling, raw));
  const tier = score >= 80 ? '高契合' : score >= 65 ? '中高可磨合' : score >= 50 ? '喜忌交织' : '磨合阻力偏大';
  return {
    score,
    tier,
    summary: `合盘量化契合度：${score}/100（${tier}｜基数${base}分、互禄+${luScore}分、核心宫叠合${overlayLabel}分、缓冲+${relief}分、冲忌压力-${rawJiPenalty}分，合计${raw}分，限幅${floor}–${ceiling}）。规则分，非现实概率。`,
  };
}

/** 只读辅助统计：双方核心宫位权/科跨盘飞入助力（不计入 scoreZiweiSynastry 既有分值）。 */
export function summarizeQuanKeCrossBalance(
  crossFlying: ReturnType<typeof locateCrossFlying>,
  relationship: RelationshipKey,
) {
  const focusSet = new Set([...SELF_KEY_PALACES, ...(RELATION_FOCUS_PALACES[relationship] ?? ['命', '夫妻'])]);
  const pick = (from: PersonId) => crossFlying.paths.filter((p) =>
    p.sourcePerson === from
    && (p.mutagen === '权' || p.mutagen === '科')
    && focusSet.has(normalizeZiweiPalaceName(p.targetPalace)));
  const p1ToP2 = pick('person1');
  const p2ToP1 = pick('person2');
  return {
    p1ToP2Count: p1ToP2.length,
    p2ToP1Count: p2ToP1.length,
    p1ToP2Summary: p1ToP2.slice(0, 4).map((p) => `${p.sourcePalace}飞${p.mutagen}(${p.star})→${p.targetPalace}`),
    p2ToP1Summary: p2ToP1.slice(0, 4).map((p) => `${p.sourcePalace}飞${p.mutagen}(${p.star})→${p.targetPalace}`),
  };
}
