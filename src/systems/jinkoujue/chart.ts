import { inputError } from '../../core/domain-error-base';
import tables from './chart-data.json';
// 金口诀排盘：调用方保存最终地分，追问时按地分和时间核对，不记录随机过程。
import {
  EARTHLY_BRANCHES, HEAVENLY_STEMS, getBranchIndex, getBranchWuxing, getSeasonState, getStemWuxing,
  isChong, isKe, isSheng, getVoidBranches, getDivinationTime, getMonthLeaderByZhongqi,
} from '../calendar';
import { VALID_WUXING } from '../ganzhi-foundation';
import { formatJinkoujueMainLine, formatJinkoujueSummary, getJinkouPosition, relationPairs, getJinkouPositionRole, formatJinkoujuePositionPromptText, getJinkoujueElementRelation, getGuiShenOnDiFen, getJinkouNoblemanBranch, getYuanStemOnBranch } from './utils';
import { resolveNoblemanDayNight, type NoblemanDayNightSettings, type SunlightAt } from '../nobleman-day-night';
import { randomContext } from '../random';
import type { JinkoujueData, JinkoujueDivinationMethod, JinkoujueFourPosition, JinkoujueGuiRenTable, JinkoujueMovement, JinkoujuePositionName, JinkoujueYinYang } from './types';

const METHOD_LABELS: Record<JinkoujueDivinationMethod, string> = tables.METHOD_LABELS;

function assertMethod(method: JinkoujueDivinationMethod): void {
  if (!Object.prototype.hasOwnProperty.call(METHOD_LABELS, method)) {
    throw inputError(`未知的金口诀起课方式: ${method}`, 'jinkoujue.method');
  }
}

function getStemYinYang(stem: string): JinkoujueYinYang {
  const index = HEAVENLY_STEMS.indexOf(stem as (typeof HEAVENLY_STEMS)[number]);
  if (index < 0) {
    throw new Error(`无法识别天干“${stem}”的阴阳。`);
  }
  return index % 2 === 0 ? '阳' : '阴';
}

function getBranchYinYang(branch: string): JinkoujueYinYang {
  const index = getBranchIndex(branch);
  if (index < 0) {
    throw new Error(`无法识别地支“${branch}”的阴阳。`);
  }
  return index % 2 === 0 ? '阳' : '阴';
}

function getJiangOnDiFen(monthLeader: string, hourBranch: string, diFenBranch: string) {
  const monthLeaderIndex = getBranchIndex(monthLeader);
  const hourBranchIndex = getBranchIndex(hourBranch);
  const diFenIndex = getBranchIndex(diFenBranch);
  if (monthLeaderIndex < 0 || hourBranchIndex < 0 || diFenIndex < 0) {
    throw new Error('金口诀月将加时参数包含无效地支。');
  }
  return EARTHLY_BRANCHES[
    (monthLeaderIndex + diFenIndex - hourBranchIndex + EARTHLY_BRANCHES.length) %
      EARTHLY_BRANCHES.length
  ];
}



function buildPosition(params: {
  name: JinkoujuePositionName;
  branch: string;
  stem?: string;
  god?: string;
  element: string;
  elementBasis: JinkoujueFourPosition['elementBasis'];
  yinYang: JinkoujueYinYang;
  monthBranch: string;
  xunKong: string[];
}): JinkoujueFourPosition {
  if (!VALID_WUXING.has(params.element)) {
    throw new Error(
      `金口诀${params.name}五行数据缺失：${params.stem ? `天干${params.stem}` : `地支${params.branch}`}。`,
    );
  }
  const stemElement = params.stem ? getStemWuxing(params.stem) : undefined;
  const seasonState = getSeasonState(params.element, params.monthBranch);
  // 人元是地分上遁得的天干；地分旬空不等于人元干也落旬空。
  const isVoid = params.elementBasis !== '人元干' && params.xunKong.includes(params.branch);
  const support: string[] = [];
  const constraints: string[] = [];

  if (seasonState === '旺' || seasonState === '相') support.push(`月令${seasonState}`);
  if (seasonState === '休' || seasonState === '囚' || seasonState === '死') {
    constraints.push(`月令${seasonState}`);
  }
  if (isVoid) constraints.push('落日旬空');
  return {
    name: params.name,
    role: getJinkouPositionRole(params.name),
    branch: params.branch,
    stem: params.stem,
    stemElement,
    god: params.god,
    element: params.element,
    elementBasis: params.elementBasis,
    yinYang: params.yinYang,
    seasonState,
    isVoid,
    support,
    constraints,
    promptText: formatJinkoujuePositionPromptText({
      ...params,
      stemElement,
      seasonState,
      isVoid,
    }),
  };
}

type Positions = JinkoujueData['positions'];

/** 《六壬神课金口诀古本·月建旺相、月破休囚》以月建支核对发用。 */
export function getJinkoujueUseMonthState(position: JinkoujueFourPosition, monthBranch: string) {
  const { name, branch, seasonState } = position;
  const offset = (getBranchIndex(branch) - getBranchIndex(monthBranch) + EARTHLY_BRANCHES.length) % EARTHLY_BRANCHES.length;
  const monthJiangQi = name === '将神' && offset <= 2 ? (offset === 0 ? '旺' : '相') : null;
  const isMonthBreak = name !== '人元' && isChong(monthBranch, branch);
  return { monthBranch, branch, seasonState, monthJiangQi, isMonthBreak };
}

type YinYangRule = readonly [
  pattern: JinkoujueData['yinYangUse']['pattern'],
  use: JinkoujuePositionName | JinkoujueYinYang,
  rule: string,
];
const yinYangRules: readonly YinYangRule[] = [
  ['纯阳', '贵神', '纯阳反阴，以贵神为用'],
  ['三阳一阴', '阴', '三阳一阴，以唯一阴位为用'],
  ['二阴二阳', '将神', '二阴二阳，以将神为用'],
  ['三阴一阳', '阳', '三阴一阳，以唯一阳位为用'],
  ['纯阴', '将神', '纯阴反阳，以将神为用'],
];

function resolveYinYangUse(positions: Positions) {
  const members = Object.values(positions);
  const yinCount = members.filter((member) => member.yinYang === '阴').length;
  const [pattern, role, rule] = yinYangRules[yinCount];

  const usePosition = role === '阴' || role === '阳' ? members.find((member) => member.yinYang === role)!.name : role;
  const use = getJinkouPosition(positions, usePosition);
  if (!use) throw new Error(`金口诀阴阳发用找不到${usePosition}。`);
  return { pattern, yinCount, yangCount: 4 - yinCount, usePosition, rule, isVoid: use.isVoid };
}

const movementRules = [
  ['五动', '妻动', 'renYuan', 'diFen', '克'],
  ['五动', '官动', 'guiShen', 'renYuan', '克'],
  ['五动', '贼动', 'guiShen', 'jiangShen', '克'],
  ['五动', '财动', 'jiangShen', 'guiShen', '克'],
  ['五动', '鬼动', 'diFen', 'renYuan', '克'],
  ['三动', '父母动', 'diFen', 'renYuan', '生'],
  ['三动', '子孙动', 'renYuan', 'diFen', '生'],
  ['三动', '兄弟动', 'renYuan', 'diFen', '比和'],
] as const;

const movementMatches = { 克: isKe, 生: isSheng, 比和: (left: string, right: string) => left === right };

function buildMovements(positions: Positions): JinkoujueMovement[] {
  return movementRules.flatMap(([category, name, source, target, relation]) => {
    const from = positions[source];
    const to = positions[target];
    if (!movementMatches[relation](from.element, to.element)) return [];
    return [{
      category, name, from: from.name, to: to.name, relation,
      trigger: `${from.name}${from.element}${relation}${to.name}${to.element}`,
      source: `《六壬神课金口诀古本》“${category === '五动' ? '五动爻诵' : '三动'}”`,
    }];
  });
}

/**
 * 按四位实盘列出同五行的数量与位置。
 * 《六壬神课金口诀古本》卷上“入式歌解”对二木、二土、二金、二火、二水
 * 均结合神将、位次及生克举例，数量只作为比合条件。
 */
export function evaluateJinkoujueBihePoems(positions: Positions): string {
  const all = [positions.renYuan, positions.guiShen, positions.jiangShen, positions.diFen];
  const numerals = ['', '一', '二', '三', '四'];
  return ['木', '火', '土', '金', '水']
    .flatMap((element) => {
      const members = all.filter((position) => position.element === element);
      return members.length >= 2
        ? [
            `${element}见${numerals[members.length]}位（${members.map((position) => position.name).join('、')}）`,
          ]
        : [];
    })
    .join('；');
}

function resolveDiFenBranch(params: {
  method: JinkoujueDivinationMethod;
  branch?: string;
  number?: number;
  hourBranch: string;
  randomOutcome?: number;
}) {
  if (params.method === 'time') {
    return {
      branch: params.hourBranch,
      inputBase: getBranchIndex(params.hourBranch) + 1,
      inputBaseSource: '占时地支序数' as const,
      note: `时间起课以占时${params.hourBranch}为地分`,
    };
  }

  if (params.method === 'branch') {
    const branch = params.branch?.trim();
    if (!branch || !(EARTHLY_BRANCHES as readonly string[]).includes(branch)) {
      throw inputError('金口诀指定地分必须是子、丑、寅、卯、辰、巳、午、未、申、酉、戌、亥之一。', 'jinkoujue.branch');
    }
    const branchIndex = getBranchIndex(branch);
    return {
      branch,
      inputBase: branchIndex + 1,
      inputBaseSource: '指定地分' as const,
      note: `按所测方位或来意指定地分${branch}`,
    };
  }

  if (params.method === 'number') {
    const number = params.number;
    if (!Number.isSafeInteger(number) || !number || number < 1) {
      throw inputError('金口诀数字起课必须提供不小于 1 的安全整数。', 'jinkoujue.number');
    }
    const normalized = ((number - 1) % 12) + 1;
    const branch = EARTHLY_BRANCHES[normalized - 1];
    return {
      branch,
      inputBase: number,
      inputBaseSource: '用户数字' as const,
      note: `数字起课以${number}归一为${normalized}，对应地分${branch}`,
    };
  }

  const value = params.randomOutcome ?? randomContext().integer(12) + 1;
  if (!Number.isInteger(value) || value < 1 || value > 12) throw inputError('金口诀随机地分无效。', 'jinkoujue');
  const branch = EARTHLY_BRANCHES[value - 1];
  return {
    branch,
    inputBase: value,
    inputBaseSource: '随机数' as const,
    note: `随机起课抽得${value}，对应地分${branch}`,
  };
}

export function generateJinkoujue(params: NoblemanDayNightSettings & { sunlight?: SunlightAt; method: JinkoujueDivinationMethod; branch?: string; number?: number; customDate: Date; termReferenceDate?: Date; randomOutcome?: number; guiRenTable?: JinkoujueGuiRenTable }): JinkoujueData {
  const { method } = params;
  assertMethod(method);
  const guiRenTable: JinkoujueGuiRenTable = params.guiRenTable ?? 'jia-wu-geng-chou-wei';
  const clock = getDivinationTime(params.customDate), actual = params.termReferenceDate ? getDivinationTime(params.termReferenceDate) : clock;
  const { timestamp, timezoneOffsetMinutes } = clock;
  const ganzhi = { ...clock.ganzhi, year: actual.ganzhi.year, month: actual.ganzhi.month };
  const dayStem = ganzhi.day.charAt(0);
  const monthBranch = ganzhi.month.charAt(1);
  const hourBranch = ganzhi.hour.charAt(1);
  const actualTimestamp = params.termReferenceDate?.getTime() ?? timestamp;
  const { dayNight, basis, rule } = resolveNoblemanDayNight(actualTimestamp, hourBranch, params, params.sunlight);
  const monthLeader = getMonthLeaderByZhongqi(actualTimestamp);
  const noblemanBranch = getJinkouNoblemanBranch(dayStem, dayNight, guiRenTable);
  const xunKong = getVoidBranches(ganzhi.day);

  const diFenResolved = resolveDiFenBranch({ method, branch: params.branch, number: params.number, hourBranch, randomOutcome: params.randomOutcome });

  const jiangBranch = getJiangOnDiFen(monthLeader, hourBranch, diFenResolved.branch);
  const guiShenResolved = getGuiShenOnDiFen(noblemanBranch, diFenResolved.branch);
  const renYuanStem = getYuanStemOnBranch(dayStem, diFenResolved.branch);
  const jiangStem = getYuanStemOnBranch(dayStem, jiangBranch);
  const guiShenStem = getYuanStemOnBranch(dayStem, guiShenResolved.branch);
  const position = (details: Omit<Parameters<typeof buildPosition>[0], 'monthBranch' | 'xunKong'>) =>
    buildPosition({ ...details, monthBranch, xunKong });
  const { branch } = diFenResolved;
  const diFen = position({ name: '地分', branch, element: getBranchWuxing(branch),
    elementBasis: '地分支', yinYang: getBranchYinYang(branch) });
  const jiangShen = position({ name: '将神', branch: jiangBranch, stem: jiangStem,
    element: getBranchWuxing(jiangBranch), elementBasis: '月将支', yinYang: getBranchYinYang(jiangBranch) });
  const guiShen = position({ name: '贵神', branch: guiShenResolved.branch, stem: guiShenStem,
    god: guiShenResolved.god, element: guiShenResolved.element, elementBasis: '贵神本属', yinYang: guiShenResolved.yinYang });
  const renYuan = position({ name: '人元', branch, stem: renYuanStem, element: getStemWuxing(renYuanStem),
    elementBasis: '人元干', yinYang: getStemYinYang(renYuanStem) });

  const positions = { diFen, jiangShen, guiShen, renYuan };

  const yinYangUse = resolveYinYangUse(positions);
  const movements = buildMovements(positions);
  const relations = Object.fromEntries(relationPairs.map(([key, , from, to]) =>
    [key, getJinkoujueElementRelation(positions[from].element, positions[to].element)],
  )) as JinkoujueData['relations'];
  const usePosition = getJinkouPosition(positions, yinYangUse.usePosition);
  if (!usePosition) {
    throw new Error(`金口诀找不到发用位${yinYangUse.usePosition}。`);
  }
  const mainLine = formatJinkoujueMainLine(yinYangUse.rule, usePosition.promptText, positions, movements);

  const methodLabel = METHOD_LABELS[method];
  const focusSources = {
    贵神: [`${dayNight}贵人起${noblemanBranch}${guiShenResolved.direction}`, `排至地分${diFen.branch}得${guiShen.god}`,
      `贵神按本属${guiShenResolved.branch}${guiShenResolved.element}`],
    将神: [`月将${monthLeader}加占时${hourBranch}`, `地分${diFen.branch}上临${jiangShen.branch}`],
    人元: [`日干${dayStem}五子元遁`, `地分${diFen.branch}遁得${renYuan.stem}`],
    地分: [diFenResolved.note, `地分支五行${diFen.element}`],
  };
  return {
    method, methodLabel,
    ...(guiRenTable === 'jia-yang-wu-geng-niu' ? { guiRenTable } : {}),
    ganzhi, timestamp, timezoneOffsetMinutes,
    ...(params.termReferenceDate ? { termReferenceTimestamp: params.termReferenceDate.getTime() } : {}),
    ...basis,
    dayNight, monthLeader, divinationBranch: hourBranch, noblemanBranch, xunKong, diFenBranch: diFen.branch,
    positions, relations, yinYangUse, movements, mainLine, bihePoem: evaluateJinkoujueBihePoems(positions),
    calculation: {
      method, methodLabel, inputBase: diFenResolved.inputBase, inputBaseSource: diFenResolved.inputBaseSource,
      diFenNote: diFenResolved.note,
      monthLeaderRule: '按已交中气定月将',
      yuanDunRule: '五子元遁分别求人元、神干与将干',
      dayNightRule: rule ??
        '本次按卯至申昼占、酉至寅夜占的固定时支约定起贵人；《六壬神课金口诀·贵神治旦暮》以星没为旦、星出为暮。',
      noblemanRule: `${dayNight}贵人起${noblemanBranch}，从贵人起十二贵神排至地分${diFen.branch}`,
      noblemanDirection: guiShenResolved.direction,
      guiShenRule: `${guiShenResolved.direction}至地分得${guiShen.god}，贵神本属${guiShenResolved.stem}${guiShenResolved.branch}${guiShenResolved.element}`,
    },
    focusEvidence: Object.values(positions).map((member) => {
      const primary = member.name === yinYangUse.usePosition;
      return {
        target: member.promptText, role: primary ? '阴阳次第发用位' : member.role, level: primary ? '主证' : '辅证',
        evidence: focusSources[member.name],
        limitations: member.isVoid ? [`${member.name}支${member.branch}旬空`] : [],
      };
    }),
    summary: formatJinkoujueSummary(mainLine, positions, xunKong),
  };
}
