import { formatOrb } from '../astronomy/circle-math';
import { horaryPerfectionState } from './perfection-state';
import { horaryAspectRows, horaryRoles } from './significator-roles';
import { zodiacSignIndex } from '../astronomy/circle-math';
import {
  TRADITIONAL_RULER_BY_SIGN,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH,
  type ClassicalPlanet,
} from '../astrology/constants';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { ASPECT_NAME_ZH, type HoraryAspectRecord, type PlanetHoraryStatus } from './ephemeris-events';
import type { RenderableHoraryData } from './reception-render';

type FocusTopic = Exclude<QuestionTopic, 'general'>;
type ElementKey = 'fire' | 'earth' | 'air' | 'water';

const TOPIC_HOUSE_CONFIG: Record<FocusTopic, { title: string; houses: readonly number[]; note: string }> = {
  shiye: { title: '事业', houses: [10], note: '事业职权与官方上司' },
  caifu: { title: '求财', houses: [2, 8], note: '正财动产(2宫)与他人财/借贷(8宫)' },
  ganqing: { title: '感情', houses: [7, 5], note: '正缘伴侣(7宫)与恋爱桃花(5宫)' },
  academic: { title: '学业', houses: [9, 3], note: '高阶升学考评(9宫)与基础研习文书(3宫)' },
  house: { title: '家宅', houses: [4], note: '田宅房产根基与居处' },
  guaishen: { title: '健康', houses: [6], note: '身心负荷与调摄' },
  travel: { title: '出行', houses: [9, 3], note: '远行海外(9宫)与短途交通(3宫)' },
  lost: { title: '失物', houses: [2, 4], note: '动产失物(2宫)与隐蔽归宿方位(4宫)' },
  litigation: { title: '官非', houses: [7, 10], note: '对手诉方(7宫)与官府裁决(10宫)' },
  family: { title: '家庭', houses: [4, 5], note: '家族父母(4宫)与子女亲子(5宫)' },
  social: { title: '人际', houses: [11, 7], note: '友人贵人(11宫)与合作对象(7宫)' },
  decision: { title: '抉择', houses: [1, 7], note: '留守现状(1宫)对照转往新局(7宫)' },
};

const ELEMENTS: readonly ElementKey[] = ['fire', 'earth', 'air', 'water'];
const SIGN_DIR: readonly string[] = [
  '正东', '南偏东', '西偏南', '正北',
  '东偏北', '南偏西', '正西', '北偏东',
  '东偏南', '正南', '西偏北', '北偏西',
];
const ELEMENT_TEMPERAMENT: Record<ElementKey, string> = {
  fire: '热燥(胆汁质)',
  earth: '冷燥(抑郁质)',
  air: '热湿(多血质)',
  water: '冷湿(黏液质)',
};
const PLANET_TEMPERAMENT: Record<ClassicalPlanet, string> = {
  sun: '热燥·心神活力',
  moon: '冷湿·体液脾胃',
  mercury: '从星变动·神经气道',
  venus: '温湿·内分泌肾喉',
  mars: '极热燥·急耗上冲',
  jupiter: '温湿·肝胆代谢',
  saturn: '极冷燥·慢性沉滞骨齿',
};
const ANGULARITY_LABEL: Record<string, string> = {
  angular: '始/角宫',
  succedent: '续宫',
  cadent: '果宫',
};
const PERFECTION_STATUS_ZH: Record<string, string> = {
  perfects: '成相',
  prohibited: '受阻挠(prohibited)',
  frustrated: '被挫败(frustrated)',
  refranation: '未成相转为出相(refranation)',
  sign_exit_before_perfection: '出座未成',
};

function parseHouseFromLabel(label: string): number | undefined {
  const m = /第(\d{1,2})宫/.exec(label);
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : undefined;
}

function summarizeDignity(st: PlanetHoraryStatus): string {
  const bd = st.dignityBreakdown;
  const parts = [
    bd.rulership ? `庙+${bd.rulership}` : '',
    bd.exaltation ? `旺+${bd.exaltation}` : '',
    bd.triplicity ? `三分+${bd.triplicity}` : '',
    bd.term ? `界+${bd.term}` : '',
    bd.face ? `面+${bd.face}` : '',
    bd.detriment ? `失势${bd.detriment}` : '',
    bd.fall ? `落陷${bd.fall}` : '',
    bd.peregrine ? '游走-5' : '',
  ].filter(Boolean);
  return `先天${bd.total}分(${parts.join('/') || '平'})`;
}

function summarizePlanet(role: string, p: ClassicalPlanet | null, data: RenderableHoraryData, isMoon = false): string {
  const st = p ? data.planets?.[p] : undefined;
  if (!p || !st) return `${role}未定`;
  const houseTag = st.house
    ? `第${st.house}宫${ANGULARITY_LABEL[st.angularity ?? ''] ?? ''}${st.house === 6 || st.house === 8 || st.house === 12 ? '·凶宫' : ''}`
    : '宫位退化';
  const flags: string[] = [];
  if (st.retrograde) flags.push('逆行');
  if (st.solarCondition === 'cazimi') flags.push('日核');
  else if (st.solarCondition === 'combust') flags.push('焦伤');
  else if (st.solarCondition === 'under_beams') flags.push('日光掩蔽');
  if (st.viaCombusta) flags.push('燃烧之路');
  if (isMoon) flags.push(data.voidOfCourse.isVoid ? '月亮空亡' : '月亮未空');
  const label = st.nameZh === role ? role : `${role}${st.nameZh}`;
  return `${label}(${st.signZh}·${houseTag}·${summarizeDignity(st)}${flags.length ? `·${flags.join('/')}` : ''})`;
}

function summarizeAspect(label: string, asp: HoraryAspectRecord | null): string {
  if (!asp) return '';
  const name = ASPECT_NAME_ZH[asp.aspect] ?? asp.aspect;
  if (asp.phase === 'applying') {
    const perf = asp.perfection;
    if (!perf) return `${label}${name}入相待核(${formatOrb(asp.orb)}°)`;
    if (perf.status === 'perfects') return `${label}${name}入相成相(${formatOrb(asp.orb)}°)`;
    const blocker = 'blocker' in perf ? PLANET_ZH[perf.blocker] : '';
    return `${label}${name}入相遇${PERFECTION_STATUS_ZH[perf.status] ?? perf.status}${blocker ? `[${blocker}]` : ''}`;
  }
  return `${label}${name}${asp.phase === 'exact' ? '精确成相' : asp.phase === 'unknown' ? '同速持平' : '出相'}(${formatOrb(asp.orb)}°)`;
}

function resolveLostClues(data: RenderableHoraryData): string {
  const target = data.quesitedLord ? data.planets?.[data.quesitedLord] : undefined;
  if (!target) return '宫位退化，难以定位方位';
  const dir = SIGN_DIR[target.signIndex] ?? '待查';
  const place = target.angularity === 'angular'
    ? '始/角宫主在屋内或常出入近处'
    : target.angularity === 'succedent'
      ? '续宫主在储物外围或他人经手处'
      : '果宫主在远端、移动中或隐蔽角落';
  const cover = target.solarCondition === 'combust' || target.solarCondition === 'under_beams'
    ? '；焦伤/日光掩蔽提示被遮盖压在暗处或近热源'
    : '';
  const { directPerfect, blocked, unresolved, lillyRejection, relays } = horaryPerfectionState(data);
  const recovery = lillyRejection
    ? '成相但失势且无正向接纳，寻回待核'
    : directPerfect
    ? `${directPerfect.key}${directPerfect.asp?.phase === 'exact' ? '起盘时已精确成相' : '入相成相'}，寻回有线索${blocked ? `；另见${blocked.key}受阻` : ''}`
    : relays.length ? '见传光或收集，留意间接寻回线索'
    : unresolved && !blocked ? '入相结果待核'
    : data.voidOfCourse.isVoid || blocked
      ? '月亮空亡或入相受阻，寻觅较周折易有遮蔽'
      : target.dignityBreakdown.total > 0 || target.angularity === 'angular'
        ? '星体居尊或落角宫，物多尚在原处待察'
        : '征象偏弱且缺直成入相，须扩范围排查';
  return `寻获线索：${recovery}；方向先看${target.signZh}${dir}方（${place}${cover}）。`;
}

function resolveHealthClues(data: RenderableHoraryData): string {
  const ql = data.querentLord ? data.planets?.[data.querentLord] : undefined;
  const h6Ruler = data.cusps?.length === 12
    ? TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(data.cusps[5]!)]
    : data.quesitedLord;
  const h6St = h6Ruler ? data.planets?.[h6Ruler] : undefined;
  const moon = data.planets?.moon;
  const focusSt = h6St ?? ql ?? moon;
  const signTemp = focusSt ? ELEMENT_TEMPERAMENT[ELEMENTS[focusSt.signIndex % 4]!] : '平和';
  const planetTemp = focusSt ? PLANET_TEMPERAMENT[focusSt.planet] : '';
  const qTemp = ql ? ELEMENT_TEMPERAMENT[ELEMENTS[ql.signIndex % 4]!] : '';
  const stress = [...new Set([ql, h6St, moon])]
    .filter((s): s is PlanetHoraryStatus => Boolean(s))
    .filter((s) => s.dignityBreakdown.total < 0 || s.retrograde || s.solarCondition === 'combust' || s.house === 6 || s.house === 8 || s.house === 12)
    .map((s) => `${s.nameZh}(${s.house ? `${s.house}宫` : ''}${s.solarCondition === 'combust' ? '焦伤' : s.retrograde ? '逆行' : s.dignityBreakdown.total < 0 ? '失弱' : '凶宫'})`);
  return `古典气质与星体倾向（非医学诊断）：1宫主${qTemp || '待查'}，6宫主${h6St ? `${h6St.nameZh}落${h6St.signZh}` : '待查'}呈${signTemp}·${planetTemp}；${stress.length ? `受压星体在${stress.join('、')}，提示节制对应作息负荷` : '主星未见重度焦伤落陷，宜顺四气质规律调摄'}。`;
}

/** 根据所问事项与古典卜卦宫位映射、尊贵分、后天宫位、互容接纳及成相阻碍生成 3 行占事专轴；通用或空问题返回空串。 */
export function buildHoraryTopicFocusBlock(data: RenderableHoraryData, question: string): string {
  const trimmed = question.trim();
  if (!trimmed || !data.houseSystem) return '';
  const ctx = parseQuestionContext(trimmed);
  if (ctx.inferredTopic === 'general') return '';
  const topic = ctx.inferredTopic as FocusTopic;

  const cfg = TOPIC_HOUSE_CONFIG[topic];
  const actualHouse = data.quesitedHouse ?? parseHouseFromLabel(data.quesitedHouseLabelZh) ?? 7;
  const rulerOf = (h: number) => (data.cusps?.length === 12
    ? PLANET_ZH[TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(data.cusps[h - 1]!)]]
    : '');
  const auxSummary = cfg.houses
    .filter((h) => h !== actualHouse)
    .map((h) => `第${h}宫${rulerOf(h) ? `(主${rulerOf(h)})` : ''}`)
    .join('、');
  const houseCompare = cfg.houses.includes(actualHouse)
    ? `当前盘取第${actualHouse}宫契合古典${cfg.title}征象宫${auxSummary ? `，辅参${auxSummary}` : ''}`
    : `当前盘事体宫为第${actualHouse}宫(不改原盘)，${cfg.title}古典常参第${cfg.houses.join('/')}宫[${cfg.houses.map((h) => `${h}宫${rulerOf(h) || ''}`).join('、')}]作辅助对照`;

  const { gap } = horaryRoles(data.querentLord, data.quesitedLord);
  if (gap) return `【卜卦占事专轴·${cfg.title}】\n${houseCompare}。${gap}，不由此推断成败或应期。`;
  const ascSummary = summarizePlanet('1宫主', data.querentLord, data);
  const qstSummary = summarizePlanet('事体主', data.quesitedLord, data);
  const moonSummary = summarizePlanet('月亮', 'moon', data, true);

  const coreSet = new Set<ClassicalPlanet>(
    [data.querentLord, data.quesitedLord, 'moon' as const].filter((x): x is ClassicalPlanet => Boolean(x)),
  );
  const mutuals = data.mutualReceptions
    .filter((m) => coreSet.has(m.planetA) && coreSet.has(m.planetB))
    .map((m) => `${PLANET_ZH[m.planetA]}↔${PLANET_ZH[m.planetB]}(${m.type === 'major_mutual' ? '双向强互容' : '混合互容'})`);
  const oneWayRecs = data.receptions
    .filter((r) => coreSet.has(r.from) && coreSet.has(r.to) && !mutuals.some((m) => m.includes(PLANET_ZH[r.from]) && m.includes(PLANET_ZH[r.to])))
    .map((r) => `${PLANET_ZH[r.to]}接纳${PLANET_ZH[r.from]}`);
  const receptionSummary = [...mutuals, ...oneWayRecs].join('、') || '主征象无明显互容接纳';

  const aspectItems = horaryAspectRows(data.querentLord, data.quesitedLord)
    .map(({ key, label, reason }) => reason ? '' : summarizeAspect(label.replaceAll(' ', '') + ':', data.significatorAspects[key]))
    .filter(Boolean);
  const { directPerfect, lillyRejection, relays, completed, blocked, unresolved } = horaryPerfectionState(data);
  const transferTag = (relays.length ? `；传光/收集${relays.length}条` : '') + (completed ? `；既往传光${completed}条` : '');
  const aspectSummary = (aspectItems.join('；') || '主征象间无容许度内入出相位') + transferTag;

  let topicTail = '';
  if (topic === 'guaishen') {
    topicTail = resolveHealthClues(data);
  } else if (topic === 'lost') {
    topicTail = resolveLostClues(data);
  } else {
    const pathTone = lillyRejection ? '成相但双方失势且无正向接纳，难以承接'
      : directPerfect
      ? directPerfect.asp?.phase === 'exact' ? '主征象起盘时已精确成相' : '主征象见入相成相路径'
      : relays.length > 0
        ? '由传光/收集间接促成'
        : blocked
          ? '入相途经阻挠/挫败/撤回或先出座，须防中变'
          : unresolved ? '入相结果待核'
          : data.voidOfCourse.isVoid
            ? '月亮空亡且缺直成入相，事态易搁置少变'
            : '缺直接入相，重在尊贵强弱与互容调和';
    topicTail = `${cfg.title}轴向（${cfg.note}）：${pathTone}。`;
  }

  const line2 = `宫位与星势：${houseCompare}。${ascSummary}；${qstSummary}；${moonSummary}。`;
  const line3 = `互容与成相：${receptionSummary}；${aspectSummary}。${topicTail}`;
  return [`【卜卦占事专轴·${cfg.title}】`, line2, line3].join('\n');
}
