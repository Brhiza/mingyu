import { residentialSchoolEvidence } from './residential/school-evidence';
import tables from './data/residential.json';
import type { z } from 'zod';
import type { residentialInput } from '../schemas/index';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { parsePromptBlocks, renderPromptBlocks } from '../prompt/prompt-blocks';
import { splitPromptQuestion } from '../prompt/prompt-question';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../prompt/prompt-selection';
import { selectBazhaiClassics, selectXuankongClassics } from './classics/fengshui';
import { dedupeExcerpts, formatClassicExcerpts } from './classics/types';
import { bazhai } from './bazhai';
import { detectFengshuiScenario, xuankong, type FengshuiScenario } from './xuankong';
import { degreeToSitting, describeMountain, formatSitMeasurement, measureSitDirection } from './compass';
import { selectPalaceFocusStars } from './xuankong/foundation';
import { bazhaiPalaces, selectBazhaiFocusStars, starPalaceRelations } from './bazhai/foundation';
import { buildMethodSituationDigest } from './situation-digest';
import { buildAdvice, buildAgreements } from './residential/agreements';
import {
  buildResidentialCrossMatrix,
  buildResidentialPatternRelations,
  buildResidentialThreeEssentials,
} from './residential/matrix';
import { residentialFlowView } from './residential/flow-view';
import { buildResidentialTopicFocus } from './residential/topic-focus';
import type { ResidentialAgreement, XuankongStatus } from './residential/types';

export type { ResidentialAgreement };
export { buildResidentialCrossMatrix, buildResidentialThreeEssentials };

type Input = z.infer<typeof residentialInput>;
type Source = Pick<Input, 'person' | 'orientation' | 'construction' | 'mode' | 'hourDunMode' | 'confirmJianXiang' | 'flow'>;
const schoolGuidance: Record<'bazhaimingjing' | 'shenshi' | 'hecan', SchoolGuidanceEntry> = tables.schoolGuidance;

function calculateData(source: Source, question: string) {
  const input = { ...(source.person ? { person: source.person } : {}), ...(source.orientation ? { orientation: source.orientation } : {}),
    ...(source.construction ? { construction: source.construction } : {}), ...(source.mode ? { mode: source.mode } : {}),
    ...(source.confirmJianXiang !== undefined ? { confirmJianXiang: source.confirmJianXiang } : {}), ...(source.flow ? { flow: source.flow } : {}), ...(source.hourDunMode ? { hourDunMode: source.hourDunMode } : {}) };
  if (!input.person && !input.orientation) throw inputError('须提供居住人资料或住宅坐向。', 'input');
  if (input.construction && !input.orientation) throw inputError('提供建造或起运年份时还需住宅坐向。', 'orientation');
  if ((input.mode !== undefined || input.confirmJianXiang !== undefined || input.flow !== undefined) && (!input.construction || !input.orientation)) throw inputError('玄空起法或流年流月需要建造年份及住宅坐向。', 'construction');
  const orientation = input.orientation;
  const degree = orientation?.kind === 'degree' ? degreeToSitting(orientation.degree, orientation.reading) : undefined;
  const measurement = orientation?.kind === 'degree' ? measureSitDirection({ ...orientation, degree: degree! }) : null;
  const houses = orientation?.kind === 'mountain' ? [describeMountain(orientation.sitMountain)]
    : measurement?.candidates ?? [];
  const house = orientation?.kind === 'mountain' ? { kind: 'mountain' as const, sitMountain: orientation.sitMountain }
    : orientation?.kind === 'degree' ? { kind: 'measurement' as const, reading: orientation.reading === 'door-to-interior' ? 'door-to-interior' as const : 'sit' as const, degree: degree!,
      ...(orientation.northReference !== undefined ? { northReference: orientation.northReference } : {}),
      ...(orientation.magneticDeclinationDegrees !== undefined ? { magneticDeclinationDegrees: orientation.magneticDeclinationDegrees } : {}),
      ...(orientation.uncertaintyDegrees !== undefined ? { uncertaintyDegrees: orientation.uncertaintyDegrees } : {}) } : undefined;
  const xuanOrientation = orientation?.kind === 'mountain' ? { kind: 'mountain' as const, sitMountain: orientation.sitMountain }
    : orientation?.kind === 'degree' ? { ...orientation, reading: orientation.reading === 'facing' ? 'facing' as const : 'sit' as const } : undefined;
  const bazhaiResult = input.person ? bazhai({ question: '住宅资料', person: input.person, ...(house ? { house } : {}) }) : null;
  const xuanResult = input.construction && xuanOrientation ? xuankong({ question, construction: input.construction, orientation: xuanOrientation, mode: input.mode, confirmJianXiang: input.confirmJianXiang, flow: input.flow, hourDunMode: input.hourDunMode }) : null;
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

function render(result: Calculation, question: string, options?: Input['prompt']) {
  const { bazhaiResult, xuanResult } = result;
  const data = residentialFlowView(result.data, question);
  const palaceText = data.housePalaces.map((house) => `${house.sitMountain}山${house.houseGua}宅：${house.starPalaces.map((p) => `${p.direction}${p.gua}宫${p.palaceElement}，${p.label}${p.star}${p.starElement}，${p.relation}`).join('；')}`);
  const orientation = data.input.orientation;
  const xuanWarnText = !xuanResult && data.measurement?.warnings.length
    ? `\n${data.measurement.warnings.map((w) => w.replace(/。+$/u, '')).join('；')}。`
    : '';
  const directionInput = orientation?.kind === 'degree' && data.measurement
    ? `${data.measurement.warnings.length ? '【输入与方位换算】' : '【住宅测量】'}\n${formatSitMeasurement(orientation, data.measurement)}${xuanWarnText}` : '';
  const schools = formatSchoolGuidance(options?.schools, schoolGuidance);
  const residentialBazhaiFocus = selectBazhaiFocusStars(data.links, {
    limit: 3,
    fallback: data.housePalaces.length || data.bazhai ? ['生气', '延年', '绝命'] : [],
  });
  const residentialXkFocus = selectPalaceFocusStars(data.xuankong?.charts ?? [], 'residential');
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
  const hasBothLayers = Boolean(bazhaiResult && xuanResult);
  const xuanCleanMeasurement = !data.xuankong?.measurement?.warnings.length && data.xuankong?.periodBoundary !== '交界双候选';
  const stripSubNoise = (raw: string, stripRelations: boolean, stripPatternEvidence = false, stripHousingDupes = false, stripCleanXkHeader = false) => {
    const omittedHeaders = new Set(['【任务与限制】', '【限制与任务】', '【局势要点】']);
    if (stripRelations) omittedHeaders.add('【方位格局与理气制衡关系】');
    if (stripPatternEvidence) omittedHeaders.add('【格局证据】');
    if (stripCleanXkHeader) omittedHeaders.add('【玄空飞星】');
    if (stripHousingDupes) {
      omittedHeaders.add('【命宅逐方对照】');
      omittedHeaders.add('【八方六亲归宫与门主灶布局指引】');
      omittedHeaders.add('【住宅测量】');
    }
    return renderPromptBlocks(
      // 子盘只提供事实。先切掉完整问句，避免多行问题中的标题混入住宅盘正文。
      parsePromptBlocks(splitPromptQuestion(raw).body).filter(
        (block) => !omittedHeaders.has(block.header) && !/^【(?:八宅|玄空)占事专轴/u.test(block.header),
      ),
    );
  };
  const bazhaiSection = bazhaiResult
    ? stripSubNoise(bazhaiResult.prompt.text, hasBothLayers, false, hasBothLayers)
    : `【八宅宅卦】\n${palaceText.join('\n') || '缺少住宅坐向，未计算宅卦。'}\n未提供居住人命卦，不计算命宅适配。`;
  const xuanSection = xuanResult
    ? stripSubNoise(xuanResult.prompt.text, hasBothLayers, true, false, hasBothLayers && xuanCleanMeasurement)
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
  const scenarioLabel = detectFengshuiScenario(question);
  const scenarioNames: Record<FengshuiScenario, string> = { wealth: '催财财位', academic: '书房学业', love: '桃花感情', health: '健康静养' };
  const digest = hasBothLayers
    ? (() => {
        const mingSummary = [...new Set(data.bazhai!.persons.map((p) => `${p.gua}(${p.group})`))].join('或');
        const chart0 = data.xuankong!.charts[0]!;
        const xkSummary = multipleCharts
          ? `${data.xuankong!.charts.length}组玄空候选盘`
          : `${chart0.period.yun}运${chart0.sitMountain}山${chart0.facingMountain}向·${chart0.formation}`;
        const matches = [...new Set(data.bazhai!.comparisons.map((c) => c.match))].join('/');
        return [`合参总览：命卦${mingSummary} × ${xkSummary}（${matches}）${scenarioLabel ? `；焦点场景：${scenarioNames[scenarioLabel]}` : ''}。`];
      })()
    : buildMethodSituationDigest('residential', multipleCharts
      ? { ...data, advice: ['宅运随坐山或运期候选分别核对，见勘察建议。'] }
      : data, question);
  const nonComplementaryAgreements = data.agreements.filter((item) => item.title !== '宅运与人宅分层并观');
  const allSameGroup = Boolean(data.bazhai?.comparisons.length && data.bazhai.comparisons.every((c) => c.match === '同组'));
  const renderedAgreements = (hasBothLayers && nonComplementaryAgreements.length ? nonComplementaryAgreements : data.agreements).map((item) =>
    hasBothLayers && allSameGroup && item.title === '宅运与人宅分层并观'
      ? `[${item.level}] 命宅同组（${data.bazhai!.persons[0]?.group ?? '同组'}）：人宅同步优先取上方「三要素落位」共吉安全位；重煞叠位须先以金泄土化煞再启用。`
      : `[${item.level}] ${item.title}：${item.detail}`,
  );
  const incrementalAdvice = hasBothLayers
    ? data.advice.filter((item) => !item.startsWith('先看宅运：') && !item.startsWith('再看人宅：') && !item.includes('叠玄空五黄二黑须先化煞'))
    : data.advice;
  const renderedAdvice = incrementalAdvice.length
    ? incrementalAdvice
    : ['按上方「三要素落位」优先启用共吉安全位，叠煞位须先泄耗化煞。'];
  const text = [
    digest.length ? `【局势要点】\n${digest.join('\n')}` : '',
    !bazhaiResult || hasBothLayers || orientation?.kind === 'degree' && orientation.reading === 'facing' ? directionInput : '',
    bazhaiSection,
    xuanSection,
    xuanPatterns.length ? `【玄空全局格局】\n${xuanPatterns.join('\n')}` : '',
    `【方位格局与理气制衡关系】\n${buildResidentialPatternRelations(data, question, options?.schools)}`,
    buildResidentialTopicFocus(data, question),
    `【合参要点】\n${renderedAgreements.join('\n')}`,
    `【勘察建议】\n${renderedAdvice.map((item, index) => `${index + 1}. ${item}`).join('\n')}`,
    schools,
    residentialSchoolEvidence(data, options?.schools),
    classics,
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text };
}
export function residential(input: Input) {
  const result = calculateData(input, input.question);
  return { data: result.data, summary: { title: '阳宅风水', lines: [`坐山候选：${result.data.houses.length}`, `八宅：${result.data.bazhai ? '已计算' : '未提供居住人资料'}`, `玄空：${result.data.xuankong ? '已计算' : '未计算'}`] }, prompt: render(result, input.question, input.prompt) };
}
export function promptForSavedResidential(data: unknown, source: Source, question: string, options?: Input['prompt']) {
  const expected = calculateData(source, question);
  assertSavedSnapshotMatch(data, expected.data, '住宅风水结果与原始资料不一致。');
  return render(expected, question, options);
}
