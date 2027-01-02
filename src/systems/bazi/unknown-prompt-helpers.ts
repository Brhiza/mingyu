import type { z } from 'zod';
import type { baziIndependentInput } from '../../schemas/index';
import { chinaDstWindowAdvisory } from '../birth-time';
import { shichenLongitudeWindow } from '../shared/natal-boundary';
import { resolveBaziDayHour } from './pillars';
import { SHENG_MAP, type Wuxing } from '../ganzhi-foundation';
import { parseQuestionContext } from '../question-context';
import { formatCivilDateTime, formatCompactUtcOffset, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import { summarizeClimate } from './climate';
import { summarizeClimateDecision } from './climate-decision';
import { pillarLabels as labels, pillarPositions as positions } from './pillar-labels';
import { formatBaziShenshaHits, partitionBaziShensha } from './shensha';
import type { calculateUnknownBaziTime } from './unknown-time';
import { summarizeUsefulStrategy } from './useful-strategy';
import { selectedMingShen } from './rule-summary';

type Input = z.infer<typeof baziIndependentInput>;
export type UnknownBaziSource = Pick<Input, 'birth' | 'birthRange' | 'gender' | 'referenceTime' | 'timelineYear' | 'dailyRange' | 'rules'>;
export type UnknownBaziResult = Awaited<ReturnType<typeof calculateUnknownBaziTime>>;
export type UnknownBaziSegment = UnknownBaziResult['segments'][number];

const iso = (timestamp: number) => new Date(timestamp).toISOString();

export function formatTzWindow(startTs: number, endTs: number, timezone: number, includeEndNote = false, endTimezone = timezone): string {
  const s = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(startTs), timezone)).replace('T', ' ');
  const e = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(endTs), endTimezone)).replace('T', ' ');
  const tz = formatCompactUtcOffset(timezone);
  if (timezone !== endTimezone) {
    const endTz = formatCompactUtcOffset(endTimezone);
    return `${s} ${tz} 至 ${e} ${endTz}${includeEndNote ? '（终点不含）' : ''}`;
  }
  const span = s.endsWith(':00') && e.endsWith(':00')
    ? (s.slice(0, 10) === e.slice(0, 10) ? `${s.slice(0, 16)}–${e.slice(11, 16)}` : `${s.slice(0, 16)}–${e.slice(5, 16)}`)
    : `${s} 至 ${e}`;
  return `${span}（${tz}${includeEndNote ? '，终点不含' : ''}）`;
}

export function buildUnknownTopicAnchor(question: string, seg: UnknownBaziSegment, isMinor: boolean, isSingleSeg = false): string {
  const topic = parseQuestionContext(question).inferredTopic;
  if (isMinor && (topic === 'ganqing' || topic === 'caifu' || topic === 'shiye')) {
    return '';
  }
  const day = seg.pillars.day;
  const month = seg.pillars.month;
  if (isSingleSeg) {
    if (topic === 'ganqing') {
      const dhRels = seg.natalFacts.relations.filter((r) => r.positions.includes('day') && r.positions.includes('hour'));
      const relSummary = dhRels.length ? `时支「${seg.pillars.hour.zhi}」与日支见${dhRels.map((r) => r.name).join('·')}` : `时支「${seg.pillars.hour.zhi}」与日支无直接冲合刑害`;
      return `问事锚点（感情）：四柱已定（夫妻宫日支「${day.zhi}」坐${day.selfLifeStage}，${relSummary}），仅须核验出生是否确属本交界时窗（若从夜子时不换日流派则退回前一日柱）。`;
    }
    return '';
  }
  switch (topic) {
    case 'ganqing':
      return `问事锚点（感情）：夫妻宫日支「${day.zhi}」（坐${day.selfLifeStage}）及三柱已定；须考时核验时支是否对日支「${day.zhi}」构成冲/合/刑/害。`;
    case 'caifu':
      return `问事锚点（财运）：三柱财星与比劫底盘已定；须考时核验时柱是否透财/食伤泄秀或入财库。`;
    case 'shiye':
      return `问事锚点（事业）：月令提纲「${month.ganZhi}」与官印底盘已定；须考时核验时干是否透官杀/印绶成格。`;
    case 'guaishen':
      return `问事锚点（健康）：[传统五行取象参考，非医疗诊断] 三柱五行底盘已呈，须依候选时柱五行补缺增减与冲合定整体调衡。`;
    case 'academic':
      return `问事锚点（学业）：三柱印星与食伤底盘已定；须考时核验时柱是否透印星、见文昌或冲克印绶。`;
    default:
      return '';
  }
}

export function detectUnknownChinaDstNote(unknown: UnknownBaziResult, input: UnknownBaziSource): string {
  const note = input.birth && chinaDstWindowAdvisory(input.birth, unknown.source.shichen);
  return note ? `\n${note}` : '';
}

export function compactUsefulLine(seg: UnknownBaziSegment): string {
  const u = seg.usefulGod;
  const favSet = new Set(u.favorableWuxing);
  const unfavSet = new Set(u.unfavorableWuxing);
  const strategy = summarizeUsefulStrategy(seg.usefulStrategy);
  const remedyMatch = strategy.match(/病药候选([^；。]+)/);
  const passMatch = strategy.match(/通关([^；。]+)/);
  const passRaw = passMatch?.[1] ?? '';
  const validBridges: string[] = [];
  if (passRaw && !passRaw.startsWith('未见') && u.unfavorableWuxing.length > 0) {
    for (const part of passRaw.split(/[、；]/)) {
      const m = part.match(/^([木火土金水])([木火土金水])(?:相战)?候选([木火土金水])/);
      if (!m) continue;
      const left = m[1] as Wuxing;
      const right = m[2] as Wuxing;
      const bridge = m[3] as Wuxing;
      const validFlow = (SHENG_MAP[left] === bridge && SHENG_MAP[bridge] === right)
        || (SHENG_MAP[right] === bridge && SHENG_MAP[bridge] === left);
      if (validFlow && favSet.has(bridge!) && !unfavSet.has(bridge!)) {
        validBridges.push(bridge!);
      }
    }
  }
  const KE_MAP: Record<string, Wuxing> = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };
  const rawRemedyFirst = remedyMatch?.[1] && remedyMatch[1] !== '无' ? remedyMatch[1].split('、')[0] : '';
  const remedyFirst = rawRemedyFirst
    && u.unfavorableWuxing.length > 0
    && favSet.has(rawRemedyFirst as Wuxing)
    && !unfavSet.has(rawRemedyFirst as Wuxing)
    ? rawRemedyFirst
    : '';
  const remedyClashesTopFav = Boolean(remedyFirst && u.favorableWuxing[0] && KE_MAP[remedyFirst] === u.favorableWuxing[0]);
  const bridgeFirst = validBridges[0] && validBridges[0] !== remedyFirst ? `通关：${validBridges[0]}` : '';
  const extra = [
    remedyFirst
      ? (remedyClashesTopFav ? `扶抑参${remedyFirst}·润燥以${u.favorableWuxing[0]}为先` : `主药：${remedyFirst}`)
      : '',
    bridgeFirst,
  ].filter(Boolean).join('·');
  const usefulHeadline = ['偏弱', '身弱', '极弱'].includes(seg.strength.status) && u.useful === '食伤' && u.favorableWuxing[0] === '水'
    ? '扶抑印比(土金)·水先润燥'
    : `用${u.useful}`;
  return `${usefulHeadline}·喜${u.favorableWuxing.join('') || '调衡'}/忌${u.unfavorableWuxing.join('') || '无'}${extra ? `（${extra}）` : ''}`;
}

export function buildUnknownBoundaryClockHint(
  unknown: UnknownBaziResult,
  rules: UnknownBaziSource['rules'],
  shichen: UnknownBaziResult['source']['shichen'],
  range: UnknownBaziSource['birthRange'],
): string {
  if (!(unknown.possible.month.length > 1 || unknown.possible.day.length > 1)) return '';
  const solar = unknown.input.timeStandard === 'true-solar';
  const dayRule = `日柱、时柱按${solar ? '真太阳时' : '当地民用时间'}划分。`;
  if (rules?.solarTermMode === 'civil-day') return `交节按当地民用日换月，${dayRule}`;
  const termIdx = unknown.segments.findIndex((s, i) => i > 0 && s.pillars.month.ganZhi !== unknown.segments[i - 1]!.pillars.month.ganZhi);
  if (termIdx <= 0) return dayRule;
  const prevSeg = unknown.segments[termIdx - 1]!;
  const postSeg = unknown.segments[termIdx]!;
  const sourceTz = postSeg.timezone;
  const tz = formatCompactUtcOffset(sourceTz);
  const termTs = prevSeg.endTimestamp;
  const c = getCivilDateTimeAtFixedOffset(new Date(termTs), sourceTz);
  const termHHMM = `${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}`;
  if (solar) return `交节时刻按天文UTC绝对瞬时（当地 ${tz} ${termHHMM}），不随经度偏移，${dayRule}`;
  const win = shichenLongitudeWindow(termTs, sourceTz, c.hour, c.minute, c.second);
  const eotMin = win.eot;
  const civilMin = c.hour * 60 + c.minute + c.second / 60;
  const tst120Min = civilMin + eotMin;
  const prevOddHour = Math.floor((tst120Min - 60) / 120) * 2 + 1;
  // 交节后刚退入上一时辰的假设，年、月随交节瞬时，日、时随真太阳钟表。
  // 在 23 时分界前一秒取日时，避免把民用晚子日柱与上一日亥时拼在一起。
  const previousClock = new Date(termTs + Math.round((prevOddHour * 60 - civilMin) * 60_000) - 1_000);
  const previous = resolveBaziDayHour(getCivilDateTimeAtFixedOffset(previousClock, sourceTz), rules ?? {});
  const termLonLabel = win.west.label;
  const postWithPrevHour = `${postSeg.pillars.year.ganZhi} ${postSeg.pillars.month.ganZhi} ${previous.day} ${previous.hour[1]}时`;
  const dayZeroLonWin = !shichen && !range ? shichenLongitudeWindow(termTs, sourceTz, 23, 0, 0) : undefined;
  const dayCutLonWin = !shichen && !range ? shichenLongitudeWindow(termTs, sourceTz, 0, 0, 0) : undefined;
  const eastCutLonWin = !shichen && !range ? shichenLongitudeWindow(termTs, sourceTz, 22, 45, 0) : undefined;
  const dateLineNote = [win, dayZeroLonWin, dayCutLonWin, eastCutLonWin].some((w) => w?.crossesDateLine)
    ? '；换时经度跨国际日期变更线（±180°），须另核当地日界口径'
    : '';
  const mixedOffsetNote = unknown.segments.some((seg) => seg.timezone !== sourceTz)
    ? `（以下经度阈值按首交界时区 ${tz} 估算，其余偏移段另核）`
    : '';
  const eotClockNote = eotMin <= -5
    ? `受均时${eotMin.toFixed(0)}分影响，${sourceTz * 15 >= 0 ? `东经${sourceTz * 15}°` : `西经${Math.abs(sourceTz * 15)}°`} 约 ${String(Math.floor(23 + Math.abs(eotMin) / 60)).padStart(2, '0')}:${String(Math.round(Math.abs(eotMin) % 60)).padStart(2, '0')} 始入真太阳时23:00；`
    : '';
  const midNote = rules?.ziHourMode === 'split-zi'
    ? '；本盘早晚子分日，真太阳时 23:00 换入晚子，00:00 才换日。'
    : dayCutLonWin && dayZeroLonWin && eastCutLonWin ? `；${dayCutLonWin.west.label}以西00:00起可退回前一日柱；${dayZeroLonWin.west.label}以西民用23:00折真太阳时仍未满23:00；${dayZeroLonWin.west.label}–${eastCutLonWin.east.label.replace(/^(东经|西经)/u, (m) => (dayZeroLonWin.west.label.startsWith(m) ? '' : m))}之间民用22:45–23:00部分跨入23:00，${eastCutLonWin.east.label}以东则22:45起即满真太阳时23:00提前换入次日纪元（默认按23:00子初换次日，夜子时不换日流派除外）；${eotClockNote}` : '';
  return `交节时刻按天文UTC绝对瞬时（当地 ${tz} ${termHHMM}）（不随经度偏移；均时${eotMin >= 0 ? '+' : ''}${eotMin.toFixed(0)}分），下方${unknown.segments.length}分段按当地民用钟表（${tz}，未代扣均时差与经度差）切分，换算真太阳时须加减均时与经差；${termLonLabel}稍偏西交节后尚见「${postWithPrevHour}」，当前时辰东界约${win.east.label}${mixedOffsetNote}${dateLineNote}${midNote}${dayRule}`;
}

export function formatUnknownSpecials(seg: UnknownBaziSegment, isFull: boolean): string {
  return [
    seg.transformation && (isFull || seg.transformation.status === '成化')
      ? `化气${seg.transformation.pattern}（${seg.transformation.status}）` : '',
    seg.quzhi && (isFull || seg.quzhi.status === '条件成立')
      ? `曲直${seg.quzhi.route}（${seg.quzhi.status}）` : '',
    seg.conger && ((seg.conger.route && (isFull || seg.conger.status === '条件成立')) || seg.conger.competingWealth)
      ? (seg.conger.competingWealth ? `从财优先${seg.conger.competingWealth}` : `从儿${seg.conger.route}（${seg.conger.status}）`) : '',
    seg.extreme && (isFull || seg.extreme.status === '条件成立' || seg.extreme.status.startsWith('假从候选'))
      ? `${seg.extreme.candidate}（${seg.extreme.status}）` : '',
  ].filter(Boolean).join('；');
}

export function formatUnknownFullShenshaBlock(
  unknown: UnknownBaziResult,
  climateDetail: (id: string) => string,
  options?: { excludeRomantic?: boolean },
): string {
  const shensha = partitionBaziShensha(unknown.segments.map((segment) => segment.shensha));
  const climateSummary = (seg: UnknownBaziSegment) => `${summarizeClimate(seg.climate)}；${summarizeClimateDecision(seg.climateDecision)}`;
  const usefulSummary = (seg: UnknownBaziSegment) =>
    `${summarizeUsefulStrategy(seg.usefulStrategy)}；用神裁定${seg.usefulGod.incrementStatus}（主用${seg.usefulGod.useful}、喜${seg.usefulGod.favorableWuxing.join('、') || '随运平衡'}、忌${seg.usefulGod.unfavorableWuxing.join('、') || '随运避偏'}）`;
  const fullSegments = unknown.segments.map((segment, index) => {
    const pillarText = positions.map((position) => `${labels[position]}${segment.pillars[position].ganZhi}`).join('、');
    const relations = `；原局关系：${segment.natalFacts.relations.map((item) => `${item.positions.map((position) => labels[position]).join('、')}${item.name}${item.element ?? ''}`).join('、') || '未命中所列关系'}；调候说明：${segment.climate.candidates.map((item) => `${item.label}${climateDetail(item.id)}`).join('；') || '无'}`;
    const varying = [
      !unknown.commonMonthCommander ? `司权${segment.monthCommander.stem}` : '',
      !unknown.commonStrength ? `旺衰${segment.strength.status}` : '',
      !unknown.commonOrdinaryPattern ? `取格候选${segment.ordinaryPattern.candidate}` : '',
    ].filter(Boolean).join('；');
    const stemConditions = `格神月令${segment.patternEvidence.monthGate?.status ?? segment.patternEvidence.decision?.monthGate ?? '不适用'}；普通格局条件模型${segment.patternEvidence.decision?.status ?? '不适用'}；可参与透干${segment.patternEvidence.visible.filter((item) => item.effective).map((item) => `${labels[item.position]}${item.stem}${item.tenGod}`).join('、') || '无'}`;
    const shenshaDiff = formatBaziShenshaHits(shensha.differences[index], true, '无额外命中', options);
    return [
      `${index + 1}｜${iso(segment.startTimestamp)} 至 ${iso(segment.endTimestamp)}（终点不含）；当地 UTC${segment.timezone >= 0 ? '+' : ''}${segment.timezone}`,
      pillarText,
      selectedMingShen(segment.extraPalaces),
      `神煞${shenshaDiff}`,
      varying,
      formatUnknownSpecials(segment, true),
      `格向${segment.patternOverview.pattern}${segment.patternOverview.mode === 'special-first' ? `（${segment.patternOverview.source}）` : ''}`,
      stemConditions,
      climateSummary(segment),
      usefulSummary(segment),
    ].filter(Boolean).join('；') + relations;
  });
  const firstSeg = unknown.segments[0]!;
  const ruleText = options?.excludeRomantic ? firstSeg.shensha.rule.replace(/红鸾天喜、/gu, '') : firstSeg.shensha.rule;
  return `【各候选共同的神煞】\n${formatBaziShenshaHits(shensha.common, true, '没有共同命中项', options)}\n【候选时段：神煞仅列与共同项的差异】\n${fullSegments.join('\n')}\n${ruleText}\n${firstSeg.shensha.limitation}`;
}
