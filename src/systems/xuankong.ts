import type { z } from 'zod';
import type { xuankongInput } from '../schema';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../prompt-selection';
import { formatClassicExcerpts, selectXuankongClassics } from './classics';
import { evaluateXuankongSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';
import { measureSitDirection, mountainTrigram, toHistoricalSitMeasurement } from './compass';
import { resolveXuankongMode } from './defaults';
import { calculateXuanKongPlate, resolveEffectivePeriod, resolvePeriod, solarTermYearCandidates } from './xuankong/foundation';
import { dayFlyingStar, hourFlyingStar, monthFlyingStar, yearFlyingStar } from './xuankong/flow';
import { castleGate } from './xuankong/castle-gate';
import { DOUBLE_STAR_META, DOUBLE_STAR_REMEDY_GUIDANCE, formatZhengLing, hasFiveSha, hasTwoSha, isGoodStarTime, starTimeliness } from './xuankong/rules';

type Input = z.infer<typeof xuankongInput>;
type Source = Pick<Input, 'construction' | 'orientation' | 'mode' | 'hourDunMode' | 'confirmJianXiang' | 'flow'>;
const schoolGuidance: Record<'shenshi' | 'wuchang', SchoolGuidanceEntry> = {
  shenshi: { label: '沈氏玄空', task: '重挨星排盘、令星入囚、三般卦与合十等星盘格局，结合实地门路纳气核验。', basis: '《沈氏玄空学》九星生克与格局' },
  wuchang: { label: '无常派玄空', task: '重向首、城门一诀与流年太岁飞星引动，辨别当令旺星与衰死之气的实地受气。', basis: '《玄空秘旨》《紫白诀》城门与引动' },
};
function calculateData(source: Source, legacyNoonFlow = false) {
  const input = { construction: source.construction, orientation: source.orientation, ...(source.mode ? { mode: source.mode } : {}), ...(source.confirmJianXiang !== undefined ? { confirmJianXiang: source.confirmJianXiang } : {}), ...(source.flow ? { flow: source.flow } : {}), ...(source.hourDunMode ? { hourDunMode: source.hourDunMode } : {}) };
  const mode = resolveXuankongMode(input.mode);
  if (mode === '替卦' ? input.confirmJianXiang !== true : input.confirmJianXiang === true) throw new Error('替卦须显式确认已核定兼向；下卦不接受兼向确认。');
  const { year, month, day } = input.construction;
  if ((month === undefined) !== (day === undefined)) throw new Error('建造或起运月日须同时提供。');
  const birth = month !== undefined && day !== undefined ? solarTermYearCandidates({ year, month, day, timezone: 8 }) : null;
  const periodYears = birth ? birth.years : resolvePeriod(year).boundaryUncertain ? [year - 1, year] : [year];
  const uniqueYears = periodYears.filter((value, index, all) => all.findIndex((other) => resolveEffectivePeriod(other).startYear === resolveEffectivePeriod(value).startYear) === index);
  const orientation = input.orientation;
  const measurement = orientation.kind === 'degree' ? measureSitDirection({ ...orientation, degree: orientation.reading === 'facing' ? (orientation.degree + 180) % 360 : orientation.degree }) : null;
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
          const monthPlate = monthFlyingStar(input.flow.year, input.flow.month, input.flow.day, legacyNoonFlow ? undefined : input.flow.hour);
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
const YEAR_STAR_TAGS: Record<number, string> = {
  1: '一白文昌桃花',
  2: '二黑病符',
  3: '三碧是非',
  4: '四绿文曲',
  5: '五黄煞',
  6: '六白武曲',
  7: '七赤破军',
  8: '八白财星',
  9: '九紫喜庆',
};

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
    const formationRule: Record<string, string> = {
      旺山旺向: '当令山星到坐、向星到向，丁财双旺，忌坐空向实',
      上山下水: '当令山星到向、向星到坐，丁财失位，须借形峦倒骑龙或合十/三般卦/城门救应',
      双星到向: '双星会向，当令山向双星齐聚向首，旺财而坐山丁气偏弱，宜向首见水背后有靠',
      双星到坐: '双星会坐，当令山向双星齐聚坐山，旺丁而向首财气偏弱，宜借零神方或城门引水催财',
      替卦到山到向未成旺局: '山向原星到位，已按实际所兼一侧核定出卦或阴阳互兼',
    };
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
  const xkFocusStars = (() => {
    const out: number[] = [];
    for (const chart of data.charts) {
      out.push(chart.period.yun);
      const sitGua = mountainTrigram(chart.sitMountain);
      const faceGua = mountainTrigram(chart.facingMountain);
      for (const p of chart.palaces) {
        if (p.name === sitGua || p.name === faceGua) {
          out.push(p.mountain, p.water);
          if (typeof p.yearStar === 'number') out.push(p.yearStar);
        } else if (p.mountain === 5 || p.water === 5 || p.yearStar === 5) {
          out.push(5);
        } else if ((p.mountain === 2 || p.water === 2 || p.yearStar === 2) && chart.period.yun !== 2) {
          out.push(2);
        }
      }
    }
    return [...new Set(out)].slice(0, 5);
  })();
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
type SavedChart = Data['charts'][number];

function legacyCombinations(chart: SavedChart, evaluationYun: number, includePeriodCombinations: boolean) {
  const combinations = chart.combinations.flatMap<Pick<SavedChart['combinations'][number], 'name' | 'kind' | 'palaces'>>(({ name, kind, palaces, evidence }) => {
    if (name === '山向合十' || evidence.rule === 'period-same-palace' && !includePeriodCombinations) return [];
    if (evidence.rule === 'center-confinement') return [{ name, kind }];
    if (evidence.rule === 'seven-star-robbery') {
      const blocked = chart.plates.shan.every((star, i) => star === i + 1)
        || chart.plates.shan.every((star, i) => star === 9 - i);
      return [{ name, kind: blocked ? 'inauspicious' : 'auspicious', palaces }];
    }
    return [{ name, kind, palaces }];
  });
  if (evaluationYun === 5) {
    const beforeRobbery = combinations.findIndex(({ name }) => name.startsWith('七星'));
    const centerHits = [
      ...(chart.plates.shan[4] === 5 ? ['山星入囚'] : []),
      ...(chart.plates.xiang[4] === 5 ? ['向星入囚'] : []),
    ].map((name) => ({ name, kind: 'inauspicious' as const }));
    combinations.splice(beforeRobbery < 0 ? combinations.length : beforeRobbery, 0, ...centerHits);
  }
  return combinations;
}

export function legacyXuankongFormation(chart: SavedChart) {
  const nonSubstitutable = (chart.period.yun === 4 && '甲庚'.includes(chart.sitMountain))
    || (chart.period.yun === 8 && '丑未'.includes(chart.sitMountain));
  return chart.replacement && chart.formationEvidence.plateFormation === '旺山旺向' && !chart.replacementApplied && nonSubstitutable
    ? '替卦到山到向未成旺局'
    : chart.formationEvidence.plateFormation;
}

function legacyChart(chart: SavedChart, evaluationYun: number, includePeriodCombinations: boolean) {
  const { formationEvidence, combinations, castleGate: { candidates, limitation, ...gate }, replacement, ...rest } = chart;
  const oldLeg = ({ originalCenterStar, referenceMountain, replacementStar, direction }: NonNullable<SavedChart['replacement']>['mountain']) =>
    ({ originalCenterStar, referenceMountain, replacementStar, direction });
  return {
    ...rest,
    formation: legacyXuankongFormation(chart),
    replacement: replacement && { mountain: oldLeg(replacement.mountain), facing: oldLeg(replacement.facing) },
    combinations: legacyCombinations(chart, evaluationYun, includePeriodCombinations),
    castleGate: {
      ...gate,
      candidates: candidates.map(({ classification, evidence, note, ...candidate }) => candidate),
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toHistoricalXuankongMeasurement(expected: NonNullable<Data['measurement']>, mode: Data['input']['mode']) {
  const measurement = toHistoricalSitMeasurement(expected);
  const { correctedDegree, primary, input } = measurement;
  const delta = Math.abs(((correctedDegree - primary.centerDegree + 540) % 360) - 180);
  if (mode !== '替卦') {
    if (delta + input.uncertaintyDegrees >= 6) {
      measurement.warnings = [...measurement.warnings, '读数偏离山中线并逼近 7.5° 分界（兼向替卦或骑缝空亡边缘，建议实地复测；若实测跨八卦界线须防大空亡）。'];
    } else if (delta > 4.5) {
      measurement.warnings = [...measurement.warnings, '读数偏离山中线超过 4.5°（常规下卦界外，部分玄空流派已按兼向替卦起星论，请结合实地核定）。'];
    }
  }
  return measurement;
}

/** Revalidate legacy numerical evidence and regenerate prose from the current rules. */
export function sameSavedXuankongData(data: unknown, expected: Data): boolean {
  if (sameJsonValue(data, expected)) return true;
  if (!isRecord(data) || !Array.isArray(data.charts) || data.charts.length !== expected.charts.length) return false;
  if (expected.flow?.month?.date.hour !== undefined && isRecord(data.flow) && isRecord(data.flow.month)
    && isRecord(data.flow.month.date) && !Object.hasOwn(data.flow.month.date, 'hour')) {
    return sameSavedXuankongData(data, calculateData(expected.input, true));
  }
  const usesHistoricalMeasurement = Boolean(
    expected.measurement
    && isRecord(data.measurement)
    && !Object.hasOwn(data.measurement, 'jianXiang')
    && sameJsonValue(data.measurement, toHistoricalXuankongMeasurement(expected.measurement, expected.input.mode))
    && data.charts.every((chart) => isRecord(chart) && !Object.hasOwn(chart, 'isCenterReading')),
  );
  const normalized = usesHistoricalMeasurement
    ? {
        ...data,
        measurement: expected.measurement,
        charts: data.charts.map((chart, index) => ({
          ...(chart as Record<string, unknown>),
          isCenterReading: expected.charts[index].isCenterReading,
        })),
      }
    : data;
  if (sameJsonValue(normalized, expected)) return true;
  const withoutPeriodCombinations = {
    ...expected,
    charts: expected.charts.map((chart) => ({ ...chart, combinations: chart.combinations.filter(({ evidence }) => evidence.rule !== 'period-same-palace') })),
  };
  if (sameJsonValue(normalized, withoutPeriodCombinations)) return true;
  const { charts, limitation, ...rest } = normalized;
  const { charts: expectedCharts, limitation: currentLimitation, ...expectedRest } = expected;
  if (!Array.isArray(charts) || limitation !== '本预览按所列运期与山向排盘；城门只计算盘面旺星到位，未核实实地可用性；不包含形峦或住宅合参。传统格局不单独证明现实结果。'
    || !sameJsonValue(rest, expectedRest)) return false;
  const evaluationYun = expected.flow?.year ? resolvePeriod(expected.flow.year.year).yun : undefined;
  return charts.every((saved, index) => {
    if (!isRecord(saved) || 'formationEvidence' in saved) return false;
    const { combinations, castleGate: savedGate, ...savedChart } = saved;
    if (!Array.isArray(combinations) || !isRecord(savedGate) || !Array.isArray(savedGate.candidates)) return false;
    const { limitation: gateLimitation, candidates, ...gate } = savedGate;
    if (gateLimitation !== '仅按运盘计算旺星是否到位；实际可用性须结合水口、门路与实地形势核对。'
      || !combinations.every((item) => isRecord(item) && typeof item.note === 'string')
      || !candidates.every(isRecord)) return false;
    const expectedChart = expectedCharts[index];
    const includePeriodCombinations = expectedChart.combinations.some(({ name, evidence }) =>
      evidence.rule === 'period-same-palace' && combinations.some((item) => item.name === name));
    return sameJsonValue({
      ...savedChart,
      combinations: combinations.map(({ note, ...item }) => item),
      castleGate: { ...gate, candidates: candidates.map(({ note, ...candidate }) => candidate) },
    }, legacyChart(expectedChart, evaluationYun ?? expectedChart.period.yun, includePeriodCombinations));
  });
}

export function promptForSavedXuankong(data: unknown, source: Source, question: string, options?: Input['prompt']) {
  const expected = calculateData(source);
  if (!sameSavedXuankongData(data, expected)) throw new Error('玄空盘面与输入资料不一致。');
  return render(expected, question, options);
}
