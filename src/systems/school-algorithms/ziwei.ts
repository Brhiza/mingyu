import type { ZiweiExactData } from '../ziwei';
import { buildZiweiHoroscopeOverlays, type OverlayLayerLike } from '../ziwei/horoscope-overlay';
import { formatZiweiStarLabel } from '../ziwei/rules-and-boundary';
import {
  normalizeZiweiPalaceName,
  resolveEffectivePalaceMajorStars,
  resolveHiddenCombinePalace,
} from '../ziwei/palace-utils';
import { analyzeZiweiPatternRelations } from '../ziwei-patterns';
import { evaluateSchoolRules, clampScore, schoolNotes, renderNote, signals } from './shared';

const auspicious = new Set(['左辅', '右弼', '文昌', '文曲', '天魁', '天钺', '禄存', '天马']);
const malefic = new Set(['擎羊', '陀罗', '火星', '铃星', '地空', '地劫']);
const selfPalaces = new Set(['命', '财帛', '官禄', '疾厄', '田宅', '福德']);
const corePalaces = new Set(['命', '财帛', '官禄', '迁移']);
const bare = normalizeZiweiPalaceName;
type Palace = ZiweiExactData['natal']['palaces'][number];
const names = (stars: ReadonlyArray<{ name: string }>) => stars.map((star) => star.name).join('、');
const brightStars = (p: Palace) => p.majorStars.map((s) => formatZiweiStarLabel(s)).join('、');
const fmtSanheStar = (s: { name: string; brightness?: string; mutagen?: string }, inner = false) =>
  s.brightness === '不'
    ? (inner ? `${s.name}[不得]${s.mutagen ? `·化${s.mutagen}` : ''}` : formatZiweiStarLabel(s))
    : `${s.name}${s.brightness ?? ''}${s.mutagen ? `化${s.mutagen}` : ''}`;
const countText = (items: readonly string[], text: string) => items.filter((item) => item.includes(text)).length;

export function evaluateZiweiSchoolAlgorithms(
  data: Pick<ZiweiExactData, 'natal' | 'reference'>,
  schools: readonly ('sanhe' | 'feixing' | 'sihua' | 'zhongzhou')[] | undefined,
) {
  if (!schools?.length) return [];
  const { palaces, soulBranch, chineseDate, patterns } = data.natal;
  const palacesByIndex = new Map(palaces.map((palace) => [palace.index, palace]));
  const mingPalace = palaces.find((palace) => palace.earthlyBranch === soulBranch) ?? palaces[0];
  const sanfangIndices = [0, 4, 8, 6].map((offset) => (mingPalace.index + offset) % 12);
  const opposite = (palace: Palace) => palacesByIndex.get((palace.index + 6) % 12);
  const notes = schoolNotes.ziwei;
  const layers = data.reference?.layers;
  const decadalLabel = layers?.decadal?.name || '大限';
  const baseOverlapSummary = ([[decadalLabel, '限', layers?.decadal], ['流年', '年', layers?.yearly]] as const).flatMap(([label, scope, layer]) => {
    const palace = layer && palacesByIndex.get(layer.index);
    if (!layer || !palace) return [];
    const alignment = scope === '限' && sanfangIndices.includes(layer.index) ? '（直入命财官迁主轴）' : '';
    const placements = (['禄', '忌'] as const).flatMap((kind) => {
      const hit = layer.mutagenPlacements?.find((item) => item.mutagen === kind);
      return hit?.natalPalace ? [`${kind === '禄' ? '，' : '、'}${label}${kind}入${hit.natalPalace}（${scope}${hit.scopePalace}）`] : [];
    });
    return [`${label}(${layer.heavenlyStem}${layer.earthlyBranch})叠本命${palace.name}${alignment}${placements.join('')}`];
  }).join('；');
  const horoscopeOverlays = palaces.length === 12 && layers?.decadal
    && typeof layers.decadal.index === 'number'
    && Array.isArray(layers.decadal.palaceNames)
    && Array.isArray(layers.decadal.mutagenPlacements)
    ? buildZiweiHoroscopeOverlays({
        palaces,
        decadal: layers.decadal as OverlayLayerLike,
        yearly: layers.yearly as OverlayLayerLike | undefined,
        decadalLabel: decadalLabel === '童限' ? '童限' : '大限',
      })
    : [];
  const favOverlayTags = horoscopeOverlays
    .filter((item) => item.kind === 'double-lu' || item.kind === 'lu-ma-chariot')
    .map((item) => `${item.label}(${item.natalPalace})`);
  const riskOverlayTags = horoscopeOverlays
    .filter((item) => item.kind === 'yang-tuo-ji-clamp' || item.kind === 'double-sha-clash' || item.kind === 'ji-clash-natal-decadal')
    .map((item) => `${item.label}(${item.natalPalace})`);
  const overlayDelta = horoscopeOverlays.length
    ? Math.min(8, favOverlayTags.length * 4) - Math.min(10, riskOverlayTags.length * 5)
    : 0;
  const multiSchoolDedup = (schools?.length ?? 0) > 1;
  const seenKinds = new Set<string>();
  const diverseOverlays = horoscopeOverlays.filter((item) => {
    if (seenKinds.has(item.kind)) return false;
    seenKinds.add(item.kind);
    return true;
  }).slice(0, multiSchoolDedup ? 2 : 4);
  const overlayTail = diverseOverlays.length
    ? `${multiSchoolDedup ? '运曜叠：' : '运曜流曜叠宫：'}${diverseOverlays.map((item) => `${item.label}(${item.natalPalace})`).join('、')}`
    : '';
  const firstSchool = schools?.[0];
  const overlapFor = (school: 'sanhe' | 'feixing' | 'sihua' | 'zhongzhou') =>
    !multiSchoolDedup || firstSchool === school
      ? [baseOverlapSummary, overlayTail].filter(Boolean).join('；')
      : baseOverlapSummary;
  const overlapSummary = overlapFor('sanhe');

  let feixingOppositeJiCount = 0;
  let feixingHiddenCombineLinks: string[] = [];
  let sanheExtraSignals: { favorable: string[]; risk: string[] } = { favorable: [], risk: [] };
  const results = evaluateSchoolRules('ziwei', schools, 'zhongzhou', {
    sanhe: () => {
      const frame = sanfangIndices.flatMap((index) => palacesByIndex.get(index) ?? []);
      const effectiveEntries = frame.map((palace) => ({
        palace,
        eff: resolveEffectivePalaceMajorStars(palaces, palace),
      }));
      const major = effectiveEntries.flatMap(({ eff }) => eff.stars);
      const brightCount = major.filter((star) => ['庙', '旺', '得'].includes(star.brightness ?? '')).length;
      const weakCount = major.filter((star) => star.brightness === '陷').length;
      const emptyCount = frame.filter((palace) => !palace.majorStars.length).length;
      const minorHits = (set: ReadonlySet<string>) => frame.flatMap((palace) => palace.minorStars
        .filter((star) => set.has(star.name)).map((star) => palace.name + star.name));
      const goodHits = minorHits(auspicious);
      const shaHits = minorHits(malefic);
      const seenMutagens = new Set<string>();
      const mutagens: string[] = [];
      for (const { palace, eff } of effectiveEntries) {
        for (const star of [...palace.majorStars, ...palace.minorStars]) {
          if (!star.mutagen) continue;
          const key = `${palace.index}:${star.name}`;
          if (!seenMutagens.has(key)) {
            seenMutagens.add(key);
            mutagens.push(`${palace.name}${star.name}化${star.mutagen}`);
          }
        }
        if (eff.isBorrowed && eff.sourcePalace && !sanfangIndices.includes(eff.sourcePalace.index)) {
          for (const star of eff.stars) {
            if (!star.mutagen) continue;
            const key = `${eff.sourcePalace.index}:${star.name}`;
            if (!seenMutagens.has(key)) {
              seenMutagens.add(key);
              mutagens.push(`${palace.name}(借${eff.sourcePalace.name})${star.name}化${star.mutagen}`);
            }
          }
        }
      }
      const goodMutagens = mutagens.filter((tag) => !tag.endsWith('化忌'));
      const badMutagens = mutagens.filter((tag) => tag.endsWith('化忌'));
      const netGood = goodHits.length + goodMutagens.length;
      const hasRisk = !!(shaHits.length || badMutagens.length);
      const rel = analyzeZiweiPatternRelations(palaces, patterns ?? []);
      sanheExtraSignals = {
        favorable: rel.synergies.slice(0, 2),
        risk: [
          ...rel.damagedAuspicious.slice(0, 2).map((d) => `${d.patternName}成中有破`),
          ...rel.inauspiciousRescues.filter((r) => r.status === '原局无明救').slice(0, 2).map((r) => `${r.targetName}无明救`),
        ],
      };
      const unrescuedMalefic = rel.inauspiciousRescues.filter((r) => r.status === '原局无明救').length;
      const rescuedMalefic = rel.inauspiciousRescues.length - unrescuedMalefic;
      const score = clampScore(56 + brightCount * 7 + goodHits.length * 5 + goodMutagens.length * 6
        - weakCount * 7 - shaHits.length * 6 - badMutagens.length * 10 - emptyCount * 3 + overlayDelta
        - rel.damagedAuspicious.length * 4 - unrescuedMalefic * 4 + rescuedMalefic * 3);
      const caseId = brightCount >= 2 && netGood > shaHits.length + badMutagens.length * 2 && !weakCount ? 'strong'
        : hasRisk ? netGood > 0 ? 'rescued' : 'blocked' : emptyCount >= 2 || weakCount > brightCount ? 'weak' : 'even';
      const verdict = renderNote(notes.sanheVerdicts[caseId], {
        good: [...goodHits.slice(0, 3), ...goodMutagens].join('、'), bad: [...shaHits.slice(0, 3), ...badMutagens].join('、'),
      });
      const sanfangSummary = effectiveEntries.map(({ palace, eff }) => {
        const stars = !eff.isBorrowed
          ? palace.majorStars.map((s) => fmtSanheStar(s, false)).join('、') || '空'
          : `空宫借${eff.sourcePalace?.name ?? '对宫'}(${eff.stars.map((s) => fmtSanheStar(s, true)).join('、') || '无'}·不借煞禄)`;
        return `${palace.name}(${stars})`;
      }).join('；');
      return {
        sanfangSummary, score, brightCount, weakCount, goodHits, shaHits, goodMutagens, badMutagens, overlapSummary,
        goodFive: goodHits.slice(0, 5).join('、') || '无', badFive: shaHits.slice(0, 5).join('、') || '无',
        goodThree: goodHits.slice(0, 3).join('、'), badThree: shaHits.slice(0, 3).join('、'),
        goodTransformations: goodMutagens.join('、'), badTransformations: badMutagens.join('、'),
        transformationNote: mutagens.length ? '，生年四化见' + mutagens.join('、') : '',
        patternNames: names((patterns ?? []).slice(0, 6)) || '未见特殊格局', verdict,
        stance: score >= 72 ? '三方庙旺吉多煞轻' : hasRisk ? netGood > 0 ? '成中有破·吉煞交战' : '三方煞忌偏重' : '三方中和待运',
      };
    },
    feixing: () => {
      const self: string[] = [], oppositeHits: string[] = [], oppositeJi: string[] = [], core: string[] = [];
      const hiddenLinks: string[] = [];
      for (const p of palaces) {
        const hiddenPartner = resolveHiddenCombinePalace(palaces, p);
        for (const m of p.flyingTransformations) {
          const opp = opposite(p);
          if (m.relation === 'self') self.push(`${p.name}(${p.heavenlyStem})离心自化${m.mutagen}(${m.star})`);
          else if (opp && m.relation === 'opposite') {
            if (m.mutagen === '忌') oppositeJi.push(`${p.name}(${p.heavenlyStem})化忌(${m.star})入对宫${opp.name}反冲本宫`);
            else oppositeHits.push(`${p.name}(${p.heavenlyStem})化${m.mutagen}(${m.star})入对宫${opp.name}向心冲照`);
          }
          if (corePalaces.has(bare(p.name)) && ['禄', '忌'].includes(m.mutagen) && m.targetName) {
            core.push(`${p.name}干${p.heavenlyStem}化${m.mutagen}入${m.targetName}`);
          }
          if (hiddenPartner && m.targetIndex === hiddenPartner.index && (m.mutagen === '禄' || m.mutagen === '忌') && corePalaces.has(bare(p.name))) {
            hiddenLinks.push(`${p.name}(${p.earthlyBranch})化${m.mutagen}${m.star}→暗合${hiddenPartner.name}(${hiddenPartner.earthlyBranch})`);
          }
        }
      }
      feixingOppositeJiCount = oppositeJi.length;
      feixingHiddenCombineLinks = hiddenLinks;
      const selfJi = countText(self, '自化忌'), selfLu = countText(self, '自化禄');
      const coreLu = countText(core, '化禄'), coreJi = countText(core, '化忌');
      const score = clampScore(64 + oppositeHits.length * 5 + coreLu * 4 - selfJi * 12 - oppositeJi.length * 6 - selfLu * 3 - coreJi * 4 + overlayDelta);
      const status = selfJi ? 'risk' : oppositeJi.length ? 'oppositeJi' : oppositeHits.length ? 'opposite' : 'stable';
      const oppositeAll = [...oppositeHits, ...oppositeJi];
      const stance = status === 'oppositeJi'
        ? `对宫化忌冲本宫(${oppositeJi.length}处)·防冲耗`
        : renderNote(notes.feixing[status].stance, { selfJi, count: oppositeHits.length });
      const verdict = status === 'oppositeJi'
        ? '见对宫化忌冲回本宫，主对应宫位易受对宫事态牵动与冲耗，须防外缘变数并结合飞禄/科权缓冲'
        : notes.feixing[status].verdict;
      return {
        self, oppositeHits, oppositeJi, core, selfJi, selfLu, coreLu, coreJi, score, overlapSummary: overlapFor('feixing'), noSelfJi: !selfJi && !oppositeJi.length,
        oppositeJiNote: oppositeJi.length ? `、对宫化忌冲本宫${oppositeJi.length}处` : '',
        selfSummary: self.slice(0, 6).join('、') || '未见本宫干离心自化',
        oppositeSummary: oppositeAll.slice(0, 5).join('、') || '未见本宫干直飞对宫向心冲照', coreSummary: core.join('；'),
        stance, verdict,
      };
    },
    sihua: () => {
      const birthStem = chineseDate[0] ?? '';
      const matches = palaces.filter((palace) => palace.heavenlyStem === birthStem);
      const laiyin = matches.find((palace) => !['子', '丑'].includes(palace.earthlyBranch)) ?? matches[0];
      const transforms = palaces.flatMap((palace) => [...palace.majorStars, ...palace.minorStars]
        .flatMap((star) => star.mutagen ? [{ star: star.name, kind: star.mutagen, palace: palace.name, index: palace.index, self: selfPalaces.has(bare(palace.name)) }] : []));
      const selfCount = transforms.filter((item) => item.self).length, otherCount = transforms.length - selfCount;
      const lu = transforms.find((item) => item.kind === '禄'), ji = transforms.find((item) => item.kind === '忌');
      const jiOpposite = ji && palacesByIndex.get((ji.index + 6) % 12);
      const clashesSelf = Boolean(jiOpposite && selfPalaces.has(bare(jiOpposite.name)));
      const verdict = signals(lu && renderNote(lu.self ? notes.sihua.selfLu : notes.sihua.otherLu, lu),
        ji && renderNote(ji.self ? notes.sihua.selfJi : notes.sihua.otherJi, ji),
        jiOpposite && `生年忌冲${clashesSelf ? '我宫' : '他宫'}${jiOpposite.name}`).join('；') || notes.sihua.none;
      const score = clampScore(58 + (lu?.self ? 14 : lu ? 6 : 0) + (ji?.self ? 4 : ji ? -12 : 0) + (selfCount - otherCount) * 3 + overlayDelta);
      return {
        birthStem, laiyin, lu, ji, jiOpposite, clashesSelf, selfCount, otherCount, score, overlapSummary: overlapFor('sihua'), verdict,
        laiyinSummary: laiyin ? `${laiyin.name}(${laiyin.heavenlyStem}${laiyin.earthlyBranch})` : '未在所列宫干中检出（按生年四化落宫直断）',
        transformSummary: transforms.map((m) => `${m.star}化${m.kind}落${m.palace}`).join('、') || '未见显性生年四化',
        luSide: lu?.self ? '我宫' : '他宫',
        stance: notes.sihua.stances[lu?.self ? ji?.self ? 0 : 1 : ji?.self ? 2 : 3],
      };
    },
    zhongzhou: () => {
      const adjacent = [palacesByIndex.get((mingPalace.index + 11) % 12), palacesByIndex.get((mingPalace.index + 1) % 12)];
      const [previousStars, nextStars] = adjacent.map((palace) => palace?.minorStars.map((star) => star.name) ?? []);
      const stars = [...previousStars, ...nextStars];
      const paired = (pairs: string[][]) => pairs.some(([a, b]) =>
        (previousStars.includes(a) && nextStars.includes(b)) || (previousStars.includes(b) && nextStars.includes(a)));
      const good = paired(notes.pairs.good), bad = paired(notes.pairs.bad);
      const goodCount = stars.filter((star) => auspicious.has(star)).length, badCount = stars.filter((star) => malefic.has(star)).length;
      const empty = !mingPalace.majorStars.length, opp = opposite(mingPalace);
      const status = good ? bad ? 'mixed' : 'good' : bad ? 'bad' : empty ? 'empty' : 'ordinary';
      const score = clampScore(58 + (good ? 18 : 0) - (bad ? 18 : 0) + (goodCount - badCount) * 4 + (empty ? -4 : 4));
      return {
        mingPalace, opp, empty, occupied: !empty, good, bad, goodCount, badCount, score, overlapSummary: overlapFor('zhongzhou'),
        starsOpp: empty ? names(opp?.majorStars ?? []) || '无' : '', starsMing: brightStars(mingPalace), majorNames: names(mingPalace.majorStars),
        adjacent: adjacent.flatMap((p) => p ? [`${p.name}[${names(p.minorStars.slice(0, 3)) || '无辅煞'}]`] : []).join(' 夹 '),
        stance: notes.clamps[status].stance, verdict: notes.clamps[status].verdict,
      };
    },
  });
  if (feixingOppositeJiCount > 0) {
    const fx = results.find((item) => item.school === 'feixing');
    fx?.structuredVerdict?.riskSignals.push(`对宫化忌冲本宫${feixingOppositeJiCount}处`);
  }
  if (feixingHiddenCombineLinks.length > 0) {
    const fx = results.find((item) => item.school === 'feixing');
    fx?.findings.push(`暗合宫禄忌联动：${feixingHiddenCombineLinks.slice(0, 4).join('；')}`);
  }
  const sh = results.find((item) => item.school === 'sanhe');
  if (sh) {
    if (sanheExtraSignals.favorable.length) sh.structuredVerdict?.favorableSignals.push(...sanheExtraSignals.favorable);
    if (sanheExtraSignals.risk.length) sh.structuredVerdict?.riskSignals.push(...sanheExtraSignals.risk);
  }
  if (!multiSchoolDedup && (favOverlayTags.length || riskOverlayTags.length)) {
    for (const item of results) {
      if (favOverlayTags.length) item.structuredVerdict?.favorableSignals.push(...favOverlayTags.slice(0, 2));
      if (riskOverlayTags.length) item.structuredVerdict?.riskSignals.push(...riskOverlayTags.slice(0, 2));
    }
  }
  return results;
}
