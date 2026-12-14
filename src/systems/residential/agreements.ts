import { mingGuaBoundaryLabel } from '../bazhai/foundation';
import { resolveXuankongEvaluationYun } from '../xuankong';
import { hasFiveSha, hasTwoSha } from '../xuankong/rules';
import type {
  BazhaiData,
  MeasurementData,
  ResidentialAgreement,
  XuanKongData,
  XuankongStatus,
} from './types';

export function describeResidentialChart(chart: XuanKongData['charts'][number], multipleMountains: boolean) {
  const label = multipleMountains ? chart.isCenterReading ? '（中心读数盘，待复测核定）' : '（误差范围候选盘）' : '';
  return `${chart.period.yuan}${chart.period.yun}运（${chart.period.startYear}–${chart.period.endYear}），坐${chart.sitMountain}向${chart.facingMountain}，${chart.mode}，${chart.formation}${label}${chart.formationEvidence.limitation ? `。${chart.formationEvidence.limitation}` : ''}`;
}

export function buildAgreements(params: {
  hasHouse: boolean;
  bazhaiData: BazhaiData | null;
  xuanData: XuanKongData | null;
  measurement: MeasurementData | null;
  xuankongStatus: XuankongStatus;
  northReferenceUnspecified: boolean;
}): ResidentialAgreement[] {
  const { bazhaiData, xuanData, measurement, xuankongStatus, northReferenceUnspecified } = params;
  const items: ResidentialAgreement[] = [];
  if (!bazhaiData && !xuanData) {
    if (params.hasHouse) return [{ level: '资料不足', title: '已完成宅卦层', detail: '已按坐山排出宅卦与八方游年。补充住宅建造或起运年份可排玄空宅运盘，补充居住人资料可核对命宅关系。' }];
    return [{ level: '资料不足', title: '缺少可用资料', detail: '至少提供山向或居住人信息之一，才能形成住宅风水结果。' }];
  }
  if (bazhaiData && !xuanData) {
    items.push({
      level: '资料不足',
      title: '仅完成八宅人宅层',
      detail: xuankongStatus === '缺少建造年或起运年'
        ? '已有命卦与山向资料，但缺少住宅建造年或起运年，暂不排玄空宅运盘。'
        : '已有命卦方位，但缺少明确山向，暂不能排玄空宅运盘。',
    });
  }
  if (!bazhaiData && xuanData) {
    items.push({
      level: '资料不足',
      title: '仅完成玄空宅运层',
      detail: '已有山向与运盘，但未提供居住人出生年性别或命卦，暂不做八宅人宅适配。',
    });
  }
  const comparisons = bazhaiData?.comparisons ?? [];
  const matchChangesWithBirthYear = comparisons.some((item) => comparisons.some(
    (other) => item.sitMountain === other.sitMountain && item.match !== other.match,
  ));
  if (matchChangesWithBirthYear) {
    items.push({
      level: '资料不足',
      title: '命卦随出生年界候选变化',
      detail: `同一坐向下，${mingGuaBoundaryLabel(bazhaiData?.input.person.kind === 'birth' ? bazhaiData.input.person.yearBoundary : undefined)}前后命卦候选可得同组或异组；请补充出生月日或准确时刻核定命卦。`,
    });
  }
  if (bazhaiData && xuanData) {
    const xuankongBoundarySensitive = (xuanData.measurement?.candidates.length ?? 0) > 1;
    const houseBoundarySensitive = measurement?.stability === '宅卦不稳定';
    const birthBoundarySensitive = bazhaiData.birth?.status === '交界双候选';
    const periodBoundarySensitive = xuanData.periodBoundary === '交界双候选';
    const chartSummaries = xuanData.charts.map((chart) => describeResidentialChart(chart, xuankongBoundarySensitive));
    const xuanSummary = `${northReferenceUnspecified ? '按原始读数暂列' : ''}${chartSummaries.join('；')}`;
    const mingGuas = [...new Set(bazhaiData.persons.map((person) => person.gua))].join('或');
    const candidateMatches = new Set(bazhaiData.comparisons.map((item) => item.match));
    const matchChangesWithOrientation = bazhaiData.comparisons.some((item) => bazhaiData.comparisons.some(
      (other) => item.mingGua === other.mingGua && item.match !== other.match,
    ));
    const singleMatch = [...candidateMatches][0];

    items.push({
      level: '可互补',
      title: '宅运与人宅分层并观',
      detail: `玄空见${xuanSummary}；八宅${birthBoundarySensitive ? '暂按' : ''}命卦${mingGuas}、${birthBoundarySensitive || northReferenceUnspecified ? '暂按' : ''}${candidateMatches.size > 1 ? `候选命宅关系${[...candidateMatches].join('或')}` : `命宅关系${singleMatch}`}。宅运结构与人宅适配分层并列。`,
    });

    if (matchChangesWithOrientation) {
      items.push({
        level: '资料不足',
        title: '命宅关系随候选坐向变化',
        detail: `${northReferenceUnspecified ? '按原始读数暂列：' : ''}测量误差范围内，${bazhaiData.comparisons.map((item) => `${item.sitMountain}山${item.houseGua}宅命宅${item.match}`).join('、')}；需${northReferenceUnspecified ? '核定北向基准并' : ''}复测坐向后确定命宅关系。`,
      });
    }
    if (!matchChangesWithOrientation && !matchChangesWithBirthYear && !xuankongBoundarySensitive && !northReferenceUnspecified && !birthBoundarySensitive && !periodBoundarySensitive) {
      items.push(
        singleMatch === '同组'
          ? { level: '一致关注', title: '命宅同组可提高关注优先级', detail: '八宅显示命宅同组，与玄空中的山向、当运结构并列作为关注资料。' }
          : { level: '口径不同需分述', title: '命宅不同组需分开说明', detail: '八宅显示命宅异组，个人吉方与住宅山向结构分列。' },
      );
    }

    if (xuankongBoundarySensitive) {
      items.push({
        level: '资料不足',
        title: houseBoundarySensitive ? '山向与宅卦边界仍敏感' : '山向边界仍敏感',
        detail: houseBoundarySensitive ? '测量误差范围内的候选山向与宅卦一并列出。' : '测量误差范围内的候选山向已列出，宅卦仍属同一卦。',
      });
    }
  }
  return items;
}

function hasResidentialSha(palace: XuanKongData['charts'][number]['palaces'][number], yun: number) {
  const flowStars = [palace.yearStar, palace.monthStar, palace.dayStar].filter((star): star is number => star !== undefined);
  return hasFiveSha(palace, { yun, flow: flowStars }) ||
    hasTwoSha(palace, { yun, flow: flowStars, ignoreNineYunNatal: true });
}

export function buildAdvice(params: {
  bazhaiData: BazhaiData | null;
  xuanData: XuanKongData | null;
  measurement: MeasurementData | null;
  agreements: ResidentialAgreement[];
  xuankongStatus: XuankongStatus;
  northReferenceUnspecified: boolean;
}): string[] {
  const { bazhaiData, xuanData, measurement, agreements, xuankongStatus, northReferenceUnspecified } = params;
  const advice: string[] = [];
  if (xuanData) {
    const periodBoundarySensitive = xuanData.periodBoundary === '交界双候选';
    const multipleMountains = (xuanData.measurement?.candidates.length ?? 0) > 1;
    for (const chart of xuanData.charts) {
      advice.push(`先看宅运：${describeResidentialChart(chart, multipleMountains)}${northReferenceUnspecified ? '（坐向按原始读数暂列）' : ''}${periodBoundarySensitive ? '；需按建造或起运日期核定运期' : ''}。`);
    }
  }
  if (bazhaiData) {
    const birthBoundarySensitive = bazhaiData.birth?.status === '交界双候选';
    const candidateMatches = new Set(bazhaiData.comparisons.map((item) => item.match));
    const matchText = bazhaiData.comparisons.length
      ? candidateMatches.size > 1
        ? `候选命宅关系${[...candidateMatches].join('或')}`
        : `命宅关系${[...candidateMatches][0]}`
      : '未提供住宅坐向，暂不计算命宅关系';
    const mingText = bazhaiData.persons.map((person) => `${person.gua}（${person.group}）`).join('、');
    const luckyCandidates = bazhaiData.mingPalaces.map((mp) => {
      const items = mp.palaces.filter((item) => item.luck === '吉').slice(0, 4)
        .map((item) => `${item.direction}${item.label}`)
        .join('、');
      return bazhaiData.mingPalaces.length > 1 ? `${mp.year ?? '指定'}年${mp.gua}：${items}` : items;
    }).join('；');
    advice.push(
      `再看人宅：${birthBoundarySensitive ? '暂按' : ''}命卦${mingText}，${birthBoundarySensitive || northReferenceUnspecified ? '暂按' : ''}${matchText}${luckyCandidates ? `；命卦较利方位可参考 ${luckyCandidates}` : ''}。`,
    );
    const luckyDirections = new Set(bazhaiData.mingPalaces.flatMap((mp) =>
      mp.palaces.filter((item) => item.luck === '吉').slice(0, 4).map((item) => item.direction)));
    const evaluationYun = resolveXuankongEvaluationYun(xuanData?.flow?.year.year);
    for (const chart of xuanData?.charts ?? []) {
      const yun = evaluationYun ?? chart.period.yun;
      const overlaps = chart.palaces.filter((p) => luckyDirections.has(p.direction) &&
        hasResidentialSha(p, yun));
      if (overlaps.length) advice.push(
        `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向：命卦较利方位中，${overlaps.map((p) => p.direction).join('、')}叠玄空五黄二黑须先化煞。`,
      );
    }
    if (birthBoundarySensitive) {
      advice.push('补充出生月日或准确出生时刻后复核命卦与个人方位。');
    }
  }
  if (agreements.some((item) => item.level === '口径不同需分述')) {
    advice.push('两边有分歧时，分别保留宅运结构与个人方位依据，不硬统一成一个总分。');
  }
  if (northReferenceUnspecified) {
    advice.push('请核定坐向读数的北向基准；若采用磁北，还需提供当地磁偏角，再复核宅卦、命宅关系与宅运盘。');
  }
  if (agreements.some((item) => item.level === '资料不足')) {
    const houseBoundarySensitive = measurement?.stability === '宅卦不稳定';
    advice.push(
      xuankongStatus === '缺少建造年或起运年'
        ? '请先补充住宅建造年或起运年，再排玄空宅运盘并讨论具体布局。'
        : bazhaiData && xuanData
          ? houseBoundarySensitive
            ? '请复测坐向，核定候选山向与宅卦后再讨论具体布局。'
            : '请复测坐向，核定候选山向后再讨论具体布局。'
          : '资料不足处先补山向或居住人信息，再做更细的布局讨论。',
    );
  }
  if (!advice.length) {
    advice.push('请补充山向或居住人信息后重新排盘。');
  }
  return advice;
}
