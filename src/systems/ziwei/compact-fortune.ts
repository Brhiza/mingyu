import { inferFortuneScope } from '../../router-model/fortune-scope';
import { annualYearsForCivilScope } from '../bazi/fortune-compact';
import { getNoonGregorianDaySixtyCycle } from '../calendar';
import { EARTHLY_BRANCHES, getYearSixtyCycle } from '../ganzhi-foundation';
import { getLunarDayForSolarDate } from '../lunar-calendar';
import { parseSolarDate } from './calendar';
import { parseIsoTimestamp } from '../shared/civil-time';
import type { ZiweiCalculationOptions, ZiweiExactData } from '../ziwei';
import { resolveOppositePalaceIndex } from './palace-utils';
import { getMutagensByStem, getPalaceNames } from './stars';
import type { EarthlyBranch, HeavenlyStem } from './types';

export interface ZiweiPromptFlowRuntime {
  resolveCompactReference: (
    data: ZiweiExactData,
    refTs: number,
  ) => Promise<{
    civilWall: number;
    yearly?: { heavenlyStem: string; earthlyBranch: string };
    currentNominalAge?: number;
  }>;
  formatRequestedFlowMonths: (
    data: ZiweiExactData,
    months: ReturnType<typeof inferFortuneScope>['months'],
    refTs?: number,
    options?: { preserveWholeRefMonth?: boolean },
  ) => Promise<string>;
}

const BEIJING_OFFSET_MS = 8 * 3_600_000;
const LUCUN_BRANCH_BY_STEM: Record<string, EarthlyBranch> = {
  甲: '寅', 乙: '卯', 丙: '巳', 戊: '巳', 丁: '午', 己: '午', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子',
};

export async function buildCompactZiweiFortuneBlock(
  data: ZiweiExactData,
  question: string,
  includeDecadal: boolean,
  runtime: ZiweiPromptFlowRuntime,
  calcOptions?: ZiweiCalculationOptions,
  referenceTime?: string,
): Promise<string> {
  const palaces = data.natal.palaces;
  if (!palaces.length || !palaces.every((p) => Array.isArray(p.decadal?.range) && p.decadal.range.length === 2 && p.decadal.range[0] > 0)) {
    return '';
  }
  const fallbackTs = parseIsoTimestamp(referenceTime ?? '');
  const refTs = data.reference?.utcTimestamp ?? (Number.isFinite(fallbackTs) ? fallbackTs : Date.now());
  const { effectiveDate } = data.basis;
  const { civilWall, yearly, currentNominalAge } = data.reference
    ? {
        civilWall: parseIsoTimestamp(`${data.reference.localDateTime}Z`),
        yearly: data.reference.layers.yearly,
        currentNominalAge: data.reference.layers.age.nominalAge,
      }
    : data.input.birth.clock.kind === 'exact' && (data.input.gender as string) !== 'neutral'
      ? await runtime.resolveCompactReference(data, refTs)
      : { civilWall: refTs + BEIJING_OFFSET_MS, yearly: undefined, currentNominalAge: undefined };

  const rawRefYear = new Date(civilWall).getUTCFullYear();
  const refYearlyGz = yearly && yearly.heavenlyStem + yearly.earthlyBranch;
  const refYear = [rawRefYear, rawRefYear - 1, rawRefYear + 1].find((year) => getYearSixtyCycle(year) === refYearlyGz) ?? rawRefYear;
  const birthYear = data.basis.rules.ageDivide === 'birthday'
    ? Number(data.basis.localDateTime.slice(0, 4))
    : getLunarDayForSolarDate(parseSolarDate(effectiveDate)).getYear();

  const starPalaceMap = new Map<string, string>();
  const starPalaceIndexMap = new Map<string, number>();
  for (const p of palaces) {
    for (const s of [...p.majorStars, ...p.minorStars]) {
      starPalaceMap.set(s.name, p.name);
      starPalaceIndexMap.set(s.name, p.index);
    }
  }
  const lines: string[] = [];
  const palacesByBranch = new Map(palaces.map((palace) => [palace.earthlyBranch, palace]));
  const luYangTuoNote = (stemChar: string, prefix: '大' | '流') => {
    const luBr = LUCUN_BRANCH_BY_STEM[stemChar];
    if (!luBr) return '';
    const luIdx = EARTHLY_BRANCHES.indexOf(luBr);
    if (luIdx < 0) return '';
    const yangBr = EARTHLY_BRANCHES[(luIdx + 1) % 12]!;
    const tuoBr = EARTHLY_BRANCHES[(luIdx + 11) % 12]!;
    const pName = (b: string) => palacesByBranch.get(b as EarthlyBranch)?.name ?? b;
    return `${prefix}禄${luBr}(${pName(luBr)})/${prefix}羊${yangBr}(${pName(yangBr)})/${prefix}陀${tuoBr}(${pName(tuoBr)})`;
  };
  let currentDecadalBlock = '';
  let currentDecadalPalace: (typeof palaces)[number] | undefined;
  const sortedPalaces = [...palaces].sort((a, b) => a.decadal.range[0] - b.decadal.range[0]);
  if (includeDecadal) {
    const currentIdx = currentNominalAge !== undefined
      ? sortedPalaces.findIndex((p) => currentNominalAge >= p.decadal.range[0] && currentNominalAge <= p.decadal.range[1])
      : -1;
    if (currentIdx >= 0) currentDecadalPalace = sortedPalaces[currentIdx];
    const windowEnd = currentIdx >= 8 ? Math.min(sortedPalaces.length, currentIdx + 2) : Math.min(sortedPalaces.length, 8);
    const windowStart = Math.max(0, windowEnd - 8);
    const decadalLine = sortedPalaces
      .slice(windowStart, windowEnd)
      .map((p) => {
        const [start, end] = p.decadal.range;
        const isCurrent = currentNominalAge !== undefined && currentNominalAge >= start && currentNominalAge <= end;
        const dMut = isCurrent ? getMutagensByStem(p.heavenlyStem as HeavenlyStem, data.basis.rules.mutagenSchool) : undefined;
        const yearSpan = isCurrent && Number.isFinite(birthYear) ? `${birthYear + start - 1}-${birthYear + end - 1}年` : '';
        const jiOppIdx = dMut?.[3] && starPalaceIndexMap.has(dMut[3])
          ? resolveOppositePalaceIndex(starPalaceIndexMap.get(dMut[3])!)
          : -1;
        const jiOppName = jiOppIdx >= 0 ? palaces[jiOppIdx]?.name : '';
        const decSelfClash = jiOppIdx === p.index ? '·大限命宫自冲' : '';
        const jiSuffix = jiOppName ? `(冲本${jiOppName}${decSelfClash})` : '';
        const mutPart = dMut && dMut[0] && dMut[1] && dMut[2] && dMut[3]
          ? `禄${dMut[0]}@${starPalaceMap.get(dMut[0]) ?? ''}/权${dMut[1]}@${starPalaceMap.get(dMut[1]) ?? ''}/科${dMut[2]}@${starPalaceMap.get(dMut[2]) ?? ''}/忌${dMut[3]}@${starPalaceMap.get(dMut[3]) ?? ''}${jiSuffix}`
          : dMut && dMut[0] && dMut[3]
            ? `禄${dMut[0]}${starPalaceMap.get(dMut[0]) ? `@${starPalaceMap.get(dMut[0])}` : ''}/忌${dMut[3]}${starPalaceMap.get(dMut[3]) ? `@${starPalaceMap.get(dMut[3])}` : ''}${jiSuffix}`
            : '';
        const lyt = isCurrent ? luYangTuoNote(p.heavenlyStem, '大') : '';
        const bracketContent = [yearSpan, mutPart, lyt].filter(Boolean).join('·');
        const dTag = bracketContent ? `[${bracketContent}]` : '';
        return `${p.name}${p.heavenlyStem}${p.earthlyBranch}(${start}-${end}${isCurrent ? '·当前' : ''})${dTag}`;
      })
      .join('｜');
    lines.push(`大限：${decadalLine}`);
    if (currentIdx >= 1 && currentDecadalPalace) {
      const prevDec = sortedPalaces[currentIdx - 1]!;
      const [curStart] = currentDecadalPalace.decadal.range;
      if (currentNominalAge !== undefined && currentNominalAge <= curStart + 1) {
        lines.push(`大限交脱提示：虚岁${currentNominalAge}岁正值前限${prevDec.name}${prevDec.heavenlyStem}${prevDec.earthlyBranch}(${prevDec.decadal.range.join('-')}岁)→现限${currentDecadalPalace.name}${currentDecadalPalace.heavenlyStem}${currentDecadalPalace.earthlyBranch}(${currentDecadalPalace.decadal.range.join('-')}岁)交脱期（紫微大限以虚岁计，通行按农历正月初一/立春换限，部分流派按农历生日交脱；交脱前后一年兼参前限余气）。`);
      }
    }
    if (currentDecadalPalace) {
      const decNames = getPalaceNames(currentDecadalPalace.index);
      const focusDecTargets = ['官禄', '财帛', '夫妻', '迁移', '田宅', '福德', '疾厄', '仆役', '父母', '兄弟', '子女'] as const;
      const decMapParts = focusDecTargets.flatMap((role) => {
        const idx = decNames.indexOf(role);
        const np = idx >= 0 ? palaces[idx] : undefined;
        return np ? [`大${role.slice(0, 1)}→本${np.name}${np.earthlyBranch}`] : [];
      });
      if (decMapParts.length) {
        currentDecadalBlock = `\n\n【当前大限十二宫(${currentDecadalPalace.name}${currentDecadalPalace.heavenlyStem}${currentDecadalPalace.earthlyBranch})】\n${decMapParts.join('、')}`;
      }
    }
  }

  const scopeBirthYear = Number.isFinite(birthYear) ? birthYear : undefined;
  const yearRange = { minYear: 1900, maxYear: 2500 };
  const civilAnchor = civilWall - BEIJING_OFFSET_MS;
  const civilScope = inferFortuneScope(question, rawRefYear, civilAnchor, scopeBirthYear, calcOptions?.timingMode, yearRange);
  if (civilScope.granularity === 'natal') return '';
  const targetYears = annualYearsForCivilScope(civilScope, refYear, yearRange.maxYear);
  const splitYearlyBullets = targetYears.length > 3;
  const yearlyItems = targetYears.map((year) => {
    const ganZhi = getYearSixtyCycle(year);
    const stem = ganZhi[0] as HeavenlyStem;
    const branch = ganZhi[1];
    const targetPalace = palacesByBranch.get(branch as EarthlyBranch);
    const annualPalaceNames = targetPalace ? getPalaceNames(targetPalace.index) : undefined;
    const mutagens = getMutagensByStem(stem, data.basis.rules.mutagenSchool);
    const [lu = '', quan = '', ke = '', ji = ''] = mutagens;
    const fmtPlace = (natalName: string, flowName: string) => flowName ? `本${natalName}·流${flowName}` : natalName;
    const placeOf = (star: string) => {
      const idx = starPalaceIndexMap.get(star);
      const nat = starPalaceMap.get(star) ?? '';
      const flow = idx !== undefined && annualPalaceNames ? annualPalaceNames[idx] ?? '' : '';
      return { idx, nat, flow };
    };
    const luP = placeOf(lu);
    const quanP = placeOf(quan);
    const keP = placeOf(ke);
    const jiP = placeOf(ji);
    const jiOppIdx = jiP.idx !== undefined ? resolveOppositePalaceIndex(jiP.idx) : undefined;
    const jiOppNatal = jiOppIdx !== undefined ? palaces[jiOppIdx]?.name ?? '' : '';
    const palHint = luP.nat && jiP.nat ? `[${fmtPlace(luP.nat, luP.flow)}/${fmtPlace(jiP.nat, jiP.flow)}]` : '';
    const includeFullYearExtras = splitYearlyBullets || year === refYear;
    const quanKe = includeFullYearExtras && quan && ke && quanP.nat && keP.nat
      ? `·权${quan}@本${quanP.nat}/科${ke}@本${keP.nat}`
      : '';
    const jiOppText = jiOppNatal ? `·忌冲本${jiOppNatal}` : '';
    const sihua = lu && ji ? `·禄${lu}/忌${ji}${palHint}${quanKe}${jiOppText}` : '';
    const yearNominalAge = data.basis.rules.ageDivide === 'birthday' && year === refYear && currentNominalAge !== undefined
      ? currentNominalAge
      : Number.isFinite(birthYear) ? Math.max(1, year - birthYear + 1) : undefined;
    const yearDecadalPalace = (yearNominalAge !== undefined
      ? sortedPalaces.find((p) => yearNominalAge >= p.decadal.range[0] && yearNominalAge <= p.decadal.range[1])
      : undefined) ?? currentDecadalPalace;
    const decMutagens = yearDecadalPalace
      ? getMutagensByStem(yearDecadalPalace.heavenlyStem as HeavenlyStem, data.basis.rules.mutagenSchool)
      : undefined;
    const decJiOppIdx = decMutagens?.[3] && starPalaceIndexMap.has(decMutagens[3])
      ? resolveOppositePalaceIndex(starPalaceIndexMap.get(decMutagens[3])!)
      : -1;
    const decLuStar = decMutagens?.[0] ?? '';
    const decJiStar = decMutagens?.[3] ?? '';
    const hitByDecJi = Boolean(targetPalace && decJiOppIdx === targetPalace.index);
    const sameAsDecadal = Boolean(yearDecadalPalace && targetPalace && yearDecadalPalace.index === targetPalace.index);
    const sameStarDecLuYearJi = Boolean(decLuStar && ji && decLuStar === ji);
    const sameStarDecJiYearLu = Boolean(decJiStar && lu && decJiStar === lu);
    const battleNote = sameStarDecLuYearJi
      ? `·⚠️大限${decLuStar}禄×流年${ji}忌同星交战`
      : sameStarDecJiYearLu
        ? `·⚠️大限${decJiStar}忌×流年${lu}禄同星交战`
        : '';
    const palacePart = `${targetPalace ? `落${targetPalace.name}${branch}` : `落${branch}宫`}${sameAsDecadal ? '·岁限同宫' : ''}${hitByDecJi ? `·⚠️大限忌冲${year}流命` : ''}${battleNote}`;
    const yLyt = includeFullYearExtras ? luYangTuoNote(stem, '流') : '';
    return `${year}${ganZhi}(${palacePart}${sihua}${yLyt ? `·${yLyt}` : ''})`;
  });
  const singleYearLine = `流年：${yearlyItems.join('｜')}`;
  lines.push(splitYearlyBullets || singleYearLine.length > 350 ? `流年：\n${yearlyItems.map((item) => `- ${item}`).join('\n')}` : singleYearLine);

  const subParts: string[] = [];
  const preserveWholeRefMonth = data.basis.rules.horoscopeDivide === 'exact'
    || /\d{1,2}月|[正一二三四五六七八九十冬腊]+月/u.test(question);
  const flowMonths = await runtime.formatRequestedFlowMonths(data, civilScope.months, refTs, { preserveWholeRefMonth });
  if (flowMonths) lines.push(`参考流月：\n${flowMonths}`);
  if (civilScope.dates.length > 0) {
    const dayTokens = civilScope.dates.map((d) => `${d.month}/${d.day}${getNoonGregorianDaySixtyCycle(d.year, d.month, d.day)}`);
    if (dayTokens.length > 8) {
      if (subParts.length > 0) {
        lines.push(subParts.join('；'));
        subParts.length = 0;
      }
      const rows: string[] = [];
      for (let i = 0; i < dayTokens.length; i += 8) {
        rows.push(dayTokens.slice(i, i + 8).join('｜'));
      }
      lines.push(`参考流日（共${dayTokens.length}天）：\n${rows.join('\n')}`);
    } else {
      subParts.push(`参考流日：${dayTokens.join('｜')}`);
    }
  }
  if (subParts.length > 0) lines.push(subParts.join('；'));
  return `【运限动态与流年四化（压平精要）】\n${lines.join('\n')}${currentDecadalBlock}`;
}
