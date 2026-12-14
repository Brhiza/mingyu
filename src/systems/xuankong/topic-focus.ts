import { isGenericOverviewOnly, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import {
  earthSetForRole,
  formatPairLabel,
  isXuankongOfficeScenario,
  type XuankongData,
} from './flow-alerts';
import {
  computeAnnualFengShuiSha,
  evaluatePalaceFiveTwoSha,
  formatZhengLing,
  isGoodStarTime,
  starTimeliness,
} from './rules';

export type XuankongTopicScenario =
  | 'wealth'
  | 'career'
  | 'academic'
  | 'love'
  | 'health'
  | 'renovation'
  | 'houseSelect';

const SCENARIO_LABELS: Record<XuankongTopicScenario, string> = {
  wealth: '催财旺运',
  career: '事业办公',
  academic: '学业文昌',
  love: '感情桃花',
  health: '健康静养',
  renovation: '动土装修',
  houseSelect: '择房选址',
};

const PLACEHOLDER_RE = /^(?:住宅资料|问题|原问题|追问)$/u;
const GENERIC_ONLY_RE = /^(?:(?:这?套?房子?|住宅|居家|整体|综合)?(?:玄空|飞星|流年|流月|布局|太岁|风水)?(?:与太岁)?(?:怎么看|怎么样|如何|好不好|吉凶)[？?]?)$/u;

export function resolveXuankongScenario(question: string): XuankongTopicScenario | null {
  const clean = stripQuestionBackground(question);
  if (!clean || PLACEHOLDER_RE.test(clean)) return null;
  const semantic = stripNegatedClauses(clean);
  if (!semantic.trim() || GENERIC_ONLY_RE.test(semantic) || isGenericOverviewOnly(semantic)) return null;

  if (/(?:健康|失眠|噩梦|睡眠|养病|病符|身体|老人房|儿童房|备孕|安胎|静养|养生|疗养|休养|康复|就医|生病|疼痛|亚健康|体质)/u.test(semantic)) return 'health';
  if (/(?:书房|文昌|考运|考试|考研|考公|升学|学业|读书|备考|专注|高考|中考|学习|论文)/u.test(semantic)) return 'academic';
  if (/(?:桃花|姻缘|脱单|恋爱|感情|夫妻|婚姻|合婚|婚恋|人缘|伴侣|对象|相亲|复合)/u.test(semantic)) return 'love';
  if (/(?:财位|催财|招财|旺财|偏财|正财|财运|生意|营收|店铺|门店|求财|纳气|财禄|赚钱|理财|发财|副业|收入|投资)/u.test(semantic)) return 'wealth';
  if (/(?:事业|工作|办公|职场|升职|晋升|创业|公司|工位|写字楼|工作室|业务|决策|跳槽|求职|面试|升迁|开业)/u.test(semantic)) return 'career';
  if (/(?:动土|装修|修造|改造|敲墙|换顶|立向|开门|改门|入宅|搬家)/u.test(semantic)) return 'renovation';
  if (/(?:择房|买房|租房|选房|选址|看房|换房|楼盘|格局)/u.test(semantic)) return 'houseSelect';
  return null;
}

function formatChartTopicSummary(
  chart: XuankongData['charts'][number],
  index: number,
  totalCharts: number,
  scenario: XuankongTopicScenario,
  evalYun: number,
  flowYear: number | undefined,
  showMonthFlow: boolean,
  showDayFlow: boolean,
  isOffice: boolean,
): string[] {
  const prefix = totalCharts > 1 ? `候选${index + 1}(${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向)` : `${chart.period.yun}运${chart.sitMountain}山${chart.facingMountain}向`;
  const outer = chart.palaces.filter((p) => p.earth !== 5);
  const shanGood: string[] = [];
  const xiangGood: string[] = [];
  const specialPairs: string[] = [];
  const fiveTwoSha: string[] = [];
  const threeSevenSha: string[] = [];

  for (const p of outer) {
    const gongLabel = `${p.direction}${p.name}宫`;
    const mStar = showMonthFlow ? p.monthStar : undefined;
    const dStar = showDayFlow ? p.dayStar : undefined;
    const mTime = starTimeliness(p.mountain, evalYun);
    const wTime = starTimeliness(p.water, evalYun);
    const { pair, hasFive, hasTwo, riskLabels } = evaluatePalaceFiveTwoSha(
      { mountain: p.mountain, water: p.water, year: p.yearStar, month: mStar, day: dStar },
      evalYun,
      'short',
      { ignoreNineYunNatal: true },
    );
    const isSafe = !hasFive && !hasTwo && pair?.kind !== 'bad';
    if (isGoodStarTime(mTime) && isSafe) shanGood.push(`${gongLabel}(山${p.mountain}${mTime})`);
    if (isGoodStarTime(wTime) && isSafe) xiangGood.push(`${gongLabel}(向${p.water}${wTime})`);

    const pairKey = `${p.mountain}${p.water}`;
    if (pair && ((scenario === 'academic' && pair.label.includes('文昌')) || pair.kind === 'good' || pair.highRisk)) {
      specialPairs.push(`${gongLabel}[${formatPairLabel(pairKey, pair.label, isOffice)}]`);
    }

    const flowTags: string[] = [];
    if (p.yearStar === 5 || p.yearStar === 2) flowTags.push(`年${p.yearStar}`);
    if (mStar === 5 || mStar === 2) flowTags.push(`月${mStar}`);
    if (dStar === 5 || dStar === 2) flowTags.push(`日${dStar}`);
    if (hasFive || hasTwo || flowTags.length) {
      const detail = [...new Set([...flowTags, ...riskLabels])].join('+');
      fiveTwoSha.push(`${gongLabel}(${detail})`);
    }
    const tags37 = ([['年', p.yearStar], ['月', mStar], ['日', dStar]] as const)
      .flatMap(([layer, star]) => star === 3 || star === 7 ? [`${layer}${star}`] : []);
    if (tags37.length && (p.mountain === 3 || p.water === 3 || p.mountain === 7 || p.water === 7 || p.earth === 6 || p.earth === 7 || p.earth === 8)) {
      const tag37 = tags37.join('/');
      threeSevenSha.push(`${gongLabel}(${tag37}叠山${p.mountain}向${p.water})`);
    }
  }

  const zl = formatZhengLing(evalYun, false);
  const lingSet = earthSetForRole(evalYun, 'ling');
  const gates = chart.castleGate.candidates
    .filter((c) => c.classification !== '未成城门')
    .map((c) => `${c.role}${c.mountain}方(${c.gongName}${c.evidence.waterStar === evalYun ? '·当令可参' : evalYun !== chart.period.yun ? '·原运已退' : ''})`);
  const lingPalace = outer.find((p) => lingSet.has(p.earth));
  const lingWarn = lingPalace && (lingPalace.yearStar === 5 || lingPalace.water === 5 || (showMonthFlow && lingPalace.monthStar === 5) || (showDayFlow && lingPalace.dayStar === 5))
    ? '（零神宫叠五黄暂忌强水）'
    : '';

  const annualNote = flowYear !== undefined
    ? (() => {
        const a = computeAnnualFengShuiSha(flowYear);
        return `岁煞太岁${a.taiSui.direction}/岁破${a.suiPo.direction}/三煞${a.sanSha.direction}忌动土`;
      })()
    : '';

  const lines: string[] = [];
  const focusStarLine = scenario === 'health'
    ? `山星旺生(管丁健康)：${shanGood.join('、') || '外宫缺纯净旺山星'}；向星旺生(兼参)：${xiangGood.slice(0, 2).join('、') || '无'}。`
    : `向星旺生(管财事业)：${xiangGood.join('、') || '外宫缺纯净旺向星'}；山星旺生(管丁稳气)：${shanGood.join('、') || '无'}。`;
  lines.push(`${prefix}［${chart.formation}·按${evalYun}运论旺衰］：${focusStarLine}`);
  lines.push(`${prefix}正零照与城门：正神${zl.zheng}、零神${zl.ling}${lingWarn}、照神${zl.zhao}${gates.length ? `；城门${gates.join('、')}` : ''}${specialPairs.length ? `；关键双星：${specialPairs.slice(0, 3).join('、')}` : ''}。`);
  lines.push(`${prefix}流煞避忌红线：五黄/二黑叠临［${fiveTwoSha.join('、') || '未见'}］须静金泄土（铜器素白静置，严忌红黄火土与动土）；三碧/七赤交战［${threeSevenSha.join('、') || '未见'}］防口舌破耗${annualNote ? `；${annualNote}` : ''}。`);
  return lines;
}

/** 生成玄空占事专轴（纯渲染期、兼容多候选盘）；空/通用/占位返回空串。 */
export function buildXuankongTopicFocus(
  data: XuankongData,
  question: string,
  flowYun?: number,
  showMonthFlow = false,
  showDayFlow = false,
): string {
  const scenario = resolveXuankongScenario(question);
  if (!scenario) return '';

  const isOffice = isXuankongOfficeScenario(question);
  const flowYear = data.flow?.year.year;
  const lines: string[] = [`【玄空占事专轴·${SCENARIO_LABELS[scenario]}】`];

  if (scenario === 'health') {
    lines.push('健康边界：山星主丁与静养环境，以下仅作传统空间理气参考，不作医疗诊断或疗效承诺，身体不适须遵医嘱。');
  } else if (scenario === 'renovation') {
    lines.push('动土红线：凡五黄、二黑及流年太岁/岁破/三煞所临宫位严禁破土敲墙；旧宅大修换顶改门须重核元运立极。');
  }

  for (const [idx, chart] of data.charts.entries()) {
    const evalYun = flowYun ?? chart.period.yun;
    lines.push(...formatChartTopicSummary(chart, idx, data.charts.length, scenario, evalYun, flowYear, showMonthFlow, showDayFlow, isOffice));
  }
  return lines.join('\n');
}
