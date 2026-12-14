import reference from './data/fortune-reference.json';
import type { resolveBirthClock } from '../birth-time';
import type { ZiweiMonthlySegment } from '../ziwei';
import { isKe, isSheng } from '../ganzhi-foundation';
import { remember } from './cache';
import type { getYearlyMonthWindows } from './timeline';
import type { FortuneSource } from '../fortune';
import type {
  FortuneQimenSummary,
  FortuneScope,
  PersonalAstrolabeSummary,
  PersonalZiweiSummary,
} from './types';

export { computePersonalBazi, enrichPersonalBaziSummary } from './bazi-summary';

const doorElementMap: Record<string, string> = reference.doorElementMap;
const scopeLayer = { daily: 'day', monthly: 'month', yearly: 'year' } as const;

async function calculateFortuneQimen(scope: FortuneScope, anchorIso: string): Promise<FortuneQimenSummary | null> {
  try {
    const { generateQimen } = await import('../qimen/chart');
    const qScope = scopeLayer[scope];
    const qData = generateQimen(
      new Date(anchorIso),
      'zhuanpan',
      qScope,
      qScope === 'day' ? 'chaibu' : undefined,
      undefined,
      480,
      undefined,
      { evidence: false },
    );
    const zhiShiPalace = qData.jiuGongGe.find((p) => p.renPan.door === qData.zhiShi);
    const voidSet = new Set((qData.voidPalaces ?? []).map((v) => v.palace));
    const countPalaces = (level: '有利' | '风险') => new Set(
      qData.palaceInsights?.filter((item) => item.gong !== 5 && item.level === level).map(({ gong }) => gong),
    ).size;
    const goodPatterns = qData.classicPatterns?.filter(({ type }) => type === 'good') ?? [];
    const badPatterns = qData.classicPatterns?.filter(({ type }) => type === 'bad') ?? [];
    const el = doorElementMap[qData.zhiShi];
    const palaceEl = zhiShiPalace?.element;
    const relation = palaceEl && el
      ? el === palaceEl ? '比和'
        : isSheng(palaceEl, el) ? '宫生门' : isSheng(el, palaceEl) ? '门生宫' : isKe(el, palaceEl) ? '门迫' : '宫克门'
      : undefined;

    const { getDunJiaStem } = await import('../qimen/layout');
    const activeStem = getDunJiaStem(qData.ganzhi[qScope]);
    const stemPalace = qData.jiuGongGe.find(
      (p) => p.gong !== 5 && (p.tianPan.stem === activeStem || p.tianPan.companionStem === activeStem),
    );
    const stemDoorEl = stemPalace && doorElementMap[stemPalace.renPan.door];
    const stemPalaceLevel = stemPalace && qData.palaceInsights?.find(({ gong }) => gong === stemPalace.gong)?.level;
    const coreGoodPattern = goodPatterns.find(({ name }) => name !== '宫生门' && name !== '门生宫') ?? goodPatterns[0];
    const coreGoodPalace = coreGoodPattern?.palaces
      ?.map((g) => qData.jiuGongGe.find((p) => p.gong === g)?.name)
      .filter((n): n is string => Boolean(n))
      .join('、');
    const criticalAvoidDirs = qData.jiuGongGe
      .filter((p) => p.gong !== 5 && (p.renPan.door === '死门' || p.renPan.door === '死' || p.shenPan.god === '白虎'))
      .map((p) => p.direction);
    const avoidDirs = [
      ...(qData.directions?.avoidDirections?.map((d) => d.direction) ?? []),
      ...badPatterns.flatMap((bp) => bp.palaces ?? []).map((g) => qData.jiuGongGe.find((p) => p.gong === g)?.direction),
      ...(qData.palaceInsights
        ?.filter((item) => item.gong !== 5 && item.level === '风险')
        .map((item) => qData.jiuGongGe.find((p) => p.gong === item.gong)?.direction) ?? []),
      ...criticalAvoidDirs,
    ].filter((d): d is string => Boolean(d));
    const badPalaceName = badPatterns[0]?.palaces
      ?.map((g) => qData.jiuGongGe.find((p) => p.gong === g)?.name)
      .filter((n): n is string => Boolean(n))
      .join('、');
    const avoidDir = qData.directions?.avoidDirections?.[0]?.direction;
    const avoidPal = avoidDir ? qData.jiuGongGe.find((p) => p.direction === avoidDir) : undefined;
    const avoidDoorLabel = avoidPal?.renPan.door
      ? (avoidPal.renPan.door.endsWith('门') ? avoidPal.renPan.door : `${avoidPal.renPan.door}门`)
      : '';
    const avoidPalaceSummary = avoidPal
      ? `${avoidPal.name}·${avoidDoorLabel}·${avoidPal.tianPan.stem}+${avoidPal.diPan.stem}·${avoidPal.shenPan.god}`
      : undefined;
    const fields = {
      topGoodPattern: coreGoodPattern?.name ?? goodPatterns[0]?.name,
      topGoodPatternPalace: coreGoodPalace || undefined,
      topBadPattern: badPatterns[0]?.name,
      topBadPatternPalace: badPalaceName || undefined,
      patternTags: qData.patternTags?.length ? qData.patternTags : undefined,
      goodDirection: qData.directions?.goodDirections?.[0]?.direction,
      avoidDirection: avoidDir,
      avoidPalaceSummary,
      avoidDirections: [...new Set(avoidDirs)],
      criticalAvoidDirections: criticalAvoidDirs.length ? [...new Set(criticalAvoidDirs)] : undefined,
      horseDirection: qData.horseStar?.name,
      lunarPhase: qData.seasonality?.lunarPhase,
      seasonRelation: qData.seasonality?.seasonRelation,
    };

    return {
      juLabel: `${qData.isYangDun ? '阳' : '阴'}${qData.juShu}局`,
      zhiFu: qData.zhiFu,
      zhiShi: qData.zhiShi,
      zhiShiPalace: zhiShiPalace?.name ?? '',
      zhiShiDirection: zhiShiPalace?.direction ?? '',
      zhiShiGod: zhiShiPalace?.shenPan.god ?? '',
      zhiShiVoid: zhiShiPalace ? voidSet.has(zhiShiPalace.gong) : false,
      ...(relation ? { doorPalaceRelation: relation } : {}),
      ...(stemPalaceLevel ? { stemPalaceLevel } : {}),
      ...(stemPalace ? { stemPalaceVoid: voidSet.has(stemPalace.gong), stemPalaceMenPo: Boolean(stemDoorEl && isKe(stemDoorEl, stemPalace.element)) } : {}),
      goodPalaceCount: countPalaces('有利'),
      riskPalaceCount: countPalaces('风险'),
      goodPatternCount: goodPatterns.filter(({ name }) => name !== '宫生门' && name !== '门生宫').length,
      badPatternCount: badPatterns.filter(({ name }) => name !== '门迫').length,
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value)),
    };
  } catch {
    return null;
  }
}

const fortuneQimen = new Map<string, ReturnType<typeof calculateFortuneQimen>>();
export async function fortuneQimenAt(scope: FortuneScope, anchorIso: string) {
  const key = `${scope}:${anchorIso}`;
  const pending = remember(fortuneQimen, key, 128, () => calculateFortuneQimen(scope, anchorIso));
  const summary = await pending;
  if (summary) return structuredClone(summary);
  if (fortuneQimen.get(key) === pending) fortuneQimen.delete(key);
  return null;
}

type AstrolabeCalculator = typeof import('../astrolabe')['calculateFortuneAstrolabeData'];
const astrolabeTransits = new Map<string, ReturnType<AstrolabeCalculator>>();

async function fortuneAstrolabeAt(birth: Parameters<AstrolabeCalculator>[0], flow: Parameters<AstrolabeCalculator>[1]) {
  const key = JSON.stringify([birth, flow]);
  const pending = remember(astrolabeTransits, key, 96, async () =>
    (await import('../astrolabe')).calculateFortuneAstrolabeData(birth, flow));
  try {
    // The saved payload exposes aspect rows and any return highlights.
    return structuredClone(await pending);
  } catch (error) {
    if (astrolabeTransits.get(key) === pending) astrolabeTransits.delete(key);
    throw error;
  }
}

export async function computePersonalZiwei(
  source: FortuneSource,
  anchorIso: string,
  useReferenceTime: boolean,
  yearlyMonthWindows?: ReturnType<typeof getYearlyMonthWindows>,
): Promise<{
  summary: PersonalZiweiSummary | null;
  majorStars: string[];
  monthlySegments?: ZiweiMonthlySegment[];
  omittedReason?: string;
}> {
  if (!source.birth || !source.gender) {
    return { summary: null, majorStars: [], omittedReason: source.birth ? reference.omissions.ziweiGender : reference.omissions.ziweiRange };
  }
  try {
    const { collectZiweiMajorStars, calculateZiweiIndependentData } = await import('../ziwei');
    const zwData = await calculateZiweiIndependentData({
      rules: source.ziweiRules,
      birth: source.birth,
      gender: source.gender,
      ...(useReferenceTime ? { referenceTime: anchorIso } : {}),
    }, yearlyMonthWindows);
    if (!('unknown' in zwData) && zwData.reference) {
      const majorStars = collectZiweiMajorStars(zwData.natal.palaces);
      const layers = zwData.reference.layers;
      const palace = (layer: keyof Pick<typeof layers, 'decadal' | 'yearly' | 'monthly' | 'daily'>) => zwData.natal.palaces[layers[layer].index]?.name;
      const mutagens = (layer: Parameters<typeof palace>[0]) => layers[layer].mutagenPlacements.map(
        ({ mutagen, star, natalPalace, scopePalace }) => ({ mutagen, star, targetPalace: natalPalace, scopePalace }),
      );
      const natalMutagens = zwData.natal.palaces.flatMap((p) =>
        [...p.majorStars, ...(p.minorStars ?? [])]
          .filter((s) => s.mutagen)
          .map((s) => ({ mutagen: s.mutagen!, star: s.name, targetPalace: p.name })),
      );
      return {
        summary: {
          natalMingPalace: zwData.natal.soulBranch,
          periodName: zwData.reference.decadalPeriod.kind === 'childhood' ? '童限' : '大限',
          monthLabel: zwData.reference.monthLabel,
          ...(natalMutagens.length ? { natalMutagens } : {}),
          decadalPalace: palace('decadal'),
          decadalMutagens: mutagens('decadal'),
          yearlyPalace: palace('yearly'),
          yearlyMutagens: mutagens('yearly'),
          monthlyPalace: palace('monthly'),
          monthlyMutagens: mutagens('monthly'),
          dailyPalace: palace('daily'),
          dailyMutagens: mutagens('daily'),
        },
        majorStars,
        monthlySegments: zwData.monthlySegments,
      };
    }
    return 'unknown' in zwData
      ? { summary: null, majorStars: [], omittedReason: reference.omissions.ziweiClock }
      : { summary: null, majorStars: [], monthlySegments: zwData.monthlySegments, omittedReason: reference.omissions.ziweiBeforeBirth };
  } catch (err) {
    return { summary: null, majorStars: [], omittedReason: err instanceof Error ? err.message : reference.omissions.ziweiFallback };
  }
}

export async function computePersonalAstrolabe(
  source: FortuneSource,
  resolvedBirth: ReturnType<typeof resolveBirthClock> | undefined,
  scope: FortuneScope,
  year: number,
  month: number,
  day: number,
  anchorIso: string,
): Promise<{
  summary: PersonalAstrolabeSummary | null;
  omittedReason?: string;
}> {
  const birth = source.birth;
  if (!birth || !resolvedBirth) {
    return { summary: null, omittedReason: reference.omissions.astroClock };
  }
  if (!source.location) {
    return { summary: null, omittedReason: reference.omissions.astroLocation };
  }
  if (birth.timezone === undefined && !birth.timeZoneId && !birth.applyChinaDst) {
    return { summary: null, omittedReason: reference.omissions.astroZone };
  }
  try {
    // 保留日运的七星范围、月/年盘的独立当地正午基准。显式选月日时与历法基准同一瞬时。
    const explicit = scope === 'monthly' ? source.target?.day !== undefined
      : scope === 'yearly' && source.target?.month !== undefined;
    const flowRef = explicit ? ({ kind: 'instant', at: anchorIso } as const) : scope === 'daily'
        ? ({ kind: 'day', year, month, day } as const)
        : scope === 'monthly'
          ? ({ kind: 'month', year, month } as const)
          : ({ kind: 'year', year } as const);
    const summary = await fortuneAstrolabeAt({
      ...resolvedBirth.localTime,
      latitude: source.location.latitude,
      longitude: source.location.longitude,
      timezone: resolvedBirth.timezone,
      ...(resolvedBirth.timeZoneId && !('usedChinaDstCorrection' in resolvedBirth && resolvedBirth.usedChinaDstCorrection)
        ? { timeZoneId: resolvedBirth.timeZoneId }
        : {}),
    }, {
      reference: flowRef,
      techniques: scope === 'yearly' ? ['transit', 'solar-return'] : ['transit'],
    });
    const referenceNote = explicit
      ? `西洋行运取同一瞬时（${anchorIso}）。`
      : `西洋行运取出生地当地${year}年${scope === 'yearly' ? 7 : month}月${scope === 'yearly' ? 1 : scope === 'monthly' ? 15 : day}日正午。`;
    return { summary: { ...summary, referenceNote } };
  } catch (err) {
    return { summary: null, omittedReason: err instanceof Error ? err.message : reference.omissions.astroFallback };
  }
}
