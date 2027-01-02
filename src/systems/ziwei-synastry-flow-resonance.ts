import { EARTHLY_BRANCHES } from './ziwei/constants';
import { fixIndex } from './ziwei/calendar';
import { getLuYangTuoMaIndex, getLuanXiIndex } from './ziwei/stars';
import { normalizeZiweiPalaceName, type EarthlyBranch, type HeavenlyStem } from './ziwei/index';
import catalog from './ziwei/data/independent-ziwei-synastry-catalog.json';
import type { ZiweiExactData } from './ziwei';
import type { ZiweiSynastryFlyingBalance } from './ziwei-synastry-balance';

type SynastryPersonId = 'person1' | 'person2';

export function isSynastryKeyPalace(name: string): boolean {
  return catalog.SELF_KEY_PALACES.includes(normalizeZiweiPalaceName(name));
}

export interface YearFlowMeta {
  gz: string;
  yLu?: string;
  yLuBranch?: string;
  yQuan?: string;
  yQuanBranch?: string;
  yKe?: string;
  yKeBranch?: string;
  yJi?: string;
  yJiBranch?: string;
  yDecStem?: string;
  yDecJi?: string;
  yDecJiBranch?: string;
  yTianBranch?: string;
  ySpouseBranch?: string;
  yDecSpouseBranch?: string;
  yGuanBranch?: string;
  yCaiBranch?: string;
  yDecGuanBranch?: string;
  yDecCaiBranch?: string;
}

export interface PersonFlowMeta {
  palaces: ZiweiExactData['natal']['palaces'];
  decBranch?: string;
  decPalName?: string;
  decJiStar?: string;
  decJiBranch?: string;
  decGuanBranch?: string;
  decCaiBranch?: string;
  decSpouseBranch?: string;
  yearMeta: Map<number, YearFlowMeta>;
}

/** 计算紫微双人合盘流运共振（大限/流年化忌交叉冲叠、禄煞交错锚点、事业/婚恋共振）。 */
export function computeZiweiSynastryFlowResonances(params: {
  selected: { evidence: { flyingBalance: ZiweiSynastryFlyingBalance } };
  people: Record<SynastryPersonId, string>;
  m1: PersonFlowMeta;
  m2: PersonFlowMeta;
  currentFlowYears: { person1: number; person2: number };
  periods: readonly { year: number; key: number; span: string }[];
  currentYearJi: Record<SynastryPersonId, { star: string; targetBranch: string } | undefined>;
  isCareer: boolean;
  isMarriage: boolean;
  palLabel: (name: string) => string;
}): string[] {
  const { selected, people, m1, m2, currentFlowYears, currentYearJi, periods, isCareer, isMarriage, palLabel } = params;
  const flowResonances: string[] = [];
  if (m1.decBranch && m2.decBranch && m1.decBranch === m2.decBranch) {
    flowResonances.push(`当前大限命宫同叠「${m1.decBranch}」宫（${people.person1}本${m1.decPalName} × ${people.person2}本${m2.decPalName}）`);
  }
  const checkDynamicJiHit = (
    dirKey: 'person1->person2' | 'person2->person1',
    actorName: string,
    jiStar: string,
    jiBranch: string | undefined,
    scopeTag: string,
    otherName: string,
    otherMeta: PersonFlowMeta,
    otherYear: number,
    otherYearMeta: Pick<YearFlowMeta, 'yJi' | 'yJiBranch' | 'yDecJi' | 'yDecJiBranch'>,
  ) => {
    if (!jiStar || !jiBranch) return;
    const otherPal = otherMeta.palaces.find((pal) => pal.earthlyBranch === jiBranch);
    const otherOpp = otherPal ? otherMeta.palaces[(otherPal.index + 6) % 12] : undefined;
    const otherAllStars = otherPal ? [...otherPal.majorStars, ...otherPal.minorStars] : [];
    const hasOtherNatalJi = otherAllStars.some((s) => s.mutagen === '忌');
    const oppBranch = otherOpp?.earthlyBranch;
    const hitsOtherDyn = [
      otherYearMeta.yDecJiBranch === jiBranch ? `大限${otherYearMeta.yDecJi}忌同宫` : oppBranch && otherYearMeta.yDecJiBranch === oppBranch ? `大限${otherYearMeta.yDecJi}忌对冲` : '',
      otherYearMeta.yJiBranch === jiBranch ? `${otherYear}流年${otherYearMeta.yJi}忌同宫` : oppBranch && otherYearMeta.yJiBranch === oppBranch ? `${otherYear}流年${otherYearMeta.yJi}忌对冲` : '',
      hasOtherNatalJi ? '生年化忌同宫' : '',
    ].filter(Boolean);
    const flyHitCount = selected.evidence.flyingBalance.jiModulations.filter((j) => j.direction === dirKey && j.targetBranch === jiBranch).length;
    if (hitsOtherDyn.length || (otherPal && isSynastryKeyPalace(otherPal.name) && flyHitCount > 0)) {
      const reasonText = [...hitsOtherDyn, flyHitCount > 0 ? `叠${flyHitCount}路跨盘忌承压` : ''].filter(Boolean).join('、');
      flowResonances.push(`${scopeTag}${actorName}化${jiStar}忌落${jiBranch}（叠${otherName}本${palLabel(otherPal?.name ?? jiBranch)}：${reasonText}）`);
    }
  };
  const current = (meta: PersonFlowMeta, id: SynastryPersonId) => ({
    yDecJi: meta.decJiStar, yDecJiBranch: meta.decJiBranch,
    yJi: currentYearJi[id]?.star, yJiBranch: currentYearJi[id]?.targetBranch,
  });
  checkDynamicJiHit('person1->person2', people.person1, m1.decJiStar ?? '', m1.decJiBranch, '当前大限', people.person2, m2, currentFlowYears.person2, current(m2, 'person2'));
  checkDynamicJiHit('person2->person1', people.person2, m2.decJiStar ?? '', m2.decJiBranch, '当前大限', people.person1, m1, currentFlowYears.person1, current(m1, 'person1'));

  const collectLuAnchorMalefics = (
    branch: string,
    year: number,
    actorName: string,
    actorMeta: PersonFlowMeta,
    actorYm: YearFlowMeta,
    otherName: string,
    otherMeta: PersonFlowMeta,
    otherYm?: YearFlowMeta,
  ) => {
    const notes: string[] = [];
    const ziweiYangBranch = (stem: string) =>
      EARTHLY_BRANCHES[fixIndex(getLuYangTuoMaIndex(stem as HeavenlyStem, '子').yangIndex + 2)];
    if (actorYm.yDecStem && ziweiYangBranch(actorYm.yDecStem) === branch) notes.push(`${actorName}大羊`);
    if (otherYm?.yDecStem && ziweiYangBranch(otherYm.yDecStem) === branch) notes.push(`${otherName}大羊`);
    if (actorYm.gz[0] && ziweiYangBranch(actorYm.gz[0]) === branch) notes.push(`${year}流羊`);
    if (actorYm.yJiBranch === branch) notes.push(`${year}流年${actorYm.yJi}忌`);
    if (actorYm.yDecJiBranch === branch) notes.push(`${actorName}大限${actorYm.yDecJi}忌`);
    if (otherYm?.yDecJiBranch === branch) notes.push(`${otherName}大限${otherYm.yDecJi}忌`);
    const actorPal = actorMeta.palaces.find((pal) => pal.earthlyBranch === branch);
    const otherPal = otherMeta.palaces.find((pal) => pal.earthlyBranch === branch);
    if (actorPal && [...actorPal.majorStars, ...actorPal.minorStars].some((s) => s.mutagen === '忌')) notes.push(`${actorName}生年忌`);
    if (otherPal && [...otherPal.majorStars, ...otherPal.minorStars].some((s) => s.mutagen === '忌')) notes.push(`${otherName}生年忌`);
    const flyHits = selected.evidence.flyingBalance.jiModulations.filter((j) => j.targetBranch === branch).length;
    if (flyHits > 0) notes.push(`跨盘${flyHits}路飞忌`);
    return [...new Set(notes)];
  };

  for (const { year, key, span } of periods) {
    const y = `${span}${year}`;
    const ym1 = m1.yearMeta.get(key);
    const ym2 = m2.yearMeta.get(key);
    if (!ym1 || !ym2) continue;
    if (ym1.yJiBranch && ym2.yJiBranch && (ym1.yJiBranch === ym2.yJiBranch || ((m1.palaces.find((p) => p.earthlyBranch === ym1.yJiBranch)?.index ?? -99) + 6) % 12 === (m2.palaces.find((p) => p.earthlyBranch === ym2.yJiBranch)?.index ?? -1))) {
      flowResonances.push(`${y}${ym1.gz}年双流年化忌（${people.person1}${ym1.yJi}@${ym1.yJiBranch} × ${people.person2}${ym2.yJi}@${ym2.yJiBranch}）同线/对宫共振`);
    }
    checkDynamicJiHit('person1->person2', people.person1, ym1.yJi ?? '', ym1.yJiBranch, `${y}${ym1.gz}流年`, people.person2, m2, year, ym2);
    checkDynamicJiHit('person2->person1', people.person2, ym2.yJi ?? '', ym2.yJiBranch, `${y}${ym2.gz}流年`, people.person1, m1, year, ym1);
    for (const [actorName, actorMeta, actorYm, otherName, otherMeta, otherYm] of [
      [people.person1, m1, ym1, people.person2, m2, ym2],
      [people.person2, m2, ym2, people.person1, m1, ym1],
    ] as const) {
      if (!actorYm?.yLu || !actorYm.yLuBranch || actorYm.yLuBranch !== actorYm.yTianBranch) continue;
      const otherPal = otherMeta.palaces.find((pal) => pal.earthlyBranch === actorYm.yLuBranch);
      if (!otherPal) continue;
      const malefics = collectLuAnchorMalefics(actorYm.yLuBranch, year, actorName, actorMeta, actorYm, otherName, otherMeta, otherYm);
      flowResonances.push(malefics.length
        ? `${y}${actorYm.gz}禄煞交错锚点：${actorName}流年${actorYm.yLu}禄入流年田宅(${actorYm.yLuBranch})·叠${otherName}本${palLabel(otherPal.name)}（⚠️同宫叠见：${malefics.join('、')}，非纯吉单边窗口）`
        : `${y}${actorYm.gz}正面锚点：${actorName}流年${actorYm.yLu}禄入流年田宅(${actorYm.yLuBranch})·叠${otherName}本${palLabel(otherPal.name)}`);
    }
  }

  const relResonances: string[] = [];
  if (isCareer) {
    if (m1.decGuanBranch && m1.decGuanBranch === m2.decGuanBranch) relResonances.push(`当前大官同宫「${m1.decGuanBranch}」（事业目标同频）`);
    if (m1.decCaiBranch && m1.decCaiBranch === m2.decCaiBranch) relResonances.push(`当前大财同宫「${m1.decCaiBranch}」（财务资源同频）`);
    const careerMutHits = (ym: YearFlowMeta, otherName: string, otherMeta: PersonFlowMeta) =>
      ([['禄', ym.yLu, ym.yLuBranch], ['权', ym.yQuan, ym.yQuanBranch], ['科', ym.yKe, ym.yKeBranch], ['忌', ym.yJi, ym.yJiBranch]] as const)
        .flatMap(([mut, star, br]) => {
          if (!star || !br) return [];
          const pal = otherMeta.palaces.find((p) => p.earthlyBranch === br);
          const opp = pal ? otherMeta.palaces[(pal.index + 6) % 12] : undefined;
          if (opp && (opp.name === '官禄' || opp.name === '财帛')) {
            return [mut === '忌'
              ? `${star}${mut}直冲${otherName}本${opp.name}(${opp.earthlyBranch})`
              : `${star}${mut}拱照${otherName}本${opp.name}(${opp.earthlyBranch})`];
          }
          if (pal && (pal.name === '官禄' || pal.name === '财帛')) return [`${star}${mut}入${otherName}本${pal.name}(${pal.earthlyBranch})`];
          return [];
        });
    for (const { year, key, span } of periods) {
      const y = `${span}${year}`;
      const ym1 = m1.yearMeta.get(key); const ym2 = m2.yearMeta.get(key);
      if (!ym1 || !ym2) continue;
      for (const [tag, b1, b2, d1, d2] of [
        ['官', ym1.yGuanBranch, ym2.yGuanBranch, ym1.yDecGuanBranch, ym2.yDecGuanBranch],
        ['财', ym1.yCaiBranch, ym2.yCaiBranch, ym1.yDecCaiBranch, ym2.yDecCaiBranch],
      ] as const) {
        if (b1 && b1 === b2) relResonances.push(`${y}${ym1.gz}流${tag}同宫「${b1}」`);
        else if ((b1 && b1 === d2) || (b2 && b2 === d1)) relResonances.push(`${y}${ym1.gz}流${tag}大${tag}同宫「${b1 === d2 ? b1 : b2}」`);
      }
      const hits = [...careerMutHits(ym1, people.person2, m2), ...careerMutHits(ym2, people.person1, m1)];
      if (hits.length) relResonances.push(`${y}${ym1.gz}流年四化直抵官财：${hits.join('；')}`);
    }
  } else if (isMarriage) {
    if (m1.decSpouseBranch && m1.decSpouseBranch === m2.decSpouseBranch) relResonances.push(`当前大夫同支「${m1.decSpouseBranch}」（感情主轴共振）`);
    const luanXiHit = (meta: PersonFlowMeta, ym: YearFlowMeta, yLuanBr?: string, yXiBr?: string) => {
      const findBr = (fn: (p: PersonFlowMeta['palaces'][number]) => boolean) => meta.palaces.find(fn)?.earthlyBranch;
      const nLuan = findBr((p) => p.adjectiveStars.some((s) => s.name === '红鸾'));
      const nXi = findBr((p) => p.adjectiveStars.some((s) => s.name === '天喜'));
      const nSp = findBr((p) => p.name === '夫妻');
      const nMing = findBr((p) => p.name === '命宫');
      const matchStar = (br: string | undefined, tag: string) => !br ? '' : [
        br === ym.ySpouseBranch && `${tag}入流夫`, br === ym.yDecSpouseBranch && `${tag}入大夫`,
        br === nSp && `${tag}入本夫妻`, br === nMing && `${tag}入本命`,
      ].filter(Boolean).join('、');
      return [ym.gz[1] === nLuan ? '太岁逢本命红鸾' : '', ym.gz[1] === nXi ? '太岁逢本命天喜' : '', matchStar(yLuanBr, '流鸾'), matchStar(yXiBr, '流喜')].filter(Boolean).join('、');
    };
    for (const { year, key, span } of periods) {
      const y = `${span}${year}`;
      const ym1 = m1.yearMeta.get(key); const ym2 = m2.yearMeta.get(key);
      if (!ym1 || !ym2) continue;
      if (ym1.ySpouseBranch && ym1.ySpouseBranch === ym2.ySpouseBranch) relResonances.push(`${y}${ym1.gz}流夫同支「${ym1.ySpouseBranch}」`);
      else if ((ym1.ySpouseBranch && ym1.ySpouseBranch === ym2.yDecSpouseBranch) || (ym2.ySpouseBranch && ym2.ySpouseBranch === ym1.yDecSpouseBranch)) {
        relResonances.push(`${y}${ym1.gz}流夫叠对方大夫同支`);
      }
      if (ym1.yLu && ym1.yLuBranch && ym1.yLuBranch === ym1.ySpouseBranch) relResonances.push(`${y}${ym1.gz}${people.person1}流年${ym1.yLu}禄入流夫(${ym1.yLuBranch})`);
      if (ym2.yLu && ym2.yLuBranch && ym2.yLuBranch === ym2.ySpouseBranch) relResonances.push(`${y}${ym2.gz}${people.person2}流年${ym2.yLu}禄入流夫(${ym2.yLuBranch})`);
      const { hongluanIndex, tianxiIndex } = getLuanXiIndex(ym1.gz[1] as EarthlyBranch);
      const lx1 = luanXiHit(m1, ym1, m1.palaces.find((p) => p.index === hongluanIndex)?.earthlyBranch, m1.palaces.find((p) => p.index === tianxiIndex)?.earthlyBranch);
      const lx2 = luanXiHit(m2, ym2, m2.palaces.find((p) => p.index === hongluanIndex)?.earthlyBranch, m2.palaces.find((p) => p.index === tianxiIndex)?.earthlyBranch);
      if (lx1 && lx2) relResonances.push(`${y}${ym1.gz}红鸾天喜流年共振（${people.person1}${lx1} × ${people.person2}${lx2}）`);
    }
  }
  return [...new Set([...flowResonances, ...relResonances])];
}
