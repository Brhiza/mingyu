import copy from '../astrology/data/horary-interpretation.json';
import horaryDataTables from '../astrology/horary-tables.json';
import horaryData from '../classics/data/horary.json';
import { jdToUtcIso } from '../astronomy/ephemeris';
import { CLASSICAL_PLANETS, WESTERN_PLANET_NAMES_ZH as PLANET_ZH, type ClassicalPlanet } from '../astrology/constants';
import type { z } from 'zod';
import { formatSchoolGuidance } from '../../prompt/prompt-selection';
import type { horaryInput } from '../../schemas/index';
import { formatClassicExcerpts, type ClassicExcerpt } from '../classics/index';
import { bulletList, formatSections, kvLines } from '../shared/declarative';
import { buildMethodSituationDigest } from '../situation-digest';
import {
  ASPECT_NAME_ZH,
  HORARY_SCHOOL_LABELS,
  type HoraryAspectRecord,
  type HoraryHouseSystem,
  type LightTransferRecord,
  type MoonAspectScanItem,
  type MutualReceptionResult,
  type PlanetHoraryStatus,
  type ReceptionDetail,
  type StrictureItem,
} from './ephemeris-events';

type Input = z.infer<typeof horaryInput>;
const HORARY_CLASSICS = horaryData as readonly ClassicExcerpt[];
const HOUSE_SYSTEM_ZH: Record<HoraryHouseSystem, string> = horaryDataTables.HOUSE_SYSTEM_ZH as Record<HoraryHouseSystem, string>;
const ANGULARITY_ZH: Record<string, string> = horaryDataTables.ANGULARITY_ZH;
const PHASE_ZH: Record<string, string> = horaryDataTables.PHASE_ZH;

export function formatHoraryClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(HORARY_CLASSICS, '典籍片段', copy.classics)
    : '';
}

type RenderableHoraryMoonItem = Omit<MoonAspectScanItem, 'julianDay'> & { julianDay?: number };
export interface RenderableHoraryData {
  utcIso: string;
  location: { lat: number; lon: number };
  houseSystem: HoraryHouseSystem | null;
  houseSystemFallbackReason?: string;
  axisDegeneracyReason?: string;
  sect: 'day' | 'night';
  asc: { formattedDeg: string; viaCombusta: boolean; lord: ClassicalPlanet | null } | null;
  mc: { formattedDeg: string } | null;
  querentLord: ClassicalPlanet | null;
  quesitedLord: ClassicalPlanet | null;
  quesitedHouseLabelZh: string;
  sameSignificatorFallbackToMoon: boolean;
  radicality: { reasonZh: string };
  strictures: StrictureItem[];
  planets: Record<ClassicalPlanet, PlanetHoraryStatus>;
  voidOfCourse: { isVoid: boolean };
  moonFlow: {
    lastAspect: RenderableHoraryMoonItem | null;
    nextAspectBeforeSignExit: RenderableHoraryMoonItem | null;
  };
  significatorAspects: {
    querentToQuesited: HoraryAspectRecord | null;
    moonToQuesited: HoraryAspectRecord | null;
    moonToQuerent: HoraryAspectRecord | null;
  };
  lightTransfers: LightTransferRecord[];
  mutualReceptions: MutualReceptionResult[];
  receptions: ReceptionDetail[];
  significatorAntiscia?: Record<'antiscia' | 'contraAntiscia', Array<{ source: ClassicalPlanet; target: ClassicalPlanet; deviation: number }>>;
  limitations: string[];
}

export function renderHoraryPrompt(data: RenderableHoraryData, question: string, options?: Input['prompt']) {
  const fmtMoonItem = (m: RenderableHoraryMoonItem | null) =>
    !m
      ? '无'
      : typeof m.julianDay === 'number' && Number.isFinite(m.julianDay)
        ? `${ASPECT_NAME_ZH[m.aspect] ?? m.aspect} ${PLANET_ZH[m.other]}（起盘距正相 ${m.orbDeg}°，成相 UTC ${jdToUtcIso(m.julianDay)}）`
        : `${ASPECT_NAME_ZH[m.aspect] ?? m.aspect} ${PLANET_ZH[m.other]}（容许度 ${m.orbDeg}°）`;
  const perfectionLabels = copy.perfectionLabels;
  const fmtAsp = (a: HoraryAspectRecord | null, label: string) =>
    a
      ? `- ${label}：${PLANET_ZH[a.from]} ${ASPECT_NAME_ZH[a.aspect] ?? a.aspect} ${PLANET_ZH[a.to]} ｜ 状态=${PHASE_ZH[a.phase] ?? a.phase} ｜ 容许度=${a.orb}°${a.perfection ? ` ｜ ${perfectionLabels[a.perfection.status]} UTC ${jdToUtcIso(a.perfection.julianDay)}${'blocker' in a.perfection ? `（${PLANET_ZH[a.perfection.blocker]}）` : ''}` : ''}`
      : `- ${label}：无容许度内托勒密相位`;

  const planetLines = CLASSICAL_PLANETS.map((p) => {
    const st = data.planets[p];
    const flags: string[] = [];
    if (st.retrograde) flags.push('逆行℞');
    if (st.solarCondition) flags.push(st.solarCondition === 'cazimi' ? '日心' : st.solarCondition === 'combust' ? '焦伤' : '日光掩蔽');
    if (st.viaCombusta) flags.push('燃烧之路');
    flags.push(st.inSect ? '得时' : '失时');
    if (st.dignityBreakdown.peregrine) flags.push('游走');
    return `- ${st.nameZh}：${st.formattedDeg} ｜ ${st.house && st.angularity ? `第${st.house}宫(${ANGULARITY_ZH[st.angularity] ?? st.angularity})` : '宫位退化'} ｜ 尊贵分=${st.dignityBreakdown.total} (庙${st.dignityBreakdown.rulership}/旺${st.dignityBreakdown.exaltation}/三${st.dignityBreakdown.triplicity}/界${st.dignityBreakdown.term}/面${st.dignityBreakdown.face}/陷${st.dignityBreakdown.detriment + st.dignityBreakdown.fall}) ｜ ${flags.join('，')}`;
  }).join('\n');

  const schoolSection = formatSchoolGuidance(options?.schools, HORARY_SCHOOL_LABELS, copy.school);
  const digestLines = buildMethodSituationDigest('horary', data, question);

  const mirrors = data.significatorAntiscia;
  const mirrorLines = mirrors ? Object.entries(copy.mirrors).flatMap(([key, label]) =>
    mirrors[key as keyof typeof copy.mirrors].map(({ source, target, deviation }) =>
      `- ${label}：${PLANET_ZH[source]} → ${PLANET_ZH[target]}，偏差 ${deviation.toFixed(4)}°。`)) : [];

  const text = formatSections([
    { lines: [`【古典卜卦占星（William Lilly 体系）】\n起卦 UTC ${data.utcIso}；坐标 (${data.location.lat}, ${data.location.lon})；${data.houseSystem ? `${HOUSE_SYSTEM_ZH[data.houseSystem] ?? data.houseSystem}宫位制` : data.axisDegeneracyReason}；${data.sect === 'day' ? '日生盘' : '夜生盘'}。\n- 上升点：${data.asc?.formattedDeg ?? '退化'}（1宫主：${data.querentLord ? PLANET_ZH[data.querentLord] : '无'}）｜ 中天：${data.mc?.formattedDeg ?? '退化'}\n- 事体宫位：${data.quesitedHouseLabelZh}（事体主：${data.quesitedLord ? PLANET_ZH[data.quesitedLord] : '无'}${data.sameSignificatorFallbackToMoon ? '；同主星由月亮代领问卜者' : ''}）\n- 合根性：${data.radicality.reasonZh}`] },
    { lines: [data.houseSystemFallbackReason] },
    { title: '局势要点', lines: digestLines },
    { title: '审盘警示与月亮动向', lines: [
      ...(data.strictures.length ? bulletList(data.strictures.map(({ severity, messageZh }) => `[${severity === 'warning' ? '高警' : '提示'}] ${messageZh}`)) : ['- 盘面清澈有效。']),
      `- 月亮：${data.planets.moon.formattedDeg}${data.planets.moon.house ? `（第${data.planets.moon.house}宫）` : ''}｜ 空亡：${data.voidOfCourse.isVoid ? '是' : '否'}`,
      ...kvLines([['- 月亮上一出离相位', fmtMoonItem(data.moonFlow.lastAspect)],
        ['- 月亮下一入相位', fmtMoonItem(data.moonFlow.nextAspectBeforeSignExit)]]),
    ] },
    { title: '征象星成事与互容接纳', lines: [
      fmtAsp(data.significatorAspects.querentToQuesited, '1宫主 ↔ 事体主'),
      fmtAsp(data.significatorAspects.moonToQuesited, '月亮 ↔ 事体主'),
      fmtAsp(data.significatorAspects.moonToQuerent, '月亮 ↔ 1宫主'),
      ...kvLines([
        ['- 光线传递/收集', data.lightTransfers.map(({ descriptionZh }) => descriptionZh).join('；')],
        ['- 互容', data.mutualReceptions.map(({ descriptionZh }) => descriptionZh).join('；')],
        ['- 单向接纳', data.receptions.map(({ descriptionZh }) => descriptionZh).join('；')],
      ]),
    ] },
    { title: 'Lilly 映点与反映点', lines: mirrorLines },
    { title: '古典七星明细', lines: [planetLines] },
    { lines: [schoolSection] },
    { lines: [formatHoraryClassics(options?.includeClassics)] },
    { title: '任务', lines: [copy.task] },
    { title: '限制', lines: data.limitations },
    { lines: [`【问题】\n${question}`] },
  ]);
  return { text };
}
