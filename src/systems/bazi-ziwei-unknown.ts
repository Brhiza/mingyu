import { summarizeClimate } from './bazi/climate';
import { summarizeClimateDecision } from './bazi/climate-decision';
import { buildClimateUrgencyNote } from './bazi/pattern-relations';
import { formatBaziGenderLabel, getSpouseTenGods } from './bazi/natal-facts';
import { formatBaziZiweiCandidateWindow } from './bazi-ziwei-window';
import { getMutagensByStem, resolveOppositePalace, type HeavenlyStem } from './ziwei/index';
import { normalizeZiweiPalaceName, resolveEffectivePalaceMajorStars } from './ziwei/palace-utils';
import type { BaziZiweiData } from './bazi-ziwei';
import { BAZI_ZIWEI_PILLAR_LABELS, type BaziZiweiPosition, type BaziZiweiView } from './bazi-ziwei-header';
import { resolveBaziZiweiCorroborationTopic, type BaziZiweiCorroborationTopic } from './bazi-ziwei-topic-corroboration';

interface UnknownTopicSpec {
  label: string;
  palace: string;
  tenGods: readonly string[];
  goodAux: readonly string[];
  badAux: readonly string[];
}

const BASE_GOOD = ['左辅', '右弼', '天魁', '天钺', '禄存'] as const;
const BASE_BAD = ['擎羊', '陀罗', '火星', '铃星', '地空', '地劫'] as const;
const VOID_STARS = new Set(['地空', '地劫', '空亡', '截空', '截路', '旬空', '副旬空']);

const UNKNOWN_TOPIC_SPECS: Readonly<Record<BaziZiweiCorroborationTopic, UnknownTopicSpec>> = {
  career: { label: '事业仕途', palace: '官禄', tenGods: ['正官', '七杀', '正印', '偏印'], goodAux: [...BASE_GOOD, '天马', '文昌', '文曲'], badAux: BASE_BAD },
  wealth: { label: '求财积蓄', palace: '财帛', tenGods: ['正财', '偏财', '食神', '伤官'], goodAux: [...BASE_GOOD, '天马'], badAux: [...BASE_BAD, '大耗'] },
  relationships: { label: '感情婚恋', palace: '夫妻', tenGods: ['正财', '偏财', '正官', '七杀'], goodAux: ['红鸾', '天喜', ...BASE_GOOD, '文昌', '文曲'], badAux: [...BASE_BAD, '孤辰', '寡宿'] },
  family: { label: '家庭六亲', palace: '父母', tenGods: ['正印', '偏印', '偏财', '比肩', '劫财'], goodAux: [...BASE_GOOD, '天德', '月德'], badAux: [...BASE_BAD, '孤辰', '寡宿'] },
  wellbeing: { label: '身心调养', palace: '疾厄', tenGods: ['正印', '偏印', '比肩', '七杀'], goodAux: ['天医', '天德', '月德', ...BASE_GOOD], badAux: [...BASE_BAD, '天刑'] },
  travel: { label: '迁移出行', palace: '迁移', tenGods: ['偏财', '七杀', '食神', '伤官'], goodAux: ['天马', ...BASE_GOOD], badAux: BASE_BAD },
  academic: { label: '学业考运', palace: '官禄', tenGods: ['正印', '偏印', '食神', '正官'], goodAux: ['文昌', '文曲', '天魁', '天钺', '左辅', '右弼'], badAux: BASE_BAD },
  house: { label: '家宅置业', palace: '田宅', tenGods: ['正印', '偏印', '正财', '偏财'], goodAux: BASE_GOOD, badAux: [...BASE_BAD, '大耗'] },
  litigation: { label: '官非是非', palace: '迁移', tenGods: ['正官', '七杀', '伤官', '偏印'], goodAux: ['左辅', '右弼', '天魁', '天钺', '天德', '月德'], badAux: [...BASE_BAD, '天刑', '官符', '白虎'] },
  social: { label: '人际贵人', palace: '交友', tenGods: ['比肩', '劫财', '正印', '食神'], goodAux: [...BASE_GOOD, '文昌', '文曲'], badAux: [...BASE_BAD, '阴煞'] },
  decision: { label: '抉择取舍', palace: '命宫', tenGods: ['正印', '偏印', '食神', '正官'], goodAux: [...BASE_GOOD, '文昌', '文曲'], badAux: BASE_BAD },
};

function buildUnknownTopicOverview(params: {
  data: BaziZiweiData;
  view: (index?: number) => BaziZiweiView;
  topic?: string;
  question?: string;
  isMinor?: boolean;
}): string {
  const { data, view, topic, question = '', isMinor = false } = params;
  if (data.alignment.kind !== 'candidates' || data.alignment.candidates.length < 2) return '';
  if (topic === 'overview' || topic === 'general') return '';
  const resolved = resolveBaziZiweiCorroborationTopic(question, topic, isMinor);
  if (!resolved) return '';

  const spec = UNKNOWN_TOPIC_SPECS[resolved];
  const gender = data.input.gender;
  const targetGods = resolved === 'relationships'
    ? (gender ? getSpouseTenGods(gender) : spec.tenGods)
    : spec.tenGods;
  const ymdPos = ['year', 'month', 'day'] as const;

  const ymdGroups = new Map<string, { indices: number[]; sample: BaziZiweiView; strengths: Set<string> }>();
  const palaceGroups = new Map<string, number[]>();

  data.alignment.candidates.forEach((_, idx) => {
    const v = view(idx);
    const ymdKey = `${v.pillars.year.ganZhi} ${v.pillars.month.ganZhi} ${v.pillars.day.ganZhi}`;
    const yg = ymdGroups.get(ymdKey) ?? { indices: [], sample: v, strengths: new Set() };
    yg.indices.push(idx);
    yg.strengths.add(v.strength.status);
    ymdGroups.set(ymdKey, yg);

    const p = v.ziwei.palaces.find((x) => normalizeZiweiPalaceName(x.name) === normalizeZiweiPalaceName(spec.palace)) ?? v.ziwei.palaces[0]!;
    const eff = resolveEffectivePalaceMajorStars(v.ziwei.palaces, p);
    const major = eff.stars.length
      ? `${eff.isBorrowed ? `借${eff.sourcePalace?.name}` : ''}${eff.stars.map((s) => `${s.name}${s.mutagen ? `化${s.mutagen}` : ''}`).join('/')}`
      : '无主星';
    const localAll = [...p.majorStars, ...p.minorStars, ...p.adjectiveStars];
    const good = [...new Set(localAll.filter((s) => spec.goodAux.includes(s.name)).map((s) => s.name))].slice(0, 3);
    const bad = [...new Set(localAll.filter((s) => spec.badAux.includes(s.name) || VOID_STARS.has(s.name)).map((s) => s.name))].slice(0, 3);
    const sig = `${p.name}${p.earthlyBranch}[${major}]${good.length ? `·吉[${good.join('·')}]` : ''}${bad.length ? `·煞[${bad.join('·')}]` : ''}`;
    const pList = palaceGroups.get(sig) ?? [];
    pList.push(idx);
    palaceGroups.set(sig, pList);
  });

  const summarizeYmdGods = (v: BaziZiweiView) => {
    const hits = targetGods.flatMap((god) => {
      const vis = ymdPos.filter((pos) => pos !== 'day' && v.pillars[pos].tenGod === god).map((pos) => BAZI_ZIWEI_PILLAR_LABELS[pos]);
      const hid = ymdPos.filter((pos) => v.pillars[pos].hiddenStems.some((h) => h.tenGod === god)).map((pos) => BAZI_ZIWEI_PILLAR_LABELS[pos]);
      if (!vis.length && !hid.length) return [];
      return [`${god}(${[vis.length ? `透${vis.join('')}` : '', hid.length ? `藏${hid.join('')}` : ''].filter(Boolean).join('·')})`];
    });
    return hits.slice(0, 3).join('、') || `三柱未见${targetGods.slice(0, 2).join('/')}`;
  };

  const baziBaseLines = [...ymdGroups.entries()].map(([ymd, info]) => {
    const idxTag = ymdGroups.size > 1 ? `候${info.indices.join('/')}` : '各候共';
    const strengthStr = [...info.strengths].join('/');
    return `${idxTag}「${ymd}」${summarizeYmdGods(info.sample)}（旺衰${strengthStr}）`;
  });

  const palaceDiffLines = [...palaceGroups.entries()].map(([sig, indices]) => `候${indices.join('/')}:${sig}`);
  const guardPrefix = resolved === 'wellbeing' ? '[传统五行取象参考] ' : '';

  return [
    `【未知时辰同题焦点速览·${spec.label}】`,
    `三柱基调：${guardPrefix}${baziBaseLines.join('；')}。`,
    `紫微「${spec.palace}」宫差异：${palaceDiffLines.join('；')}。`,
  ].join('\n');
}

export function renderUnknownBaziZiweiCandidates(params: {
  data: BaziZiweiData;
  view: (index?: number) => BaziZiweiView;
  detail: 'concise' | 'standard' | 'professional';
  topic?: string;
  question?: string;
  isMinor?: boolean;
  describeCandidate: (index: number, compact: boolean) => string;
}): { facts: string; preClusterSection: string; topicOverviewSection: string } {
  const { data, view, detail, topic, question, isMinor, describeCandidate } = params;
  if (data.alignment.kind !== 'candidates') return { facts: '', preClusterSection: '', topicOverviewSection: '' };

  const palaceMainStars = (palaces: BaziZiweiView['ziwei']['palaces'], palaceName: string) => {
    const p = palaces.find((x) => x.name === palaceName);
    if (!p) return '无';
    if (p.majorStars.length) return p.majorStars.map((s) => s.name).join('/');
    const opp = resolveOppositePalace(palaces, p);
    return opp?.majorStars.length ? `借${opp.name}[${opp.majorStars.map((s) => s.name).join('/')}]` : '无主星';
  };
  const fmtClimateSummary = (v: BaziZiweiView) =>
    `${summarizeClimate(v.climate)}；${buildClimateUrgencyNote({ monthBranch: v.pillars.month.zhi, climate: v.climate, climateDecision: v.climateDecision, usefulGod: v.usefulGod })}`;
  const climateTexts = data.alignment.candidates.map((_, idx) => fmtClimateSummary(view(idx)));
  const climateCounts = new Map<string, number>();
  for (const c of climateTexts) climateCounts.set(c, (climateCounts.get(c) ?? 0) + 1);
  const [topClimate, topCount] = [...climateCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  const sharedClimate = topCount >= 2 || climateCounts.size === 1 ? topClimate : '';
  const allSameClimate = climateCounts.size === 1;

  const baseKeyOf = (v: BaziZiweiView) =>
    `${v.pillars.year.ganZhi} ${v.pillars.month.ganZhi} ${v.pillars.day.ganZhi}|${v.patternOverview.pattern}|${v.usefulBaseline.favorable.join('、') || '中和'}|${v.usefulBaseline.unfavorable.join('、') || '防偏'}`;
  const fmtSpecialStatus = (status: string) => status.replace(/[（(]([^()（）]*)[）)]/g, '·$1').replace(/·+/g, '·');
  const specialsOf = (v: BaziZiweiView) => [
    v.transformation ? `化气${v.transformation.pattern}·${fmtSpecialStatus(v.transformation.status)}` : '',
    v.quzhi ? `曲直${v.quzhi.route}·${fmtSpecialStatus(v.quzhi.status)}` : '',
    v.conger?.route ? `从儿${v.conger.route}·${fmtSpecialStatus(v.conger.status)}` : '',
    v.conger?.competingWealth ? `从财优先${v.conger.competingWealth}` : '',
  ].filter(Boolean).join('、');
  const baseGroups = new Map<string, number[]>();
  data.alignment.candidates.forEach((_, idx) => {
    const key = baseKeyOf(view(idx));
    const list = baseGroups.get(key) ?? [];
    list.push(idx);
    baseGroups.set(key, list);
  });
  const topBase = [...baseGroups.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  const sharedBaseKey = topBase && topBase[1].length >= 2 ? topBase[0] : '';
  const sharedBaseIndices = topBase?.[1] ?? [];
  const sharedSpecialsSet = new Set(sharedBaseIndices.map((idx) => specialsOf(view(idx))));
  const sharedSpecials = sharedBaseKey && sharedSpecialsSet.size === 1 ? [...sharedSpecialsSet][0] ?? '' : '';

  // 子平与斗数可用不同年界，斗数按自己的生年干取四化。
  const mutagenGroups = new Map<string, number[]>();
  data.alignment.candidates.forEach((_, index) => {
    const { ziwei, ziweiBasis } = view(index);
    const stem = ziwei.chineseDate.slice(0, 1) as HeavenlyStem;
    const [lu, quan, ke, ji] = getMutagensByStem(stem, ziweiBasis.rules.mutagenSchool);
    const label = `紫微生年四化（${stem}干）：禄${lu}、权${quan}、科${ke}、忌${ji}。`;
    const indices = mutagenGroups.get(label) ?? [];
    indices.push(index);
    mutagenGroups.set(label, indices);
  });
  const sharedYearMutagensLine = [...mutagenGroups].map(([label, indices]) =>
    `\n${mutagenGroups.size === 1 ? '共用' : `候选 ${indices.join('/')}：`}${label}`).join('');
  const sharedBaseNote = sharedBaseKey
    ? (() => {
        const [ymd, pat, fav, unfav] = sharedBaseKey.split('|');
        const idxLabel = sharedBaseIndices.length > 1 && sharedBaseIndices.every((n, i) => i === 0 || n === sharedBaseIndices[i - 1]! + 1)
          ? `候选 ${sharedBaseIndices[0]}–${sharedBaseIndices.at(-1)}`
          : `候选 ${sharedBaseIndices.join('/')}`;
        return `\n共同八字底盘（${idxLabel}）：年/月/日柱 ${ymd}，格向「${pat}」${sharedSpecials ? `（${sharedSpecials}）` : ''}，喜${fav}/忌${unfav}。${sharedYearMutagensLine}`;
      })()
    : sharedYearMutagensLine;

  const multiCandidateCompact = detail !== 'professional';
  const rows = data.alignment.candidates.map((item, index) => {
    const value = view(index);
    const specials = specialsOf(value);
    const rowSpecials = sharedSpecials && sharedBaseKey && baseKeyOf(value) === sharedBaseKey && specials === sharedSpecials ? '' : specials;
    const candClimate = climateTexts[index]!;
    const climatePart = sharedClimate && candClimate === sharedClimate
      ? ''
      : `；${candClimate}；${summarizeClimateDecision(value.climateDecision)}`;
    const ziweiTag = `紫微命${value.ziwei.soulBranch}[${palaceMainStars(value.ziwei.palaces, '命宫')}]·官[${palaceMainStars(value.ziwei.palaces, '官禄')}]·财[${palaceMainStars(value.ziwei.palaces, '财帛')}]·${value.ziwei.fiveElementsClass}`;
    if (sharedBaseKey && baseKeyOf(value) === sharedBaseKey) {
      return `候选 ${index}：${formatBaziZiweiCandidateWindow(item)}｜时柱${value.pillars.hour.ganZhi}(${value.pillars.hour.tenGod})·${value.strength.status}${rowSpecials ? `（${rowSpecials}）` : ''}${climatePart}｜${ziweiTag}。${topic ? `\n${describeCandidate(index, multiCandidateCompact)}` : ''}`;
    }
    const pillars = (Object.keys(BAZI_ZIWEI_PILLAR_LABELS) as BaziZiweiPosition[]).map((key) => value.pillars[key].ganZhi).join(' ');
    return `候选 ${index}：${formatBaziZiweiCandidateWindow(item)}｜八字 ${pillars}(时柱${value.pillars.hour.tenGod})，${value.strength.status}，格向「${value.patternOverview.pattern}」${specials ? `（${specials}）` : ''}，喜${value.usefulBaseline.favorable.join('、') || '中和'}/忌${value.usefulBaseline.unfavorable.join('、') || '防偏'}${climatePart}｜${ziweiTag}。${topic ? `\n${describeCandidate(index, multiCandidateCompact)}` : ''}`;
  });
  const sharedClimateNote = sharedClimate ? (() => {
    // 调候基准可相同，是否覆写扶抑仍须按各段实际裁定分组。
    const decisions = new Map<string, number[]>();
    climateTexts.forEach((text, index) => {
      if (text !== sharedClimate) return;
      const key = summarizeClimateDecision(view(index).climateDecision);
      const group = decisions.get(key) ?? [];
      group.push(index);
      decisions.set(key, group);
    });
    const group = allSameClimate ? '' : `${topCount > rows.length / 2 ? '多数' : '部分'}候选(${topCount}/${rows.length})`;
    const verdicts = [...decisions].map(([label, indices]) =>
      allSameClimate && decisions.size === 1 ? label : `候选 ${indices.join('/')}：${label}`);
    return `\n${group}共同调候基准：${sharedClimate}；${verdicts.join('；')}`;
  })() : '';
  const genderLabel = formatBaziGenderLabel(data.input.gender);
  const genderText = genderLabel ? `性别：${genderLabel}；` : '';
  const facts = `【出生时间交集】\n${genderText}共 ${rows.length} 段，只组合实际时间重叠的八字与紫微候选；不能将任一候选当作确定出生时刻，八字精确起运和岁运未计算。${sharedBaseNote}${sharedClimateNote}\n${rows.join('\n')}\n补充精确时辰或指定候选索引可展开全部逐宫细节与四化。`;

  let preClusterSection = '';
  if (rows.length >= 4) {
    const hourBucket = (v: BaziZiweiView) => {
      if (sharedBaseKey && baseKeyOf(v) !== sharedBaseKey) {
        const base = view(sharedBaseIndices[0]!);
        const kind = base.pillars.day.ganZhi !== v.pillars.day.ganZhi ? '换日柱'
          : base.pillars.year.ganZhi !== v.pillars.year.ganZhi || base.pillars.month.ganZhi !== v.pillars.month.ganZhi ? '年月柱' : '格局或取向';
        return `${kind}异动簇（日柱${v.pillars.day.ganZhi}·格向${v.patternOverview.pattern}）`;
      }
      const tg = v.pillars.hour.tenGod;
      if (tg === '食神' || tg === '伤官' || tg === '正财' || tg === '偏财') return '食伤/财星时柱簇（输出表达、技能变现、主动开拓倾向）';
      if (tg === '正官' || tg === '七杀' || tg === '正印' || tg === '偏印') return '官杀/印绶时柱簇（体制管理、规则承压、专业资历倾向）';
      return '比劫/禄刃时柱簇（团队协作竞争、独立实干、自我驱动倾向）';
    };
    const clusterMap = new Map<string, Array<{ idx: number; hour: string; ming: string }>>();
    data.alignment.candidates.forEach((_, idx) => {
      const v = view(idx);
      const bucket = hourBucket(v);
      const list = clusterMap.get(bucket) ?? [];
      list.push({
        idx,
        hour: `${v.pillars.hour.ganZhi}(${v.pillars.hour.tenGod})`,
        ming: `命${v.ziwei.soulBranch}[${palaceMainStars(v.ziwei.palaces, '命宫')}]`,
      });
      clusterMap.set(bucket, list);
    });
    const clusterLines = [...clusterMap.entries()].map(([label, items]) => {
      const idxText = items.map((x) => x.idx).join('/');
      const configurations = items.map(x => `${x.idx}号 ${x.hour}/${x.ming}`).join('、');
      return `- ${label}［候选 ${idxText}，共${items.length}段］：${configurations}`;
    });
    const anchorPrompts = [
      '1. 职业分工对照：过往工作更偏向“靠专业输出/自驱开拓拿结果”（偏食伤财簇），还是“在组织规章/持证评审/统筹管理中承压”（偏官杀印簇）？',
      '2. 紫微命宫气质对照：性格底色与外界印象更接近各簇命宫主星所主（如强势主事、温和幕僚或动中求变），还是子夜换日后截然不同的命局风格？',
      '3. 早年与重大转折年份对照：以学业分水岭、首份工作落定或住址迁动年份反推，区分子平与晚子换日边界。',
    ];
    preClusterSection = `【考时预聚类与反推核验锚点】\n${clusterLines.join('\n')}\n定盘核验问题：\n${anchorPrompts.join('\n')}`;
  }
  const topicOverviewSection = buildUnknownTopicOverview({ data, view, topic, question, isMinor });
  return { facts, preClusterSection, topicOverviewSection };
}
