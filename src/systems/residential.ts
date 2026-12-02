import type { z } from 'zod';
import type { residentialInput } from '../schema';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../prompt-selection';
import { dedupeExcerpts, formatClassicExcerpts, selectBazhaiClassics, selectXuankongClassics } from './classics';
import { bazhai, sameSavedBazhaiData } from './bazhai';
import { legacyXuankongFormation, sameSavedXuankongData, xuankong } from './xuankong';
import { measureSitDirection, mountainTrigram, mountains, toHistoricalSitMeasurement } from './compass';
import { bazhaiPalaces, starPalaceRelations } from './bazhai/foundation';
import { buildMethodSituationDigest } from './situation-digest';
import { BAZHAI_LUCKY_SET, DOUBLE_STAR_META, DOUBLE_STAR_REMEDY_GUIDANCE, hasFiveSha, hasTwoSha, isGoodStarTime, starTimeliness } from './xuankong/rules';

type Input = z.infer<typeof residentialInput>;
type Source = Pick<Input, 'person' | 'orientation' | 'construction' | 'mode' | 'hourDunMode' | 'confirmJianXiang' | 'flow'>;
const schoolGuidance: Record<'bazhaimingjing' | 'shenshi' | 'hecan', SchoolGuidanceEntry> = {
  bazhaimingjing: { label: '八宅明镜', task: '以八宅人宅适配为主线，优先对照命卦与宅卦的东四西四及八方游年吉凶。', basis: '《八宅明镜》游年翻卦与人宅相配' },
  shenshi: { label: '沈氏玄空', task: '以玄空宅运、山向飞星与当令旺衰为主线，核对各宫挨星与流年引动。', basis: '《沈氏玄空学》宅运与飞星格局' },
  hecan: { label: '八宅玄空合参', task: '将八宅人宅适配与玄空宅运飞星同宫并列对照，分辨共同关注点与口径差异。', basis: '八宅人宅层与玄空宅运层同宫分层对照' },
};
type BazhaiData = ReturnType<typeof bazhai>['data'];
type XuanKongData = ReturnType<typeof xuankong>['data'];
type MeasurementData = ReturnType<typeof measureSitDirection>;
type XuankongStatus = '已排盘' | '缺少山向' | '缺少建造年或起运年';

export interface ResidentialAgreement {
  level: '一致关注' | '可互补' | '资料不足' | '口径不同需分述';
  title: string;
  detail: string;
}

function describeResidentialChart(chart: XuanKongData['charts'][number], multipleMountains: boolean) {
  const label = multipleMountains ? chart.isCenterReading ? '（中心读数盘，待复测核定）' : '（误差范围候选盘）' : '';
  return `${chart.period.yuan}${chart.period.yun}运（${chart.period.startYear}–${chart.period.endYear}），坐${chart.sitMountain}向${chart.facingMountain}，${chart.mode}，${chart.formation}${label}${chart.formationEvidence.limitation ? `。${chart.formationEvidence.limitation}` : ''}`;
}

function historicalChartSummary(data: XuanKongData, includeOrientation: boolean) {
  const first = data.charts[0];
  const period = `${data.periodBoundary === '交界双候选' ? '暂按' : ''}${first.period.yuan}${first.period.yun}运（${first.period.startYear}–${first.period.endYear}）`;
  const orientation = includeOrientation ? `坐${first.sitMountain}向${first.facingMountain}，${first.mode}，` : '';
  const formation = [...new Set(data.charts.map((chart) => legacyXuankongFormation(chart)))].join(' / ');
  const boundary = (data.measurement?.candidates.length ?? 0) > 1 ? '（中心读数盘，待复测核定）' : '';
  return { period, orientation, formation, boundary };
}

function buildAgreements(params: {
  hasHouse: boolean;
  bazhaiData: BazhaiData | null;
  xuanData: XuanKongData | null;
  measurement: MeasurementData | null;
  xuankongStatus: XuankongStatus;
  northReferenceUnspecified: boolean;
}, historical = false): ResidentialAgreement[] {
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
      detail: '同一坐向下，立春前后命卦候选可得同组或异组；请补充出生月日或准确时刻核定命卦。',
    });
  }
  if (bazhaiData && xuanData) {
    const xuankongBoundarySensitive = (xuanData.measurement?.candidates.length ?? 0) > 1;
    const houseBoundarySensitive = measurement?.stability === '宅卦不稳定';
    const birthBoundarySensitive = bazhaiData.birth?.status === '交界双候选';
    const periodBoundarySensitive = xuanData.periodBoundary === '交界双候选';
    const chartSummaries = xuanData.charts.map((chart) => describeResidentialChart(chart, xuankongBoundarySensitive));
    const history = historical ? historicalChartSummary(xuanData, false) : undefined;
    const xuanSummary = history
      ? `${history.period}、${northReferenceUnspecified ? '按原始读数暂列的' : ''}${history.formation}${history.boundary}`
      : `${northReferenceUnspecified ? '按原始读数暂列' : ''}${chartSummaries.join('；')}`;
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

function buildAdvice(params: {
  bazhaiData: BazhaiData | null;
  xuanData: XuanKongData | null;
  measurement: MeasurementData | null;
  agreements: ResidentialAgreement[];
  xuankongStatus: XuankongStatus;
  northReferenceUnspecified: boolean;
}, historical = false): string[] {
  const { bazhaiData, xuanData, measurement, agreements, xuankongStatus, northReferenceUnspecified } = params;
  const advice: string[] = [];
  if (xuanData) {
    const periodBoundarySensitive = xuanData.periodBoundary === '交界双候选';
    const multipleMountains = (xuanData.measurement?.candidates.length ?? 0) > 1;
    if (historical) {
      const { period, orientation, formation, boundary } = historicalChartSummary(xuanData, true);
      advice.push(`先看宅运：${period}，${orientation}${formation}${boundary}${northReferenceUnspecified ? '（坐向按原始读数暂列）' : ''}${periodBoundarySensitive ? '；需按建造或起运日期核定运期' : ''}。`);
    }
    for (const chart of historical ? [] : xuanData.charts) {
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
    const historicalChart = historical ? xuanData?.charts[0] : undefined;
    const historicShaDirections = new Set(historicalChart?.palaces.filter((p) =>
      p.direction !== '中' && hasResidentialSha(p, historicalChart.period.yun)).map((p) => p.direction));
    const luckyCandidates = bazhaiData.mingPalaces.map((mp) => {
      const items = mp.palaces.filter((item) => item.luck === '吉').slice(0, 4)
        .map((item) => `${item.direction}${item.label}${historicShaDirections.has(item.direction) ? '(叠玄空五黄二黑须先化煞)' : ''}`)
        .join(historical && bazhaiData.mingPalaces.length === 1 ? '；' : '、');
      return bazhaiData.mingPalaces.length > 1 ? `${mp.year ?? '指定'}年${mp.gua}：${items}` : items;
    }).join('；');
    advice.push(
      `再看人宅：${birthBoundarySensitive ? '暂按' : ''}命卦${mingText}，${birthBoundarySensitive || northReferenceUnspecified ? '暂按' : ''}${matchText}${luckyCandidates ? `；命卦较利方位可参考 ${luckyCandidates}` : ''}。`,
    );
    const luckyDirections = new Set(bazhaiData.mingPalaces.flatMap((mp) =>
      mp.palaces.filter((item) => item.luck === '吉').slice(0, 4).map((item) => item.direction)));
    for (const chart of historical ? [] : xuanData?.charts ?? []) {
      const yun = chart.period.yun;
      const overlaps = chart.palaces.filter((p) => luckyDirections.has(p.direction) &&
        hasResidentialSha(p, yun));
      if (overlaps.length) advice.push(
        `${describeResidentialChart(chart, (xuanData?.measurement?.candidates.length ?? 0) > 1)}：命卦较利方位中，${overlaps.map((p) => p.direction).join('、')}叠玄空五黄二黑须先化煞。`,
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

function hasResidentialSha(palace: XuanKongData['charts'][number]['palaces'][number], yun: number) {
  return hasFiveSha(palace, { yun, flow: [palace.yearStar] }) ||
    hasTwoSha(palace, { yun, ignoreNineYunNatal: true });
}

function calculateData(source: Source) {
  const input = { ...(source.person ? { person: source.person } : {}), ...(source.orientation ? { orientation: source.orientation } : {}),
    ...(source.construction ? { construction: source.construction } : {}), ...(source.mode ? { mode: source.mode } : {}),
    ...(source.confirmJianXiang !== undefined ? { confirmJianXiang: source.confirmJianXiang } : {}), ...(source.flow ? { flow: source.flow } : {}), ...(source.hourDunMode ? { hourDunMode: source.hourDunMode } : {}) };
  if (!input.person && !input.orientation) throw new Error('须提供居住人资料或住宅坐向。');
  if (input.construction && !input.orientation) throw new Error('提供建造或起运年份时还需住宅坐向。');
  if ((input.mode !== undefined || input.confirmJianXiang !== undefined || input.flow !== undefined) && (!input.construction || !input.orientation)) throw new Error('玄空起法或流年流月需要建造年份及住宅坐向。');
  const orientation = input.orientation;
  const degree = orientation?.kind === 'degree' ? (orientation.reading === 'facing' ? (orientation.degree + 180) % 360 : orientation.degree) : undefined;
  const measurement = orientation?.kind === 'degree' ? measureSitDirection({ ...orientation, degree: degree! }) : null;
  const houses = orientation?.kind === 'mountain' ? (() => { const sitMountain = orientation.sitMountain, houseGua = mountainTrigram(sitMountain); return [{ sitMountain, facingMountain: mountains[(mountains.indexOf(sitMountain) + 12) % 24], houseGua }]; })()
    : measurement?.candidates ?? [];
  const house = orientation?.kind === 'mountain' ? { kind: 'mountain' as const, sitMountain: orientation.sitMountain }
    : orientation?.kind === 'degree' ? { kind: 'measurement' as const, reading: 'sit' as const, degree: degree!,
      ...(orientation.northReference !== undefined ? { northReference: orientation.northReference } : {}),
      ...(orientation.magneticDeclinationDegrees !== undefined ? { magneticDeclinationDegrees: orientation.magneticDeclinationDegrees } : {}),
      ...(orientation.uncertaintyDegrees !== undefined ? { uncertaintyDegrees: orientation.uncertaintyDegrees } : {}) } : undefined;
  const xuanOrientation = orientation?.kind === 'mountain' ? { kind: 'mountain' as const, sitMountain: orientation.sitMountain }
    : orientation?.kind === 'degree' ? { ...orientation, reading: orientation.reading === 'facing' ? 'facing' as const : 'sit' as const } : undefined;
  const bazhaiResult = input.person ? bazhai({ question: '住宅资料', person: input.person, ...(house ? { house } : {}) }) : null;
  const xuanResult = input.construction && xuanOrientation ? xuankong({ question: '住宅资料', construction: input.construction, orientation: xuanOrientation, mode: input.mode, confirmJianXiang: input.confirmJianXiang, flow: input.flow, hourDunMode: input.hourDunMode }) : null;
  const links = bazhaiResult && xuanResult ? bazhaiResult.data.comparisons.flatMap((person) => xuanResult.data.charts.flatMap((chart, chartIndex) => {
    if (chart.sitMountain !== person.sitMountain) return [];
    const directions = person.directions.map((direction) => {
      const palace = chart.palaces.find((item) => item.direction === direction.direction);
      if (!palace) throw new Error(`无法对齐八宅与玄空的${direction.direction}方。`);
      return {
        direction: direction.direction, gua: direction.gua, ming: direction.ming, house: direction.house,
        yunStar: palace.period, shanStar: palace.mountain, xiangStar: palace.water,
        ...(palace.yearStar !== undefined ? { yearStar: palace.yearStar } : {}),
        ...(palace.monthStar !== undefined ? { monthStar: palace.monthStar } : {}),
        ...(palace.dayStar !== undefined ? { dayStar: palace.dayStar } : {}),
        ...(palace.hourStar !== undefined ? { hourStar: palace.hourStar } : {}),
      };
    });
    return [{ personYear: person.year, mingGua: person.mingGua, sitMountain: person.sitMountain, houseGua: person.houseGua, mingHouseMatch: person.match,
      xuanChartIndex: chartIndex, yun: chart.period.yun, xuanFormation: chart.formation, directions }];
  })) : [];
  const bazhaiData = bazhaiResult?.data ?? null;
  const xuanData = xuanResult?.data ?? null;
  const xuankongStatus: XuankongStatus = xuanData ? '已排盘' : houses.length > 0 ? '缺少建造年或起运年' : '缺少山向';
  const northReferenceUnspecified = orientation?.kind === 'degree' && (orientation.northReference ?? 'unspecified') === 'unspecified';
  const evidence = { hasHouse: houses.length > 0, bazhaiData, xuanData, measurement, xuankongStatus, northReferenceUnspecified };
  const agreements = buildAgreements(evidence);
  const advice = buildAdvice({ ...evidence, agreements });
  return { data: { input, measurement, houses, housePalaces: houses.map((house) => ({ sitMountain: house.sitMountain, houseGua: house.houseGua, palaces: bazhaiPalaces(house.houseGua), starPalaces: starPalaceRelations(house.houseGua) })),
    bazhai: bazhaiData, xuankong: xuanData, links, agreements, advice,
    limitations: ['两套体系分别保留规则与证据，不生成综合吉凶总分。', '未提供建造或起运年份时不排玄空；形峦、实地状况和完整专业规则未涵盖。'] }, bazhaiResult, xuanResult, evidence };
}
type Calculation = ReturnType<typeof calculateData>;

function buildResidentialPatternRelations(data: Calculation['data']): string {
  if (!data.links.length) {
    return '缺少居住人命卦、住宅坐向或建造年份之一，暂仅具备单层结果，待补齐双层资料后可输出八宅×玄空叠合制衡关系。';
  }
  const lines: string[] = [];
  for (const link of data.links) {
    const yun = link.yun;
    const header = `命卦${link.mingGua}${link.personYear === null ? '' : `（${link.personYear}年）`} × ${link.sitMountain}山${link.houseGua}宅（八宅${link.mingHouseMatch}｜玄空${yun}运${link.xuanFormation}）`;
    const stackedGood: string[] = [];
    const conflicts: string[] = [];
    const fiveTwoSuppressions: string[] = [];
    const remedies = new Set<string>();

    for (const d of link.directions) {
      const mingLucky = BAZHAI_LUCKY_SET.has(d.ming);
      const houseLucky = BAZHAI_LUCKY_SET.has(d.house);
      const anyBazhaiLucky = mingLucky || houseLucky;
      const bothBazhaiLucky = mingLucky && houseLucky;
      const anyBazhaiBad = !mingLucky || !houseLucky;
      const shanGood = isGoodStarTime(starTimeliness(d.shanStar, yun));
      const xiangGood = isGoodStarTime(starTimeliness(d.xiangStar, yun));
      const xkGood = shanGood || xiangGood;
      const pairKey = `${d.shanStar}${d.xiangStar}`;
      const pair = DOUBLE_STAR_META[pairKey];
      const shaPair = pair?.residentialLabel;
      const palace = { mountain: d.shanStar, water: d.xiangStar };
      const shaOptions = { yun, flow: [d.yearStar] };
      const hasFive = hasFiveSha(palace, shaOptions);
      const hasTwo = hasTwoSha(palace, shaOptions);
      const hasHardSha = hasFive || (hasTwo && yun !== 9) || Boolean(shaPair);

      if (bothBazhaiLucky && xkGood && !hasHardSha) {
        const bazhaiTag = `命${d.ming}/宅${d.house}双吉`;
        const xkTags = [
          shanGood ? `山${d.shanStar}` : '',
          xiangGood ? `向${d.xiangStar}` : '',
        ].filter(Boolean).join('+');
        const zoneUsage = shanGood && xiangGood ? '丁财动静皆宜' : shanGood ? '唯山星当旺宜静室卧房' : '唯向星当旺宜门路客厅动用';
        const twoNote = hasTwo && yun === 9 ? '·含九运二黑进气需重通风整洁' : '';
        stackedGood.push(`${d.direction}方（${bazhaiTag}＋玄空${xkTags}当令旺生，${zoneUsage}${twoNote}）`);
      }

      if (anyBazhaiLucky && hasHardSha) {
        const shaReasons = [
          hasFive ? '五黄煞' : '',
          hasTwo && yun !== 9 ? '二黑病符' : '',
          shaPair ?? '',
        ].filter(Boolean).join('、');
        conflicts.push(`${d.direction}方［八宅吉（命${d.ming}/宅${d.house}）受玄空${shaReasons}压制］：须先化煞再启用`);
      } else if (!anyBazhaiLucky && xkGood) {
        const xkTags = [
          shanGood ? `山${d.shanStar}` : '',
          xiangGood ? `向${d.xiangStar}` : '',
        ].filter(Boolean).join('+');
        conflicts.push(`${d.direction}方［玄空${xkTags}旺生但八宅命${d.ming}/宅${d.house}双凶］：宜动静分层（可作通明纳气，避作命主长期卧床）`);
      } else if (anyBazhaiLucky && anyBazhaiBad && xkGood && !hasHardSha) {
        conflicts.push(`${d.direction}方［人宅异组冲突：命${d.ming}/宅${d.house}，玄空山${d.shanStar}向${d.xiangStar}旺生］：外局从宅、床桌从命`);
      }

      if (hasFive || (hasTwo && yun !== 9)) {
        const starsText = [
          d.shanStar === 5 && yun !== 5 ? '山五黄' : '',
          d.xiangStar === 5 && yun !== 5 ? '向五黄' : '',
          d.yearStar === 5 ? '年五黄' : '',
          d.shanStar === 2 && yun !== 2 && yun !== 9 ? '山二黑' : '',
          d.xiangStar === 2 && yun !== 2 && yun !== 9 ? '向二黑' : '',
          d.yearStar === 2 && yun !== 9 ? '年二黑' : '',
        ].filter(Boolean).join('+');
        const bazhaiState = !mingLucky && !houseLucky
          ? `叠八宅双凶（命${d.ming}/宅${d.house}）凶上加凶，宜静压设储物/卫浴、忌动土`
          : anyBazhaiLucky
            ? `压制八宅吉位（命${d.ming}/宅${d.house}），先以金泄土化煞再使用`
            : `命${d.ming}/宅${d.house}，宜静置减动`;
        const extraCombo = pair?.highRisk ? `［${shaPair}高危］` : '';
        fiveTwoSuppressions.push(`${d.direction}方（${starsText}${extraCombo}；${bazhaiState}）`);
        remedies.add('五黄/二黑土煞化解：以金属器物/铜铃/素白金气泄耗土煞，严忌红黄火土色、明火及动土修造');
      }
      if (pair?.remedyElement) remedies.add(DOUBLE_STAR_REMEDY_GUIDANCE[pair.remedyElement].residential);
    }

    lines.push(`${header}`);
    lines.push(`- 同向叠加吉位：${stackedGood.join('；') || '无八宅与玄空同向纯净吉位'}。`);
    lines.push(`- 冲突争议位：${conflicts.join('；') || '未见显著跨体系冲突位'}。`);
    lines.push(`- 五黄二黑压制位：${fiveTwoSuppressions.join('；') || '八方未见非当运五黄二黑落宫'}。`);
    if (remedies.size) {
      lines.push(`- 化解路径：${[...remedies].join('；')}。`);
    }
  }
  return lines.join('\n');
}

function render(result: Calculation, question: string, options?: Input['prompt']) {
  const { data, bazhaiResult, xuanResult } = result;
  const palaceText = data.housePalaces.map((house) => `${house.sitMountain}山${house.houseGua}宅：${house.starPalaces.map((p) => `${p.direction}${p.gua}宫${p.palaceElement}，${p.label}${p.star}${p.starElement}，${p.relation}`).join('；')}（伏位取左辅木）`);
  const links = data.links.map((link) => `命卦${link.mingGua}${link.personYear === null ? '' : `（${link.personYear}年）`}、${link.sitMountain}山${link.houseGua}宅：八宅${link.mingHouseMatch}；玄空${link.yun}运、${link.xuanFormation}（候选盘${link.xuanChartIndex + 1}）。\n${link.directions.map((p) => `${p.direction}方：命${p.ming}、宅${p.house}；运${p.yunStar}、山${p.shanStar}、向${p.xiangStar}${p.yearStar !== undefined ? `、年${p.yearStar}` : ''}${p.monthStar !== undefined ? `、月${p.monthStar}` : ''}${p.dayStar !== undefined ? `、日${p.dayStar}` : ''}${p.hourStar !== undefined ? `、时${p.hourStar}` : ''}`).join('；')}`);
  const orientation = data.input.orientation;
  const directionInput = orientation?.kind === 'degree' ? `【输入与方位换算】\n原始读数${orientation.degree}°，来源${orientation.reading === 'facing' ? '住宅朝向' : orientation.reading === 'sit' ? '住宅坐山' : '大门朝屋内'}。${orientation.reading === 'facing' ? '八宅层使用加 180° 的坐山读数，再按北向基准修正。' : '该读数按坐山方向处理，并按北向基准修正。'}${!xuanResult && data.measurement?.warnings.length ? `\n${data.measurement.warnings.join('；')}` : ''}` : '';
  const schools = formatSchoolGuidance(options?.schools, schoolGuidance);
  const residentialBazhaiFocus = (() => {
    const out: string[] = [];
    for (const link of data.links) {
      for (const d of link.directions) {
        if (d.ming === '生气' || d.house === '生气' || d.ming === '绝命' || d.house === '绝命') {
          out.push(d.ming, d.house);
        }
      }
    }
    if (!out.length && (data.housePalaces.length || data.bazhai)) {
      out.push('生气', '延年', '绝命');
    }
    return [...new Set(out)].slice(0, 3);
  })();
  const residentialXkFocus = (() => {
    const out: number[] = [];
    for (const chart of data.xuankong?.charts ?? []) {
      out.push(chart.period.yun);
      const sitGua = mountainTrigram(chart.sitMountain);
      const faceGua = mountainTrigram(chart.facingMountain);
      for (const p of chart.palaces) {
        if (p.name === sitGua || p.name === faceGua) {
          out.push(p.mountain, p.water);
        } else if (p.mountain === 5 || p.water === 5 || p.yearStar === 5) {
          out.push(5);
        }
      }
    }
    return [...new Set(out)].slice(0, 4);
  })();
  const classics = options?.includeClassics
    ? formatClassicExcerpts(
        dedupeExcerpts([
          ...selectBazhaiClassics(residentialBazhaiFocus, {
            schools: options?.schools,
            scopeNote: '住宅八宅核心方位',
          }),
          ...selectXuankongClassics(residentialXkFocus, {
            yun: data.xuankong?.periodBoundary === '已核定' ? data.xuankong.charts[0]?.period.yun : undefined,
            schools: options?.schools,
            scopeNote: '住宅玄空坐向与煞气焦点宫',
            isSubstitutePlate: Boolean(data.xuankong?.charts.some((c) => c.mode === '替卦')),
          }),
        ]),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const stripSubNoise = (raw: string, stripRelations: boolean) => {
    let cleaned = raw
      .split(/【(?:任务与限制|限制与任务|问题)】/u)[0]
      .replace(/\n{2,}【局势要点】[\s\S]*?(?=\n{2,}【|$)/gu, '');
    if (stripRelations) {
      cleaned = cleaned.replace(/\n{2,}【方位格局与理气制衡关系】[\s\S]*?(?=\n{2,}【|$)/gu, '');
    }
    return cleaned.trim();
  };
  const hasBothLayers = Boolean(bazhaiResult && xuanResult);
  const bazhaiSection = bazhaiResult
    ? stripSubNoise(bazhaiResult.prompt.text, hasBothLayers)
    : `【八宅宅卦】\n${palaceText.join('\n') || '缺少住宅坐向，未计算宅卦。'}\n未提供居住人命卦，不计算命宅适配。`;
  const xuanSection = xuanResult
    ? stripSubNoise(xuanResult.prompt.text, hasBothLayers)
        .replace(/\n{2,}【格局证据】[\s\S]*?(?=\n{2,}【|$)/gu, '')
    : `【玄空】\n${data.input.construction ? '缺少住宅坐向，未排盘。' : '未提供建造或起运年份，未排盘。'}`;
  const xuanPatterns = data.xuankong?.charts.map((chart) => {
    const patterns = chart.combinations.flatMap(({ name, evidence }) => {
      if ('scope' in evidence && evidence.scope === '单宫') return [];
      if (evidence.rule === 'seven-star-robbery') {
        const limits = [...evidence.blockedBy, ...(evidence.confined ? [`${evidence.confinementYun}运入囚`] : [])];
        return [`${name}（${limits.join('、') || '待核三宫通气'}）`];
      }
      if (evidence.rule === 'center-confinement' && evidence.waterFivePalace) {
        const palace = chart.palaces.find((p) => p.key === evidence.waterFivePalace);
        return [`${name}（核${palace?.name}宫门路与水口）`];
      }
      return [name];
    });
    return `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向。全局格局：${patterns.join('、') || '无另列全局格局'}。`;
  }) ?? [];
  const multipleCharts = (data.xuankong?.charts.length ?? 0) > 1;
  const digest = buildMethodSituationDigest('residential', multipleCharts
    ? { ...data, advice: ['宅运随坐山或运期候选分别核对，见勘察建议。'] }
    : data, question);
  const text = [
    '【阳宅风水】\n八宅与玄空分开计算，仅按相同坐山连接；多个候选须分别分析。',
    digest.length ? `【局势要点】\n${digest.join('\n')}` : '',
    directionInput,
    bazhaiSection,
    xuanSection,
    xuanPatterns.length ? `【玄空全局格局】\n${xuanPatterns.join('\n')}` : '',
    `【同一坐山的分层对照】\n${links.join('\n') || '缺少居住人资料、住宅坐向或建造年份，无法同时列出两层对照。'}`,
    `【方位格局与理气制衡关系】\n${buildResidentialPatternRelations(data)}`,
    `【合参要点】\n${data.agreements.map((item) => `[${item.level}] ${item.title}：${item.detail}`).join('\n')}`,
    `【勘察建议】\n${data.advice.map((item, index) => `${index + 1}. ${item}`).join('\n')}`,
    schools,
    classics,
    `【限制与任务】\n${data.limitations.join('\n')} 结合问题和实际布局分别解释两套资料，不将一套判断直接替换为另一套。`,
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text };
}
export function residential(input: Input) {
  const result = calculateData(input);
  return { data: result.data, summary: { title: '阳宅风水', lines: [`坐山候选：${result.data.houses.length}`, `八宅：${result.data.bazhai ? '已计算' : '未提供居住人资料'}`, `玄空：${result.data.xuankong ? '已计算' : '未计算'}`] }, prompt: render(result, input.question, input.prompt) };
}
function sameHistoricalResidential(data: unknown, expected: Calculation) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const { bazhai, xuankong, ...facts } = data as Partial<Calculation['data']>;
  const { bazhai: expectedBazhai, xuankong: expectedXuankong, ...rebuilt } = expected.data;
  if (!sameSavedBazhaiData(bazhai, expectedBazhai)) return false;
  if (expectedXuankong ? !sameSavedXuankongData(xuankong, expectedXuankong) : xuankong !== null) return false;
  const measurement = rebuilt.measurement && toHistoricalSitMeasurement(rebuilt.measurement);
  const agreements = buildAgreements(expected.evidence, true);
  const advice = buildAdvice({ ...expected.evidence, agreements }, true);
  const links = expectedXuankong && !sameJsonValue(xuankong, expectedXuankong)
    ? rebuilt.links.map((link) => ({ ...link, xuanFormation: legacyXuankongFormation(expectedXuankong.charts[link.xuanChartIndex]) }))
    : rebuilt.links;
  return sameJsonValue(facts, { ...rebuilt, links, measurement, houses: measurement?.candidates ?? rebuilt.houses, agreements, advice });
}

export function promptForSavedResidential(data: unknown, source: Source, question: string, options?: Input['prompt']) {
  const expected = calculateData(source);
  if (!sameJsonValue(data, expected.data) && !sameHistoricalResidential(data, expected)) {
    const candidate = data as { xuankong?: unknown } | null;
    const charts = expected.data.xuankong;
    if (!charts || !candidate?.xuankong || !sameSavedXuankongData(candidate.xuankong, charts)
      || !sameJsonValue(data, { ...expected.data, xuankong: candidate.xuankong })) {
      throw new Error('住宅风水结果与原始资料不一致。');
    }
  }
  return render(expected, question, options);
}
