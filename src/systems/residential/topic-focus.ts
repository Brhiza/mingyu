import { evaluateLinksForResidential } from './matrix';
import { isGenericOverviewOnly, stripNegatedClauses } from '../question-context';
import {
  BAZHAI_LUCKY_SET,
  starTimeliness,
} from '../xuankong/rules';
import { isXuankongOfficeScenario, resolveXuankongEvaluationYun, timelinessScore } from '../xuankong/flow-alerts';
import type { EvaluatedLinkDir, ResidentialLink, ResidentialLinksContext, XuanKongData } from './types';
import type { BazhaiCalculationData } from '../bazhai';

export type ResidentialScenario =
  | 'wealth'
  | 'career'
  | 'academic'
  | 'love'
  | 'health'
  | 'renovation'
  | 'family'
  | 'houseSelect';

export interface ResidentialTopicData extends ResidentialLinksContext {
  input?: { construction?: unknown };
  bazhai: BazhaiCalculationData | null;
  xuankong: XuanKongData | null;
  links: ResidentialLink[];
}

const SCENARIO_LABELS: Record<ResidentialScenario, string> = {
  wealth: '催财旺运',
  career: '事业办公',
  academic: '学业文昌',
  love: '感情桃花',
  health: '健康静养',
  renovation: '动土装修',
  family: '全家六亲',
  houseSelect: '择房选址',
};

const PLACEHOLDER_RE = /^(?:住宅资料|问题|原问题|追问)$/u;
const GENERIC_ONLY_RE = /^(?:(?:同组|异组)?如何解读[？?]?|(?:这?套?房子?|住宅|居家|整体|综合)?(?:风水|阳宅|合参|布局|太岁)?(?:与太岁)?(?:怎么看|怎么样|如何|好不好|吉凶)[？?]?)$/u;

export function resolveResidentialScenario(question: string): ResidentialScenario | null {
  const clean = question
    .trim()
    .replace(/\n*【(?:求测背景|求测人|现状与已知前提|期望目标与现实限制|补充背景|当前情况|当前状态|已知事实|期望结果|现实限制)】[\s\S]*$/u, '')
    .trim();
  if (!clean || PLACEHOLDER_RE.test(clean)) return null;
  const semantic = stripNegatedClauses(clean);
  if (!semantic.trim() || GENERIC_ONLY_RE.test(semantic) || isGenericOverviewOnly(semantic)) return null;

  if (/(?:健康|失眠|噩梦|睡眠|养病|病符|身体|老人房|儿童房|备孕|安胎|静养|养生|疗养|休养|康复|就医|生病|疼痛|亚健康|体质)/u.test(semantic)) return 'health';
  if (/(?:书房|文昌|考运|考试|考研|考公|升学|学业|读书|备考|专注|高考|中考|学习|论文)/u.test(semantic)) return 'academic';
  if (/(?:全家|家人|父母|长辈|子女|孩子|儿女|兄弟|六亲|长子|老父|老母|婆婆|夫妻同住|一家人)/u.test(semantic)) return 'family';
  if (/(?:桃花|姻缘|脱单|恋爱|感情|夫妻|婚姻|合婚|婚恋|人缘|伴侣|对象|相亲|复合)/u.test(semantic)) return 'love';
  if (/(?:财位|催财|招财|旺财|偏财|正财|财运|生意|营收|店铺|门店|求财|纳气|财禄|赚钱|理财|发财|副业|收入|投资)/u.test(semantic)) return 'wealth';
  if (/(?:事业|工作|办公|职场|升职|晋升|创业|公司|工位|写字楼|工作室|业务|决策|跳槽|求职|面试|升迁|开业)/u.test(semantic)) return 'career';
  if (/(?:择房|买房|租房|选房|选址|看房|换房|楼盘|户型)/u.test(semantic)) return 'houseSelect';
  if (/(?:搬家|入宅|乔迁|装修|改造|动土|门主灶|布局调整|厨卫|安床|改门)/u.test(semantic)) return 'renovation';
  return null;
}

function classifyLinkDirections(
  directions: EvaluatedLinkDir[],
  scenario: ResidentialScenario,
) {
  const safeList: Array<{ score: number; text: string }> = [];
  const remedyList: Array<{ score: number; text: string }> = [];
  const avoidList: string[] = [];

  for (const d of directions) {
    const { bothBazhaiLucky: bothBz, anyBazhaiLucky: anyBz, shanScore: shanS, xiangScore: xiangS,
      xkGood, pair, hasFive, hasTwo, riskLabels, hasFlowSha, hasHardSha: hasSha } = d;
    const isAnnualSha = d.annualTags.length > 0;
    const scenarioBonus =
      (scenario === 'wealth' && (xiangS >= 2 || d.zlRole.includes('零神') || d.ming === '生气' || d.house === '生气') ? 2 : 0)
      + (scenario === 'career' && (xiangS >= 2 || d.ming === '生气' || d.house === '延年') ? 2 : 0)
      + (scenario === 'health' && (shanS >= 2 || d.ming === '天医' || d.house === '天医') ? 2 : 0)
      + (scenario === 'academic' && ((pair?.kind === 'good' && pair.label.includes('文昌')) || d.ming === '生气' || d.ming === '伏位') ? 2 : 0)
      + (scenario === 'love' && (d.ming === '延年' || d.house === '延年' || d.shanStar === 9 || d.xiangStar === 9) ? 2 : 0);

    const xkBrief = `山${d.shanStar}向${d.xiangStar}`;
    const bzBrief = `命${d.ming}/宅${d.house}`;
    if (d.tier === 'safe') {
      safeList.push({
        score: shanS + xiangS + scenarioBonus,
        text: `${d.direction}方(${bzBrief}·${xkBrief}${d.zlRole.includes('零神') ? '·零神' : ''})`,
      });
    } else if (d.tier === 'avoid') {
      const shaDesc = riskLabels.join('+') || (hasFlowSha ? '流煞' : pair?.residentialLabel || d.annualTags.join('/') || '煞叠');
      avoidList.push(`${d.direction}方(${bzBrief}·${xkBrief}·${shaDesc}${isAnnualSha ? '/岁煞严忌动土' : ''})`);
    } else {
      const reason = hasFive || hasTwo
        ? `先以静金泄土化${riskLabels.join('/') || '五二煞'}`
        : hasSha
          ? `先调和${pair?.residentialLabel ?? '双星克战'}`
          : bothBz && xkGood && isAnnualSha
            ? '星宫皆吉但犯流年岁煞，仅宜静用严忌动土'
            : !anyBz
              ? xkGood ? '八宅双凶但玄空旺生，仅作采光辅助避久卧' : '八宅双凶且玄空未见旺生，避作卧床主位'
              : !xkGood
                ? '八宅占吉而玄空失令，重日常整洁少强催'
                : '人宅异组错位，门从宅、床桌朝向从命';
      const annualWarnTag = isAnnualSha && !(bothBz && xkGood && !hasSha) ? '·岁煞严忌动土' : '';
      remedyList.push({
        score: (anyBz ? 2 : 0) + (xkGood ? 2 : 0) + scenarioBonus - (hasFive || hasTwo ? 2 : 0) - (isAnnualSha ? 1 : 0),
        text: `${d.direction}方(${bzBrief}·${xkBrief}→${reason}${annualWarnTag})`,
      });
    }
  }

  safeList.sort((a, b) => b.score - a.score);
  remedyList.sort((a, b) => b.score - a.score);
  return {
    safe: safeList.map((x) => x.text),
    remedy: remedyList.map((x) => x.text),
    avoid: avoidList,
  };
}

/** 生成阳宅合参占事专轴（纯渲染期、绝不打总分）；空/通用/占位返回空串。 */
export function buildResidentialTopicFocus(data: ResidentialTopicData, question: string): string {
  const scenario = resolveResidentialScenario(question);
  if (!scenario) return '';

  const isOffice = isXuankongOfficeScenario(question);
  const lines: string[] = [`【阳宅合参占事专轴·${SCENARIO_LABELS[scenario]}】`];
  if (scenario === 'health') {
    lines.push('健康边界：坚持八宅与玄空分层并观、不打综合总分；以下仅作传统居住舒适度参考，非医疗诊断或治疗建议。');
  }

  if (!data.links.length) {
    if (data.bazhai && !data.xuankong) {
      const { mingPalaces, housePalaces } = data.bazhai;
      const lack = [!housePalaces.length && '坐向', !data.input?.construction && '建造年'].filter(Boolean).join('与');
      lines.push(`单层提示：当前仅排八宅层（缺${lack || '玄空所需资料'}未排玄空）。`);
      for (const entry of [...mingPalaces, ...housePalaces]) {
        const label = 'houseGua' in entry ? `${entry.sitMountain}山${entry.houseGua}宅` : `${entry.year ?? ''}${entry.year ? '年' : ''}${entry.gua}命`;
        const lucky = entry.starPalaces.filter(x => BAZHAI_LUCKY_SET.has(x.label)).map(x => `${x.direction}(${x.label})`);
        lines.push(`${label}四吉参考 ${lucky.join('、')}。`);
      }
    } else if (data.xuankong && !data.bazhai) {
      lines.push('单层提示：当前仅排玄空层（缺居住人命卦未排八宅）。');
      for (const c of data.xuankong.charts) {
        const evalYun = resolveXuankongEvaluationYun(data.xuankong.flow?.year.year) ?? c.period.yun;
        const good = c.palaces.filter(p => p.earth !== 5 && (timelinessScore(starTimeliness(p.mountain, evalYun)) > 0 || timelinessScore(starTimeliness(p.water, evalYun)) > 0))
          .map(p => `${p.direction}${p.name}(山${p.mountain}向${p.water})`);
        lines.push(`${c.period.yun}运${c.sitMountain}山${c.facingMountain}向按${evalYun}运旺生方 ${good.join('、') || '无'}。`);
      }
    }
    return lines.length > 1 ? lines.join('\n') : '';
  }

  for (const { link, evalDirs } of evaluateLinksForResidential(data)) {
    const { safe, remedy, avoid } = classifyLinkDirections(evalDirs, scenario);
    const scope = data.links.length > 1 ? `[${link.yun}运·${link.sitMountain}山${link.houseGua}宅·命${link.mingGua}] ` : '';
    lines.push(`${scope}双层共吉安全位：${safe.join('、') || '暂无纯净共吉位（改取下栏调和位）'}。`);
    lines.push(`${scope}冲突与调和位：${remedy.join('；') || '无'}。`);
    lines.push(`${scope}避忌位：${avoid.join('、') || '无'}（宜作储物/卫浴静压，严禁动土与${isOffice ? '核心工位' : '长期卧床'}）。`);
  }
  return lines.join('\n');
}
