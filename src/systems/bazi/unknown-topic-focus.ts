import { getSpouseTenGods } from './natal-facts';
import { WUXING } from '../ganzhi-foundation';
import { shortPillarLabels as shortLabels } from './pillar-labels';
import { SANHE_SHENSHA } from '../shared/shensha-tables';
import { resolveBaziFocusTopics, type BaziFocusTopic } from './topic-focus';
import { type EpochGroup } from './unknown-clusters';

const UNKNOWN_TOPIC_TITLES: Record<BaziFocusTopic, string> = {
  ganqing: '感情婚恋', caifu: '财运积蓄', shiye: '事业仕途', guaishen: '健康调养',
  academic: '学业考运', house: '家宅置业', travel: '出行迁移', litigation: '官非是非',
  family: '家庭亲子', social: '人际贵人', decision: '抉择取舍',
};

export function buildFixedThreePillarTopicFocus(params: {
  question: string;
  epoch: EpochGroup;
  gender?: 'male' | 'female';
  commonStrength: string | null;
  possibleStrengths: readonly string[];
  isMinor: boolean;
}): string {
  const { question, epoch, gender, commonStrength, possibleStrengths, isMinor } = params;
  const topics = resolveBaziFocusTopics(question, undefined, isMinor);
  if (!topics.length) return '';

  const segs = epoch.items.map((x) => x.seg);
  const anchor = segs[0]!;
  const { pillars, shensha, climate } = anchor;
  const ymdPos = ['year', 'month', 'day'] as const;
  const ymdGods = (targets: readonly string[]) => {
    const vis = ymdPos.filter((p) => p !== 'day' && targets.includes(pillars[p].tenGod)).map((p) => shortLabels[p]);
    const hid = ymdPos.filter((p) => pillars[p].hiddenStems.some((h) => targets.includes(h.tenGod))).map((p) => shortLabels[p]);
    const parts = [vis.length ? `透${vis.join('')}` : '', hid.length ? `藏${hid.join('')}` : ''].filter(Boolean);
    return parts.length ? parts.join('·') : '未显';
  };
  const hourBranchesForGods = (targets: readonly string[]) =>
    [...new Set(segs.filter((s) => targets.includes(s.pillars.hour.tenGod) || targets.includes(s.pillars.hour.hiddenStems[0]?.tenGod ?? '')).map((s) => `${s.pillars.hour.zhi}时`))].join('/') || '各候均无';
  const hourRelBranches = (targetPos: 'day' | 'month') =>
    [...new Set(segs.filter((s) => s.natalFacts.relations.some((r) => r.positions.includes(targetPos) && r.positions.includes('hour') && ['liuchong', 'liuhe', 'xing', 'liuhai', 'tiankediChong', 'fuyin'].includes(r.kind ?? ''))).map((s) => `${s.pillars.hour.zhi}时`))].join('/') || '无';
  const hourStarBranches = (names: readonly string[]) =>
    [...new Set(segs.filter((s) => s.shensha.entries.some((e) => e.position === 'hour' && names.includes(e.name))).map((s) => `${s.pillars.hour.zhi}时`))].join('/') || '无';
  const ymdStars = (names: readonly string[]) =>
    shensha.entries.filter((e) => e.position !== 'hour' && names.includes(e.name)).slice(0, 3).map((e) => `${e.name}@${shortLabels[e.position]}`).join('、') || '无';
  const strengthVar = commonStrength ? `旺衰定${commonStrength}` : `旺衰随${possibleStrengths.join('/')}切换`;
  const campCount = new Set(segs.map((s) => s.usefulGod.favorableWuxing.join('/'))).size;

  const renderTopic = (topic: BaziFocusTopic): string => {
    let fixed = '';
    let variable = '';
    if (topic === 'ganqing') {
      const spouseGods = getSpouseTenGods(gender, true);
      fixed = `日支夫妻宫「${pillars.day.zhi}」(坐${pillars.day.selfLifeStage})，三柱配偶星${ymdGods(spouseGods)}`;
      variable = `时支引动夫妻宫(${hourRelBranches('day')})、时柱见配偶星(${hourBranchesForGods(spouseGods)})及${strengthVar}`;
    } else if (topic === 'caifu') {
      fixed = `三柱财星${ymdGods(['正财', '偏财'])}、食伤${ymdGods(['食神', '伤官'])}、比劫${ymdGods(['比肩', '劫财'])}`;
      variable = `时柱透藏财/食伤(${hourBranchesForGods(['正财', '偏财', '食神', '伤官'])})、喜用(${campCount}派)与${strengthVar}`;
    } else if (topic === 'shiye') {
      fixed = `月令提纲「${pillars.month.ganZhi}」，三柱官杀${ymdGods(['正官', '七杀'])}、印绶${ymdGods(['正印', '偏印'])}`;
      variable = `时柱透藏官/印(${hourBranchesForGods(['正官', '七杀', '正印', '偏印'])})、冲合月令(${hourRelBranches('month')})及${strengthVar}`;
    } else if (topic === 'guaishen') {
      const ymdCounts: Record<string, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
      for (const pos of ymdPos) {
        ymdCounts[pillars[pos].stemElement] = (ymdCounts[pillars[pos].stemElement] ?? 0) + 1;
        ymdCounts[pillars[pos].branchElement] = (ymdCounts[pillars[pos].branchElement] ?? 0) + 1;
      }
      const missingEls = WUXING.filter((w) => (ymdCounts[w] ?? 0) === 0);
      const excessEls = WUXING.filter((w) => (ymdCounts[w] ?? 0) >= 3);
      const missingHint = missingEls.length
        ? missingEls.map((w) => {
            const matched = [...new Set(segs.filter((s) => s.pillars.hour.stemElement === w || s.pillars.hour.branchElement === w).map((s) => `${s.pillars.hour.zhi}时`))];
            return `补${w}(${matched.join('/') || '各候均无'})`;
          }).join('、')
        : '三柱五行俱全';
      const excessHint = excessEls.length
        ? excessEls.map((w) => {
            const matched = [...new Set(segs.filter((s) => s.pillars.hour.stemElement === w || s.pillars.hour.branchElement === w).map((s) => `${s.pillars.hour.zhi}时`))];
            return `加重${w}(${matched.join('/') || '无'})`;
          }).join('、')
        : '';
      const balancePart = [missingHint, excessHint].filter(Boolean).join('；');
      fixed = `[传统五行取象参考，非医疗诊断] 三柱五行底盘(${WUXING.map((w) => `${w}${ymdCounts[w]}`).join('/')})与日柱「${pillars.day.ganZhi}」冲刑已定`;
      variable = `${balancePart}、时支冲日(${hourRelBranches('day')})及${campCount}派调候喜忌落点`;
    } else if (topic === 'academic') {
      fixed = `三柱印星${ymdGods(['正印', '偏印'])}、食伤${ymdGods(['食神', '伤官'])}，三柱文昌/学堂(${ymdStars(['文昌贵人', '学堂', '词馆'])})`;
      variable = `时柱透印/食伤(${hourBranchesForGods(['正印', '偏印', '食神', '伤官'])})、时支落文昌/学堂(${hourStarBranches(['文昌贵人', '学堂', '词馆'])})及冲月印(${hourRelBranches('month')})`;
    } else if (topic === 'house') {
      fixed = `三柱印星${ymdGods(['正印', '偏印'])}，日支门户「${pillars.day.zhi}」底盘已定`;
      variable = `时柱门户是否透印财(${hourBranchesForGods(['正印', '偏印', '正财', '偏财'])})及冲合日支(${hourRelBranches('day')})`;
    } else if (topic === 'travel') {
      const yMa = SANHE_SHENSHA[pillars.year.zhi]?.yima ?? '';
      const dMa = SANHE_SHENSHA[pillars.day.zhi]?.yima ?? '';
      fixed = `年马「${yMa}」/日马「${dMa}」，三柱驿马(${ymdStars(['驿马'])})`;
      variable = `时支是否值驿马(${hourStarBranches(['驿马'])})或冲合日/月支(${hourRelBranches('day')}/${hourRelBranches('month')})`;
    } else if (topic === 'litigation') {
      fixed = `三柱官杀${ymdGods(['正官', '七杀'])}、伤官${ymdGods(['伤官'])}及警示神煞(${ymdStars(['白虎', '灾煞', '劫煞', '羊刃'])})`;
      variable = `时柱是否见伤官/官杀(${hourBranchesForGods(['伤官', '正官', '七杀'])})、冲刑日/月支(${hourRelBranches('day')}/${hourRelBranches('month')})`;
    } else if (topic === 'family') {
      fixed = `年/月/日三柱偏财${ymdGods(['偏财'])}、正印${ymdGods(['正印'])}、比劫${ymdGods(['比肩', '劫财'])}已定`;
      variable = isMinor
        ? `时柱晚辈宫位五行承接、与年月柱冲合(${hourRelBranches('month')})及${strengthVar}`
        : `时柱子女宫位星曜(${hourBranchesForGods(['食神', '伤官', '正官', '七杀'])})、时支空亡(${hourStarBranches(['空亡'])})及冲合日支(${hourRelBranches('day')})`;
    } else if (topic === 'social') {
      fixed = `三柱比劫${ymdGods(['比肩', '劫财'])}与贵人禄神(${ymdStars(['天乙贵人', '太极贵人', '天德贵人', '月德贵人', '禄神'])})`;
      variable = `时柱天乙/禄神(${hourStarBranches(['天乙贵人', '禄神'])})、与日支相合(${hourRelBranches('day')})及${strengthVar}`;
    } else {
      fixed = `三柱「${epoch.yearGanZhi} ${epoch.monthGanZhi} ${epoch.dayGanZhi}」与月候(${climate.currentJieqi ?? '当季'})已定`;
      variable = `${strengthVar}、喜用分化(${campCount}派)及时支对日/月支冲合(${hourRelBranches('day')}/${hourRelBranches('month')})，须先定盘再抉择`;
    }
    return `【固定三柱专轴聚焦·${UNKNOWN_TOPIC_TITLES[topic]}（待时柱核定变量）】\n已定三柱：${fixed}。\n待时柱变量：${variable}。`;
  };

  return topics.map(renderTopic).join('\n');
}
