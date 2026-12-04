import tables from './xuankong/data/prompt.json';
import type { z } from 'zod';
import type { xuankongInput } from '../schemas/index';
import { sameJsonValue } from '../core/json-value';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../prompt/prompt-selection';
import { selectXuankongClassics } from './classics/fengshui';
import { formatClassicExcerpts } from './classics/types';
import { evaluateXuankongSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';
import { degreeToSitting, measureSitDirection, mountainTrigram } from './compass';
import { resolveXuankongMode } from './defaults';
import { calculateXuanKongPlate, resolveEffectivePeriod, resolvePeriod, selectPalaceFocusStars, solarTermYearCandidates } from './xuankong/foundation';
import { dayFlyingStar, hourFlyingStar, monthFlyingStar, yearFlyingStar } from './xuankong/flow';
import { castleGate } from './xuankong/castle-gate';
import { DOUBLE_STAR_META, DOUBLE_STAR_REMEDY_GUIDANCE, formatZhengLing, hasFiveSha, hasTwoSha, isGoodStarTime, starTimeliness } from './xuankong/rules';

type Input = z.infer<typeof xuankongInput>;
type Source = Pick<Input, 'construction' | 'orientation' | 'mode' | 'hourDunMode' | 'confirmJianXiang' | 'flow'>;
const schoolGuidance: Record<'shenshi' | 'wuchang', SchoolGuidanceEntry> = tables.schoolGuidance;
function calculateData(source: Source) {
  const input = { construction: source.construction, orientation: source.orientation, ...(source.mode ? { mode: source.mode } : {}), ...(source.confirmJianXiang !== undefined ? { confirmJianXiang: source.confirmJianXiang } : {}), ...(source.flow ? { flow: source.flow } : {}), ...(source.hourDunMode ? { hourDunMode: source.hourDunMode } : {}) };
  const mode = resolveXuankongMode(input.mode);
  if (mode === '替卦' ? input.confirmJianXiang !== true : input.confirmJianXiang === true) throw new Error('替卦须显式确认已核定兼向；下卦不接受兼向确认。');
  const { year, month, day } = input.construction;
  if ((month === undefined) !== (day === undefined)) throw new Error('建造或起运月日须同时提供。');
  const birth = month !== undefined && day !== undefined ? solarTermYearCandidates({ year, month, day, timezone: 8 }) : null;
  const periodYears = birth ? birth.years : resolvePeriod(year).boundaryUncertain ? [year - 1, year] : [year];
  const uniqueYears = periodYears.filter((value, index, all) => all.findIndex((other) => resolveEffectivePeriod(other).startYear === resolveEffectivePeriod(value).startYear) === index);
  const orientation = input.orientation;
  const measurement = orientation.kind === 'degree' ? measureSitDirection({ ...orientation, degree: degreeToSitting(orientation.degree, orientation.reading) }) : null;
  if (mode === '替卦' && measurement && (
    measurement.input.northReference === 'unspecified' || measurement.candidates.length !== 1
    || !measurement.jianXiang.whollyWithinSubstituteBand
  )) {
    throw new Error('替卦须确认北向基准，且测量误差范围完整位于同一山的兼向外侧三度。');
  }
  const sits = orientation.kind === 'mountain' ? [orientation.sitMountain] : measurement!.candidates.map((item) => item.sitMountain);
  for (const sit of sits) mountainTrigram(sit);
  const flow = input.flow?.kind === 'year'
    ? { year: yearFlyingStar(input.flow.year), month: null, day: null, hour: null }
    : input.flow?.kind === 'date'
      ? (() => {
          const monthPlate = monthFlyingStar(input.flow.year, input.flow.month, input.flow.day, input.flow.hour);
          const dayPlate = dayFlyingStar(input.flow.year, input.flow.month, input.flow.day);
          const hourPlate = input.flow.hour !== undefined
            ? hourFlyingStar(input.flow.year, input.flow.month, input.flow.day, input.flow.hour, input.hourDunMode)
            : null;
          return { year: monthPlate.yearPlate, month: monthPlate, day: dayPlate, hour: hourPlate };
        })()
      : null;
  const evaluationYun = flow?.year ? resolvePeriod(flow.year.year).yun : undefined;
  const charts = uniqueYears.flatMap((effectiveYear) => sits.map((sit) => {
    const chart = calculateXuanKongPlate(effectiveYear, sit, mode, evaluationYun, measurement);
    return {
      ...chart,
      ...(measurement ? { isCenterReading: measurement.candidates.some((candidate) =>
        candidate.isCenterReading && candidate.sitMountain === sit) } : {}),
      castleGate: castleGate(chart.period.yun, chart.facingMountain, chart.palaces),
      palaces: chart.palaces.map((palace) => ({
        ...palace,
        ...(flow ? { yearStar: flow.year.plate[palace.earth - 1] } : {}),
        ...(flow?.month ? { monthStar: flow.month.plate[palace.earth - 1] } : {}),
        ...(flow?.day ? { dayStar: flow.day.plate[palace.earth - 1] } : {}),
        ...(flow?.hour ? { hourStar: flow.hour.plate[palace.earth - 1] } : {}),
      })),
    };
  }));
  return { input, periodYears: uniqueYears, periodBoundary: uniqueYears.length > 1 ? '交界双候选' as const : '已核定' as const, measurement, flow, charts,
    limitation: '本预览按所列运期与山向排盘；城门与格局按盘面计算，实地候选须核实门路和形峦；不包含形峦或住宅合参。传统格局不单独证明现实结果。' };
}
type Data = ReturnType<typeof calculateData>;
const YEAR_STAR_TAGS: Record<number, string> = tables.YEAR_STAR_TAGS;

function buildXuankongPatternRelations(data: Data): string {
  const lines: string[] = [];
  for (const [index, chart] of data.charts.entries()) {
    const yun = chart.period.yun;
    const prefix = data.charts.length > 1 ? `候选盘${index + 1}（${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向）` : `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向`;
    const activeGates = chart.castleGate.candidates
      .filter((c) => c.classification !== '未成城门')
      .map((c) => {
        const palace = chart.palaces.find((p) => p.earth === c.gong)!;
        const flow = [palace.yearStar];
        const overlapping = hasFiveSha(palace, { flow }) || (yun !== 9 && hasTwoSha(palace, { flow }));
        return `${c.role}${c.mountain}方（${c.classification}${overlapping ? '，须核二黑五黄叠宫' : ''}）`;
      });
    const formationRule: Record<string, string> = tables.formationRule;
    const pendingSubstitute = chart.formationEvidence.limitation && !chart.formationEvidence.substituteSide?.verified;
    const formationDetail = pendingSubstitute ? '盘面山向原星到位，兼向例外待核'
      : formationRule[chart.formation] ?? '替卦变局，按各宫当令星核验';
    lines.push(
      `${prefix}格局定位：${chart.formation}（${formationDetail}）；城门候选：${activeGates.join('、') || '无'}。`,
    );

    const thriving: string[] = [];
    const shaZones: string[] = [];
    const remedyHints = new Set<string>();
    for (const p of chart.palaces) {
      const mTime = starTimeliness(p.mountain, yun);
      const wTime = starTimeliness(p.water, yun);
      const pairKey = `${p.mountain}${p.water}`;
      const pair = DOUBLE_STAR_META[pairKey];
      const hasFive = hasFiveSha(p, { flow: [p.yearStar, p.monthStar, p.dayStar] });
      const hasTwo = hasTwoSha(p, { flow: [p.yearStar, p.monthStar] });

      const gongLabel = p.direction === '中' && p.name === '中' ? '中宫' : `${p.direction}${p.name}宫`;
      if ((isGoodStarTime(mTime) || isGoodStarTime(wTime) || pair?.kind === 'good') && !hasFive && !(hasTwo && yun !== 9)) {
        const tags: string[] = [];
        if (isGoodStarTime(mTime)) tags.push(`山${p.mountain}${mTime}`);
        if (isGoodStarTime(wTime)) tags.push(`向${p.water}${wTime}`);
        if (pair?.kind === 'good') tags.push(pair.label);
        thriving.push(`${gongLabel}（${tags.join('、')}）`);
      }

      const risks: string[] = [];
      if (p.mountain === 5 && yun !== 5) risks.push('山星五黄');
      if (p.water === 5 && yun !== 5) risks.push('向星五黄');
      if (p.yearStar === 5) risks.push('流年五黄叠临');
      if (p.monthStar === 5) risks.push('流月五黄叠临');
      if (p.dayStar === 5) risks.push('流日五黄叠临');
      if (p.mountain === 2 && yun !== 2) risks.push(yun === 9 ? '山星二黑（九运进气仍防病符余气）' : '山星二黑');
      if (p.water === 2 && yun !== 2) risks.push(yun === 9 ? '向星二黑（九运进气仍防病符余气）' : '向星二黑');
      if (p.yearStar === 2) risks.push('流年二黑叠临');
      if (p.monthStar === 2) risks.push('流月二黑叠临');
      if (pair?.kind === 'bad') risks.push(pair.label);

      if (risks.length) {
        shaZones.push(`${gongLabel}（${risks.join('、')}）`);
        if (hasFive || hasTwo) remedyHints.add('五黄/二黑属土煞：宜金泄耗（金属器物/铜铃/白色静置），忌红黄火土与动土修造');
        if (pair?.remedyElement) remedyHints.add(DOUBLE_STAR_REMEDY_GUIDANCE[pair.remedyElement].xuankong);
      }
    }

    lines.push(`${prefix}旺生吉位：${thriving.join('、') || '无纯净旺生吉位'}。`);
    lines.push(`${prefix}五黄二黑与凶煞位：${shaZones.join('、') || '无显著五黄二黑及凶双星'}。`);
    if (remedyHints.size) {
      lines.push(`${prefix}五行通关化解路径：${[...remedyHints].join('；')}。`);
    }

    const rescues = chart.combinations.filter((c) => c.kind === 'auspicious').map((c) => c.name);
    const constraints = chart.combinations.filter((c) => c.kind === 'inauspicious').map((c) => c.name);
    if (rescues.length || constraints.length) {
      lines.push(
        `${prefix}特殊格局制衡：${rescues.length ? `解救增益格局［${rescues.join('、')}］` : ''}${rescues.length && constraints.length ? '；' : ''}${constraints.length ? `受制风险格局［${constraints.join('、')}］` : ''}。`,
      );
    }
  }
  return lines.join('\n');
}

function render(data: Data, question: string, options?: Input['prompt']) {
  const charts = data.charts.map((chart) => {
    const yun = chart.period.yun;
    const zl = formatZhengLing(yun, true);
    const candidateLabel = (data.measurement?.candidates.length ?? 0) > 1
      ? chart.isCenterReading ? '（中心读数盘，待复测核定）' : '（误差范围候选盘）'
      : '';
    const { sitting, facing } = chart.formationEvidence;
    return [`${chart.period.yuan}${yun}运（${chart.period.startYear}–${chart.period.endYear}），${chart.sitMountain}山${chart.facingMountain}向，${chart.mode}，${chart.formation}${candidateLabel}。`,
      `坐宫山${sitting.mountain}向${sitting.water}，向宫山${facing.mountain}向${facing.water}。到山：${chart.arrival.shanToMountain ? '是' : '否'}；到向：${chart.arrival.xiangToFacing ? '是' : '否'}。${chart.formationEvidence.limitation ?? ''}`,
      `元运水神（正零照）：正神${zl.zheng}；零神${zl.ling}；照神${zl.zhao}。`,
      ...(chart.replacement ? [`替星：山${chart.replacement.mountain.originalCenterStar}→${chart.replacement.mountain.replacementStar}（${chart.replacement.mountain.referenceMountain}、${chart.replacement.mountain.yuanDragon}、${chart.replacement.mountain.direction}、${chart.replacement.mountain.reason}）；向${chart.replacement.facing.originalCenterStar}→${chart.replacement.facing.replacementStar}（${chart.replacement.facing.referenceMountain}、${chart.replacement.facing.yuanDragon}、${chart.replacement.facing.direction}、${chart.replacement.facing.reason}）。`] : []),
      `城门盘面：${chart.castleGate.candidates.map((c) => `${c.role}${c.mountain}方（${c.gongName}宫），运星${c.yunStar}${c.flyDirection}，到星${c.arrivalStar}，${c.status}，${c.classification}${c.evidence.waterTimeliness ? `（向盘${c.evidence.waterStar}属${c.evidence.waterTimeliness}）` : ''}`).join('；')}。${chart.castleGate.limitation}`,
      ...chart.palaces.map((p) => {
        const dirLabel = p.direction === '中' && p.name === '中' ? '中宫' : `${p.direction}${p.name}`;
        const pairKey = `${p.mountain}${p.water}`;
        const pair = DOUBLE_STAR_META[pairKey];
        const note = pair ? `［${pair.label}］` : '';
        const yearLabel = p.yearStar
          ? `、年${p.yearStar}${YEAR_STAR_TAGS[p.yearStar] ? `(${YEAR_STAR_TAGS[p.yearStar]})` : ''}`
          : '';
        return `${dirLabel}（${p.earth}宫）：运${p.period}、山${p.mountain}（${starTimeliness(p.mountain, yun)}）、向${p.water}（${starTimeliness(p.water, yun)}）${yearLabel}${p.monthStar ? `、月${p.monthStar}` : ''}${p.dayStar ? `、日${p.dayStar}` : ''}${p.hourStar ? `、时${p.hourStar}` : ''}${note}`;
      }),
      `组合：${chart.combinations.map((item) => item.name).join('、') || '未命中已列组合'}。`].join('\n');
  });
  const patternEvidence = data.charts.flatMap((chart) => chart.combinations.filter(({ evidence }) =>
    !('scope' in evidence) || evidence.scope === '全盘').map((item) =>
    `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向 · ${item.name}。${item.note}`));
  const measurement = data.measurement ? `修正后坐山${data.measurement.correctedDegree}°；${data.measurement.stability}；${data.measurement.warnings.join('；') || '未跨二十四山边界'}。` : '按用户给定坐山排盘。';
  const schools = formatSchoolGuidance(options?.schools, schoolGuidance);
  const xkFocusStars = selectPalaceFocusStars(data.charts, 'xuankong');
  const classics = options?.includeClassics
    ? formatClassicExcerpts(
        selectXuankongClassics(xkFocusStars, {
          yun: data.periodBoundary === '已核定' ? data.charts[0]?.period.yun : undefined,
          schools: options?.schools,
          scopeNote: '当运坐向与煞气焦点宫',
          isSubstitutePlate: data.charts.some((c) => c.mode === '替卦'),
        }),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const digestLines = data.charts.length === 1 ? buildMethodSituationDigest('xuankong', data, question) : [
    `飞星候选：${data.charts.map((chart) =>
      `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向（${chart.formation}）`).join('；')}。`,
  ];
  const text = [`【玄空飞星】\n${measurement}\n运期${data.periodBoundary === '交界双候选' ? '跨立春交运边界，保留多个候选' : '按所给精度确定'}；共${data.charts.length}盘。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    data.flow
      ? `【流年流月${data.flow.day ? '流日' : ''}${data.flow.hour ? '流时' : ''}】\n年${data.flow.year.year}，中宫${data.flow.year.centerStar}${data.flow.month ? `；${data.flow.month.rule} 月支${data.flow.month.monthBranch}，中宫${data.flow.month.centerStar}` : '；年星以所指定立春节气年计算。'}${data.flow.day ? `；流日${data.flow.day.direction}，中宫${data.flow.day.centerStar}` : ''}${data.flow.hour ? `；流时（${data.flow.hour.date.hour}时）${data.flow.hour.direction}，中宫${data.flow.hour.centerStar}${data.input.hourDunMode === 'nearest-jiazi' ? `；${data.flow.hour.rule}` : ''}` : ''}`
      : '【流年流月】\n未指定流年或日期，不附加流年飞星。',
    `【候选盘】\n${charts.join('\n\n')}`,
    patternEvidence.length ? `【格局证据】\n${patternEvidence.join('\n')}` : '',
    `【方位格局与理气制衡关系】\n${buildXuankongPatternRelations(data)}`,
    formatSchoolAlgorithmSection(evaluateXuankongSchoolAlgorithms(data, options?.schools)),
    schools,
    classics,
    `【限制与任务】\n${data.limitation} 如存在多个运期或坐山，应逐盘比较，不能把某一候选当作已经确定。`,
    `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export function xuankong(input: Input) {
  const data = calculateData(input);
  return { data, summary: { title: '玄空飞星', lines: [`候选盘：${data.charts.length}`, `起法：${input.mode ?? '下卦'}`] }, prompt: render(data, input.question, input.prompt) };
}
export function promptForSavedXuankong(data: unknown, source: Source, question: string, options?: Input['prompt']) {
  const expected = calculateData(source);
  if (!sameJsonValue(data, expected)) throw new Error('玄空盘面与输入资料不一致。');
  return render(expected, question, options);
}
