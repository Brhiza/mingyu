import { pillarPositions as POSITIONS } from './pillar-labels';
import rules from './data/special-pattern-rules.json';
/**
 * 八字外格与日时特象核验（已合并入格局关系引擎，不再单独成块）
 *
 * 严格遵循《三命通会》《渊海子平》《子平真诠》《滴天髓》成格与破格条件，
 * 覆盖普通月令正格之外的高频外象：
 * 1. 两神成象格（木火通明 / 金水相涵 / 水木清华 / 火土炎燥 / 土金毓秀 / 水火既济等）
 * 2. 日时外象：魁罡、金神、日德、日贵、日禄归时
 * 3. 暗拱暗冲：拱禄、拱贵、六阴朝阳、井栏叉、壬骑龙背
 * （注：月令建禄格/月刃格已由普通格局与路径引擎原生处理，不在此重复）
 *
 * 原则：未命中不输出噪声；命中必同时给出「成立依据」与「破格/反证核查」，绝不乱扣大格帽子。
 */
import { getSanxingPairType, getStemWuxing, KE_MAP, SHENG_MAP } from '../ganzhi-foundation';
import { LU_SHEN } from '../shared/shensha-tables';
import { branchesClash } from './natal-facts';
import type { BaziPillar, PillarName } from './pillars';
import type { buildDayMasterStrength } from './strength';

type Pillars = Record<PillarName, BaziPillar>;

export interface SpecialPatternMatch {
  id: string;
  name: string;
  category: '象法格' | '日时外格' | '暗拱暗冲格';
  status: '条件成立' | '成中有破' | '候补参考';
  basis: string;
  breakingFactors: string[];
  guidance: string;
}

export const JIN_SHEN_USEFUL_RULE = rules.jinShenUsefulRule as unknown as {
  readonly id: 'jin-shen-fire-control'; readonly reason: '金神火制';
  readonly favorable: readonly ['火']; readonly unfavorable: readonly ['水'];
  readonly basis: "金神格以有效火根制金为成立条件，取火锻炼，忌水损火破制；其余五行随火势与岁运配合核定。";
};

const TWO_GOD_LABELS: Record<string, string> = rules.TWO_GOD_LABELS;
const KUI_GANG_PILLARS = new Set(rules.KUI_GANG_PILLARS);

function getPairLabel(e1: string, e2: string): string {
  return TWO_GOD_LABELS[`${e1}${e2}`] ?? TWO_GOD_LABELS[`${e2}${e1}`] ?? `${e1}${e2}两神成象`;
}

export function detectBaziSpecialPatterns(
  pillars: Pillars,
  strength?: ReturnType<typeof buildDayMasterStrength>,
): SpecialPatternMatch[] {
  const matches: SpecialPatternMatch[] = [];
  type PatternId = keyof typeof rules.patterns;
  type Description = Pick<SpecialPatternMatch, 'name' | 'basis' | 'guidance'>;
  const catalog = rules.patterns as Record<PatternId, Partial<Description> & Pick<SpecialPatternMatch, 'category'>>;
  const add = (id: PatternId, breakingFactors: string[], details: Partial<Description & Pick<SpecialPatternMatch, 'status'>> = {}) => {
    const { category, name, basis, guidance } = catalog[id];
    const status = details.status ?? (breakingFactors.length ? '成中有破' : '条件成立');
    matches.push({ id, name: details.name ?? name!, category, status,
      basis: details.basis ?? basis!, breakingFactors, guidance: details.guidance ?? guidance! });
  };
  const allBranches = POSITIONS.map((p) => pillars[p].zhi);
  const allStems = POSITIONS.map((p) => pillars[p].gan);
  const visibleTenGods = (['year', 'month', 'hour'] as const).map((p) => pillars[p].tenGod);
  const dayStem = pillars.day.gan;
  const dayBranch = pillars.day.zhi;
  const dayGz = pillars.day.ganZhi;
  const hourGz = pillars.hour.ganZhi;
  const monthBranch = pillars.month.zhi;

  const hasClashWith = (branch: string, skipPos?: PillarName) =>
    POSITIONS.some((p) => p !== skipPos && branchesClash(pillars[p].zhi, branch));

  // 1. 两神成象格：八字明字（4天干 + 4地支本气）仅两种五行且势均（各 >= 2，且差值 <= 4）
  {
    const counts = new Map<string, number>();
    for (const p of POSITIONS) {
      counts.set(pillars[p].stemElement, (counts.get(pillars[p].stemElement) ?? 0) + 1);
      counts.set(pillars[p].branchElement, (counts.get(pillars[p].branchElement) ?? 0) + 1);
    }
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    if (entries.length === 2 && entries[0]![1] >= 2 && entries[1]![1] >= 2) {
      const [e1, c1] = entries[0]!;
      const [e2, c2] = entries[1]!;
      const shengMap: Record<string, string> = SHENG_MAP;
      const keMap: Record<string, string> = KE_MAP;
      const isSheng = shengMap[e1] === e2 || shengMap[e2] === e1;
      const isKe = keMap[e1] === e2 || keMap[e2] === e1;
      const balanced = Math.abs(c1 - c2) <= 2;
      const label = getPairLabel(e1, e2);
      const breaking: string[] = [];
      if (!balanced) breaking.push(`两行明字比例偏斜（${e1}${c1} vs ${e2}${c2}），须防偏枯`);
      if (isKe && !balanced) breaking.push('相克两神失衡，岁运须防一方受克过甚');
      const crossBranchClashes = isKe
        ? POSITIONS.flatMap((p1, i) => POSITIONS.slice(i + 1).flatMap((p2) =>
            branchesClash(pillars[p1].zhi, pillars[p2].zhi) && pillars[p1].branchElement !== pillars[p2].branchElement
              ? [`${pillars[p1].zhi}${pillars[p2].zhi}冲`]
              : []))
        : [];
      if (crossBranchClashes.length) {
        breaking.push(`异行地支六冲交战（${[...new Set(crossBranchClashes)].join('、')}），两神激战难安`);
      }
      add('liang-shen-cheng-xiang', breaking, {
        name: `两神成象格（${label}）`, basis: `四柱八字明字纯由${e1}（${c1}字）与${e2}（${c2}字）两行构成（${isSheng ? '相生流畅' : '相克制衡'}），无杂气混局`,
        guidance: isSheng
          ? '相生两神宜顺其秀气流通，岁运忌见克泄截断之五行'
          : '相克两神宜通关调和或维持双方均势，忌一边倒破衡', status: !balanced ? '候补参考' : breaking.length ? '成中有破' : '条件成立' });
    }
  }

  // 2. 魁罡格
  if (KUI_GANG_PILLARS.has(dayGz)) {
    const multiCount = POSITIONS.filter((p) => KUI_GANG_PILLARS.has(pillars[p].ganZhi)).length;
    const breaking: string[] = [];
    const hasOfficer = visibleTenGods.some((g) => g === '正官' || g === '七杀');
    const hasWealth = visibleTenGods.some((g) => g === '正财' || g === '偏财');
    if (dayGz.startsWith('庚') && hasOfficer) breaking.push('庚日魁罡透官杀，易损制断锋芒');
    if (dayGz === '壬辰' && hasWealth) breaking.push('壬辰魁罡透财星，须防财破印比气势');
    if (dayGz === '戊戌' && hasOfficer) breaking.push('戊戌魁罡透官杀木克身，易损制断锋芒');
    if (dayGz === '戊戌' && hasWealth) breaking.push('戊戌魁罡透财星，须防财耗印比气势');
    if (hasClashWith(dayBranch, 'day')) breaking.push(`日支${dayBranch}见原局六冲，根基动摇`);
    add('kui-gang', breaking, { name: multiCount >= 2 ? `叠见魁罡格（共${multiCount}柱）` : '魁罡格', basis: `日柱${dayGz}坐魁罡${multiCount >= 2 ? `，且全盘共见${multiCount}柱魁罡` : ''}；主决断刚毅、掌权立威之象` });
  }

  // 3. 金神格（甲、己日见乙丑、己巳、癸酉时）
  if ((dayStem === '甲' || dayStem === '己') && rules.JIN_SHEN_HOURS.includes(hourGz)) {
    const fireBranch = (branch: string) => branch === '巳' || branch === '午';
    const fireRoots = POSITIONS.filter((pos) => fireBranch(pillars[pos].zhi));
    const monthFire = fireBranch(monthBranch);
    const fireExposed = allStems.some((stem) => stem === '丙' || stem === '丁');
    const waterRooted = allStems.some((stem) => stem === '壬' || stem === '癸')
      && allBranches.some((branch) => branch === '亥' || branch === '子');
    const unbrokenFireRoots = fireRoots.filter((pos) => !hasClashWith(pillars[pos].zhi, pos));
    const residualFireRoot = fireExposed && POSITIONS.some((pos) =>
      !fireBranch(pillars[pos].zhi) && !hasClashWith(pillars[pos].zhi, pos)
      && pillars[pos].hiddenStems.some(({ stem }) => stem === '丙' || stem === '丁'));
    const fireEffective = unbrokenFireRoots.length > 0 || residualFireRoot;
    const waterBreaks = fireRoots.length > 0 && unbrokenFireRoots.length === 0 && !residualFireRoot
      || allBranches.filter((branch) => branch === '亥' || branch === '子').length >= 2
      || (waterRooted && !unbrokenFireRoots.includes('month') && unbrokenFireRoots.length < 2);
    const isWeak = Boolean(strength && ['身弱', '偏弱', '极弱'].includes(strength.status));
    const hasFireFormation = Boolean(strength?.formations.some((f) => f.established && f.element === '火'));
    const summerWeakFireVeto = dayStem === '甲' && (monthFire || hasFireFormation) && isWeak;
    const breaking: string[] = [];
    if (!fireEffective) breaking.push(fireExposed || fireRoots.length ? '火透无有效根或火乡受冲，火制未得力' : '原局不见有效火制');
    if (waterBreaks) breaking.push('水得势或水火相冲，金神火制受破');
    if (summerWeakFireVeto) breaking.push('生于夏火旺月或原局火局过旺致日主身弱忌火，金神受焚，不以金神喜火论');
    add('jin-shen', breaking, {
      basis: `${dayStem}日生于${hourGz}时入古法金神；${summerWeakFireVeto ? '夏火过亢反焚金神' : fireEffective ? (monthFire && unbrokenFireRoots.includes('month') ? '月令火乡有力' : '原局火有有效根气') : '火制未得力'}`,
      status: summerWeakFireVeto ? '成中有破' : (fireExposed || fireRoots.length) && waterBreaks ? '成中有破' : fireEffective ? '条件成立' : '候补参考',
    });
  }

  // 4. 日德格
  if (rules.RI_DE_PILLARS.includes(dayGz)) {
    const breaking: string[] = [];
    if (hasClashWith(dayBranch, 'day')) breaking.push(`日支${dayBranch}受六冲，削弱日德厚重之气`);
    const hasSha = visibleTenGods.includes('七杀');
    if (hasSha) breaking.push('天干透七杀相攻，须有印星或食神转化');
    add('ri-de', breaking, { basis: `日柱${dayGz}为五日德之一，主气度醇厚、逢凶化吉之象` });
  }

  // 5. 日贵格
  if (rules.RI_GUI_PILLARS.includes(dayGz)) {
    const breaking: string[] = [];
    if (hasClashWith(dayBranch, 'day')) breaking.push(`日支贵人位（${dayBranch}）遭六冲，贵气受损`);
    if (visibleTenGods.includes('正官') && visibleTenGods.includes('七杀')) {
      breaking.push('官杀混杂透干，须取清方显日贵清纯');
    }
    add('ri-gui', breaking, { basis: `日柱${dayGz}自坐天乙贵人，主为人得体、易得贵人提携` });
  }

  // 6. 日禄归时格（专禄归禄）
  const dayLu = LU_SHEN[dayStem];
  if (dayLu && pillars.hour.zhi === dayLu) {
    const breaking: string[] = [];
    const hasOfficer = visibleTenGods.some((g) => g === '正官' || g === '七杀');
    if (hasOfficer) breaking.push('天干明透官杀，违背“青云得路，不喜官星”之归禄清格条件');
    if (pillars.day.voidBranches.includes(dayLu)) breaking.push(`时支禄位${dayLu}落日空亡，归禄落空`);
    const xingHits = (['year', 'month', 'day'] as const).filter((p) => Boolean(getSanxingPairType(pillars[p].zhi, dayLu)));
    if (xingHits.length) breaking.push(`时支禄位${dayLu}逢原局相刑，清格受损`);
    if (hasClashWith(dayLu, 'hour')) breaking.push(`时支禄位${dayLu}遭六冲，归禄根基受扰`);
    if (allBranches.filter((b) => b === dayLu).length >= 2) {
      breaking.push(`别柱重见${dayLu}禄（分禄），非专归时位`);
    }
    add('ri-lu-gui-shi', breaking, { basis: `${dayStem}日主临官禄位（${dayLu}）落于时支，主晚运归宿得力、自食其力成事` });
  }

  const arches = [
    { id: 'gong-lu', pairs: rules.GONG_LU_RULES, label: '禄' },
    { id: 'gong-gui', pairs: rules.GONG_GUI_RULES, label: '贵' },
  ] as const;
  for (const { id, pairs, label } of arches) {
    for (const pair of pairs) {
      const { day, hour, arched } = pair;
      if (dayGz !== day || hourGz !== hour) continue;
      const breaking: string[] = [];
      if (allBranches.includes(arched)) breaking.push(`原局已见${arched}字填实，不作暗拱论`);
      if (hasClashWith(arched)) breaking.push(`原局见冲${arched}之支，暗拱${label}位受冲破`);
      if (id === 'gong-lu' && visibleTenGods.some((god) => god === '正官' || god === '七杀')) {
        breaking.push('天干透官杀，破暗拱清气');
      }
      const basis = 'officerStem' in pair
        ? `日时夹拱${arched}中${pair.officerStem}${getStemWuxing(pair.officerStem)}正官贵${pair.includesTianyi ? '，兼拱天乙贵人' : ''}`
        : `日时同干夹拱日主禄位${arched}`;
      add(id, breaking, { name: `拱${label}格（暗拱${arched}${label}）`, basis: `日柱${dayGz}配时柱${hourGz}，${basis}` });
    }
  }

  // 10. 六阴朝阳格（辛日戊子时）
  if (dayStem === '辛' && hourGz === '戊子') {
    const breaking: string[] = [];
    if (allStems.some((s) => s === '丙' || s === '丁')) breaking.push('天干透丙丁官杀，破暗动朝阳之象');
    if (allBranches.includes('午')) breaking.push('地支见午冲子，破子水暗合动气');
    add('liu-yin-zhao-yang', breaking);
  }

  // 11. 井栏叉格（庚申、庚子、庚辰日，地支申子辰全）
  if (dayStem === '庚' && ['申', '子', '辰'].includes(dayBranch) && allBranches.includes('申') && allBranches.includes('子') && allBranches.includes('辰')) {
    const breaking: string[] = [];
    if (allStems.some((s) => s === '丙' || s === '丁') || allBranches.some((b) => b === '巳' || b === '午')) {
      breaking.push('原局明见丙丁巳午火官杀，破井栏暗冲清局');
    }
    const fillBranches = [...new Set(allBranches.filter((b) => b === '寅' || b === '戌'))];
    if (fillBranches.length) {
      breaking.push(`地支见${fillBranches.join('、')}填实并直冲申辰水局，破暗冲清气`);
    }
    add('jing-lan-cha', breaking);
  }

  // 12. 壬骑龙背格（壬辰日且辰>=2 或 寅辰齐多）
  if (dayGz === '壬辰') {
    const chenCount = allBranches.filter((b) => b === '辰').length;
    const yinCount = allBranches.filter((b) => b === '寅').length;
    if (chenCount >= 2 || (chenCount >= 1 && yinCount >= 2)) {
      const breaking: string[] = [];
      if (allBranches.includes('戌')) breaking.push('地支见戌填实冲辰，破暗冲财官库之象');
      if (allStems.some((s) => s === '丙' || s === '丁' || s === '戊' || s === '己')) {
        breaking.push('天干明透财官，须兼论正格取用');
      }
      add('ren-qi-long-bei', breaking, { basis: `壬辰日且原局地支见${chenCount}辰${yinCount ? `、${yinCount}寅` : ''}，取辰暗冲戌中丁财戊杀之象` });
    }
  }

  return matches;
}

export function formatBaziSpecialPatterns(
  matches: readonly SpecialPatternMatch[],
  options?: { compact?: boolean },
): string {
  if (!matches.length) return '';
  if (options?.compact) {
    return matches
      .map((m) => {
        const broken = m.breakingFactors.length ? `；破格：${m.breakingFactors.join('、')}` : '';
        return `- ${m.name}（${m.status}）：${m.basis}${broken}`;
      })
      .join('\n');
  }
  return matches
    .map((m) => {
      const broken = m.breakingFactors.length ? `；反证/破格核查：${m.breakingFactors.join('；')}` : '；原局未见明显破格反证';
      return `- 【${m.name}｜${m.status}】${m.basis}${broken}。论断要点：${m.guidance}。`;
    })
    .join('\n');
}
