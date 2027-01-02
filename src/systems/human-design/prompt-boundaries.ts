import reference from './data/human-design-reference.json';
import { formatSkyInstant } from '../shared/sky-clock';
import { chinaDstAdvisory } from '../birth-time';
import { formatOrb } from '../astronomy/circle-math';
import { OUTER_END_MS, OUTER_START_MS } from '../astronomy/outer-planet-index';
import { timestampToJulianDay } from '../shared/julian-day';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { longitudeToGateSubstructure, solveDesignJulianDay } from './bodygraph';
import { axisLongitude, axisSource } from './birth-sensitivity';
import {
  CENTERS_META,
  PHS_COLORS,
  PLANET_META,
  AUTHORITY_META,
  DEFINITION_META,
  TYPE_META,
  type CenterId,
  type HdBodyKey,
} from './constants';
import type { HumanDesignData } from '../human-design';

function solveNearestLineShiftSeconds(
  birthMs: number,
  side: 'personality' | 'design',
  body: HdBodyKey,
  nodeType: 'true_node' | 'mean_node',
  currentGateLine: string,
): number | null {
  const maxSec = 86_400;
  const source = axisSource(body, nodeType);
  const gateLineAt = (sec: number) => {
    const ms = birthMs + sec * 1000;
    if (ms < OUTER_START_MS || ms > OUTER_END_MS) return null;
    const jd = timestampToJulianDay(ms);
    const evalJd = side === 'design' ? solveDesignJulianDay(jd, embeddedEphemeris.longitude('sun', jd), embeddedEphemeris).designJdUt : jd;
    const lon = axisLongitude(body, embeddedEphemeris.longitude(source, evalJd));
    return longitudeToGateSubstructure(lon).gateLine;
  };
  let best: number | null = null;
  for (const dir of [-1, 1] as const) {
    let lo = 0;
    for (let step = 300; lo < maxSec; step = Math.min(maxSec, step * 2)) {
      const val = gateLineAt(dir * step);
      if (val === null) break;
      if (val === currentGateLine) {
        lo = step;
        if (step >= maxSec) break;
        continue;
      }
      let left = lo, right = step;
      while (right - left > 1) {
        const mid = Math.floor((left + right) / 2);
        const mv = gateLineAt(dir * mid);
        if (mv === null) break;
        if (mv === currentGateLine) left = mid;
        else right = mid;
      }
      const signed = dir * right;
      if (best === null || Math.abs(signed) < Math.abs(best)) best = signed;
      break;
    }
  }
  return best;
}

export function formatHdUtc(iso: string, tzOpts?: { timezone?: number; timeZoneId?: string }): string {
  return formatSkyInstant(iso, tzOpts);
}

export const centerName = (id: CenterId) => (id === 'g' ? '自我与方向（G）中心' : CENTERS_META[id].nameZh);
export const centerList = (ids: CenterId[]) => ids.map(centerName).join('、') || '无';
export const zhOnly = (label: string) => label.replace(/（[A-Za-z][A-Za-z &/-]*）/g, '');

const variableNames = { motivation: '动机', perspective: '视角', determination: '消化', environment: '环境' };
const sideLabel = { personality: '黑', design: '红' };

function sampleNotes(chart: Pick<HumanDesignData, 'birthSensitivity' | 'type' | 'profile' | 'authority' | 'definition'>, prefix: string) {
  const { samples, natalVariablesCode } = chart.birthSensitivity;
  return samples.flatMap(sample => {
    const diff = [
      ...sample.changedLines.map(({ side, body, from, to }) => `${sideLabel[side]}${PLANET_META[body].nameZh}${from}→${to}`),
      sample.addedChannels.length && `新增通道${sample.addedChannels.join('、')}`,
      sample.removedChannels.length && `失去通道${sample.removedChannels.join('、')}`,
      sample.addedCenters.length && `新增定义${centerList(sample.addedCenters)}`,
      sample.removedCenters.length && `转为未定义${centerList(sample.removedCenters)}`,
      sample.type !== chart.type.id && `类型转为${TYPE_META[sample.type].nameZh}`,
      sample.authority !== chart.authority.id && `内在权威转为${AUTHORITY_META[sample.authority].nameZh}`,
      sample.definition !== chart.definition.id && `定义转为${DEFINITION_META[sample.definition].nameZh}`,
      sample.profile !== chart.profile.code && `人生角色转为${sample.profile}`,
      ...sample.changedVariables.map(({ key, color, tone }) => `${variableNames[key]}转为C${color}T${tone}`),
      sample.variablesCode !== natalVariablesCode && `四箭头${natalVariablesCode}→${sample.variablesCode}`,
    ].filter(Boolean);
    const start = Math.abs(sample.firstSecond), end = Math.abs(sample.lastSecond);
    const time = `${sample.firstSecond < 0 ? '提前' : '推后'}${start}${start === end ? '' : '至' + end}秒`;
    return diff.length ? [`- 出生时间复核（${prefix}假设${time}）：${diff.join('，')}。仅作对照，不并入原盘。`] : [];
  });
}

export function buildHdPrecisionAndDisclaimerLines(data: HumanDesignData, question: string): string[] {
  const { variables, birthSensitivity } = data;
  const checks = [
    ...sampleNotes(data, data.composite ? '命主一' : ''),
    ...(data.composite ? sampleNotes(data.composite.person2, '命主二') : []),
  ];
  const alerts: string[] = [];
  let nearSunLine = false;
  const birthMs = parseIsoTimestamp(data.basis.natalUtcIso);
  const nodeType = data.basis.nodeModel === 'mean' ? 'mean_node' : 'true_node';
  for (const side of ['personality', 'design'] as const) {
    for (const { body, lineDistance, arrow } of birthSensitivity[side]) {
      const activation = data[side].find(a => a.body === body)!;
      const name = sideLabel[side] + activation.nameZh;
      if (lineDistance <= 0.15) {
        if (body === 'sun') nearSunLine = true;
        const shiftSec = Number.isFinite(birthMs)
          ? solveNearestLineShiftSeconds(birthMs, side, body, nodeType, activation.gateLine)
          : null;
        const shiftNote = shiftSec === null
          ? '±24h内未跨爻'
          : `${shiftSec < 0 ? '提前' : '推后'}${Math.abs(shiftSec)}秒跨爻`;
        alerts.push(`${name}${activation.gateLine}(距爻界${formatOrb(lineDistance, 4)}°·${shiftNote})`);
      }
      if (!arrow) continue;
      const key = side === 'personality'
        ? (body === 'sun' ? 'motivation' : 'perspective')
        : (body === 'sun' ? 'determination' : 'environment');
      const { color, colorNameZh } = variables[key];
      const adjacent = (color - 1 + arrow.colorStep + 6) % 6 + 1;
      const boundary = arrow.colorStep ? '色界T6↔T1' : 'T3↔T4半区界';
      const colorNote = arrow.colorStep
        ? `，若越过此界，色位同步翻转C${color}${zhOnly(colorNameZh)}↔C${adjacent}${zhOnly(PHS_COLORS[key][adjacent])}`
        : '';
      alerts.push(`${name}[${variableNames[key]}](距Tone ${boundary} 仅 ${formatOrb(arrow.distance, 4)}°${colorNote})`);
    }
  }
  const asksVariables = /(?:变量|箭头|PHS|饮食|消化|环境|动机|视角|色调|Tone)/iu.test(question);
  const lines = [
    '- 精密边界与排盘基准（人类图按地心UTC排盘，不受真太阳时或出生地经度影响）：出生前后各5分钟按太阳回溯88°，依据星历弧段细分至整秒，列出与出生盘不同的区间（含两端）。核对两组各13星闸门爻位、通道、中心、类型、权威、角色和四箭头色调，不判读亚秒变化。',
    ...checks,
  ];
  if (alerts.length) {
    const label = nearSunLine || asksVariables ? '⚠️ 临界提示' : '附注';
    lines.push(`- ${label}（内部边界核校参数，${data.composite ? '仅列命主一，' : ''}角距不代表切换时间，回复时请用白话说明）：`);
    for (const alert of alerts) lines.push(`  - ${alert}`);
  }
  lines.push('- 体系声明：头脑与动机仅作觉察、严禁越过内在权威发起；本报告及 PHS 饮食、环境与心理动向提示仅作体系参考，非医疗、精神科临床诊断或营养处方。');
  return lines;
}

export function buildHdDstAdvisory(data: HumanDesignData): string {
  const { birth, birth2 } = data.input;
  return [birth, birth2].map((person, index) => {
    if (!person) return '';
    const notice = chinaDstAdvisory({ ...person, minute: person.minute ?? 0 },
      '出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未扣减1h），若为夏令时钟表，交界闸门爻位须按减1小时核校。');
    const label = birth2 ? (index === 0 ? '命主一：' : '命主二：') : '';
    return notice ? `\n⚠️ ${label}${notice}` : '';
  }).join('');
}

export function buildVariableArrowsLine(variables: HumanDesignData['variables']): string {
  const TONE_LABELS: Record<number, string> = { 1: '嗅觉', 2: '味觉', 3: '视觉', 4: '冥想', 5: '感受', 6: '触觉' };
  const PHS_DIM_HINTS: Record<string, Record<number, readonly [string, string]>> = {
    determination: {
      1: ['交替进食', '连续单食'], 2: ['开放尝试', '固定精选'], 3: ['热食温饮', '冷食冷饮'],
      4: ['静谧稳态进食', '高刺激稳态进食'], 5: ['高声频交流氛围', '低频安静氛围'], 6: ['日照光线进食', '夜间低光进食'],
    },
    environment: {
      1: ['聚光独室(Cave)', '出入可控(Cave)'], 2: ['主动选市', '顺应流动'],
      3: ['湿润温热厨房', '干燥凉爽厨房'], 4: ['攀登制高视野', '安居高地借景'],
      5: ['狭谷深耕交流', '宽谷自然接纳'], 6: ['主动跨界岸线', '观察界限海岸'],
    },
    perspective: {
      1: ['主动聚焦生存(防生存移向欲望)', '全景察觉生存(防生存移向欲望)'], 2: ['策略式可能性(防可能性移向概率)', '自由可能性(防可能性移向概率)'],
      3: ['定位权责(防权力移向个人)', '察觉权力流动(防权力移向个人)'], 4: ['锁定所欲(防欲望移向生存)', '等待显现所欲(防欲望移向生存)'],
      5: ['测算概率(防概率移向可能性)', '随顺趋势概率(防概率移向可能性)'], 6: ['主观切入视角(防个人移向权力)', '客观游离视角(防个人移向权力)'],
    },
    motivation: {
      1: ['策略研判(防恐惧移向需求·仅头脑觉察勿越权威发起)', '自在探究(防恐惧移向需求·仅头脑觉察勿越权威发起)'],
      2: ['聚焦盼望(防希望移向内疚·仅头脑觉察勿越权威发起)', '随顺期望(防希望移向内疚·仅头脑觉察勿越权威发起)'],
      3: ['主动推动欲望(防欲望移向纯真·仅头脑觉察勿越权威发起)', '允许水到渠成(防欲望移向纯真·仅头脑觉察勿越权威发起)'],
      4: ['抓重点所需(防需求移向恐惧·仅头脑觉察勿越权威发起)', '回应外界所需(防需求移向恐惧·仅头脑觉察勿越权威发起)'],
      5: ['策略修补改进(防内疚移向希望·仅头脑觉察勿越权威发起)', '顺缘分担(防内疚移向希望·仅头脑觉察勿越权威发起)'],
      6: ['主动观察(防纯真移向欲望·仅头脑觉察勿越权威发起)', '无预设观照(防纯真移向欲望·仅头脑觉察勿越权威发起)'],
    },
  };
  return Object.entries(reference.variables).map(([key, label]) => {
    const { direction, colorNameZh, color, tone } = variables[key as keyof typeof reference.variables];
    const toneName = TONE_LABELS[tone] ?? '';
    const pair = PHS_DIM_HINTS[key]?.[color];
    const dirMeaning = pair ? (direction === 'L' ? pair[0] : pair[1]) : (direction === 'L' ? '策略主动' : '外围接纳');
    return `${label} ${direction === 'L' ? '左' : '右'}／${zhOnly(colorNameZh)}（C${color}·T${tone}${toneName}·${dirMeaning}）`;
  }).join('｜');
}
