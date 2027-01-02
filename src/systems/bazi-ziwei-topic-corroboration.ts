import { formatCappedList } from './shared/list-format';
import { KE_BY_MAP, KE_MAP, SHENG_BY_MAP, SHENG_MAP } from './ganzhi-foundation';
import { parseQuestionContext, type QuestionTopic } from './question-context';
import { BAZI_ZIWEI_PILLAR_LABELS, type BaziZiweiPosition, type BaziZiweiView } from './bazi-ziwei-header';
import { pillarPositions } from './bazi/pillar-labels';
import { getSpouseTenGods } from './bazi/natal-facts';
import { normalizeZiweiPalaceName, resolveEffectivePalaceMajorStars, resolveOppositePalaceIndex } from './ziwei/palace-utils';

export type BaziZiweiCorroborationTopic =
  | 'career' | 'wealth' | 'relationships' | 'family' | 'wellbeing'
  | 'travel' | 'academic' | 'house' | 'litigation' | 'social' | 'decision';

interface TopicSpec {
  label: string;
  baziPillars: readonly BaziZiweiPosition[];
  tenGods: readonly string[];
  baziShensha: readonly string[];
  ziweiPalaces: readonly string[];
  goodAux: readonly string[];
  badAux: readonly string[];
  minorBlocked?: boolean;
}

const EXPLICIT_TOPIC_MAP: Readonly<Record<string, BaziZiweiCorroborationTopic>> = {
  career: 'career', wealth: 'wealth', relationships: 'relationships',
  family: 'family', wellbeing: 'wellbeing', mobility: 'travel',
};

const INFERRED_TOPIC_MAP: Readonly<Partial<Record<QuestionTopic, BaziZiweiCorroborationTopic>>> = {
  shiye: 'career', caifu: 'wealth', ganqing: 'relationships', family: 'family',
  guaishen: 'wellbeing', travel: 'travel', academic: 'academic', house: 'house',
  litigation: 'litigation', social: 'social', decision: 'decision',
};

const BASE_GOOD_AUX = ['左辅', '右弼', '天魁', '天钺', '禄存'] as const;
const BASE_BAD_AUX = ['擎羊', '陀罗', '火星', '铃星', '地空', '地劫'] as const;

const TOPIC_SPECS: Readonly<Record<BaziZiweiCorroborationTopic, TopicSpec>> = {
  career: { label: '事业仕途', baziPillars: ['month', 'hour'], tenGods: ['正官', '七杀', '正印', '偏印'], baziShensha: ['天乙贵人', '国印贵人', '驿马', '将星', '禄神'], ziweiPalaces: ['官禄', '命宫'], goodAux: [...BASE_GOOD_AUX, '天马', '文昌', '文曲'], badAux: BASE_BAD_AUX, minorBlocked: true },
  wealth: { label: '求财积蓄', baziPillars: ['month', 'day', 'hour'], tenGods: ['正财', '偏财', '食神', '伤官'], baziShensha: ['禄神', '金舆', '天乙贵人'], ziweiPalaces: ['财帛', '田宅'], goodAux: [...BASE_GOOD_AUX, '天马'], badAux: [...BASE_BAD_AUX, '大耗'], minorBlocked: true },
  relationships: { label: '感情婚恋', baziPillars: ['day'], tenGods: ['正财', '偏财', '正官', '七杀'], baziShensha: ['桃花', '红鸾', '天喜', '孤辰', '寡宿'], ziweiPalaces: ['夫妻', '福德'], goodAux: ['红鸾', '天喜', '左辅', '右弼', '天魁', '天钺', '文昌', '文曲'], badAux: [...BASE_BAD_AUX, '孤辰', '寡宿'], minorBlocked: true },
  family: { label: '家庭六亲', baziPillars: ['year', 'month', 'hour'], tenGods: ['正印', '偏印', '偏财', '比肩', '劫财'], baziShensha: ['天德贵人', '月德贵人', '天乙贵人', '孤辰', '寡宿'], ziweiPalaces: ['父母', '子女', '兄弟'], goodAux: [...BASE_GOOD_AUX, '天德', '月德'], badAux: [...BASE_BAD_AUX, '孤辰', '寡宿'] },
  wellbeing: { label: '身心调养', baziPillars: ['month', 'day'], tenGods: ['正印', '偏印', '比肩', '七杀'], baziShensha: ['天医', '白虎', '血刃', '羊刃', '病符'], ziweiPalaces: ['疾厄', '福德'], goodAux: ['天医', '天德', '月德', '左辅', '右弼', '天魁', '天钺'], badAux: [...BASE_BAD_AUX, '天刑'] },
  travel: { label: '迁移出行', baziPillars: ['year', 'day', 'hour'], tenGods: ['偏财', '七杀', '食神', '伤官'], baziShensha: ['驿马', '飞刃', '劫煞'], ziweiPalaces: ['迁移', '命宫'], goodAux: ['天马', ...BASE_GOOD_AUX], badAux: BASE_BAD_AUX },
  academic: { label: '学业考运', baziPillars: ['month', 'hour'], tenGods: ['正印', '偏印', '食神', '正官'], baziShensha: ['文昌贵人', '学堂', '词馆', '华盖', '太极贵人'], ziweiPalaces: ['官禄', '父母', '命宫'], goodAux: ['文昌', '文曲', '天魁', '天钺', '左辅', '右弼'], badAux: BASE_BAD_AUX },
  house: { label: '家宅置业', baziPillars: ['day', 'hour'], tenGods: ['正印', '偏印', '正财', '偏财'], baziShensha: ['禄神', '金舆', '天德贵人'], ziweiPalaces: ['田宅', '兄弟'], goodAux: BASE_GOOD_AUX, badAux: [...BASE_BAD_AUX, '大耗'] },
  litigation: { label: '官非是非', baziPillars: ['month', 'day', 'hour'], tenGods: ['正官', '七杀', '伤官', '偏印'], baziShensha: ['白虎', '灾煞', '劫煞', '亡神', '羊刃', '官符'], ziweiPalaces: ['迁移', '官禄', '交友'], goodAux: ['左辅', '右弼', '天魁', '天钺', '天德', '月德'], badAux: [...BASE_BAD_AUX, '天刑', '官符', '白虎'] },
  social: { label: '人际贵人', baziPillars: ['year', 'month', 'hour'], tenGods: ['比肩', '劫财', '正印', '食神'], baziShensha: ['天乙贵人', '太极贵人', '天德贵人', '月德贵人', '禄神'], ziweiPalaces: ['交友', '迁移', '兄弟'], goodAux: [...BASE_GOOD_AUX, '文昌', '文曲'], badAux: [...BASE_BAD_AUX, '阴煞'] },
  decision: { label: '抉择取舍', baziPillars: ['month', 'day'], tenGods: ['正印', '偏印', '食神', '正官'], baziShensha: ['天乙贵人', '太极贵人', '将星', '华盖'], ziweiPalaces: ['命宫', '福德', '官禄'], goodAux: [...BASE_GOOD_AUX, '文昌', '文曲'], badAux: BASE_BAD_AUX },
};

const VOID_STARS = new Set(['地空', '地劫', '空亡', '截空', '截路', '旬空', '副旬空']);
const SELF_PALACES = new Set(['命', '财帛', '官禄', '田宅', '福德', '疾厄']);
const WEAK_STATUSES = new Set(['极弱', '身弱', '偏弱']);
const ADVERSE_SHENSHA = new Set(['孤辰', '寡宿', '白虎', '血刃', '病符', '灾煞', '劫煞', '亡神', '官符', '飞刃']);

function getTenGodElement(dayElement: string, tenGod: string): string {
  if (tenGod === '比肩' || tenGod === '劫财') return dayElement;
  if (tenGod === '食神' || tenGod === '伤官') return (SHENG_MAP as Record<string, string>)[dayElement] ?? '';
  if (tenGod === '正财' || tenGod === '偏财') return (KE_MAP as Record<string, string>)[dayElement] ?? '';
  if (tenGod === '正官' || tenGod === '七杀') return (KE_BY_MAP as Record<string, string>)[dayElement] ?? '';
  if (tenGod === '正印' || tenGod === '偏印') return (SHENG_BY_MAP as Record<string, string>)[dayElement] ?? '';
  return '';
}

export function resolveBaziZiweiCorroborationTopic(
  question: string,
  explicitTopic?: string,
  isMinor = false,
): BaziZiweiCorroborationTopic | undefined {
  if (explicitTopic && EXPLICIT_TOPIC_MAP[explicitTopic]) {
    const mapped = EXPLICIT_TOPIC_MAP[explicitTopic];
    return isMinor && TOPIC_SPECS[mapped].minorBlocked ? undefined : mapped;
  }
  const ctx = parseQuestionContext(question);
  if (ctx.inferredTopic === 'general') return undefined;
  const candidates = ctx.allTopics?.length ? ctx.allTopics : [ctx.inferredTopic];
  for (const cand of candidates) {
    const mapped = INFERRED_TOPIC_MAP[cand];
    if (!mapped) continue;
    if (isMinor && TOPIC_SPECS[mapped].minorBlocked) continue;
    return mapped;
  }
  return undefined;
}

function analyzeBaziFacet(
  view: BaziZiweiView,
  topic: BaziZiweiCorroborationTopic,
  spec: TopicSpec,
  gender: 'male' | 'female' | undefined,
  isMinor: boolean,
) {
  const { pillars, natalFacts, shensha, usefulGod, strength, baziLocated } = view;
  const dayElement = pillars.day.stemElement;
  const fav = new Set(usefulGod.favorableWuxing);
  const unfav = new Set(usefulGod.unfavorableWuxing);
  const tenGods = topic === 'relationships'
    ? (gender ? getSpouseTenGods(gender) : spec.tenGods)
    : topic === 'family' && isMinor
      ? ['正印', '偏印', '偏财', '比肩', '劫财']
      : spec.tenGods;
  const targetPillars: readonly BaziZiweiPosition[] = topic === 'family' && isMinor ? ['year', 'month'] : spec.baziPillars;
  const voidSet = new Set(pillars.day.voidBranches);

  const posSignals: string[] = [];
  const negSignals: string[] = [];
  const godDetails: string[] = [];

  for (const god of tenGods) {
    const entry = natalFacts.tenGodDistribution.find((d) => d.tenGod === god);
    if (!entry || (!entry.visible.length && !entry.hidden.length)) continue;
    const el = getTenGodElement(dayElement, god);
    const tone = fav.has(el) ? '喜' : unfav.has(el) ? '忌' : '平';
    const vis = entry.visible.map((p) => BAZI_ZIWEI_PILLAR_LABELS[p]).join('');
    const hid = entry.hidden.map((h) => BAZI_ZIWEI_PILLAR_LABELS[h.position]).join('');
    const allPos = [...new Set([...entry.visible, ...entry.hidden.map((h) => h.position)])];
    const isVoid = allPos.every((p) => voidSet.has(pillars[p].zhi));
    const hasRoot = entry.hidden.length > 0;
    godDetails.push(`${god}[${[vis ? `透${vis}` : '', hid ? `藏${hid}` : ''].filter(Boolean).join('·')}·${tone}${isVoid ? '·空亡' : ''}]`);

    if (tone === '喜') {
      if (isVoid) negSignals.push(`${god}为喜但落空亡`);
      else if (WEAK_STATUSES.has(strength.status) && ['wealth', 'career', 'relationships'].includes(topic) && ['正财', '偏财', '正官', '七杀'].includes(god)) {
        negSignals.push(`喜${god}但日主${strength.status}承压`);
      } else if (hasRoot || entry.visible.length > 0) {
        posSignals.push(`${god}为喜${hasRoot ? '有根' : '透干'}`);
      }
    } else if (tone === '忌') {
      if (entry.visible.length > 0 && !isVoid) negSignals.push(`忌神${god}明透承压`);
      else if (hasRoot && !isVoid) negSignals.push(`忌神${god}藏支暗耗`);
    }
  }
  if (!godDetails.length) negSignals.push(`主事十神(${tenGods.slice(0, 2).join('/')})原局明暗皆缺`);

  const relTags: string[] = [];
  const voidPillars: string[] = [];
  for (const pos of targetPillars) {
    const label = BAZI_ZIWEI_PILLAR_LABELS[pos];
    if (voidSet.has(pillars[pos].zhi)) voidPillars.push(`${label}支${pillars[pos].zhi}空亡`);
    for (const r of natalFacts.relations) {
      if (!r.positions.includes(pos) || r.kind === 'sameStem') continue;
      const tag = `${r.positions.map((p) => BAZI_ZIWEI_PILLAR_LABELS[p]).join('')}${r.name}`;
      if (!relTags.includes(tag)) relTags.push(tag);
      if (r.kind === 'liuchong' || r.kind === 'tiankediChong' || r.kind === 'xing') negSignals.push(`${label}柱逢${r.name}`);
      else if (r.kind === 'liuhe' || r.name === '三合局') posSignals.push(`${label}柱见${r.name}`);
    }
  }
  if (voidPillars.length) negSignals.push(voidPillars[0]!);

  if (topic === 'wealth' || topic === 'house') {
    for (const st of usefulGod.storehouseProfile?.entries ?? []) {
      if (st.tenGodRole !== '财库') continue;
      if (st.openState === '过冲损根' || st.openState === '冲墓损根') negSignals.push(`${st.branch}财库${st.openState}`);
      else if (st.wuxingTone === '喜用' && (st.openState === '刑冲开库' || st.openState === '透干自开')) posSignals.push(`${st.branch}喜用财库已开`);
    }
  }

  if (topic === 'wellbeing') {
    const elCount = new Map<string, number>();
    for (const pos of pillarPositions) {
      elCount.set(pillars[pos].stemElement, (elCount.get(pillars[pos].stemElement) ?? 0) + 1);
      elCount.set(pillars[pos].branchElement, (elCount.get(pillars[pos].branchElement) ?? 0) + 1);
    }
    for (const [el, cnt] of elCount) {
      if (cnt >= 4 && unfav.has(el)) negSignals.push(`忌神${el}偏亢`);
    }
  }

  const shenshaHits: string[] = [];
  for (const e of shensha.entries) {
    if (!spec.baziShensha.includes(e.name)) continue;
    const tag = `${e.name}@${BAZI_ZIWEI_PILLAR_LABELS[e.position]}`;
    if (!shenshaHits.includes(tag)) shenshaHits.push(tag);
    if (ADVERSE_SHENSHA.has(e.name) && targetPillars.includes(e.position)) negSignals.push(`${tag}带煞`);
    else if (!ADVERSE_SHENSHA.has(e.name) && !voidSet.has(pillars[e.position].zhi)) posSignals.push(`${tag}助力`);
  }

  const clarity = usefulGod.clarityProfile;
  let pressureNote = `用神${usefulGod.useful}`;
  if (clarity) {
    pressureNote = `用神${usefulGod.useful}(${clarity.truthStatus}·${clarity.avoidControlStatus})`;
    if (clarity.truthStatus === '虚浮无根' || clarity.truthStatus === '原局缺位' || clarity.avoidControlStatus === '忌神肆虐') {
      negSignals.push(`用神${usefulGod.useful}呈${clarity.truthStatus}/${clarity.avoidControlStatus}`);
    } else if (clarity.truthStatus === '真神得用' && clarity.avoidControlStatus === '忌神受制') {
      posSignals.push(`用神${usefulGod.useful}真神得用`);
    }
  }
  if (baziLocated) {
    const yrEl = baziLocated.year.branchElement;
    const hasFav = fav.has(baziLocated.year.stemElement) || fav.has(yrEl);
    const hasUnfav = unfav.has(baziLocated.year.stemElement) || unfav.has(yrEl);
    const yrStatus = hasFav && hasUnfav ? '喜忌并见' : hasFav ? '含喜用' : hasUnfav ? '忌神承压' : '平';
    const yrNote = `流年${baziLocated.year.ganZhi}(${yrStatus})`;
    pressureNote += `；${yrNote}`;
  }

  const sortedGods = [...godDetails].sort((a, b) => Number(b.includes('空亡')) - Number(a.includes('空亡')));
  const sortedRels = [...relTags].sort((a, b) => Number(/冲|刑/.test(b)) - Number(/冲|刑/.test(a)));
  const tenGodText = formatCappedList(sortedGods, 3) || `${tenGods.slice(0, 2).join('/')}缺`;
  const relText = [formatCappedList(sortedRels, 2), formatCappedList(voidPillars, 1)].filter(Boolean).join('、') || '柱位无显著冲刑空亡';
  const summary = `${tenGodText}；${relText}${shenshaHits.length ? `；${formatCappedList(shenshaHits, 2)}` : ''}；${pressureNote}`;
  return { summary, posSignals: [...new Set(posSignals)], negSignals: [...new Set(negSignals)] };
}

function analyzeZiweiFacet(
  view: BaziZiweiView,
  spec: TopicSpec,
  detail: 'concise' | 'standard' | 'professional',
) {
  const palaces = view.ziwei.palaces;
  const primary = spec.ziweiPalaces
    .map((name) => palaces.find((p) => normalizeZiweiPalaceName(p.name) === normalizeZiweiPalaceName(name)))
    .find((p): p is NonNullable<typeof p> => Boolean(p)) ?? palaces[0]!;
  const primaryNorm = normalizeZiweiPalaceName(primary.name);
  const oppIdx = resolveOppositePalaceIndex(primary.index);
  const triadIndexes = new Set([primary.index, oppIdx, (primary.index + 4) % 12, (primary.index + 8) % 12]);
  const triadPalaces = palaces.filter((p) => triadIndexes.has(p.index));

  const posSignals: string[] = [];
  const negSignals: string[] = [];

  const eff = resolveEffectivePalaceMajorStars(palaces, primary);
  const majorLabel = eff.stars.length
    ? `${eff.isBorrowed ? `借${eff.sourcePalace?.name}` : ''}${eff.stars.map((s) => `${s.name}${s.brightness ?? ''}${s.mutagen ? `化${s.mutagen}` : ''}`).join('·')}`
    : '无主星';

  const localAll = [...primary.majorStars, ...primary.minorStars, ...primary.adjectiveStars];
  const localGood = [...new Set(localAll.filter((s) => spec.goodAux.includes(s.name)).map((s) => s.name))];
  const localBad = [...new Set(localAll.filter((s) => spec.badAux.includes(s.name) || VOID_STARS.has(s.name)).map((s) => s.name))];
  const triadGood = [...new Set(triadPalaces.filter((p) => p.index !== primary.index).flatMap((p) => [...p.minorStars, ...p.adjectiveStars]).filter((s) => spec.goodAux.includes(s.name)).map((s) => s.name))];
  const triadBad = [...new Set(triadPalaces.filter((p) => p.index !== primary.index).flatMap((p) => [...p.minorStars, ...p.adjectiveStars]).filter((s) => spec.badAux.includes(s.name)).map((s) => s.name))];

  if (localBad.some((s) => VOID_STARS.has(s))) {
    negSignals.push(`${primary.name}逢${localBad.filter((s) => VOID_STARS.has(s)).join('/')}`);
  } else if (localBad.length) {
    negSignals.push(`${primary.name}坐煞(${localBad.slice(0, 2).join('、')})`);
  }
  if (eff.stars.some((s) => s.brightness === '陷')) negSignals.push(`${primary.name}主星落陷`);
  if (localGood.length) posSignals.push(`${primary.name}见${localGood.slice(0, 2).join('、')}`);
  else if (triadGood.length >= 2) posSignals.push(`${primary.name}三方会吉(${triadGood.slice(0, 2).join('、')})`);

  const birthLu = [...primary.majorStars, ...primary.minorStars].filter((s) => s.mutagen === '禄' && s.brightness !== '陷');
  const birthAuthority = [...primary.majorStars, ...primary.minorStars].filter((s) => s.mutagen === '权' || s.mutagen === '科');
  const birthJi = [...primary.majorStars, ...primary.minorStars].filter((s) => s.mutagen === '忌');
  if (birthLu.length) posSignals.push(`${primary.name}生年化禄(${birthLu[0]!.name})`);
  if (birthAuthority.length) posSignals.push(`${primary.name}生年化${birthAuthority[0]!.mutagen}(${birthAuthority[0]!.name})`);
  if (birthJi.length) negSignals.push(`${primary.name}坐生年化忌(${birthJi[0]!.name})`);

  const flyNotes: string[] = [];
  for (const ft of primary.flyingTransformations) {
    if (ft.relation === 'self' && (ft.mutagen === '禄' || ft.mutagen === '忌')) {
      flyNotes.push(`自化${ft.mutagen}(${ft.star})`);
      if (ft.mutagen === '忌') negSignals.push(`${primary.name}自化忌`);
      else posSignals.push(`${primary.name}自化禄`);
    } else if (ft.mutagen === '禄' && SELF_PALACES.has(normalizeZiweiPalaceName(ft.targetName))) {
      flyNotes.push(`飞禄入${ft.targetName}`);
      posSignals.push(`${primary.name}飞禄入我宫(${ft.targetName})`);
    } else if (ft.mutagen === '忌') {
      const targetNorm = normalizeZiweiPalaceName(ft.targetName);
      if (ft.relation === 'opposite') {
        flyNotes.push(`飞忌入${ft.targetName}冲本宫`);
        negSignals.push(`${primary.name}飞忌冲本宫`);
      } else if (SELF_PALACES.has(targetNorm) && targetNorm !== primaryNorm) {
        flyNotes.push(`飞忌入${ft.targetName}`);
        negSignals.push(`${primary.name}飞忌入${ft.targetName}`);
      }
    }
  }
  for (const other of palaces) {
    if (other.index === primary.index) continue;
    for (const ft of other.flyingTransformations) {
      if (ft.mutagen === '忌' && ft.targetIndex === oppIdx) {
        const tag = `${other.name}飞忌冲${primary.name}`;
        flyNotes.push(tag); negSignals.push(tag);
      } else if (ft.mutagen === '忌' && ft.targetIndex === primary.index && SELF_PALACES.has(normalizeZiweiPalaceName(other.name))) {
        const tag = `${other.name}飞忌入${primary.name}`;
        flyNotes.push(tag); negSignals.push(tag);
      } else if (ft.mutagen === '禄' && ft.targetIndex === primary.index && SELF_PALACES.has(normalizeZiweiPalaceName(other.name))) {
        const tag = `${other.name}飞禄入${primary.name}`;
        flyNotes.push(tag); posSignals.push(tag);
      }
    }
  }
  const scopeNotes: string[] = [];
  const ref = view.ziweiReference;
  if (ref?.layers) {
    const decLabel = ref.decadalPeriod.kind === 'childhood' ? '童限' : '大限';
    for (const [key, layer] of [['decadal', ref.layers.decadal], ['yearly', ref.layers.yearly]] as const) {
      if (!layer) continue;
      const tag = key === 'decadal' ? decLabel : '流年';
      for (const m of layer.mutagenPlacements ?? []) {
        if (m.targetIndex === primary.index) {
          scopeNotes.push(`${tag}化${m.mutagen}${m.star}入${primary.name}`);
          (m.mutagen === '忌' ? negSignals : posSignals).push(`${tag}化${m.mutagen}入${primary.name}`);
        } else if (m.targetIndex === oppIdx && (m.mutagen === '忌' || m.mutagen === '禄')) {
          const act = m.mutagen === '忌' ? '冲' : '照';
          scopeNotes.push(`${tag}化${m.mutagen}${act}${primary.name}`);
          (m.mutagen === '忌' ? negSignals : posSignals).push(`${tag}化${m.mutagen}${act}${primary.name}`);
        }
      }
      if (layer.index === primary.index) scopeNotes.push(`${tag}命宫叠${primary.name}`);
    }
  }

  const birthTag = [...birthLu, ...birthAuthority, ...birthJi].map((s) => `生年化${s.mutagen}${s.name}`).join('、');
  const auxPart = [
    localGood.length ? `吉[${localGood.slice(0, 3).join('·')}]` : triadGood.length ? `三方吉[${triadGood.slice(0, 2).join('·')}]` : '',
    localBad.length ? `煞忌[${localBad.slice(0, 3).join('·')}]` : (detail === 'professional' && triadBad.length ? `三方煞[${triadBad.slice(0, 2).join('·')}]` : ''),
  ].filter(Boolean).join(' ');
  const sortedFly = [...flyNotes].sort((a, b) => Number(b.includes('忌')) - Number(a.includes('忌')));
  const sortedScope = [...scopeNotes].sort((a, b) => Number(b.includes('忌')) - Number(a.includes('忌')));
  const summary = `${primary.name}${primary.earthlyBranch}[${majorLabel}]${auxPart ? `·${auxPart}` : ''}；飞化：${formatCappedList(sortedFly, 2) || '无本宫自化忌或冲本'}；四化：${[birthTag, formatCappedList(sortedScope, 3)].filter(Boolean).join('、') || '本宫未见生年或运限四化直入'}`;
  return { summary, posSignals: [...new Set(posSignals)], negSignals: [...new Set(negSignals)] };
}

function buildCrossSynthesisLine(baziPos: readonly string[], baziNeg: readonly string[], ziweiPos: readonly string[], ziweiNeg: readonly string[], compact = false): string {
  const parts: string[] = [];
  if (baziPos.length && ziweiPos.length) parts.push(`双喜共振：八字${baziPos[0]}与紫微${ziweiPos[0]}同向发力`);
  if (baziNeg.length && ziweiNeg.length) parts.push(`双压共振：八字${baziNeg[0]}与紫微${ziweiNeg[0]}同向承压，宜守成控耗`);
  if (baziPos.length && ziweiNeg.length) parts.push(`分歧制衡：八字${baziPos[0]}，然紫微${ziweiNeg[0]}（防宫位虚耗冲克，待岁运解忌方稳）`);
  else if (baziNeg.length && ziweiPos.length) parts.push(`分歧制衡：八字${baziNeg[0]}，然紫微${ziweiPos[0]}（紫微显助力而八字承压，须借喜用岁运补根落地）`);
  if (!parts.length) {
    const single = baziPos[0] ? `八字${baziPos[0]}` : baziNeg[0] ? `八字${baziNeg[0]}` : ziweiPos[0] ? `紫微${ziweiPos[0]}` : ziweiNeg[0] ? `紫微${ziweiNeg[0]}` : '双盘均呈平局中性';
    return `${single}；各自依单盘主线参断，不作跨体系打分。`;
  }
  const tailNotes = [
    baziPos.length > 1 ? `八字喜${baziPos.length}` : '',
    baziNeg.length > 1 ? `八字压${baziNeg.length}` : '',
    ziweiPos.length > 1 ? `紫微喜${ziweiPos.length}` : '',
    ziweiNeg.length > 1 ? `紫微压${ziweiNeg.length}` : '',
  ].filter(Boolean);
  return compact
    ? `${parts.slice(0, 2).join('｜')}（不作跨体系打分）。`
    : `${parts.slice(0, 2).join('｜')}${tailNotes.length ? `［汇总：${tailNotes.join('/')}］` : ''}（仅列同向信号与分歧条件，不作跨体系打分）。`;
}

/**
 * 为精确盘及已选定单一候选生成「八字×紫微同题互证」段落（纯函数、无副作用）。
 * 通用/总览盘或未选定候选时返回空字符串，0 开销、0 字符。
 */
export function buildBaziZiweiTopicCorroborationBlock(params: {
  view: BaziZiweiView;
  question: string;
  explicitTopic?: string;
  detail?: 'concise' | 'standard' | 'professional';
  gender?: 'male' | 'female';
  isMinor?: boolean;
}): string {
  const { view, question, explicitTopic, detail = 'standard', gender, isMinor = false } = params;
  const topic = resolveBaziZiweiCorroborationTopic(question, explicitTopic, isMinor);
  if (!topic) return '';

  const spec = TOPIC_SPECS[topic];
  const bazi = analyzeBaziFacet(view, topic, spec, gender, isMinor);
  const ziwei = analyzeZiweiFacet(view, spec, detail);
  const cross = buildCrossSynthesisLine(bazi.posSignals, bazi.negSignals, ziwei.posSignals, ziwei.negSignals, detail !== 'professional');
  const guard = topic === 'wellbeing' ? '［传统五行取象参考·非医疗诊断］' : '';

  return [
    `【双盘同题互证·${spec.label}】`,
    `八字面：${guard}${bazi.summary}。`,
    `紫微面：${ziwei.summary}。`,
    `同题对照：${cross}`,
  ].join('\n');
}
