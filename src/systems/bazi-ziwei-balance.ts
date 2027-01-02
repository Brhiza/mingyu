import tables from './bazi/data/bazi-ziwei-corroboration-tables.json';
import balanceRules from './bazi/data/ziwei-balance-rules.json';
import { buildPatternRelations } from './bazi/pattern-relations';
import { normalizeZiweiPalaceName, resolveEffectivePalaceMajorStars } from './ziwei/index';
import { analyzeZiweiPatternRelations, type ZiweiPatternPalace } from './ziwei-patterns';
import type {
  CrossSystemBalanceResult,
  CrossSystemSignalPair,
  FullBaziPatternInput,
  FullZiweiPatternInput,
} from './bazi-ziwei-corroboration-types';

const KEY_MUTAGEN_PALACES = new Set(tables.KEY_MUTAGEN_PALACES);

const STOREHOUSE_PALACE_MAP: Record<string, readonly string[]> = {
  财库: ['财帛', '田宅'],
  官杀库: ['官禄'],
  印库: ['父母', '命'],
  食伤库: ['子女', '财帛'],
  比劫库: ['兄弟', '交友'],
};

export function flattenInnerParens(text: string): string {
  return text
    .replace(/[（(]([^()（）]*)[）)]/g, '·$1')
    .replace(/([：、；])\s*·/g, '$1')
    .replace(/^·|·$/g, '');
}

type BalanceRule = keyof typeof balanceRules;
function signal(rule: BalanceRule, baziSignal: string, ziweiSignal: string, detail?: string): CrossSystemSignalPair {
  const { topic, condition: defaultCondition } = balanceRules[rule] as { topic: string; condition?: string };
  return { topic, baziSignal, ziweiSignal, condition: detail ?? defaultCondition! };
}

function appendClarityAndStorehouseSignals(
  bazi: FullBaziPatternInput,
  ziweiPalaces: readonly ZiweiPatternPalace[],
  cleanKeyLu: readonly string[],
  keyJi: readonly string[],
  zwHasSynergy: boolean,
  zwHasDamage: boolean,
  ziweiSynergy: string,
  resonances: CrossSystemSignalPair[],
  complements: CrossSystemSignalPair[],
  tensions: CrossSystemSignalPair[],
): void {
  const clarity = bazi.usefulGod.clarityProfile;
  if (clarity) {
    const clarityBrief = `${clarity.truthStatus}·${clarity.clarityStatus}（${clarity.avoidControlStatus}）`;
    const isWeakClarity = clarity.truthStatus === '虚浮无根'
      || clarity.truthStatus === '原局缺位'
      || clarity.clarityStatus === '混浊待清';
    if (isWeakClarity && (cleanKeyLu.length > 0 || (zwHasSynergy && !zwHasDamage))) {
      tensions.push({
        topic: '用神成色虚浊 vs 紫微吉化',
        baziSignal: `主用${bazi.usefulGod.useful}呈${clarityBrief}`,
        ziweiSignal: cleanKeyLu.length ? `关键宫见生年化禄：${cleanKeyLu.join('、')}` : ziweiSynergy,
        condition: '紫微宫位见吉力而八字用神根气偏虚或待清浊，须待岁运通根制忌方稳固兑现',
      });
    } else if (isWeakClarity && (keyJi.length > 0 || zwHasDamage)) {
      resonances.push({
        topic: '用神虚浊与紫微煞忌同向承压',
        baziSignal: `主用${bazi.usefulGod.useful}呈${clarityBrief}`,
        ziweiSignal: keyJi.length ? `关键宫见生年化忌：${keyJi.join('、')}` : '紫微关键宫格局带煞忌受破',
        condition: '双盘均显根基承压：八字须待岁运补根清格制忌，紫微化忌受破宫位宜守成避耗',
      });
    } else if (clarity.truthStatus === '藏而有底' && cleanKeyLu.length > 0) {
      complements.push({
        topic: '用神藏而有底待引 vs 紫微化禄',
        baziSignal: `主用${bazi.usefulGod.useful}呈${clarityBrief}，底气藏支待透干`,
        ziweiSignal: `关键宫见生年化禄：${cleanKeyLu.join('、')}`,
        condition: '八字用神有实根待岁运透出引化，与紫微化禄资源位互补，逢透干流年易同步释放',
      });
    }
  }

  const storehouse = bazi.usefulGod.storehouseProfile;
  if (!storehouse?.entries.length) return;
  const scoreEntry = (entry: (typeof storehouse.entries)[number]) => {
    let score = entry.wuxingTone === '喜用' ? 4 : entry.wuxingTone === '忌神' ? 3 : 1;
    if (entry.openState === '过冲损根' || entry.openState === '冲墓损根') score += 3;
    else if (entry.openState === '刑冲开库' || entry.openState === '透干自开') score += 2;
    else if (entry.wuxingTone === '喜用' && entry.openState === '闭库待开') score += 2;
    return score;
  };
  const rankedEntries = [...storehouse.entries]
    .sort((a, b) => scoreEntry(b) - scoreEntry(a))
    .filter((entry) => scoreEntry(entry) >= 3)
    .slice(0, 4);
  if (!rankedEntries.length) return;

  const PILLAR_SHORT: Record<string, string> = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' };
  const ziweiSignalText = (list: string[]) => list.join('、');
  for (const topEntry of rankedEntries) {
    const targetPalaceNames = STOREHOUSE_PALACE_MAP[topEntry.tenGodRole] ?? ['财帛', '官禄'];
    const mappedPalaces = ziweiPalaces.filter((p) => targetPalaceNames.includes(normalizeZiweiPalaceName(p.name)));
    if (!mappedPalaces.length) continue;

    const mappedLu: string[] = [];
    const mappedJi: string[] = [];
    for (const p of mappedPalaces) {
      const stars = [...p.majorStars, ...p.minorStars];
      const hasPalaceJi = stars.some((s) => s.mutagen === '忌');
      for (const s of stars) {
        if (s.mutagen === '禄' && s.brightness !== '陷' && !hasPalaceJi) mappedLu.push(`${p.name}${s.name}化禄`);
        if (s.mutagen === '忌') mappedJi.push(`${p.name}${s.name}化忌`);
      }
    }
    const baziText = `${PILLAR_SHORT[topEntry.position] ?? topEntry.position}${topEntry.branch}(${topEntry.tenGodRole}·${topEntry.openState})`;

    if (topEntry.openState === '过冲损根' || topEntry.openState === '冲墓损根') {
      if (mappedJi.length) {
        resonances.push({
          topic: '墓库冲损与紫微对应宫化忌同向',
          baziSignal: baziText,
          ziweiSignal: ziweiSignalText(mappedJi),
          condition: '八字墓库冲损与紫微化忌同显，宜守成防扩冲损根',
        });
      } else if (mappedLu.length) {
        tensions.push({
          topic: '墓库冲损 vs 紫微对应宫化禄',
          baziSignal: baziText,
          ziweiSignal: ziweiSignalText(mappedLu),
          condition: '紫微见化禄而八字墓库冲损，得禄须留缓冲防震散',
        });
      }
      continue;
    }

    if (topEntry.wuxingTone === '喜用') {
      if ((topEntry.openState === '刑冲开库' || topEntry.openState === '透干自开') && mappedLu.length) {
        resonances.push({
          topic: '喜用开库与紫微对应宫化禄同向',
          baziSignal: baziText,
          ziweiSignal: ziweiSignalText(mappedLu),
          condition: '八字喜库已开且紫微对应宫化禄无忌，资源通道顺畅',
        });
      } else if (topEntry.openState === '闭库待开' && mappedLu.length) {
        complements.push({
          topic: '喜用闭库待开 vs 紫微对应宫化禄',
          baziSignal: baziText,
          ziweiSignal: ziweiSignalText(mappedLu),
          condition: '紫微先呈资源机会，八字喜库待岁运刑冲透干方大开',
        });
      } else if ((topEntry.openState === '刑冲开库' || topEntry.openState === '透干自开') && mappedJi.length) {
        tensions.push({
          topic: '喜用开库 vs 紫微对应宫化忌',
          baziSignal: baziText,
          ziweiSignal: ziweiSignalText(mappedJi),
          condition: '八字喜库通气但紫微对应宫带忌，拓展宜防损耗',
        });
      }
      continue;
    }

    if (topEntry.wuxingTone === '忌神' && (topEntry.openState === '刑冲开库' || topEntry.openState === '透干自开')) {
      if (mappedJi.length) {
        resonances.push({
          topic: '忌神库开与紫微对应宫化忌同向',
          baziSignal: baziText,
          ziweiSignal: ziweiSignalText(mappedJi),
          condition: '八字忌库放出且紫微对应宫化忌，宜制忌守成',
        });
      } else if (mappedLu.length) {
        tensions.push({
          topic: '忌神库开 vs 紫微对应宫化禄',
          baziSignal: baziText,
          ziweiSignal: ziweiSignalText(mappedLu),
          condition: '紫微对应宫虽见化禄，八字忌库已开易伴分流损耗',
        });
      }
    }
  }
}

export function buildCrossSystemBalanceSignals(
  bazi: FullBaziPatternInput,
  ziwei: FullZiweiPatternInput,
  isStrong: (status: string) => boolean,
): Pick<CrossSystemBalanceResult, 'resonances' | 'complements' | 'tensions'> {
  const resonances: CrossSystemSignalPair[] = [];
  const complements: CrossSystemSignalPair[] = [];
  const tensions: CrossSystemSignalPair[] = [];

  const bzRel = buildPatternRelations({
    pillars: bazi.pillars,
    strength: bazi.strength,
    patternOverview: bazi.patternOverview,
    ordinaryPattern: bazi.ordinaryPattern,
    usefulGod: bazi.usefulGod,
    patternEvidence: bazi.patternEvidence ?? undefined,
  });
  const zwRel = analyzeZiweiPatternRelations(ziwei.natal.palaces, ziwei.natal.patterns);
  const zwAuspicious = ziwei.natal.patterns.filter((p) => p.kind === 'auspicious');

  const bzUnrescued = bzRel.conflictChains.filter((c) => c.rescueStatus !== '原局明透已救');
  const bzHasSynergy = bzRel.synergies.length > 0;
  const decision = bazi.patternEvidence?.decision;
  const bzBroken = decision && ['破格', '轻度破格偏破', '破格有救意'].includes(decision.status);
  const isDamagedSpecial = (s: (typeof bzRel.specialPatterns)[number]) =>
    (s.name === bzRel.primaryPattern || !decision)
    && !(s.name === '日禄归时格' && isStrong(bazi.strength.status))
    && ['成中有破', '破格'].includes(String(s.status));
  const bzSpecialDamaged = bzRel.specialPatterns.some(isDamagedSpecial);
  const bzPending = ['偏成待运引透', '成中有破'].includes(String(decision?.status ?? ''));
  const bzNoHardBreak = !bzBroken && !bzSpecialDamaged && bzUnrescued.length === 0;
  const bzClean = bzNoHardBreak && !bzPending;
  const zwHasSynergy = zwRel.synergies.length > 0 || (zwAuspicious.length > 0 && zwRel.damagedAuspicious.length === 0);
  const zwUnrescued = zwRel.inauspiciousRescues.filter((r) => r.status === '原局无明救');
  const zwHasDamage = zwRel.damagedAuspicious.length > 0 || zwUnrescued.length > 0;

  const { primaryPattern } = bzRel;
  const synergyNames = bzRel.synergies.slice(0, 2).map(({ name }) => name).join('、');
  const auspiciousNames = zwAuspicious.slice(0, 2).map(({ name }) => name).join('、');
  const baziConflicts = [
    ...(bzBroken ? [`${primaryPattern}${decision.status}：${flattenInnerParens(decision.reason)}`] : []),
    ...(bzPending && decision ? [`${primaryPattern}${decision.status}`] : []),
    ...bzRel.specialPatterns
      .filter(isDamagedSpecial)
      .slice(0, 1)
      .map((s) => `${s.name}${s.status}`),
    ...bzUnrescued.slice(0, 2).map(({ conflict, rescueStatus }) => `${conflict}（${flattenInnerParens(rescueStatus)}）`),
  ];
  const remedyNeeded = bzUnrescued[0]?.remedyNeeded;
  const ziweiDamage = (resonant: boolean) => [
    ...zwRel.damagedAuspicious.slice(0, 1).map(({ patternName, breakers }) =>
      `${patternName}成中有破（${breakers.slice(0, 2).map(flattenInnerParens).join('、')}）`),
    ...zwUnrescued.slice(0, 1).map(({ targetName }) => `${targetName}${resonant ? '原局无明救' : '无明救'}`),
  ].join('；');
  const ziweiSynergy = zwRel.synergies[0] ?? `吉格${auspiciousNames}未受破`;
  const patternResonance = bzClean && bzHasSynergy && zwHasSynergy && !zwHasDamage;
  const damageResonance = !bzClean && zwHasDamage && (bzBroken || bzSpecialDamaged || bzUnrescued.length > 0 || !bzHasSynergy);
  if (patternResonance) {
    resonances.push(signal('pure', `${primaryPattern}兼见${synergyNames}`,
      zwRel.synergies[0] ?? `命中吉格${auspiciousNames}且未见煞忌破格`));
  } else if (damageResonance) {
    resonances.push(signal('unrescued', baziConflicts.join('；'), ziweiDamage(true),
      `双盘均显原局结构阻力：八字须待岁运${remedyNeeded ? `补「${remedyNeeded}」` : '改善成格条件'}，紫微须待大限流年逢禄权科或辅弼救应`));
  } else if (bzClean && zwHasDamage) {
    tensions.push(signal('ziweiDamaged',
      bzHasSynergy ? `${primaryPattern}兼${bzRel.synergies[0].name}` : `${primaryPattern}未见明显破格病灶`, ziweiDamage(false)));
  } else if (!bzClean && zwHasSynergy && !zwHasDamage) {
    const topic = bzHasSynergy ? '格局成败张力（八字协同与病灶并存 vs 紫微成格）' : '格局成败张力（八字带病 vs 紫微成格）';
    tensions.push({
      topic,
      baziSignal: `${bzHasSynergy ? `兼见${bzRel.synergies[0].name}但` : ''}${baziConflicts.join('；')}`,
      ziweiSignal: ziweiSynergy,
      condition: `紫微星曜架构具备成格条件，但八字${remedyNeeded ? `原局病灶须待行运见「${remedyNeeded}」` : '须待岁运改善成格条件'}方能与紫微吉格同频落地`,
    });
  }

  const cleanKeyLu: string[] = [];
  const constrainedKeyLu: string[] = [];
  const keyJi: string[] = [];
  for (const palace of ziwei.natal.palaces) {
    const norm = normalizeZiweiPalaceName(palace.name);
    if (!KEY_MUTAGEN_PALACES.has(norm) && !palace.isBodyPalace) continue;
    const palaceStars = [...palace.majorStars, ...palace.minorStars];
    const hasSamePalaceJi = palaceStars.some((s) => s.mutagen === '忌');
    for (const star of palaceStars) {
      if (star.mutagen === '禄') {
        const label = `${palace.name}${palace.isBodyPalace ? '(身)' : ''}${star.name}化禄`;
        if (star.brightness === '陷' || hasSamePalaceJi) constrainedKeyLu.push(`${label}（陷或同宫忌）`);
        else cleanKeyLu.push(label);
      }
      if (star.mutagen === '忌') keyJi.push(`${palace.name}${palace.isBodyPalace ? '(身)' : ''}${star.name}化忌`);
    }
  }
  const { incrementStatus, useful, favorableWuxing, clarityProfile } = bazi.usefulGod;
  const favorable = favorableWuxing.join('、');
  const clarityTag = clarityProfile ? `·${clarityProfile.truthStatus}/${clarityProfile.clarityStatus}` : '';
  const usefulStable = `（喜${favorable || '中和'}${clarityTag}），原局无未救破格`;
  const cleanLuSignal = `关键宫见生年化禄：${cleanKeyLu.join('、')}`;
  let emittedDetailedBaziConflict = false;
  if (keyJi.length && !bzClean && !damageResonance) {
    resonances.push(signal('jiAndBaziDamage', baziConflicts.join('；'), `关键宫生年化忌：${keyJi.join('、')}`));
    emittedDetailedBaziConflict = true;
  } else if (keyJi.length && bzClean && incrementStatus !== '部分判定') {
    tensions.push(signal('jiAndStableBazi', `用神裁定主用${useful}${usefulStable}`, `关键宫见生年化忌：${keyJi.join('、')}`));
  }
  if (constrainedKeyLu.length) {
    tensions.push(signal('constrainedLu', `用神主用${useful}${clarityTag ? `（${clarityTag.slice(1)}）` : ''}`, `关键宫见受制约化禄：${constrainedKeyLu.join('、')}`));
  }
  if (cleanKeyLu.length && !bzClean) {
    const luConflictSignal = (emittedDetailedBaziConflict || damageResonance) && decision && bzBroken
      ? `${primaryPattern}${decision.status}`
      : baziConflicts[0];
    tensions.push(signal('luAndBaziDamage', luConflictSignal, cleanLuSignal));
  }

  const natalPalaces: readonly ZiweiPatternPalace[] = ziwei.natal.palaces;
  const soulPalace = natalPalaces.find((p) => normalizeZiweiPalaceName(p.name) === '命');
  const soulEmpty = Boolean(soulPalace && soulPalace.majorStars.length === 0);
  const soulEffective = soulPalace ? resolveEffectivePalaceMajorStars(natalPalaces, soulPalace) : undefined;
  const soulFallen = Boolean(soulPalace?.majorStars.some((s) => s.brightness === '陷'));
  const borrowedFallen = Boolean(soulEmpty && soulEffective?.stars.some((s) => s.brightness === '陷'));
  const borrowedJi = Boolean(soulEmpty && soulEffective?.stars.some((s) => s.mutagen === '忌'));
  const hasShaPoLang = zwRel.hasShaPoLang;
  const bzStrong = isStrong(bazi.strength.status);
  const bzWeak = bazi.strength.status === '身弱' || bazi.strength.status === '偏弱' || bazi.strength.status === '极弱';
  const isSpecialFollowPattern = ['从财格', '从杀格', '从儿格', '从势格'].includes(bazi.patternOverview.pattern);

  if (bzStrong && (soulEmpty || soulFallen)) {
    const emptyNote = borrowedFallen || borrowedJi
      ? '命宫无主星（借对宫迁移主星发挥，且所借主星带落陷/化忌减力）'
      : '命宫无主星（须借对宫迁移主星发挥）';
    tensions.push(signal('strongAndEmpty', `日主${bazi.strength.status}，具备主动承压与向外发力条件`,
      soulEmpty ? emptyNote : '命宫主星见落陷'));
  } else if (bzWeak && !isSpecialFollowPattern && hasShaPoLang) {
    const favorableText = favorable || '调衡五行';
    tensions.push(signal('weakAndDynamic', `日主${bazi.strength.status}，原局承压带宽有限（喜${favorableText}）`,
      '命宫三方成杀破狼变动架构', `紫微变动冲劲强，推进变革须以八字岁运见喜用（${favorableText}）生扶承接为前提`));
  }

  if (cleanKeyLu.length && bzClean && !keyJi.length && incrementStatus !== '部分判定') {
    complements.push(signal('stableAndLu', `用神主用${useful}${usefulStable}`, cleanLuSignal));
  }
  if (bzHasSynergy && !zwHasSynergy && !zwHasDamage && !keyJi.length && !constrainedKeyLu.length) {
    complements.push(signal('baziSynergy', `${primaryPattern}兼见${synergyNames}`, '紫微未触特殊大格亦无明显破格煞忌'));
  } else if (zwHasSynergy && !zwHasDamage && !bzHasSynergy && bzNoHardBreak && !patternResonance) {
    complements.push(signal('ziweiSynergy', `${primaryPattern}${bzPending && decision ? `虽${decision.status}` : '无明显病灶'}亦无叠加强协同`, ziweiSynergy));
  }

  appendClarityAndStorehouseSignals(
    bazi,
    natalPalaces,
    cleanKeyLu,
    keyJi,
    zwHasSynergy,
    zwHasDamage,
    ziweiSynergy,
    resonances,
    complements,
    tensions,
  );

  return { resonances, complements, tensions };
}
