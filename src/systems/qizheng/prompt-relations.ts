import copy from './qizheng-interpretation.json';
import qizhengData from './qizheng-tables.json';
import { indexBy, matchRules } from '../shared/declarative';
import { isKe, isSheng } from '../ganzhi-foundation';
import { QIZHENG_PALACE_RULERS as masters, qizhengAngularDistance, qizhengStarElement, qizhengStarName, transformRelation } from './tradition';
import type { QizhengData } from '../qizheng';

type Data = QizhengData;
type Star = Data['stars'][number];

const signs = [...copy.signOrder];
const supportContacts = new Set(copy.supportContacts);
const controlContacts = new Set(copy.controlContacts);
const hostileContacts = new Set(copy.hostileContacts);
const immediateContacts = new Set(copy.immediateContacts);
const REMAINDER_STARS = new Set(['罗睺', '计都', '月孛', '紫炁']);
const NODE_STARS = new Set(['罗睺', '计都']);
const fmtAspectType = (type: string) => (type === '合相' ? '同宫' : type);
export function fmtCrossSafeAspect(type: string, signIdx1?: number, signIdx2?: number, closeness?: string): string {
  const base = fmtAspectType(type);
  if (signIdx1 === undefined || signIdx2 === undefined) return base;
  const diff = Math.min(Math.abs(signIdx1 - signIdx2), 12 - Math.abs(signIdx1 - signIdx2));
  const tight = closeness === '紧密';
  if (base === '同宫' && diff !== 0) return tight ? '跨宫紧合' : '跨宫近度';
  if (base === '对照' && diff !== 6) return tight ? '跨宫紧冲' : '跨宫偏照';
  return base;
}

export function formatQizhengClock(value: string) {
  return value.replace(/(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})(?:\.000)?Z?/g,
    (_, year, month, day, clock) => `${year}年${Number(month)}月${Number(day)}日 ${clock}`);
}

export function describeMeasuredLimit(limit: NonNullable<NonNullable<Data['timeLords']>['currentMajorLimit']>) {
  const ruler = qizhengStarName(limit.limitDuZhu) ?? limit.limitDuZhu;
  return `${limit.signBranch}宫${limit.palace}，限度${limit.limitXiu}宿${limit.limitXiuDegree.toFixed(2)}度，限度主星${ruler}${limit.isPostCycle ? `，第${limit.cycleNumber}轮` : ''}`;
}

export function formatTenStemTransformTag(
  item: Data['tenStemTransforms']['transforms'][number],
  duRelToMing: string,
): { effect: string; rescueNote: string } {
  const rescuesMingViaDu = item.relToMingZhu === '用' && item.relToDuZhu === '难' && duRelToMing === '难';
  if (item.protectsMing && item.harmsMing) return { effect: '十干本义护命/五行属性克命', rescueNote: '' };
  if (item.harmsMing) return { effect: '克命', rescueNote: '' };
  if (rescuesMingViaDu) return { effect: '制难护命（泄命克度）', rescueNote: '' };
  if (item.relToDuZhu === '难') return { effect: '克度不克命', rescueNote: '' };
  if (item.protectsMing) return { effect: '护命', rescueNote: '' };
  return { effect: '', rescueNote: '' };
}

export function resolveDuRelToMing(mingZhuRaw: string, duZhuRaw: string): string {
  const ming = qizhengStarName(mingZhuRaw);
  const du = qizhengStarName(duZhuRaw);
  return ming && du ? transformRelation(ming, du) : '';
}

export function qizhengUpgradeHighlights(
  data: Data,
  limit: NonNullable<Data['timeLords']>['currentMajorLimit'] | null,
  hasFlow: boolean,
  omitMajorLimit = false,
) {
  const duRelToMing = resolveDuRelToMing(data.mingZhu, data.mingDu.duZhu);
  const transformations = data.tenStemTransforms.transforms.filter(({ role, protectsMing, harmsMing, turnsDifficult, relToDuZhu }) =>
    role === '天禄' || role === '天刑' || protectsMing || harmsMing || turnsDifficult || relToDuZhu === '难');
  const mingStar = data.stars.find((s) => (qizhengStarName(s.name) ?? s.name) === (qizhengStarName(data.mingZhu) ?? data.mingZhu));
  const sunStar = data.stars.find((s) => s.name === '太阳');
  const mingSunSep = mingStar && sunStar && new Set(['水星', '金星', '火星', '木星', '土星']).has(qizhengStarName(mingStar.name) ?? mingStar.name)
    ? Math.abs(((mingStar.longitude - sunStar.longitude + 540) % 360) - 180)
    : undefined;
  const mingSunCombustHighlight = mingStar && mingSunSep !== undefined && mingSunSep <= 3
    ? `命主${mingStar.name}伏日焦伤(${mingSunSep.toFixed(2)}°，防晦暗受掩)。`
    : '';
  return [
    mingSunCombustHighlight,
    `${data.tenStemTransforms.yearStem}干化曜：${transformations.map((item) => {
      const rescues = item.relToMingZhu === '用' && item.relToDuZhu === '难' && duRelToMing === '难';
      const tag = item.harmsMing ? '克命'
        : rescues ? '制难护命'
          : item.relToDuZhu === '难' ? '克度'
            : item.turnsDifficult ? '转难'
              : item.protectsMing ? '护命' : '';
      return `${item.role}${item.star}${tag}`;
    }).join('、')}。`,
    `古典格局：${data.patterns.map((pattern) => pattern.name).join('、') || '所核格局未见成格'}。`,
    limit && !omitMajorLimit ? `${hasFlow ? '流曜参考' : '出生基准'}洞微大限：${describeMeasuredLimit(limit)}。` : '',
  ].filter(Boolean);
}

export function buildQizhengPatternRelations(data: Data): string {
  const starByName = indexBy(data.stars, ({ name }) => qizhengStarName(name) ?? name);
  const resolveStar = (name: string) => starByName.get(qizhengStarName(name) ?? name);

  const starState = (s: Star): { strong: boolean; isFall: boolean; retroAffected: boolean; isRemainder: boolean; label: string } => {
    const canonical = qizhengStarName(s.name) ?? s.name;
    const isRemainder = REMAINDER_STARS.has(canonical);
    const isNode = NODE_STARS.has(canonical);
    const isStrong = s.dignityStates.some((state) => state !== 'fall');
    const isFall = s.dignityStates.includes('fall');
    const retroAffected = Boolean(s.retrograde && !isRemainder);
    const dignity = isStrong ? s.dignity : isFall ? '失陷' : isRemainder || s.dignity === '—' ? '余奴' : '平';
    const retroLabel = isNode ? '常逆' : s.retrograde ? '逆行' : '';
    return {
      strong: isStrong && !retroAffected,
      isFall,
      retroAffected,
      isRemainder,
      label: retroLabel ? `${dignity}·${retroLabel}` : dignity,
    };
  };
  const palaceRelations: Readonly<Partial<Record<number, string>>> = qizhengData.palaceRelations;
  const palaceRelation = (first: number, second: number) => {
    const diff = Math.abs(first - second);
    return palaceRelations[Math.min(diff, 12 - diff)] ?? null;
  };

  const pairKey = (first: string, second: string) => first < second ? `${first}:${second}` : `${second}:${first}`;
  const aspectsByPair = new Map<string, Data['aspects'][number]>();
  for (const aspect of data.aspects) {
    if (aspect.type === '六合') continue;
    const key = pairKey(aspect.star1, aspect.star2);
    if (!aspectsByPair.has(key)) aspectsByPair.set(key, aspect);
  }
  const aspectBetween = (first: Star, second: Star) => aspectsByPair.get(pairKey(first.name, second.name));

  const lines: string[] = [];
  const mingStar = resolveStar(data.mingZhu);
  const duStar = resolveStar(data.mingDu.duZhu);

  if (mingStar && duStar) {
    const mingElem = qizhengStarElement(data.mingZhu) ?? data.enNan.mingElement;
    const duElem = qizhengStarElement(data.mingDu.duZhu) ?? '';
    const mSt = starState(mingStar);
    const dSt = starState(duStar);
    const [rel = qizhengData.masterRelations.controls] = matchRules(null, [
      { when: () => mingStar.name === duStar.name, produce: qizhengData.masterRelations.sameStar },
      { when: () => mingElem === duElem, produce: qizhengData.masterRelations.sameElement },
      { when: () => isSheng(duElem, mingElem), produce: qizhengData.masterRelations.supported },
      { when: () => isSheng(mingElem, duElem), produce: qizhengData.masterRelations.supports },
      { when: () => isKe(duElem, mingElem), produce: qizhengData.masterRelations.controlled },
    ]);
    const asp = mingStar.name === duStar.name ? null : aspectBetween(mingStar, duStar);
    lines.push(
      `命主与度主协同：命主${mingStar.name}（${mingStar.palace}·${mSt.label}）、度主${duStar.name}（${duStar.palace}·${dSt.label}），${rel}${asp ? `，且成${fmtCrossSafeAspect(asp.type, mingStar.signIndex, duStar.signIndex)}吊照` : ''}。`,
    );
  }

  const resolveStars = (names: readonly string[]) => names.flatMap((name) => {
    const star = resolveStar(name);
    return star ? [star] : [];
  });
  const { enStars, yongStars, nanStars, chouStars, yuNuStars } = data.enNan;
  const enObjs = resolveStars(enStars), yongObjs = resolveStars(yongStars);
  const contactsWithMing = (star: Star, includeSelf = true) => ({
    toMingGong: palaceRelation(star.signIndex, data.mingGong),
    toMingStar: mingStar && (includeSelf || mingStar.name !== star.name) ? aspectBetween(star, mingStar) : null,
    toMingStarSign1: star.signIndex,
    toMingStarSign2: mingStar?.signIndex,
  });
    const contactLabels = (contact: ReturnType<typeof contactsWithMing>, verb: string) =>
    [contact.toMingGong && `${contact.toMingGong}${verb}命宫`,
      contact.toMingStar && `${fmtCrossSafeAspect(contact.toMingStar.type, contact.toMingStarSign1, contact.toMingStarSign2)}${verb === '照' ? '' : verb}命主`].filter(Boolean);

  const sunStar = resolveStar('太阳');
  const describeSupport = (role: string, list: Star[]) =>
    list.map((s) => {
      const st = starState(s);
      const links = contactLabels(contactsWithMing(s, false), '照');
      const sunBurnSep = qizhengStarName(s.name) === '太阳' && mingStar && (qizhengStarName(mingStar.name) ?? mingStar.name) !== '太阳'
        ? qizhengAngularDistance(s.longitude, mingStar.longitude)
        : undefined;
      const burnCaveat = sunBurnSep !== undefined && sunBurnSep <= 5
        ? `；惟太阳紧逼命主${mingStar!.name}(${sunBurnSep.toFixed(2)}°·伏日焦伤)，先受煎熬历练后方得用`
        : '';
      const power = st.strong ? '得位有力'
        : st.isFall && st.retroAffected ? '失陷且逆行减力'
          : st.isFall ? '失陷减力'
            : st.retroAffected && s.dignityStates.some((d) => d !== 'fall') ? '得位但逆行迟滞'
              : st.retroAffected ? '逆行迟滞'
                : st.isRemainder ? '余奴辅曜' : st.label.startsWith('平') ? '平位常势' : '中平';
      return `${role}${s.name}（${s.palace}·${st.label}·${power}${links.length ? `；${links.join('、')}` : ''}${burnCaveat}）`;
    });

  lines.push(`恩星助益：${describeSupport('恩', enObjs).join('；') || '无'}。`);
  lines.push(`用星生发：${describeSupport('用', yongObjs).join('；') || '无'}。`);

  const threats: string[] = [];
  for (const nan of resolveStars(nanStars)) {
    const st = starState(nan);
    const contact = contactsWithMing(nan);
    if (!contact.toMingGong && !contact.toMingStar) continue;

    const describeRescue = (stars: Star[], role: '恩星' | '用星') => stars.flatMap((star) => {
      const position = palaceRelation(star.signIndex, nan.signIndex) ?? '';
      const aspect = aspectBetween(star, nan);
      const applies = role === '恩星'
        ? [position, aspect?.type ?? '', palaceRelation(star.signIndex, data.mingGong) ?? ''].some((c) => supportContacts.has(c))
        : controlContacts.has(position) || Boolean(aspect);
      if (!applies) return [];
      const rescueLabels = copy.rescueLabels[role];
      let tag = position === '同宫' || position === '三方' ? rescueLabels[position] : rescueLabels.other;
      if (position === '同宫') {
        const dist = qizhengAngularDistance(star.longitude, nan.longitude);
        tag = dist <= 3 ? `同宫紧贴(${dist.toFixed(2)}°·优先解救)` : dist > 8 ? `同宫散度(${dist.toFixed(1)}°·救应偏缓)` : tag;
      }
      return [`${role}${star.name}（${starState(star).label}·${tag}）`];
    });
    const hitTags = contactLabels(contact, '克').join('、');
    const rescueText = [...describeRescue(enObjs, '恩星'), ...describeRescue(yongObjs, '用星')].join('、') || copy.noRescue;
    threats.push(`难星${nan.name}（${nan.palace}·${st.label}，${hitTags}）→解救：${rescueText}`);
  }

  for (const chou of resolveStars(chouStars)) {
    const st = starState(chou);
    const hitEns = enObjs
      .map((en) => {
        const rel = palaceRelation(chou.signIndex, en.signIndex);
        const asp = aspectBetween(chou, en);
        return (hostileContacts.has(rel ?? '') || asp) ? `${en.name}（${fmtCrossSafeAspect(asp?.type ?? rel ?? '', asp ? chou.signIndex : undefined, asp ? en.signIndex : undefined)}）` : null;
      })
      .filter((x): x is string => Boolean(x));
    const toMingGong = palaceRelation(chou.signIndex, data.mingGong);
    const confrontsMing = immediateContacts.has(toMingGong ?? '');
    if (!hitEns.length && !confrontsMing) continue;
    const mingCheck = mingStar && (supportContacts.has(palaceRelation(mingStar.signIndex, chou.signIndex) ?? '') || aspectBetween(mingStar, chou))
      ? `命主${mingStar.name}可制仇`
      : '';
    const hitDesc = [hitEns.length ? `伤恩星${hitEns.join('、')}` : '', confrontsMing ? `${toMingGong}临命` : ''].filter(Boolean).join('、');
    threats.push(`仇星${chou.name}（${chou.palace}·${st.label}，${hitDesc}）→制衡：${mingCheck || '须防恩星受克减力'}`);
  }

  lines.push(`难仇克制与解救链：${threats.join('；') || copy.noThreats}。`);
  if (yuNuStars?.length) {
    const yuNuHits = resolveStars(yuNuStars).flatMap((star) => {
      const links = contactLabels(contactsWithMing(star), '照');
      if (!links.length) return [];
      const canonical = qizhengStarName(star.name) ?? star.name;
      const isEn = enStars.includes(canonical);
      const tag = isEn && canonical === '紫炁'
        ? '〔虽名同气余奴，惟紫炁祥瑞且兼恩星护命，不作凶奴猛犯论〕'
        : canonical === '紫炁'
          ? '〔虽名同气余奴，惟紫炁本质祥瑞且属比和，不作凶奴猛犯论〕'
          : isEn
            ? '〔虽名同气余奴，惟居恩星护命，不作凶奴猛犯论〕'
            : '，防同气余奴夺主减力';
      return [`${star.name}（${star.palace}·${links.join('、')}）${tag}`];
    });
    lines.push(`余奴犯主核验：${yuNuHits.length ? yuNuHits.join('、') : `${yuNuStars.join('、')}未直接交会命主`}。`);
  }
  const dingDuFlanking = (data as { dingDuFlanking?: ReturnType<typeof import('./tradition').evaluateQizhengDingDuAndFlanking> }).dingDuFlanking;
  if (dingDuFlanking) {
    const polarityLabel = { afflicting: '伤克', supportive: '助益', neutral: '中性' } as const;
    const hitList = dingDuFlanking.dingDuHits.map((hit) =>
      `${hit.star}${hit.tightness === 'exact' ? '紧贴(≤1°)' : '近度(≤3°)'}${hit.targetLabel}(${hit.orbDeg.toFixed(2)}°·对命${hit.relationToMingZhu}/对度${hit.relationToDuZhu}·${polarityLabel[hit.polarity]})`,
    );
    lines.push(`顶度伤克核验：${hitList.length ? hitList.join('；') : '命度及度主 3° 内无星曜紧贴顶度'}。`);
    const { flanking, chaoGong } = dingDuFlanking;
    const flankDesc = flanking.isFlanked
      ? `两邻夹命(${flanking.prevPalace.join('、')}×${flanking.nextPalace.join('、')})`
      : flanking.prevPalace.length || flanking.nextPalace.length
        ? `单邻守望(${[...flanking.prevPalace, ...flanking.nextPalace].join('、')})`
        : '两邻宫无星夹命';
    const chaoDesc = [
      chaoGong.trineStars.length ? `三方朝拱(${chaoGong.trineStars.join('、')})` : '',
      chaoGong.opposingStars.length ? `对宫照临(${chaoGong.opposingStars.join('、')})` : '',
    ].filter(Boolean).join('；') || '三方对宫无星朝拱';
    lines.push(`命宫夹辅朝拱：${flankDesc}；${chaoDesc}。`);
  }
  return lines.join('\n');
}

export function buildQizhengCoreRulers(data: Data, focusPalaceSet?: ReadonlySet<string>, detailed = false, includeHuaLine = detailed): string {
  const huaYaoLabels = copy.huaYaoLabels;
  const starByName = indexBy(data.stars, ({ name }) => qizhengStarName(name) ?? name);
  const fmtDig = (star: Star) => (star.dignity && star.dignity !== '—' ? star.dignity : '余奴');
  const formatMaster = (role: string, key: string) => {
    const name = qizhengStarName(key) ?? key;
    const star = starByName.get(name);
    return star ? `${role}${name}落${star.palace}，${star.signBranch}宫${star.xiu}宿${star.xiuDegree.toFixed(1)}度，${fmtDig(star)}${star.retrograde ? '·逆' : ''}` : `${role}${name}`;
  };
  const threeMasters = [
    formatMaster('命主', data.mingZhu),
    formatMaster('身主', masters[signs[data.shenGong]]),
    formatMaster('度主', data.mingDu.duZhu),
  ];
  const visiblePalaces = detailed || !focusPalaceSet?.size
    ? data.twelvePalaces
    : data.twelvePalaces.filter((palace) => focusPalaceSet.has(palace.palace));
  const palaceRulers = visiblePalaces.map((palace) => {
    const ruler = masters[palace.signBranch];
    const star = starByName.get(qizhengStarName(ruler) ?? ruler);
    return `${palace.palace}${palace.signBranch}宫主${ruler}${star ? `飞${star.palace}[${fmtDig(star)}]` : ''}`;
  });
  const huaLine = includeHuaLine
    ? `\n生年（${data.shensha.basis.yearGanZhi}年·${data.tenStemTransforms.yearStem}干）十干化曜：${data.tenStemTransforms.transforms.map((item, idx) => `${huaYaoLabels[idx]}＝${item.star}（入${item.palace}）`).join('、')}。`
    : '';
  return `三主定位：${threeMasters.join('；')}。\n${detailed ? '十二宫主飞宫' : '焦点宫主飞宫'}：${palaceRulers.join('；')}。${huaLine}`;
}

export function buildQizhengSpouseAnalysis(data: Data, options?: { isMinor?: boolean }): string {
  if (options?.isMinor) return '';
  const spouse = data.twelvePalaces.find((p) => p.palace === '妻妾');
  if (!spouse) return '';
  const starByName = indexBy(data.stars, ({ name }) => qizhengStarName(name) ?? name);
  const palaceIdx = indexBy(data.twelvePalaces, (p) => p.palace);
  const sIdx = spouse.signIndex;
  const relLabel = (idx: number): '同宫' | '对宫' | '三方' | '四正' | '' => {
    const diff = Math.min(Math.abs(idx - sIdx), 12 - Math.abs(idx - sIdx));
    if (diff === 0) return '同宫';
    if (diff === 6) return '对宫';
    if (diff === 4) return '三方';
    if (diff === 3) return '四正';
    return '';
  };
  const trineStars = data.stars.filter((s) => {
    const idx = palaceIdx.get(s.palace)?.signIndex ?? s.signIndex;
    const rel = relLabel(idx);
    return rel === '三方' || rel === '对宫' || rel === '四正';
  });
  const sanFang = trineStars.filter((s) => relLabel(s.signIndex) === '三方' || relLabel(s.signIndex) === '对宫');
  const siZheng = trineStars.filter((s) => relLabel(s.signIndex) === '四正');
  const spouseRulerName = masters[spouse.signBranch];
  const spouseRuler = starByName.get(qizhengStarName(spouseRulerName) ?? spouseRulerName);
  const rulerHits = spouseRuler
    ? data.aspects
        .filter((a) => a.type !== '六合' && (a.star1 === spouseRuler.name || a.star2 === spouseRuler.name) && a.orb <= 3)
        .slice(0, 4)
        .map((a) => {
          const otherName = a.star1 === spouseRuler.name ? a.star2 : a.star1;
          const otherStar = starByName.get(qizhengStarName(otherName) ?? otherName);
          return `${otherName}${fmtCrossSafeAspect(a.type, spouseRuler.signIndex, otherStar?.signIndex)}(${a.orb.toFixed(2)}°)`;
        })
    : [];
  const allShensha = [...data.shensha.stars, ...data.shensha.extendedStars];
  const loveShensha = allShensha
    .filter((s) => /孤辰|寡宿|咸池|桃花|红鸾|天喜/.test(s.name) && s.value === spouse.signBranch)
    .map((s) => s.name);

  const fmtStar = (n: string) => {
    const s = starByName.get(n);
    return s ? `${n}(${s.palace}·${s.dignity === '—' ? '余奴' : s.dignity}${s.retrograde ? '·逆' : ''})` : n;
  };
  const spouseStarsNote = data.input.gender === 'male'
    ? `乾造妻星参照：${fmtStar('太阴')}、${fmtStar('金星')}`
    : data.input.gender === 'female'
      ? `坤造夫星参照：${fmtStar('太阳')}、${fmtStar('火星')}`
      : `⚠️ 未提供性别（乾/坤造）：男命妻星${fmtStar('太阴')}/${fmtStar('金星')}，女命夫星${fmtStar('太阳')}/${fmtStar('火星')}，男女夫妻星喜忌不同，须先确认性别`;

  return [
    `妻妾宫(${spouse.signBranch}宫)三方四正：三方/对宫见 ${sanFang.map((s) => `${s.name}(${s.palace})`).join('、') || '无'}；四正见 ${siZheng.map((s) => `${s.name}(${s.palace})`).join('、') || '无'}${loveShensha.length ? `；宫内神煞：${loveShensha.join('、')}` : ''}。`,
    `妻妾宫主${spouseRulerName}飞${spouseRuler ? `${spouseRuler.palace}[${spouseRuler.dignity}]` : '—'}${rulerHits.length ? `，紧受${rulerHits.join('、')}牵动` : ''}。`,
    `${spouseStarsNote}。`,
  ].join('\n');
}
