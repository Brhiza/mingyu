import type { GrahaDrishtiEdge, VedicPlacement } from '../vedic';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, RASHIS, type GrahaKey } from './constants';

// 保留已发布盘面格局口径，供追问时校验旧结果。
interface LegacyVedicYogaItem {
  id: string;
  zhName: string;
  sanskritName: string;
  present: boolean;
  category: 'mahapurusha' | 'lunar' | 'solar' | 'raja' | 'dhana' | 'yogakaraka';
  evidence: string;
  interpretation: string;
}

export function evaluateLegacyYogas(
  lagna: VedicPlacement,
  grahas: Record<GrahaKey, VedicPlacement>,
  yogakarakaPlanets: GrahaKey[],
  drishtiNetwork: GrahaDrishtiEdge[],
): LegacyVedicYogaItem[] {
  const items: LegacyVedicYogaItem[] = [];
  const kendras = new Set([1, 4, 7, 10]);

  const mahapurushaMeta: Record<'mars' | 'mercury' | 'jupiter' | 'venus' | 'saturn', { zh: string; sa: string; desc: string }> = {
    mars: { zh: '勇武伟人格', sa: 'Ruchaka Yoga', desc: '行动力、魄力、统率与抗压能力突出。' },
    mercury: { zh: '智贤伟人格', sa: 'Bhadra Yoga', desc: '逻辑分析、语言表达、商贸与专业技艺卓越。' },
    jupiter: { zh: '天鹅伟人格', sa: 'Hamsa Yoga', desc: '德行声望、学识智慧、贵人缘与道德感强。' },
    venus: { zh: '美慧伟人格', sa: 'Malavya Yoga', desc: '审美艺术、人际魅力、享乐与物质丰裕。' },
    saturn: { zh: '统御伟人格', sa: 'Sasa Yoga', desc: '组织管理、持久耐力、纪律与世俗权责。' },
  };
  for (const p of ['mars', 'mercury', 'jupiter', 'venus', 'saturn'] as const) {
    const pl = grahas[p];
    const strongDignity = pl.dignityState === 'own' || pl.dignityState === 'moolatrikona' || pl.dignityState === 'exalted';
    const inKendra = kendras.has(pl.houseD1);
    items.push({
      id: `mahapurusha_${p}`,
      zhName: mahapurushaMeta[p].zh,
      sanskritName: mahapurushaMeta[p].sa,
      present: strongDignity && inKendra,
      category: 'mahapurusha',
      evidence: `${pl.zhName}落第${pl.houseD1}宫${pl.signZh}（${pl.dignityZh}）`,
      interpretation: mahapurushaMeta[p].desc,
    });
  }

  const moonToJup = ((grahas.jupiter.signIndex - grahas.moon.signIndex + 12) % 12) + 1;
  items.push({
    id: 'gajakesari',
    zhName: '象王格',
    sanskritName: 'Gajakesari Yoga',
    present: kendras.has(moonToJup),
    category: 'lunar',
    evidence: `木星(${grahas.jupiter.signZh})位于月亮(${grahas.moon.signZh})起第${moonToJup}宫`,
    interpretation: '主智慧通达、声誉提升与逢凶化吉；若木星入庙旺且无灼伤克害则尤佳。',
  });

  const budhaAditya = grahas.sun.signIndex === grahas.mercury.signIndex;
  const combustNote = grahas.mercury.isCombust ? '（水星受日光灼伤，效力须折半看）' : '';
  items.push({
    id: 'budha_aditya',
    zhName: '日水合（智慧合璧格）',
    sanskritName: 'Budha-Aditya Yoga',
    present: budhaAditya,
    category: 'solar',
    evidence: `太阳(${grahas.sun.signZh})与水星(${grahas.mercury.signZh})${budhaAditya ? '同宫' : '不同宫'}${combustNote}`,
    interpretation: '主才思敏捷、文书策划与学业考运有利。',
  });

  const moonMarsDist = ((grahas.mars.signIndex - grahas.moon.signIndex + 12) % 12) + 1;
  items.push({
    id: 'chandra_mangala',
    zhName: '月火合（财勇格）',
    sanskritName: 'Chandra-Mangala Yoga',
    present: moonMarsDist === 1 || moonMarsDist === 7,
    category: 'lunar',
    evidence: `月亮(${grahas.moon.signZh})与火星(${grahas.mars.signZh})呈第${moonMarsDist}宫关系`,
    interpretation: '主勇毅果断、行动力驱动财务转化，亦须留心情绪急躁与沟通摩擦。',
  });

  const taraGrahas: GrahaKey[] = ['mars', 'mercury', 'jupiter', 'venus', 'saturn'];
  const moonSign = grahas.moon.signIndex;
  const prevSign = (moonSign + 11) % 12;
  const nextSign = (moonSign + 1) % 12;
  const hasCompanionOrFlank = taraGrahas.some((k) => {
    const s = grahas[k].signIndex;
    return s === moonSign || s === prevSign || s === nextSign;
  });
  const kemadrumaRawPresent = !hasCompanionOrFlank;
  const moonInKendraFromLagna = kendras.has(grahas.moon.houseD1);
  const beneficInMoonKendra = (['jupiter', 'venus'] as GrahaKey[]).some((k) =>
    kendras.has(((grahas[k].signIndex - moonSign + 12) % 12) + 1),
  );
  const isCancelled = kemadrumaRawPresent && (moonInKendraFromLagna || beneficInMoonKendra);
  items.push({
    id: 'kemadruma',
    zhName: isCancelled ? '月亮孤立格（已破格）' : '月亮孤立格',
    sanskritName: 'Kemadruma Yoga',
    present: kemadrumaRawPresent,
    category: 'lunar',
    evidence: kemadrumaRawPresent
      ? `月亮同宫及前后邻宫均无火木土金水五曜${isCancelled ? '；但满足四正或吉星破格条件(Kemadruma Bhanga)' : ''}`
      : '月亮同宫或前后邻宫有星曜护持，不构成孤立格',
    interpretation: isCancelled
      ? '先抑后扬，独立自强中仍能获得外部支撑与转折。'
      : '主内在孤独感与白手起家课题，宜建立稳定支持系统。',
  });

  const houseLord = (h: number): Exclude<GrahaKey, 'rahu' | 'ketu'> => {
    const s = (lagna.signIndex + h - 1) % 12;
    return RASHIS[s].lord;
  };
  const drishtiSet = new Set(drishtiNetwork.map((e) => `${e.from}->${e.toHouse}`));
  const areAssociated = (a: GrahaKey, b: GrahaKey): string | null => {
    if (a === b) return null;
    const ga = grahas[a];
    const gb = grahas[b];
    if (ga.signIndex === gb.signIndex) return `${ga.zhName}与${gb.zhName}同宫于${ga.signZh}`;
    if (drishtiSet.has(`${a}->${gb.houseD1}`) && drishtiSet.has(`${b}->${ga.houseD1}`)) {
      return `${ga.zhName}(${ga.houseD1}宫)与${gb.zhName}(${gb.houseD1}宫)互望`;
    }
    if (
      GRAHA_DIGNITY_RULES[a].ownSigns.includes(gb.signIndex) &&
      GRAHA_DIGNITY_RULES[b].ownSigns.includes(ga.signIndex)
    ) {
      return `${ga.zhName}与${gb.zhName}星座互容（Parivartana）`;
    }
    return null;
  };

  const rajaEvidences: string[] = [];
  for (const kh of [1, 4, 7, 10]) {
    for (const th of [5, 9]) {
      const kl = houseLord(kh);
      const tl = houseLord(th);
      if (kl === tl) {
        rajaEvidences.push(`${kl === yogakarakaPlanets[0] ? 'Yogakaraka ' : ''}${GRAHA_NAMES[kl].zh}兼管第${kh}宫与第${th}宫`);
      } else {
        const assoc = areAssociated(kl, tl);
        if (assoc) rajaEvidences.push(`${kh}宫主与${th}宫主关联（${assoc}）`);
      }
    }
  }
  items.push({
    id: 'raja_yoga',
    zhName: '王者格',
    sanskritName: 'Raja Yoga',
    present: rajaEvidences.length > 0,
    category: 'raja',
    evidence: rajaEvidences.length > 0 ? rajaEvidences.join('；') : '未见四正宫主与三方宫主直接关联',
    interpretation: '四正（行动根基）与三方（福德贵气）交汇，利声望、职务晋升与资源整合。',
  });

  const dhanaEvidences: string[] = [];
  const wealthHouses = [2, 5, 9, 11];
  for (let i = 0; i < wealthHouses.length; i++) {
    for (let j = i + 1; j < wealthHouses.length; j++) {
      const h1 = wealthHouses[i];
      const h2 = wealthHouses[j];
      const l1 = houseLord(h1);
      const l2 = houseLord(h2);
      if (l1 === l2) {
        dhanaEvidences.push(`${GRAHA_NAMES[l1].zh}兼管第${h1}与第${h2}财宫`);
      } else {
        const assoc = areAssociated(l1, l2);
        if (assoc) dhanaEvidences.push(`${h1}宫主与${h2}宫主关联（${assoc}）`);
      }
    }
  }
  items.push({
    id: 'dhana_yoga',
    zhName: '财富格',
    sanskritName: 'Dhana Yoga',
    present: dhanaEvidences.length > 0,
    category: 'dhana',
    evidence: dhanaEvidences.length > 0 ? dhanaEvidences.join('；') : '财宫主星间未形成同宫/互望/互容',
    interpretation: '主资源汇聚与财富成长潜力，具体兑现度看相关主星强弱及大运引动。',
  });

  items.push({
    id: 'yogakaraka',
    zhName: '全吉主星',
    sanskritName: 'Yogakaraka',
    present: yogakarakaPlanets.length > 0,
    category: 'yogakaraka',
    evidence:
      yogakarakaPlanets.length > 0
        ? yogakarakaPlanets
            .map((p) => `${GRAHA_NAMES[p].zh}落第${grahas[p].houseD1}宫${grahas[p].signZh}（${grahas[p].dignityZh}）`)
            .join('；')
        : `${lagna.signZh}上升无单一全吉主星`,
    interpretation: '同时掌管四正与三方宫的核心吉星，其落宫与大运是看盘关键枢纽。',
  });

  return items;
}
