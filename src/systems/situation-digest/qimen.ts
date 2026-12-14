import { formatSections, kvLines } from '../shared/declarative';
import { getLifeStage, isKe, isSheng, STEM_WUXING, type HeavenlyStem } from '../ganzhi-foundation';
import { selectQimenClassics } from '../classics/qimen';
import { isPublishableClassicExcerpt } from '../classics/types';
import { parseQuestionContext, stripNegatedClauses } from '../question-context';
import { TOPIC_TO_QIMEN_INTENT, type TopicId } from '../../router-model/topic-domain-map';
import { analyzeQimenPatternRelations } from '../qimen/patterns';
import { lookupDoorCombination } from '../qimen/door-combinations';
import { getDunJiaStem, resolveCenterPalaceTarget } from '../qimen/layout';
import { branchPalaces, HOME_DOOR_BY_GONG, inspectQimenPalaceObstructions, qimenPace, QIMEN_PALACE_ELEMENTS } from '../qimen/palace';
import { activeLabels, qimenHostScope } from '../qimen/scope';
import type { QimenData } from '../qimen/types';
import rules from './field-rules.json';
import { arrayField, digestFields, extractDigest } from './fields';
import type { DigestRecord } from './types';
import { QimenGongLike, QimenRelationFactLike, palaceNumber, stars, hasStem, describePair, refineQimenCandidateRelations } from './qimen-relations';

export function resolveQimenMatterFocus(
  question: string, gongs: readonly QimenGongLike[], voidBranches: readonly string[] = [],
  zhiFu?: string, ganzhi?: { year?: string; month?: string; day?: string; hour?: string },
  horsePalace?: number, scope?: QimenData['scope'],
  extra?: { method?: QimenData['method']; centerPalace?: QimenData['centerPalace']; isYangDun?: boolean; zhiShi?: string; extraRelations?: ReadonlyArray<string | QimenRelationFactLike>; compact?: boolean; focusTopic?: TopicId },
) {
  const parsedCtx = parseQuestionContext(question);
  const topic = extra?.focusTopic;
  const intent = (topic ?? parsedCtx.inferredTopic) === 'lost' ? 'lost'
    : topic ? TOPIC_TO_QIMEN_INTENT[topic] : parsedCtx.qimenMatterIntent;
  // 交易细项只用于对应事项，不让原问中的“合同”等词抢占另选的题域。
  const canRefine = !topic || (topic === parsedCtx.inferredTopic && (topic === 'shiye' || topic === 'caifu'));
  const semantic = canRefine ? stripNegatedClauses(parsedCtx.cleanQuestion) : '';
  const isDealMaQuestion = /(?:并购|收购|股权|对赌|融资|资产重组|并案)/u.test(semantic);
  const isAgencyContractQuestion = /(?:签约|代理|协议|合同|经销|授权|签合同)/u.test(semantic);
  const isCoopQuestion = /(?:合作|谈判|合伙|签约|对方|客户|甲方|乙方|代理|协议|合同)/u.test(semantic);
  const door = (text: string) => (gong: QimenGongLike) => gong.renPan?.door?.includes(text);
  const stem = (text: string) => (gong: QimenGongLike) => hasStem(gong, text);
  const star = (test: (name: string) => boolean) => (gong: QimenGongLike) => stars(gong).some(test);
  const dealTargets = [
    ['谈判媒合（六合）', (gong: QimenGongLike) => gong.shenPan?.god?.includes('六合')],
    ['资本对价（甲子戊）', stem('戊')],
    ['利润回报（生门）', door('生')],
    ['协议尽调（景门）', door('景')],
    ['契约文书（丁奇）', stem('丁')],
    ['阻隔掣肘（庚金）', stem('庚')],
  ] as const;
  const agencyTargets = [
    ['谈判合作（六合）', (gong: QimenGongLike) => gong.shenPan?.god?.includes('六合')],
    ['合同条款（景门）', door('景')],
    ['文书细则（丁奇）', stem('丁')],
    ['利润回报（生门）', door('生')],
    ['阻隔掣肘（庚金）', stem('庚')],
  ] as const;
  const targets = {
    wealth: [['求财门神（生门）', door('生')], ['资本本金（甲子戊）', stem('戊')]],
    career: [['官禄就业（开门）', door('开')], ...(zhiFu ? [[`上级主事（${zhiFu}）`, star((name) => name === zhiFu)] as const] : [])],
    relationship: [['姻缘媒合（六合）', (gong: QimenGongLike) => gong.shenPan?.god?.includes('六合')],
      ['女方/阴方用神（乙奇）', stem('乙')], ['男方/夫星用神（庚金）', stem('庚')]],
    health: [['病神所在（天芮星）', star((name) => name.includes('芮'))], ['良医医药（乙奇）', stem('乙')]],
    academic: [['考试主星（天辅星）', star((name) => name.includes('辅'))], ['文书考卷（景门）', door('景')]],
    travel: [['出行主门（开门）', door('开')], ['途景音信（景门）', door('景')],
      ...(horsePalace !== undefined ? [['驿马动向（马星宫）', (gong: QimenGongLike) => palaceNumber(gong) === horsePalace] as const] : [])],
    lost: [...(extra?.zhiShi ? [[`寻物执事（${extra.zhiShi}）`, (gong: QimenGongLike) => gong.renPan?.door === extra.zhiShi] as const] : []),
      ['盗失暗昧（玄武）', (gong: QimenGongLike) => gong.shenPan?.god?.includes('玄武')],
      ['贼星动向（天蓬）', star((name) => name.includes('蓬'))]],
  } as const;
  const locate = (cycle?: string) => {
    if (!cycle) return undefined;
    const effective = cycle[0] === '甲' ? getDunJiaStem(cycle) : cycle[0];
    return gongs.find(stem(effective));
  };
  const effectiveScope = scope ?? 'hour';
  const hostScope = qimenHostScope(effectiveScope);
  const hostCycle = ganzhi?.[hostScope];
  const hostTitle = effectiveScope === 'year' ? '当年/年干'
    : effectiveScope === 'month' ? '当月/月干'
      : effectiveScope === 'day' ? '当日/日干' : '求测人/日干';
  const hostShort = `${activeLabels[hostScope]}宫`;
  const centerTarget = extra?.method === 'feipan' ? 5 : resolveCenterPalaceTarget(extra?.isYangDun ?? false, extra?.centerPalace);
  const host = locate(hostCycle);
  const hour = effectiveScope === 'hour' ? locate(ganzhi?.hour) : undefined;
  const zhiFuGong = zhiFu ? gongs.find(star((name) => name === zhiFu)) : undefined;
  const zhiShiGong = extra?.zhiShi ? gongs.find((g) => g.renPan?.door === extra.zhiShi) : undefined;
  const useDealTargets = isDealMaQuestion && intent !== 'relationship';
  const useAgencyTargets = !useDealTargets && isAgencyContractQuestion && intent !== 'relationship';
  const partnerGong = !useDealTargets && !useAgencyTargets && isCoopQuestion && intent !== 'relationship'
    ? gongs.find((gong) => gong.shenPan?.god?.includes('六合'))
    : undefined;
  const matter = [
    ...(useDealTargets ? dealTargets : useAgencyTargets ? agencyTargets : intent ? targets[intent] : []).flatMap(([label, test]) => {
      const gong = gongs.find(test);
      return gong ? [{ label, gong }] : [];
    }),
    ...(partnerGong ? [{ label: '对方（六合）', gong: partnerGong }] : []),
  ];
  if (/(?:年度|全年|一年)/u.test(question) && effectiveScope === 'hour' && ganzhi?.year) {
    const yrGong = locate(ganzhi.year);
    if (yrGong) matter.push({ label: `年干太岁（${ganzhi.year[0]}）`, gong: yrGong });
  }
  const show = (labels: readonly string[], gong: QimenGongLike) => {
    const heaven = gong.tianPan?.stem, companion = gong.tianPan?.companionStem, earth = gong.diPan?.stem, number = palaceNumber(gong);
    const centerEarth = centerTarget !== 5 && number === centerTarget ? gongs.find((g) => palaceNumber(g) === 5)?.diPan?.stem : undefined;
    const pair = heaven && earth ? heaven + '+' + earth : undefined;
    const centerPair = heaven && centerEarth && centerEarth !== earth ? heaven + '+' + centerEarth : undefined;
    const excerpt = pair ? selectQimenClassics({ stemPairs: [pair] }).find(isPublishableClassicExcerpt) : undefined;
    const centerExcerpt = centerPair ? selectQimenClassics({ stemPairs: [centerPair] }).find(isPublishableClassicExcerpt) : undefined;
    const branches = gong.diZhi ?? Object.keys(branchPalaces).filter((branch) => branchPalaces[branch] === number);
    const isVoid = gong.isVoid || gong.isEmpty || branches.some((branch) => voidBranches.includes(branch));
    const hasHorse = Boolean(gong.horse || (horsePalace !== undefined && number === horsePalace));
    const palaceEl = gong.element ?? (number ? QIMEN_PALACE_ELEMENTS[number] : undefined) ?? '';
    const lifeStages = heaven && branches.length ? [...new Set(branches.map((b) => getLifeStage(heaven, b)))].join('·') : '';
    const companionMatched = Boolean(companion && labels.some((l) => l.includes(`（${companion}）`) || l.includes(`(${companion})`)));
    const companionLifeStages = companionMatched && companion && branches.length
      ? [...new Set(branches.map((b) => getLifeStage(companion, b)))].join('·')
      : '';
    const hasDiHostLabel = labels.some((l) => l.includes('地盘'));
    const diLifeStages = hasDiHostLabel && earth && branches.length ? [...new Set(branches.map((b) => getLifeStage(earth, b)))].join('·') : '';
    const obstructions = number
      ? inspectQimenPalaceObstructions({ gong: number, tianPan: gong.tianPan ?? {}, renPan: gong.renPan })
      : { doorPressure: false, punishments: [], tombs: [] };
    const menPo = obstructions.doorPressure;
    const jiXing = obstructions.punishments.length > 0;
    const ruMu = obstructions.tombs.length > 0;
    const variantStem = [heaven, companion].find((s) => s === '乙' || s === '辛' || s === '丁' || s === '己' || s === '癸');
    const tombDisambig = variantStem === '乙' && (number === 2 || number === 6 || ruMu)
      ? '（乙墓别派：阴逆坤2未 vs 五行顺行乾6戌）'
      : variantStem === '辛' && (number === 8 || number === 4 || ruMu)
        ? '（辛墓别派：统宗艮8丑 vs 阳顺阴逆巽4辰）'
        : (variantStem === '丁' || variantStem === '己') && (number === 8 || number === 6 || ruMu)
          ? '（丁己别派：阴逆艮8丑 vs 《奇门统宗》乾6戌）'
          : variantStem === '癸' && (number === 2 || number === 4 || ruMu)
            ? '（癸墓别派：阴逆坤2未 vs 《奇门统宗》巽4辰）'
            : '';
    const pace = extra?.isYangDun !== undefined && number
      ? qimenPace(extra.isYangDun, number)
      : '';
    const coLabels = labels.length > 1 ? `同宫:${labels.slice(1).join('、')}` : '';
    const stemTag = pair ? `天${heaven}${companion ? `(寄${companion})` : ''}/地${earth}${centerEarth ? `(寄${centerEarth})` : ''}` : '';
    const tags = [coLabels, gong.shenPan?.god, [...new Set(stars(gong))].join('/'), gong.renPan?.door,
      stemTag, lifeStages && `天${heaven}长生:${lifeStages}`, companionLifeStages && `天寄${companion}长生:${companionLifeStages}`, diLifeStages && `地${earth}长生:${diLifeStages}`, pace,
      excerpt && `【${excerpt.title.replace(/^[^（]+（|）$/gu, '')}】`,
      centerExcerpt && centerExcerpt.title !== excerpt?.title && `寄${centerExcerpt.title.replace(/^[^（]+（|）$/gu, '')}`,
      menPo && '门迫', jiXing && '击刑', ruMu && '入墓', isVoid && '逢空亡', hasHorse && '带驿马'].filter(Boolean).join(extra?.compact ? '·' : ' · ') + tombDisambig;
    const name = gong.name ?? gong.palaceName;
    return `- ${labels[0]}落${name || (number ? number + '宫' : '宫')}：${tags}`;
  };
  const hostStemChar = hostCycle?.[0] === '甲' && hostCycle ? getDunJiaStem(hostCycle) : hostCycle?.[0];
  const sameHostHourStem = Boolean(host && hour && hostCycle?.[0] === ganzhi?.hour?.[0] &&
    ganzhi?.hour && hostStemChar === getDunJiaStem(ganzhi.hour) && palaceNumber(host) === palaceNumber(hour));
  const diHostGong = hostStemChar && host && sameHostHourStem
    ? gongs.find((g) => palaceNumber(g) !== palaceNumber(host) && (palaceNumber(g) !== 5 || centerTarget === 5)
      && (g.diPan?.stem === hostStemChar || (palaceNumber(g) === centerTarget &&
        gongs.find(p => palaceNumber(p) === 5)?.diPan?.stem === hostStemChar)))
    : undefined;
  const hostGongNum = host ? palaceNumber(host) : undefined;
  const hasPartnerInHostGong = Boolean(hostGongNum && matter.some((m) => m.label.includes('六合') && palaceNumber(m.gong) === hostGongNum));
  const hostHourSplitNote = sameHostHourStem && host && hostStemChar
    ? `- 主客同干分界(${host.name ?? `${palaceNumber(host)}宫`}共${hostStemChar})：${
        hasPartnerInHostGong
          ? `天盘主我方（同宫六合主合作局势），地盘${hostStemChar}${diHostGong ? `(${diHostGong.name ?? `${palaceNumber(diHostGong)}宫`})` : ''}主对方及用神客事`
          : `天盘主我方，地盘${hostStemChar}${diHostGong ? `(${diHostGong.name ?? `${palaceNumber(diHostGong)}宫`})` : ''}及用神/六合主客事`
      }。`
    : '';
  const rawItems: Array<{ label: string; gong: QimenGongLike }> = [];
  if (host && hostCycle?.[0]) rawItems.push({ label: `${hostTitle}（${hostCycle[0]}）`, gong: host });
  if (hour && ganzhi?.hour?.[0]) rawItems.push({ label: `事体/时干（${ganzhi.hour[0]}）`, gong: hour });
  if (diHostGong && hostStemChar) rawItems.push({ label: `对方/地盘日干（${hostStemChar}）`, gong: diHostGong });
  for (const item of matter) rawItems.push(item);

  const groupedByGong = new Map<number, { labels: string[]; gong: QimenGongLike }>();
  for (const item of rawItems) {
    const num = palaceNumber(item.gong);
    if (!num) continue;
    const existing = groupedByGong.get(num);
    if (existing) {
      if (!existing.labels.includes(item.label)) existing.labels.push(item.label);
    } else {
      groupedByGong.set(num, { labels: [item.label], gong: item.gong });
    }
  }

  const primary = matter[0];
  const primaryShort = primary?.label.split('（')[0];
  const pairSeen = new Set<string>();
  const pushPair = (aLabel: string, a: QimenGongLike | undefined, bLabel: string, b: QimenGongLike | undefined) => {
    const aNum = a && palaceNumber(a), bNum = b && palaceNumber(b);
    if (!a || !b || !aNum || !bNum) return '';
    const key = `${Math.min(aNum, bNum)}-${Math.max(aNum, bNum)}`;
    if (pairSeen.has(key)) return '';
    pairSeen.add(key);
    return describePair(aLabel, a, bLabel, b, voidBranches, ganzhi, Boolean(extra?.compact));
  };
  const relations = [
    extra?.compact && sameHostHourStem && diHostGong && host && hostStemChar
      ? `日时同干落${palaceNumber(host)}宫（天盘${hostStemChar}统我方与事体，地盘[${palaceNumber(diHostGong)}宫]主客）`
      : pushPair(hostShort, host, '时干宫', hour),
    diHostGong ? pushPair(hostShort, host, '对方(地盘日干)', diHostGong) : '',
    primaryShort ? pushPair(hostShort, host, primaryShort, primary.gong) : '',
    ...matter.slice(1).map((item) => pushPair(hostShort, host, item.label.split('（')[0], item.gong)),
    partnerGong ? pushPair(hostShort, host, '对方', partnerGong) : '',
    zhiFu ? pushPair(hostShort, host, `值符(${zhiFu})`, zhiFuGong) : '',
    extra?.zhiShi && (primary?.gong ?? hour) ? pushPair(primaryShort ?? '时干宫', primary?.gong ?? hour, `值使(${extra.zhiShi})`, zhiShiGong) : '',
  ].filter(Boolean);
  const extraRels = refineQimenCandidateRelations(gongs, ganzhi, extra?.extraRelations ?? [], pairSeen);
  const focalPalaces = [...new Set([
    ...groupedByGong.keys(),
    ...(zhiFuGong ? [palaceNumber(zhiFuGong)] : []),
    ...(zhiShiGong ? [palaceNumber(zhiShiGong)] : []),
  ].filter((num): num is number => Boolean(num)))];
  const multiHopChains: string[] = [];
  if (extra?.compact && groupedByGong.size >= 3) {
    const entries = [...groupedByGong.entries()].map(([num, item]) => ({
      num,
      label: item.labels[0]?.split('（')[0] ?? `${num}宫`,
      el: item.gong.element ?? QIMEN_PALACE_ELEMENTS[num] ?? '',
    })).filter((e) => e.el);
    for (const a of entries) {
      for (const b of entries) {
        if (a.num === b.num || !isSheng(a.el, b.el)) continue;
        for (const c of entries) {
          if (c.num === a.num || c.num === b.num) continue;
          if (isKe(b.el, c.el)) {
            multiHopChains.push(`${a.label}(${a.el})生${b.label}(${b.el})转克${c.label}(${c.el})`);
          }
        }
      }
    }
  }
  const primaryNum = primary ? palaceNumber(primary.gong) : undefined;
  const primaryDoor = (primary?.gong as { renPan?: { door?: string } } | undefined)?.renPan?.door;
  const primaryHomeDoor = primaryNum ? HOME_DOOR_BY_GONG[primaryNum] : undefined;
  const doorComboNote = primaryDoor && primaryHomeDoor && primaryDoor !== primaryHomeDoor
    ? lookupDoorCombination(primaryDoor, primaryHomeDoor)
    : undefined;
  return {
    text: formatSections([{ title: '事项用神落宫', lines: [
      ...[...groupedByGong.values()].map(({ labels, gong }) => show(labels, gong)),
      hostHourSplitNote,
      doorComboNote && !extra?.compact && `- 主宫门克应：${doorComboNote}。`,
      relations.length > 0 && `- 主客与用神生克链：${relations.join('；')}。`,
      multiHopChains.length > 0 && `- 多宫传导：${[...new Set(multiHopChains)].slice(0, 1).join('；')}。`,
      extraRels.length > 0 && `- 余宫生克：${extraRels.join('；')}。`,
    ] }]),
    primaryPalace: primary && palaceNumber(primary.gong),
    focalPalaces,
  };
}

export const buildQimenMatterFocusSection = (...args: Parameters<typeof resolveQimenMatterFocus>): string =>
  resolveQimenMatterFocus(...args).text;

function patternBalance(rec: DigestRecord): string | undefined {
  if (!Array.isArray(rec.jiuGongGe)) return undefined;
  const { globalConstraints, damagedGoodPalaces, badRescuePalaces } = analyzeQimenPatternRelations(rec as unknown as QimenData);
  const first = badRescuePalaces.find((item) => item.hasRescue) ?? badRescuePalaces[0];
  // 简版正文逐宫列全量格局及折损因素，摘要只列所有受影响宫位。
  const damaged = rec.compactPrompt ? damagedGoodPalaces.map((item) => item.palaceName).join('、')
    : damagedGoodPalaces.slice(0, 2).map((item) =>
    `${item.palaceName}${item.verdict}（${item.goodPatterns.join('、')}遇${item.negativeFactors.slice(0, 2).join('、')}）`).join('；');
  const hasGlobal = globalConstraints.length > 0;
  const hasDamaged = damagedGoodPalaces.length > 0;
  const synthesisVerdict = hasGlobal && (hasDamaged || first?.hasRescue)
    ? (rec.compactPrompt ? '受压可试' : '全局受压但局部有救（宜小步验证，勿重注冒进）')
    : hasGlobal
      ? (rec.compactPrompt ? '全局受压' : '全局受压（宜守稳待时）')
      : hasDamaged
        ? (rec.compactPrompt ? '吉中有阻' : '吉中有阻（须避折损之宫）')
        : undefined;
  const balance = kvLines([
    [rec.compactPrompt ? '主势' : '主势定档', synthesisVerdict],
    ['全局约束', globalConstraints.join('；')], ['吉格折损', damaged],
    [first?.hasRescue ? '凶格救应' : '凶象无明救', !damaged && first
      ? first.palaceName + first.badPatterns.join('、') + (first.hasRescue ? `得${first.rescueFactors.slice(0, 2).join('、')}通关` : '') : undefined],
  ]);
  return balance.length ? balance.join('｜') + '。' : undefined;
}

export function digestQimen(rec: DigestRecord): string[] {
  if (typeof rec.juShu !== 'number' || typeof rec.zhiFu !== 'string' || typeof rec.zhiShi !== 'string') return [];
  const gongByNum = new Map((Array.isArray(rec.jiuGongGe) ? (rec.jiuGongGe as QimenData['jiuGongGe']) : []).map((g) => [g.gong, g]));
  const tags = [...new Set(arrayField<string>(rec.patternTags).filter((tag) => {
    const gongMatch = tag.match(/于([^\s（(]+宫)/u);
    const pal = gongMatch ? [...gongByNum.values()].find((p) => p.name === gongMatch[1]) : undefined;
    if (pal && tag.startsWith('地罗遮蔽') && pal.diPan.stem !== '壬') return false;
    if (pal && tag.startsWith('三奇游六仪')) {
      const hStems = [pal.tianPan?.stem, pal.tianPan?.companionStem].filter((s): s is string => Boolean(s));
      const dEl = STEM_WUXING[pal.diPan.stem as HeavenlyStem];
      const hasClash = ['乙', '丙', '丁'].includes(pal.diPan.stem)
        && hStems.some((ts) => !['乙', '丙', '丁'].includes(ts) && STEM_WUXING[ts as HeavenlyStem] && dEl && isKe(STEM_WUXING[ts as HeavenlyStem], dEl));
      const hasHarmDoorOrBo = pal.renPan?.door === '伤门' || pal.renPan?.door === '死门' || pal.renPan?.door === '惊门'
        || arrayField<string>(rec.patternTags).some((t) => t.includes('勃格'));
      if (hasClash || hasHarmDoorOrBo) {
        return false;
      }
    }
    return true;
  }).map((tag) => tag.replace(/^三奇得（/, '三奇得吉门（')
    .replace(/（[^（）]*（[^）]*）[^）]*）/gu, '').replace(/^([^（]+)（([^）]+)）$/u, '$1·$2').trim()).filter(Boolean))].slice(0, 3);
  return digestFields([
    ['局势总览', `${rec.isYangDun ? '阳遁' : '阴遁'}${rec.juShu}局，值符 ${rec.zhiFu}、值使 ${rec.zhiShi}${tags.length ? `；要点：${tags.join('、')}` : ''}。`],
    ['格局制衡', patternBalance(rec)],
  ]);
}

export function digestQimenLifetime(rec: DigestRecord): string[] {
  const dun = (rec.baseChart as { isYangDun?: boolean } | undefined)?.isYangDun ? '阳遁' : '阴遁';
  return extractDigest({ ...rec, dun }, rules.qimenLifetime);
}

export { refineQimenCandidateRelations } from './qimen-relations';
