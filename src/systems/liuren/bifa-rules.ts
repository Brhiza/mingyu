import { getBranchWuxing, getStemWuxing, isChong, isKe, isSheng } from '../calendar';
import { getShiErGong } from '../liuyao/life-stage';
import { LU_SHEN, SANHE_SHENSHA } from '../shared/shensha-tables';
import { LIUREN_RI_DE } from '../shared/shensha-tables';
import type { LiurenData } from './types';

export interface BifaMatch {
  name: string;
  summary: string;
}

/**
 * 声明式大六壬《毕法赋》核心课格匹配引擎（基于四课、三传、空亡、禄德马与墓库）。
 */
export function matchLiurenBifaRules(data: LiurenData): BifaMatch[] {
  const results: BifaMatch[] = [];
  const lessons = data.fourLessons;
  const [t0, t1, t2] = data.threeTransmissions;
  const dayStem = data.ganzhi.day[0] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const l0 = lessons[0];
  const l2 = lessons[2];
  const l3 = lessons[3];

  // 1. 鬼临三四（官鬼临第三、第四课，正统毕法本义）
  if ((l2 && l2.relation === '官鬼') || (l3 && l3.relation === '官鬼')) {
    const pos = l2?.relation === '官鬼' && l3?.relation === '官鬼' ? '三、四课俱见官鬼' : l2?.relation === '官鬼' ? '三课见官鬼' : '四课见官鬼';
    results.push({ name: '鬼临三四', summary: `${pos}，主防暗耗、官非或家宅内部压力` });
  }

  // 2. 旺禄临身（日禄临第一课干上神且不空）
  const luBranch = LU_SHEN[dayStem];
  if (luBranch && l0 && l0.upper === luBranch && !data.xunKong?.includes(luBranch)) {
    results.push({ name: '旺禄临身', summary: `日禄${luBranch}临干上且不空，主自食其力、得俸禄资财之助` });
  }

  // 3. 德丧禄绝（日德或日禄落旬空）
  const deBranch = LIUREN_RI_DE[dayStem];
  if ((deBranch && data.xunKong?.includes(deBranch)) || (luBranch && data.xunKong?.includes(luBranch))) {
    results.push({ name: '德丧禄绝', summary: '日德或日禄落旬空，主倚仗资源暂虚、待出空填实' });
  }

  // 4. 干支乘墓（第一课上神为日干墓或第三课上神为日支墓）
  const stemEl = dayStem ? getStemWuxing(dayStem) : '';
  const dayBranchEl = dayBranch ? getBranchWuxing(dayBranch) : '';
  const stemTomb = stemEl && stemEl !== '土' && l0 ? getShiErGong(stemEl, l0.upper) === '墓' : false;
  const branchTomb = dayBranchEl && dayBranchEl !== '土' && l2 ? getShiErGong(dayBranchEl, l2.upper) === '墓' : false;
  if (stemTomb || branchTomb) {
    results.push({ name: '干支乘墓', summary: `${stemTomb ? '干' : ''}${branchTomb ? '支' : ''}上神见墓库，主事态蒙蔽滞重、须待冲墓` });
  }

  // 5. 两蛇夹墓（课传见螣蛇临墓或日辰夹墓）
  if (lessons.some((l) => l.god === '螣蛇' && branchTomb)) {
    results.push({ name: '两蛇夹墓', summary: '螣蛇兼见墓库，防忧疑缠绕或暗昧不明' });
  }

  // 6. 干支上神相生/相克（互生互旺 vs 支干相克）
  if (l0 && l2) {
    const u0 = getBranchWuxing(l0.upper);
    const u2 = getBranchWuxing(l2.upper);
    if (isSheng(u0, u2) || isSheng(u2, u0)) {
      results.push({ name: '干支互生', summary: `干上${l0.upper}与支上${l2.upper}相生，主双方气势相投、可借势协力` });
    } else if (isKe(u0, u2) || isKe(u2, u0)) {
      results.push({ name: '干支相战', summary: `干上${l0.upper}与支上${l2.upper}相克，主内外立场抵牾、须调停` });
    }
  }

  // 7. 三传规律：递生、递克、全空、初空末实、初实末空、前后逼迫、游子三搬、财旺生官
  if (t0 && t1 && t2) {
    const e0 = getBranchWuxing(t0.branch);
    const e1 = getBranchWuxing(t1.branch);
    const e2 = getBranchWuxing(t2.branch);
    if (isSheng(e0, e1) && isSheng(e1, e2)) {
      results.push({ name: '三传递生', summary: '初→中→末五行连环递生，事势顺延渐变' });
    } else if (isKe(e0, e1) && isKe(e1, e2)) {
      results.push({ name: '三传递克', summary: '初→中→末层层递克，推进多内部掣肘耗力' });
    }
    if (t0.isVoid && t1.isVoid && t2.isVoid) {
      results.push({ name: '三传全空', summary: '三传俱落旬空，主计划虚浮难实、宜静观' });
    } else if (t0.isVoid && !t2.isVoid) {
      results.push({ name: '初空末实', summary: '初传落空而末传实临，主起手虚悬、后段方见落点' });
    } else if (!t0.isVoid && t2.isVoid) {
      results.push({ name: '初实末空', summary: '初传实动而末传归空，须防虎头蛇尾、收尾落空' });
    }
    if (isKe(e0, e2) || isKe(e2, e0)) {
      results.push({ name: '前后逼迫', summary: '初末两传相克，主首尾呼应失和或进退两难' });
    }
    const yima = SANHE_SHENSHA[dayBranch]?.yima;
    if (yima && [t0.branch, t1.branch, t2.branch].includes(yima) && (isChong(t0.branch, t2.branch) || isChong(t0.branch, t1.branch))) {
      results.push({ name: '游子三搬', summary: '驿马入传兼见六冲，主迁移变动频仍难定' });
    }
    const hasCai = [t0, t1, t2].some((t) => t.relation === '妻财' && !t.isVoid);
    const hasGuan = [t0, t1, t2].some((t) => t.relation === '官鬼' && !t.isVoid);
    if (hasCai && hasGuan && isSheng(getBranchWuxing(([t0, t1, t2].find((t) => t.relation === '妻财')!).branch), getBranchWuxing(([t0, t1, t2].find((t) => t.relation === '官鬼')!).branch))) {
      results.push({ name: '财旺生官', summary: '传中财生官星且不空，利以资财或实绩催动名位晋升' });
    }
  }

  return results;
}
