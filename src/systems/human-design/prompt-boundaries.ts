import reference from './data/human-design-reference.json';
import { formatPromptInstant } from '../shared/fixed-offset-time';
import { chinaDstAdvisory } from '../birth-time';
import {
  CENTERS_META,
  PHS_COLORS,
  RAVE_MANDALA_START_DEG,
  TONE_WIDTH_DEG,
  type CenterId,
} from './constants';
import type { HumanDesignData } from '../human-design';

export function formatHdUtc(iso: string, tzOpts?: { timezone?: number; timeZoneId?: string }): string {
  return formatPromptInstant(iso, tzOpts);
}

export const centerName = (id: CenterId) => (id === 'g' ? '自我与方向（G）中心' : CENTERS_META[id].nameZh);
export const centerList = (ids: CenterId[]) => ids.map(centerName).join('、') || '无';
export const zhOnly = (label: string) => label.replace(/（[A-Za-z][A-Za-z &/-]*）/g, '');

export function buildHdPrecisionAndDisclaimerLines(data: HumanDesignData, question: string): string[] {
  const { variables } = data;
  const LINE_WIDTH_DEG = 0.9375;
  const COLOR_WIDTH_DEG = 0.15625;
  const HALF_COLOR_DEG = COLOR_WIDTH_DEG / 2;
  const TONE_THRESHOLD_DEG = TONE_WIDTH_DEG * 0.5;
  let hasSubMinuteToneFlip = false;
  let hasHourToneFlip = false;
  const nearBoundaryActs = [
    ...data.personality.map((a) => ({ ...a, side: 'P' as const })),
    ...data.design.map((a) => ({ ...a, side: 'D' as const })),
  ]
    .filter((a) => ['sun', 'moon', 'north_node'].includes(a.body))
    .flatMap((a) => {
      const mandalaLon = ((a.lon - RAVE_MANDALA_START_DEG) % 360 + 360) % 360;
      const inLine = mandalaLon % LINE_WIDTH_DEG;
      const lineDist = Math.min(inLine, LINE_WIDTH_DEG - inLine);
      const alerts: string[] = [];
      if (lineDist <= 0.15) {
        const moonMinsNote = a.body === 'moon'
          ? `·约${Math.max(1, Math.round((lineDist / 13.176) * 1440))}分钟可换爻`
          : '';
        alerts.push(`${a.side === 'P' ? '黑' : '红'}${a.nameZh}${a.gateLine}(距爻界${lineDist.toFixed(2)}°${moonMinsNote})`);
      }
      if (a.body === 'sun' || a.body === 'north_node') {
        const inColor = mandalaLon % COLOR_WIDTH_DEG;
        const lrMidDist = Math.abs(inColor - HALF_COLOR_DEG);
        const colorBoundaryDist = Math.min(inColor, COLOR_WIDTH_DEG - inColor);
        const flipDist = Math.min(lrMidDist, colorBoundaryDist);
        if (flipDist <= TONE_THRESHOLD_DEG) {
          const idxMap = { P: { sun: 1, north_node: 2 }, D: { sun: 5, north_node: 6 } } as const;
          const flipPos = idxMap[a.side][a.body];
          const curDir = variables.code[flipPos];
          const flippedDir = curDir === 'L' ? 'R' : 'L';
          const flippedCode = `${variables.code.slice(0, flipPos)}${flippedDir}${variables.code.slice(flipPos + 1)}`;
          const varKeyMap = {
            P: { sun: 'motivation', north_node: 'perspective' },
            D: { sun: 'determination', north_node: 'environment' },
          } as const;
          const varKey = varKeyMap[a.side][a.body];
          const varName = a.side === 'P'
            ? (a.body === 'sun' ? '动机' : '视角')
            : (a.body === 'sun' ? '消化' : '环境');
          const boundaryKind = lrMidDist <= colorBoundaryDist ? 'T3↔T4半区界' : '色界T6↔T1';
          let colorFlipNote = '';
          if (boundaryKind === '色界T6↔T1') {
            const curColor = variables[varKey].color;
            const adjColor = inColor < COLOR_WIDTH_DEG - inColor ? ((curColor + 4) % 6) + 1 : (curColor % 6) + 1;
            const palette = PHS_COLORS[varKey] ?? [];
            const curColorName = zhOnly(palette[curColor] ?? variables[varKey].colorNameZh);
            const adjColorName = zhOnly(palette[adjColor] ?? '');
            colorFlipNote = `，且${varName}色位同步翻转C${curColor}${curColorName}↔C${adjColor}${adjColorName}`;
          }
          const timeMarginHint = a.body === 'sun'
            ? (() => {
                const secs = Math.max(1, Math.round((flipDist / 0.9856) * 86400));
                if (secs < 120) hasSubMinuteToneFlip = true;
                return secs < 120 ? `约${secs}秒微差` : `约${Math.round(secs / 60)}分钟微差`;
              })()
            : (() => {
                hasHourToneFlip = true;
                const hrs = Math.max(0.5, (flipDist / 0.053) * 24);
                return `按均速折合约${hrs.toFixed(1)}小时微差(真交点驻留期更慢)`;
              })();
          const flipText = a.body === 'sun'
            ? `${timeMarginHint}可翻转为${flippedCode}${colorFlipNote}`
            : `单看交点${timeMarginHint}可跨界，但须按真实出生时刻联动太阳/地球重算（实际不可孤立翻转为${flippedCode}）${colorFlipNote}`;
          alerts.push(`${a.side === 'P' ? '黑' : '红'}${a.nameZh}[${varName}](距Tone ${boundaryKind} 仅 ${flipDist.toFixed(4)}°·${flipText})`);
        }
      }
      return alerts;
    });

  const boundaryScaleNote = [
    hasSubMinuteToneFlip ? '含太阳亚分钟级Tone临界，须精确到分钟/秒级核验' : '',
    hasHourToneFlip ? '含交点小时级Tone临界' : '',
  ].filter(Boolean).join('；');
  const hasSunEarthLineFlip = nearBoundaryActs.some((a) => (a.startsWith('黑太阳') || a.startsWith('红太阳')) && a.includes('距爻界'));
  const archStableNote = nearBoundaryActs.length && !hasSunEarthLineFlip
    ? '核心类型、人生角色、内在权威、已定义通道与开放中心结构稳定不变，仅局部箭态/细微爻线作双态并列参考'
    : '';
  const asksVariables = /(?:变量|箭头|PHS|饮食|消化|环境|动机|视角|色调|Tone)/iu.test(question);

  const lines: string[] = [
    `- 精密边界与排盘基准（人类图按地心UTC排盘，不受真太阳时或出生地经度影响）：月亮色调(Tone)约每2.8分钟切换，太阳/地球色调约每37–39分钟切换，南北交点色调约每4–12+小时切换${boundaryScaleNote ? `（${boundaryScaleNote}）` : ''}。`,
  ];
  if (nearBoundaryActs.length) {
    const label = !hasSunEarthLineFlip && !asksVariables
      ? '附注（内部边界核校参数，面向用户回复严禁直抄小数度数与T/C编码，仅提示细微项须核对准确分钟）'
      : '⚠️ 临界提示（内部边界核校参数，面向用户回复严禁直抄小数度数与T/C编码，仅大白话说明临界边界）';
    lines.push(`- ${label}：${archStableNote ? `${archStableNote}：` : ''}`);
    for (const item of nearBoundaryActs.slice(0, 4)) {
      lines.push(`  - ${item}`);
    }
  }
  lines.push('- 体系声明：头脑与动机仅作觉察、严禁越过内在权威发起；本报告及 PHS 饮食、环境与心理动向提示仅作体系参考，非医疗、精神科临床诊断或营养处方。');
  return lines;
}

export function buildHdDstAdvisory(data: HumanDesignData): string {
  const { timezone, timeZoneId } = data.input.birth;
  return chinaDstAdvisory({
    year: data.input.birth.year,
    month: data.input.birth.month,
    day: data.input.birth.day,
    hour: data.input.birth.hour,
    minute: data.input.birth.minute ?? 0,
    timezone,
    timeZoneId,
  })
    ? '\n⚠️ 出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未扣减1h），若为夏令时钟表，交界闸门爻位须按减1小时核校。'
    : '';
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
