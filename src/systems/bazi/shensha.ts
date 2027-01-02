import { pillarPositions as positions } from './pillar-labels';
import tables from './data/shensha-tables.json';
import specialPatternRules from './data/special-pattern-rules.json';
import { GUO_YIN, LU_SHEN as lu, MONTH_TIAN_DE, SANHE_SHENSHA, hongluanBranch, tianxiBranch, tianyiBranches, wenchangBranch } from '../shared/shensha-tables';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, TIAN_GAN_HE, type HeavenlyStem, getLifeStage, type EarthRule } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';

type Pillars = Record<PillarName, BaziPillar>;
type Basis = { pillar: PillarName; kind: '干' | '支' | '柱' | '纳音'; value: string; target: string };
const branches: readonly string[] = EARTHLY_BRANCHES;
const stems: readonly string[] = HEAVENLY_STEMS;
const tianguan: Record<string, string> = tables.tianguan;
const tianguanJingji: Record<string, string> = tables.tianguanJingji;
const taiji: Record<string, string> = tables.taiji;
const anlu: Record<string, string> = tables.anlu;
const fuxing: Record<string, string> = tables.fuxing;
const jinyu: Record<string, string> = tables.jinyu;
const tianchu: Record<string, string> = Object.fromEntries([...stems].map((stem, index) => [stem, lu[stems[(index + 2) % 10]]]));
const liuxia: Record<string, string> = tables.liuxia;
const xueren: Record<string, string> = tables.xueren;
const tiandehe: Record<string, string> = tables.tiandehe;
const extraTrineStars = tables.extraTrineStars;
const trineStars = new Map(Object.entries(SANHE_SHENSHA).flatMap(([branch, value]) =>
  value ? [[branch, { ...value, ...extraTrineStars[value.bureau] }] as const] : []));
const hongyan: Record<string, string> = tables.hongyan;
const hongyanYiShen = { ...hongyan, 乙: '申' } as Record<string, string>;
const dayRules = tables.dayRules;
const seasonalRules = tables.seasonalRules;
const names = ['天乙贵人', '天官贵人', '太极贵人', '文昌贵人', '福星贵人', '国印贵人', '金舆', '天厨贵人', '禄神', '暗禄', '羊刃', '飞刃', '流霞',
  '驿马', '桃花', '将星', '华盖', '亡神', '劫煞', '灾煞', '岁煞', '六厄', '红鸾', '天喜', '孤辰', '寡宿',
  '丧门', '官符', '岁破', '龙德', '紫微', '白虎', '福德', '吊客', '病符', '披麻',
  '天德贵人', '天德合', '月德贵人', '月德合', '天医', '血刃', '空亡', '学堂', '词馆', '德秀贵人', '红艳煞', '勾绞煞', '天罗地网', '童子煞', '隔角煞', ...Object.keys(dayRules), ...Object.keys(seasonalRules), '金神', '进神', '三奇贵人', '拱禄', '元辰', '铁扫帚'] as const;

const { yearBranchOffsets, trineRules, academyRules } = tables;
const stemRules = Object.entries(tables.stemRules) as [keyof typeof tables.stemRules, string][];
const solitaryRules = Object.entries(tables.solitary);
const genderDependent = new Set(tables.genderDependent);
const optionalCopy = Object.entries(tables.ruleCopy).filter(
  ([key]) => key !== 'yangRenMode' && key !== 'kongWangMode',
) as [keyof BaziShenshaOptions, Record<string, string>][];
const natalDayRules = Object.entries(dayRules);
const natalSeasonalRules = Object.entries(seasonalRules);
const net: Record<string, string> = tables.net;
const nayinTongZi: Record<string, string> = tables.naiYinTongZi;

type Name = typeof names[number];
export type BaziYangRenMode = 'all-stems' | 'yang-only' | 'all-stems-guandai';
export type BaziKongWangMode = 'day' | 'day-and-year';
export type BaziShenshaBaseMode = 'year-and-day' | 'day-only' | 'year-only';
export type BaziXueTangMode = 'nayin' | 'stem-changsheng' | 'zheng-xuetang' | 'nayin-and-stem';
export type BaziTianYiMode = 'standard' | 'classical-geng-yinwu';
export type BaziTianGuanMode = 'standard' | 'jingji-variant';
export type BaziHongYanMode = 'standard' | 'yi-shen' | 'year-and-day';
export type BaziTongZiMode = 'standard' | 'hour-only' | 'strict-both';
export type BaziDeXiuMode = 'single-stem' | 'strict';
export type BaziTianLuoMode = 'standard' | 'nayin' | 'any-pair';
export type BaziSanQiMode = 'standard' | 'strict-order' | 'any-order';
export type BaziGuChenMode = 'year-only' | 'year-and-day';


export interface BaziShenshaOptions {
  earthRule?: EarthRule;
  yangRenMode?: BaziYangRenMode;
  kongWangMode?: BaziKongWangMode;
  shenshaBaseMode?: BaziShenshaBaseMode;
  xueTangMode?: BaziXueTangMode;
  tianYiMode?: BaziTianYiMode;
  tianGuanMode?: BaziTianGuanMode;
  hongYanMode?: BaziHongYanMode;
  tongZiMode?: BaziTongZiMode;
  deXiuMode?: BaziDeXiuMode;
  tianLuoMode?: BaziTianLuoMode;
  sanQiMode?: BaziSanQiMode;
  guChenMode?: BaziGuChenMode;
}
/** 仅用于原本按年、日两柱起例的神煞。红鸾、禄神等另循专法。 */
export function shenshaBasePillars(mode?: BaziShenshaBaseMode): readonly ('year' | 'day')[] {
  return mode === 'day-only' ? ['day'] : mode === 'year-only' ? ['year'] : ['year', 'day'];
}

/** 专题及合盘流年共用。这里只查目标支，不将流年视为原局第五柱。 */
export function topicYearStarsAt(pillars: Pick<Pillars, 'year' | 'day'>, branch: string, rules?: BaziShenshaOptions) {
  const bases = shenshaBasePillars(rules?.shenshaBaseMode);
  return {
    hongluan: branch === hongluanBranch(pillars.year.zhi),
    tianxi: branch === tianxiBranch(pillars.year.zhi),
    taohua: bases.some((key) => branch === SANHE_SHENSHA[pillars[key].zhi]?.taohua),
    yima: bases.some((key) => branch === SANHE_SHENSHA[pillars[key].zhi]?.yima),
    wenchang: bases.some((key) => branch === wenchangBranch(pillars[key].gan)),
    tianyi: bases.some((key) => tianyiBranches(pillars[key].gan, rules?.tianYiMode)?.includes(branch)),
  };
}

export function yangRenBranchOf(day: BaziPillar, options?: BaziShenshaOptions) {
  const earthRule = options?.earthRule ?? day.earthRule;
  const isYangDay = stems.indexOf(day.gan) % 2 === 0;
  if (!isYangDay && options?.yangRenMode === 'yang-only') return undefined;
  if (!isYangDay && options?.yangRenMode === 'all-stems-guandai') {
    const guandaiEarthRule = earthRule === 'follow-water' ? 'follow-water' : 'follow-fire';
    return EARTHLY_BRANCHES.find((branch) => getLifeStage(day.gan, branch, { earthRule: guandaiEarthRule }) === '冠带');
  }
  const wang = EARTHLY_BRANCHES.find((branch) => getLifeStage(day.gan, branch, { earthRule }) === '帝旺');
  if (!wang) throw new Error('日干帝旺地支不可用。');
  return wang;
}

/** 只列已迁移的查法，并保留命中位置、目标干支和起例。 */
export function calculateBaziShensha(pillars: Pillars, gender?: 'male' | 'female', target?: BaziPillar, options?: BaziShenshaOptions) {
  const entries: Array<{ name: Name; position: PillarName; branch: string; targetKind: '干' | '支' | '柱'; target: string; basis: Basis[] }> = [];
  const earthRule = options?.earthRule ?? pillars.day.earthRule;
  const lifeStageBranch = (stem: string, stage: '长生' | '临官') =>
    EARTHLY_BRANCHES.find((branch) => getLifeStage(stem, branch, { earthRule }) === stage);
  const yangRenMode = options?.yangRenMode ?? 'all-stems';
  const wang = yangRenBranchOf(pillars.day, options);
  const kongWangMode = options?.kongWangMode ?? 'day';
  const kongWangPillars = kongWangMode === 'day-and-year' ? (['year', 'day'] as const) : (['day'] as const);
  const shenshaBaseMode = options?.shenshaBaseMode ?? 'year-and-day';
  const basePillars = shenshaBasePillars(shenshaBaseMode);
  const xueTangMode = options?.xueTangMode ?? 'nayin';
  const tianYiMode = options?.tianYiMode ?? 'standard';
  const tianGuanMode = options?.tianGuanMode ?? 'standard';
  const hongYanMode = options?.hongYanMode ?? 'standard';
  const hongyanTable = hongYanMode === 'yi-shen' ? hongyanYiShen : hongyan;
  const tongZiMode = options?.tongZiMode ?? 'standard';
  const deXiuMode = options?.deXiuMode ?? 'single-stem';
  const tianLuoMode = options?.tianLuoMode ?? 'standard';
  const sanQiMode = options?.sanQiMode ?? 'standard';
  const guChenMode = options?.guChenMode ?? 'year-only';
  const guChenPillars: readonly ('year' | 'day')[] = guChenMode === 'year-and-day' ? ['year', 'day'] : ['year'];
  const tianGuanTable = tianGuanMode === 'jingji-variant' ? tianguanJingji : tianguan;
  const stemLookups: Record<string, (stem: string) => string> = {
    tianyi: (stem) => tianyiBranches(stem, tianYiMode) ?? '', tianguan: (stem) => tianGuanTable[stem],
    taiji: (stem) => taiji[stem], wenchang: (stem) => wenchangBranch(stem) ?? '', fuxing: (stem) => fuxing[stem],
    guoYin: (stem) => GUO_YIN[stem], jinyu: (stem) => jinyu[stem], tianchu: (stem) => tianchu[stem],
  };
  const offset = (branch: string, amount: number) => branches[(branches.indexOf(branch) + amount + 12) % 12];
  const group = (branch: string) => {
    const value = trineStars.get(branch);
    if (!value) throw new Error('神煞起例地支无效。');
    return value;
  };
  const season = tables.seasonalBranch.findIndex((item) => item.includes(pillars.month.zhi));
  if (season < 0) throw new Error('神煞月令地支无效。');
  const deXiuRule = tables.deXiu.find(({ month }) => month.includes(pillars.month.zhi))!;
  let activeDeXiuStems: Set<string> | null;
  if (deXiuMode === 'single-stem') {
    activeDeXiuStems = new Set([...deXiuRule.de, ...deXiuRule.xiuPairs.join('')]);
  } else {
    const deXiuPool = new Set(target
      ? [...positions.map((p) => pillars[p].gan), target.gan]
      : positions.map((p) => pillars[p].gan));
    const hasDe = [...deXiuRule.de].some((stem) => deXiuPool.has(stem));
    const matchedXiuPairs = deXiuRule.xiuPairs.filter((pair) => deXiuPool.has(pair[0]) && deXiuPool.has(pair[1]));
    const deXiuActive = hasDe && matchedXiuPairs.length > 0;
    activeDeXiuStems = deXiuActive ? new Set([...deXiuRule.de, ...matchedXiuPairs.join('')]) : null;
  }
  for (const position of target ? ['hour' as const] : positions) {
    const { zhi: branch, gan, ganZhi } = target ?? pillars[position];
    const add = (name: Name, targetKind: '干' | '支' | '柱', basis: Basis[]) => {
      if (basis.length) entries.push({ name, position, branch, targetKind, target: targetKind === '干' ? gan : targetKind === '支' ? branch : ganZhi, basis });
    };
    const byStem = (lookup: (stem: string) => string): Basis[] => basePillars.flatMap((pillar) => lookup(pillars[pillar].gan)?.includes(branch) ? [{ pillar, kind: '干' as const, value: pillars[pillar].gan, target: branch }] : []);
    const dayStem = (target: string): Basis[] => target === branch ? [{ pillar: 'day', kind: '干', value: pillars.day.gan, target }] : [];
    const byBranch = (key: keyof ReturnType<typeof group>, excludeSelf: boolean): Basis[] => basePillars.flatMap((pillar) => (!excludeSelf || pillar !== position) && group(pillars[pillar].zhi)[key] === branch ? [{ pillar, kind: '支' as const, value: pillars[pillar].zhi, target: branch }] : []);
    const yearBranch = (target: string, excludeYear = false): Basis[] => (!excludeYear || position !== 'year') && target === branch ? [{ pillar: 'year', kind: '支', value: pillars.year.zhi, target }] : [];
    const monthBranch = (target: string, targetKind: '干' | '支' | '柱'): Basis[] => (targetKind === '干' ? gan : targetKind === '支' ? branch : ganZhi) === target ? [{ pillar: 'month', kind: '支', value: pillars.month.zhi, target }] : [];
    for (const [name, lookup] of stemRules) add(name, '支', byStem(stemLookups[lookup]));
    // 禄神、暗禄按固定干支口诀；帝旺羊刃另循所选十二长生口径。
    add('禄神', '支', dayStem(lu[pillars.day.gan]));
    add('暗禄', '支', dayStem(anlu[pillars.day.gan]));
    if (wang) {
      add('羊刃', '支', dayStem(wang));
      add('飞刃', '支', dayStem(offset(wang, 6)));
    }
    add('流霞', '支', dayStem(liuxia[pillars.day.gan]));
    for (const { name, key, source } of trineRules) {
      const branchKey = key as keyof ReturnType<typeof group>;
      const basis = source === 'year-other' ? yearBranch(group(pillars.year.zhi)[branchKey], true)
        : byBranch(branchKey, source === 'base-other');
      add(name, '支', basis);
    }
    add('红鸾', '支', yearBranch(hongluanBranch(pillars.year.zhi) ?? '', true));
    add('天喜', '支', yearBranch(tianxiBranch(pillars.year.zhi) ?? '', true));
    for (const [name, seasonBranches] of solitaryRules) {
      add(name, '支', guChenPillars.flatMap((pillar) => {
        const idx = tables.seasons.findIndex((value) => value.includes(pillars[pillar].zhi));
        const targetBranch = seasonBranches[idx];
        return targetBranch === branch ? [{ pillar, kind: '支' as const, value: pillars[pillar].zhi, target: targetBranch }] : [];
      }));
    }
    for (const { name, distance, excludeYear } of yearBranchOffsets) {
      add(name, '支', yearBranch(offset(pillars.year.zhi, distance), excludeYear));
    }
    for (const [name, target] of [['天德贵人', MONTH_TIAN_DE[pillars.month.zhi]], ['天德合', tiandehe[pillars.month.zhi]], ['月德贵人', group(pillars.month.zhi).yuede], ['月德合', TIAN_GAN_HE[group(pillars.month.zhi).yuede as HeavenlyStem]?.partner]] as const) {
      const kind = stems.includes(target) ? '干' as const : '支' as const;
      add(name, kind, monthBranch(target, kind));
    }
    add('天医', '支', monthBranch(offset(pillars.month.zhi, -1), '支'));
    if (target || position !== 'month') add('血刃', '支', monthBranch(xueren[pillars.month.zhi], '支'));
    add('空亡', '支', kongWangPillars.flatMap((pillar) => pillars[pillar].voidBranches.includes(branch) ? [{ pillar, kind: '柱' as const, value: pillars[pillar].ganZhi, target: branch }] : []));
    const nayinElement = pillars.year.naYin.slice(-1);
    const nayinBasis = (targetBranch: string): Basis[] => position !== 'year' && targetBranch === branch ? [{ pillar: 'year', kind: '纳音', value: pillars.year.naYin, target: targetBranch }] : [];
    const zhengBasis = (targetGanZhi: string): Basis[] => position !== 'year' && targetGanZhi === ganZhi ? [{ pillar: 'year', kind: '纳音', value: pillars.year.naYin, target: targetGanZhi }] : [];
    const byStemStage = (stage: '长生' | '临官'): Basis[] => basePillars.flatMap((pillar) => {
      const stem = pillars[pillar].gan;
      return lifeStageBranch(stem, stage) === branch ? [{ pillar, kind: '干', value: stem, target: branch }] : [];
    });
    for (const rule of academyRules) {
      const nayin: Record<string, string> = rule.nayin;
      const zheng: Record<string, string> = rule.zheng;
      if (xueTangMode === 'zheng-xuetang') {
        add(rule.name, '柱', zhengBasis(zheng[nayinElement]));
        continue;
      }
      const basis = xueTangMode === 'stem-changsheng' ? [] : nayinBasis(nayin[nayinElement]);
      if (xueTangMode === 'stem-changsheng' || xueTangMode === 'nayin-and-stem') {
        basis.push(...byStemStage(rule.stage as '长生' | '临官'));
      }
      add(rule.name, '支', basis);
    }
    add('德秀贵人', '干', activeDeXiuStems?.has(gan) ? [{ pillar: 'month', kind: '支', value: pillars.month.zhi, target: gan }] : []);
    const hongyanBasis: Basis[] = hongYanMode === 'year-and-day'
      ? (['year', 'day'] as const).flatMap((pillar) => hongyanTable[pillars[pillar].gan] === branch ? [{ pillar, kind: '干' as const, value: pillars[pillar].gan, target: branch }] : [])
      : dayStem(hongyanTable[pillars.day.gan]);
    add('红艳煞', '支', hongyanBasis);
    add('勾绞煞', '支', [...yearBranch(offset(pillars.year.zhi, 3)), ...yearBranch(offset(pillars.year.zhi, -3))]);
    if (gender) {
      const yangYear = stems.indexOf(pillars.year.gan) % 2 === 0;
      // 阳男阴女冲前一辰（顺数七位），阴男阳女冲后一辰（顺数五位）
      const direction = (yangYear && gender === 'male') || (!yangYear && gender === 'female') ? 7 : 5;
      add('元辰', '支', yearBranch(offset(pillars.year.zhi, direction)));
      if (!target && position === 'month') {
        const tiesaoTarget = gender === 'male' ? group(pillars.year.zhi).tiesaoMale : group(pillars.year.zhi).tiesaoFemale;
        add('铁扫帚', '支', yearBranch(tiesaoTarget, true));
      }
    }
    if (!target && position === 'hour' && (offset(pillars.day.zhi, 2) === branch || offset(pillars.day.zhi, -2) === branch)) {
      add('隔角煞', '支', [{ pillar: 'day', kind: '支', value: pillars.day.zhi, target: branch }]);
    }
    const tianLuoBasis: Basis[] = tianLuoMode === 'nayin'
      ? ((nayinElement === '火' ? '戌亥' : nayinElement === '水' || nayinElement === '土' ? '辰巳' : '').includes(branch)
        ? [{ pillar: 'year', kind: '纳音', value: pillars.year.naYin, target: branch }]
        : [])
      // 既定 Layer 3 契约：any-pair 传入岁运 target 时仅核对年月柱（见 tests/systems/bazi.test.ts）。
      : (target ? (tianLuoMode === 'any-pair' ? positions.filter((p) => p !== 'hour') : basePillars) : tianLuoMode === 'any-pair' ? positions : basePillars).flatMap((pillar) =>
        (target && tianLuoMode === 'any-pair' ? true : pillar !== position) && net[pillars[pillar].zhi] === branch
          ? [{ pillar, kind: '支' as const, value: pillars[pillar].zhi, target: branch }]
          : [],
      );
    add('天罗地网', '支', tianLuoBasis);
    const checkTongZi = tongZiMode === 'hour-only' ? position === 'hour' : (position === 'day' || position === 'hour');
    if (checkTongZi) {
      const seasonal = season % 2 === 0 ? '寅子' : '卯未辰';
      const nayin = nayinTongZi[nayinElement] ?? '';
      const seasonalHit = seasonal.includes(branch) ? [{ pillar: 'month' as const, kind: '支' as const, value: pillars.month.zhi, target: branch }] : [];
      const nayinHit = nayin.includes(branch) ? [{ pillar: 'year' as const, kind: '纳音' as const, value: pillars.year.naYin, target: branch }] : [];
      const tongZiBasis = tongZiMode === 'strict-both'
        ? (seasonalHit.length && nayinHit.length ? [...seasonalHit, ...nayinHit] : [])
        : [...seasonalHit, ...nayinHit];
      add('童子煞', '支', tongZiBasis);
    }

    if (position === 'day') {
      for (const [name, list] of natalDayRules) if (list.includes(ganZhi)) add(name, '柱', [{ pillar: 'day', kind: '柱', value: ganZhi, target: ganZhi }]);
      for (const [name, list] of natalSeasonalRules) if (list[season].includes(ganZhi)) add(name, '柱', monthBranch(ganZhi, '柱'));
    }
    if (position === 'day' || position === 'hour') {
      for (const rule of tables.dayHourRules) {
        if ((!rule.natalOnly || !target) && rule.pillars.includes(ganZhi)) {
          add(rule.name, '柱', [{ pillar: position, kind: '柱', value: ganZhi, target: ganZhi }]);
        }
      }
    }
  }
  const global: Array<{ name: '三奇贵人' | '拱禄'; basis: Basis[] }> = [];
  if (!target) {
    const heavenly = positions.map((position) => pillars[position].gan).join('');
    if (sanQiMode === 'any-order') {
      for (const sequence of tables.threeWonders.strict) {
        if ([...sequence].every((stem) => heavenly.includes(stem))) {
          global.push({
            name: '三奇贵人',
            basis: positions.filter((pillar) => sequence.includes(pillars[pillar].gan))
              .map((pillar) => ({ pillar, kind: '干', value: pillars[pillar].gan, target: sequence })),
          });
          break;
        }
      }
    } else {
      const sequences = sanQiMode === 'strict-order' ? tables.threeWonders.strict : tables.threeWonders.standard;
      for (const sequence of sequences) {
        const index = heavenly.indexOf(sequence);
        if (index >= 0) {
          global.push({ name: '三奇贵人', basis: positions.slice(index, index + 3).map((pillar) => ({ pillar, kind: '干', value: pillars[pillar].gan, target: sequence })) });
          break;
        }
      }
    }
    const arch = specialPatternRules.GONG_LU_RULES.find(({ day, hour }) => day === pillars.day.ganZhi && hour === pillars.hour.ganZhi);
    if (arch && arch.arched !== pillars.year.zhi && arch.arched !== pillars.month.zhi) {
      global.push({ name: '拱禄', basis: (['day', 'hour'] as const).map((pillar) => ({ pillar, kind: '柱', value: pillars[pillar].ganZhi, target: pillars[pillar].ganZhi })) });
    }
  }
  const included = gender ? [...names] : names.filter((name) => !genderDependent.has(name));
  const unavailable = gender ? [] : tables.genderDependent.map((name) => ({ name, reason: tables.genderRequired }));
  const yangRenRuleText = tables.ruleCopy.yangRenMode[yangRenMode] ?? tables.ruleCopy.yangRenMode['all-stems'];
  const kongWangRuleText = tables.ruleCopy.kongWangMode[kongWangMode] ?? tables.ruleCopy.kongWangMode.day;
  const extraRuleParts = [
    earthRule && earthRule !== 'follow-fire' ? tables.earthRuleCopy : '',
    ...optionalCopy.map(([key, labels]) => labels[options?.[key] ?? '']),
  ].filter(Boolean);
  const extraRuleSuffix = extraRuleParts.length ? `；${extraRuleParts.join('；')}` : '';
  return { included, unavailable, entries, global, rule: `按列出的年干、日干、年支、日支、月支、年纳音或日柱查找；三奇与拱禄单列为整局组合；将星华盖排除相同起例柱，红鸾天喜、灾煞岁煞、六厄及太岁十二神排除年柱，${yangRenRuleText}；${kongWangRuleText}${extraRuleSuffix}；元辰按年干阴阳及性别查年支顺数五位或七位，铁扫帚按年支三合及性别查月支。`,
    limitation: `仅列${included.length}项本命神煞${gender ? '' : '（元辰、铁扫帚因未提供性别未计算）'}，不含其他流派口径或岁运神煞；神煞为传统旁证，不可单凭命中推断现实结果。` };
}
export const RARE_BAZI_SHENSHA_IN_COMPACT = new Set([
  '暗禄', '流霞', '披麻', '隔角煞', '词馆', '血刃', '勾绞煞',
  '吊客', '丧门', '官符', '病符', '飞刃', '铁扫帚',
]);

export const ROMANTIC_BAZI_SHENSHA = new Set(['桃花', '红鸾', '天喜', '红艳煞']);

export function formatBaziShenshaHits(
  value: ReturnType<typeof calculateBaziShensha>,
  includeBasis = false,
  emptyText = '所列查法均未命中。',
  options?: {
    commonOnly?: boolean;
    excludeRomantic?: boolean;
    pillars?: Partial<Record<PillarName, { ganZhi: string }>>;
  },
) {
  const labels: Record<PillarName, string> = tables.labels;
  const visibleEntries = value.entries.filter((item) =>
    (!options?.commonOnly || !RARE_BAZI_SHENSHA_IN_COMPACT.has(item.name))
    && (!options?.excludeRomantic || !ROMANTIC_BAZI_SHENSHA.has(item.name)));
  if (!includeBasis) {
    const grouped = new Map<string, string[]>();
    for (const item of visibleEntries) {
      const pillarGz = options?.pillars?.[item.position]?.ganZhi;
      const key = pillarGz ? `${labels[item.position]}${pillarGz}` : `${labels[item.position]}${item.target}`;
      const list = grouped.get(key) ?? [];
      if (!list.includes(item.name)) list.push(item.name);
      grouped.set(key, list);
    }
    const entries = [...grouped.entries()].map(([key, names]) => `${key}：${names.join('、')}`);
    const global = value.global.length ? [`整局：${value.global.map((item) => item.name).join('、')}`] : [];
    return [...entries, ...global].join('；') || emptyText;
  }
  const basisText = (basis: Basis[], showTarget: boolean) => basis.map((item) => `${labels[item.pillar]}${item.kind}${item.value}${showTarget ? `查${item.target}` : ''}`).join('、');
  const grouped = new Map<string, string[]>();
  for (const item of visibleEntries) {
    const pillarGz = options?.pillars?.[item.position]?.ganZhi;
    const key = pillarGz ? `${labels[item.position]}${pillarGz}` : labels[item.position];
    const list = grouped.get(key) ?? [];
    list.push(`${item.name}（${basisText(item.basis, true)}）`);
    grouped.set(key, list);
  }
  const entries = [...grouped.entries()].map(([key, items]) => `${key}：${items.join('、')}`);
  const global = value.global.map((item) => `整局：${item.name}（${basisText(item.basis, false)}）`);
  return [...entries, ...global].join('；') || emptyText;
}
/** 仅合并起例、目标和柱位完全相同的命中项，不合并看似相同但来源不同的结果。 */
export function partitionBaziShensha(values: ReturnType<typeof calculateBaziShensha>[]) {
  if (!values.length) throw new Error('神煞候选不能为空。');
  const basisKey = (basis: readonly Basis[]) =>
    basis.map((b) => `${b.pillar}\x1f${b.kind}\x1f${b.value}\x1f${b.target}`).join('\x1e');
  const entryKey = (item: ReturnType<typeof calculateBaziShensha>['entries'][number]) =>
    `${item.name}\x1d${item.position}\x1d${item.branch}\x1d${item.targetKind}\x1d${item.target}\x1d${basisKey(item.basis)}`;
  const globalKey = (item: ReturnType<typeof calculateBaziShensha>['global'][number]) =>
    `${item.name}\x1d${basisKey(item.basis)}`;
  const keyedEntries = values.map((value) => value.entries.map((item) => [item, entryKey(item)] as const));
  const keyedGlobal = values.map((value) => value.global.map((item) => [item, globalKey(item)] as const));
  const sharedKeys = <T>(lists: ReadonlyArray<ReadonlyArray<readonly [T, string]>>) => {
    const rest = lists.slice(1).map((list) => new Set(list.map(([, key]) => key)));
    return new Set(lists[0].map(([, key]) => key).filter((key) => rest.every((set) => set.has(key))));
  };
  const commonEntries = sharedKeys(keyedEntries), commonGlobal = sharedKeys(keyedGlobal);
  const pick = (index: number, common: boolean) => ({
    ...values[index],
    entries: keyedEntries[index].filter(([, key]) => commonEntries.has(key) === common).map(([item]) => item),
    global: keyedGlobal[index].filter(([, key]) => commonGlobal.has(key) === common).map(([item]) => item),
  });
  return { common: pick(0, true), differences: values.map((_, index) => pick(index, false)) };
}
export function formatBaziShensha(
  value: ReturnType<typeof calculateBaziShensha>,
  options?: { excludeRomantic?: boolean },
) {
  const rule = options?.excludeRomantic ? value.rule.replace(/红鸾天喜、/gu, '') : value.rule;
  return `${formatBaziShenshaHits(value, true, undefined, options)}\n${rule}\n${value.limitation}`;
}
