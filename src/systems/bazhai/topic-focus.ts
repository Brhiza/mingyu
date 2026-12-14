import { bazhaiScopes } from './three-essentials';
import type { BazhaiCalculationData } from '../bazhai';
import { isGenericOverviewOnly, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { guaGroup, trigramProfiles } from './foundation';

export type BazhaiTopicScenario =
  | 'career'
  | 'wealth'
  | 'love'
  | 'academic'
  | 'health'
  | 'renovation'
  | 'family'
  | 'houseSelect';

interface ScenarioConfig {
  label: string;
  starOrder: readonly string[];
  guidance: string;
}

const SCENARIO_CONFIG: Record<BazhaiTopicScenario, ScenarioConfig> = {
  career: {
    label: '事业办公',
    starOrder: ['生气', '延年', '天医', '伏位'],
    guidance: '生气利开拓晋升，延年主协作掌权',
  },
  wealth: {
    label: '催财旺运',
    starOrder: ['生气', '天医', '延年', '伏位'],
    guidance: '生气催生财源，天医、延年稳健聚财',
  },
  love: {
    label: '感情桃花',
    starOrder: ['延年', '生气', '天医', '伏位'],
    guidance: '延年主婚恋和合，生气助缘分流动，忌居六煞五鬼',
  },
  academic: {
    label: '学业文昌',
    starOrder: ['生气', '伏位', '延年', '天医'],
    guidance: '八宅取生气启迪、伏位静神定气以安书桌',
  },
  health: {
    label: '健康静养',
    starOrder: ['天医', '延年', '伏位', '生气'],
    guidance: '天医利安顿休养、延年平稳作息（仅作传统居家舒适参考，非医疗诊断或建议）',
  },
  renovation: {
    label: '搬家装修',
    starOrder: ['生气', '延年', '天医', '伏位'],
    guidance: '门床桌取四吉、厨卫收纳压四凶；动工重门主灶逐层核位',
  },
  family: {
    label: '全家六亲',
    starOrder: ['延年', '天医', '生气', '伏位'],
    guidance: '依八卦六亲归宫分看长幼各房（乾父坤母震巽长、坎离中、艮兑少）',
  },
  houseSelect: {
    label: '择房选址',
    starOrder: ['生气', '延年', '天医', '伏位'],
    guidance: '先定东西四命宅同异组，再核主吉星宫生克是否得势',
  },
};

const PLACEHOLDER_RE = /^(?:住宅资料|问题|原问题|追问)$/u;
const GENERIC_ONLY_RE = /^(?:(?:同组|异组)?如何解读[？?]?|(?:这?套?房子?|住宅|居家|整体|综合)?(?:布局|太岁|风水)?(?:与太岁)?(?:怎么看|怎么样|如何|好不好|分析一下)[？?]?)$/u;

export function resolveBazhaiScenario(question: string): BazhaiTopicScenario | null {
  const clean = question
    .trim()
    .replace(/\n*【(?:求测背景|求测人|现状与已知前提|期望目标与现实限制|补充背景|当前情况|当前状态|已知事实|期望结果|现实限制)】[\s\S]*$/u, '')
    .trim();
  if (!clean || PLACEHOLDER_RE.test(clean)) return null;
  const semantic = stripNegatedClauses(clean);
  if (!semantic.trim() || GENERIC_ONLY_RE.test(semantic) || isGenericOverviewOnly(semantic)) return null;

  if (/(?:健康|失眠|噩梦|睡眠|养病|身体|老人房|静养|养生|体质|康复|休养|卧床|安胎|就医|生病|疼痛|亚健康)/u.test(semantic)) return 'health';
  if (/(?:书房|文昌|考运|考试|考研|考公|升学|学业|读书|备考|专注|学习|高考|中考|论文)/u.test(semantic)) return 'academic';
  if (/(?:全家|家人|父母|长辈|子女|孩子|儿女|兄弟|六亲|长子|老父|老母|婆婆|夫妻同住|一家人)/u.test(semantic)) return 'family';
  if (/(?:桃花|姻缘|脱单|恋爱|感情|夫妻|婚姻|合婚|婚恋|伴侣|对象|相亲|复合)/u.test(semantic)) return 'love';
  if (/(?:财位|催财|招财|旺财|偏财|正财|财运|生意|营收|店铺|门店|求财|投资|赚钱|理财|发财|副业|收入)/u.test(semantic)) return 'wealth';
  if (/(?:事业|工作|办公|职场|升职|晋升|创业|开业|公司|工位|写字楼|工作室|老板|跳槽|求职|面试|升迁)/u.test(semantic)) return 'career';
  if (/(?:择房|买房|租房|选房|选址|看房|换房|买哪套|楼盘|户型选择)/u.test(semantic)) return 'houseSelect';
  if (/(?:搬家|入宅|乔迁|装修|改造|动土|门主灶|布局调整|厨卫|安床)/u.test(semantic)) return 'renovation';
  return null;
}

type StarPalaceItem = BazhaiCalculationData['mingPalaces'][number]['starPalaces'][number];

function strengthNote(item: StarPalaceItem, isBad: boolean): string {
  if (isBad) {
    if (item.relation === '宫克星') return '宫克减凶';
    if (item.relation === '宫生星' || item.relation === '星与宫比和') return `${item.relation}增凶`;
    return item.relation;
  }
  if (item.label === '伏位') return '本宫归位';
  if (item.relation === '宫生星' || item.relation === '星与宫比和') return `${item.relation}得势`;
  if (item.relation === '宫克星') return '宫克星降档';
  return item.relation;
}

function formatStarItem(item: StarPalaceItem, isBad: boolean, withKinship: boolean): string {
  const role = withKinship ? `·${trigramProfiles[item.gua]?.familyRole ?? item.gua}` : '';
  return `${item.direction}${item.gua}宫(${item.label}·${strengthNote(item, isBad)}${role})`;
}

/** 生成八宅占事专轴（纯渲染期、严禁混入玄空飞星术语）；空/通用/占位返回空串。 */
export function buildBazhaiTopicFocus(data: BazhaiCalculationData, question: string): string {
  const scenario = resolveBazhaiScenario(question);
  if (!scenario) return '';

  const semanticQuestion = stripNegatedClauses(stripQuestionBackground(question));
  const cfg = SCENARIO_CONFIG[scenario];
  const isOffice = !/住宅|住房|卧室|主卧|睡觉|床头|床位|灶|厨卫|客厅|入户|家人|全家|家宅|家居/u.test(semanticQuestion)
    && /办公|公司|工位|办公室|写字楼|商业|商铺|店铺|门店|工作室/u.test(semanticQuestion);
  const withKinship = scenario === 'family' || scenario === 'health' || scenario === 'love';
  const badOrder = ['绝命', '五鬼', '六煞', '祸害'];

  const lines: string[] = [`【八宅占事专轴·${cfg.label}】`];
  for (const { comparison, house: houseScope, ming: mingScope, label } of bazhaiScopes(data)) {
    if (label) lines.push(`候选：${label}`);
    const mingGroup = mingScope ? guaGroup(mingScope.gua) : '';

    if (houseScope && comparison) {
      const houseGroup = guaGroup(houseScope.houseGua);
      const matchText = comparison.match === '同组'
        ? `命宅同属${mingGroup}（${mingScope?.gua}命配${houseScope.houseGua}宅·同组，吉方同组、星名逐宫核对）`
        : `命${mingScope?.gua}(${mingGroup})配${houseScope.houseGua}宅(${houseGroup})属异组，宜外门从宅、${isOffice ? '工位' : '床桌'}朝向从命`;

      const primaryPool = comparison.match === '同组' ? houseScope.starPalaces : (mingScope?.starPalaces ?? houseScope.starPalaces);
      const sortedLucky = cfg.starOrder
        .map((lbl) => primaryPool.find((x) => x.label === lbl))
        .filter((x): x is StarPalaceItem => Boolean(x));
      const sortedBad = badOrder
        .map((lbl) => houseScope.starPalaces.find((x) => x.label === lbl))
        .filter((x): x is StarPalaceItem => Boolean(x));

      lines.push(`命宅适配：${matchText}；${cfg.guidance}。`);
      lines.push(`主吉首选：${sortedLucky.slice(0, 3).map((x) => formatStarItem(x, false, withKinship)).join(' ＞ ')}。`);
      lines.push(`宅卦避煞：${sortedBad.slice(0, 3).map((x) => formatStarItem(x, true, withKinship)).join('、')}（仅宜辅助收纳${isOffice ? '或机房杂物' : '或厨卫压煞'}）。`);

      if (scenario === 'family') {
        const kinshipSummary = houseScope.starPalaces
          .filter((x) => x.label === '生气' || x.label === '延年' || x.label === '绝命' || x.label === '五鬼')
          .map((x) => `${trigramProfiles[x.gua]?.familyRole ?? x.gua}(${x.direction}${x.gua}·${x.label})`)
          .join('、');
        if (kinshipSummary) lines.push(`六亲宫位映射：${kinshipSummary}。`);
      }
    } else if (mingScope) {
      const sortedLucky = cfg.starOrder
        .map((lbl) => mingScope.starPalaces.find((x) => x.label === lbl))
        .filter((x): x is StarPalaceItem => Boolean(x));
      const sortedBad = badOrder
        .map((lbl) => mingScope.starPalaces.find((x) => x.label === lbl))
        .filter((x): x is StarPalaceItem => Boolean(x));
      lines.push(`命卦定盘：${mingScope.gua}命（${mingGroup}命，未提供住宅坐向）；${cfg.guidance}。`);
      lines.push(`个人主吉：${sortedLucky.slice(0, 3).map((x) => formatStarItem(x, false, withKinship)).join(' ＞ ')}。`);
      lines.push(`个人避煞：${sortedBad.slice(0, 3).map((x) => formatStarItem(x, true, withKinship)).join('、')}。`);
    }
  }
  return lines.join('\n');
}
