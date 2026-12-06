import { formatSections, kvLines } from '../shared/declarative';
import { isKe, isSheng } from '../calendar';
import { selectQimenClassics } from '../classics/qimen';
import { isPublishableClassicExcerpt } from '../classics/types';
import { parseQuestionContext } from '../question-context';
import { analyzeQimenPatternRelations } from '../qimen/patterns';
import { getDunJiaStem } from '../qimen/layout';
import { branchPalaces, QIMEN_PALACE_ELEMENTS, getOppositePalace } from '../qimen/palace';
import type { QimenData } from '../qimen/types';
import rules from './field-rules.json';
import { arrayField, digestFields, extractDigest } from './fields';
import type { DigestRecord } from './types';

interface QimenGongLike {
  gong?: number; name?: string; element?: string; palaceNumber?: number; palaceName?: string; diZhi?: string[];
  tianPan?: { stem?: string; companionStem?: string; star?: string; companionStar?: string };
  diPan?: { stem?: string }; renPan?: { door?: string }; jiuXing?: { star?: string }; shenPan?: { god?: string };
  horse?: boolean; isVoid?: boolean; isEmpty?: boolean;
}

const palaceNumber = (palace: QimenGongLike) => palace.gong ?? palace.palaceNumber;
const stars = (palace: QimenGongLike) => [palace.tianPan?.star, palace.tianPan?.companionStar, palace.jiuXing?.star]
  .filter((star): star is string => Boolean(star));
const hasStem = (palace: QimenGongLike, stem: string) => palace.tianPan?.stem === stem || palace.tianPan?.companionStem === stem;

function describePair(aLabel: string, a: QimenGongLike, bLabel: string, b: QimenGongLike): string {
  const aNum = palaceNumber(a), bNum = palaceNumber(b);
  if (!aNum || !bNum) return '';
  if (aNum === bNum) return `${aLabel}与${bLabel}同落${aNum}宫（紧贴联动）`;
  const first = a.element ?? QIMEN_PALACE_ELEMENTS[aNum] ?? '', second = b.element ?? QIMEN_PALACE_ELEMENTS[bNum] ?? '';
  const left = `${aLabel}(${first})`, right = `${bLabel}(${second})`;
  const relation = first === second ? `${left}与${right}比和`
    : isSheng(first, second) ? `${left}生${right}（主主动付出或事顺）`
      : isSheng(second, first) ? `${right}生${left}（事来就我、得助）`
        : isKe(first, second) ? `${left}克${right}（主可掌控但须费力）` : `${right}克${left}（外境/事体施压受阻）`;
  return relation + (getOppositePalace(aNum) === bNum ? '兼对宫相冲' : '');
}

export function resolveQimenMatterFocus(
  question: string, gongs: readonly QimenGongLike[], voidBranches: readonly string[] = [],
  zhiFu?: string, ganzhi?: { year?: string; month?: string; day?: string; hour?: string },
  horsePalace?: number, scope?: QimenData['scope'],
) {
  const { qimenMatterIntent: intent } = parseQuestionContext(question);
  const door = (text: string) => (gong: QimenGongLike) => gong.renPan?.door?.includes(text);
  const stem = (text: string) => (gong: QimenGongLike) => hasStem(gong, text);
  const star = (test: (name: string) => boolean) => (gong: QimenGongLike) => stars(gong).some(test);
  const targets = {
    wealth: [['求财门神（生门）', door('生')], ['资本本金（甲子戊）', stem('戊')]],
    career: [['官禄就业（开门）', door('开')], ...(zhiFu ? [[`上级主事（${zhiFu}）`, star((name) => name === zhiFu)] as const] : [])],
    relationship: [['姻缘媒合（六合）', (gong: QimenGongLike) => gong.shenPan?.god?.includes('六合')],
      ['女方/阴方用神（乙奇）', stem('乙')], ['男方/夫星用神（庚金）', stem('庚')]],
    health: [['病神所在（天芮星）', star((name) => name.includes('芮'))], ['良医医药（乙奇）', stem('乙')]],
    academic: [['考试主星（天辅星）', star((name) => name.includes('辅'))], ['文书考卷（景门）', door('景')]],
    travel: [['出行主门（开门）', door('开')]],
  } as const;
  const locate = (cycle?: string) => {
    if (!cycle) return undefined;
    const effective = cycle[0] === '甲' ? getDunJiaStem(cycle) : cycle[0];
    return gongs.find(stem(effective));
  };
  const effectiveScope = scope ?? 'hour';
  const hostCycle = effectiveScope === 'year' ? ganzhi?.year
    : effectiveScope === 'month' ? ganzhi?.month : ganzhi?.day;
  const hostTitle = effectiveScope === 'year' ? '当年/年干'
    : effectiveScope === 'month' ? '当月/月干'
      : effectiveScope === 'day' ? '当日/日干' : '求测人/日干';
  const hostShort = effectiveScope === 'year' ? '年干宫'
    : effectiveScope === 'month' ? '月干宫' : '日干宫';
  const host = locate(hostCycle);
  const hour = effectiveScope === 'hour' ? locate(ganzhi?.hour) : undefined;
  const matter = (intent ? targets[intent] : []).flatMap(([label, test]) => {
    const gong = gongs.find(test);
    return gong ? [{ label, gong }] : [];
  });
  const show = (label: string, gong: QimenGongLike) => {
    const heaven = gong.tianPan?.stem, earth = gong.diPan?.stem, number = palaceNumber(gong);
    const pair = heaven && earth ? heaven + '+' + earth : undefined;
    const excerpt = pair ? selectQimenClassics({ stemPairs: [pair] }).find(isPublishableClassicExcerpt) : undefined;
    const branches = gong.diZhi ?? Object.keys(branchPalaces).filter((branch) => branchPalaces[branch] === number);
    const isVoid = gong.isVoid || gong.isEmpty || branches.some((branch) => voidBranches.includes(branch));
    const hasHorse = Boolean(gong.horse || (horsePalace !== undefined && number === horsePalace));
    const tags = [gong.shenPan?.god, [...new Set(stars(gong))].join('/'), gong.renPan?.door,
      pair && `天盘${heaven}加地盘${earth}`, excerpt && `【${excerpt.title.replace(/^[^（]+（|）$/gu, '')}】`,
      isVoid && '逢空亡', hasHorse && '带驿马'].filter(Boolean).join(' · ');
    const name = gong.name ?? gong.palaceName;
    return `- ${label}落${name || (number ? number + '宫' : '宫')}：${tags}`;
  };
  const primary = matter[0];
  const relations = [host && hour && describePair(hostShort, host, '时干宫', hour),
    host && primary && describePair(hostShort, host, primary.label.split('（')[0], primary.gong)].filter(Boolean);
  return {
    text: formatSections([{ title: '事项用神落宫', lines: [
      host && hostCycle?.[0] && show(`${hostTitle}（${hostCycle[0]}）`, host),
      hour && ganzhi?.hour?.[0] && show(`事体/时干（${ganzhi.hour[0]}）`, hour),
      ...matter.map(({ label, gong }) => show(label, gong)),
      relations.length > 0 && `- 主客与用神生克链：${relations.join('；')}。`,
    ] }]),
    primaryPalace: primary && palaceNumber(primary.gong),
  };
}

export const buildQimenMatterFocusSection = (...args: Parameters<typeof resolveQimenMatterFocus>): string =>
  resolveQimenMatterFocus(...args).text;

function patternBalance(rec: DigestRecord): string | undefined {
  if (!Array.isArray(rec.jiuGongGe)) return undefined;
  const { globalConstraints, damagedGoodPalaces, badRescuePalaces } = analyzeQimenPatternRelations(rec as unknown as QimenData);
  const first = badRescuePalaces[0];
  const damaged = damagedGoodPalaces.slice(0, 2).map((item) =>
    `${item.palaceName}${item.verdict}（${item.goodPatterns.join('、')}遇${item.negativeFactors.slice(0, 2).join('、')}）`).join('；');
  const balance = kvLines([
    ['全局约束', globalConstraints.slice(0, 2).join('；')], ['吉格折损', damaged],
    [first?.hasRescue ? '凶格救应' : '凶象无明救', !damaged && first
      ? first.palaceName + first.badPatterns.join('、') + (first.hasRescue ? `得${first.rescueFactors.slice(0, 2).join('、')}通关` : '') : undefined],
  ]);
  return balance.length ? balance.join('｜') + '。' : undefined;
}

export function digestQimen(rec: DigestRecord): string[] {
  if (typeof rec.juShu !== 'number' || typeof rec.zhiFu !== 'string' || typeof rec.zhiShi !== 'string') return [];
  const tags = [...new Set(arrayField<string>(rec.patternTags).map((tag) => tag.replace(/^三奇得（/, '三奇得吉门（')
    .replace(/（[^（）]*（[^）]*）[^）]*）/gu, '').replace(/^([^（]+)（([^）]+)）$/u, '$1·$2').trim()).filter(Boolean))].slice(0, 3);
  const evidence = rec.evidenceAnalysis as { timingFacts?: Array<{ promptText?: string }> } | undefined;
  return digestFields([
    ['局势总览', `${rec.isYangDun ? '阳遁' : '阴遁'}${rec.juShu}局，值符 ${rec.zhiFu}、值使 ${rec.zhiShi}${tags.length ? `；要点：${tags.join('、')}` : ''}。`],
    ['格局制衡', patternBalance(rec)], ['', evidence?.timingFacts?.find((fact) => fact.promptText)?.promptText],
  ]);
}

export function digestQimenLifetime(rec: DigestRecord): string[] {
  const dun = (rec.baseChart as { isYangDun?: boolean } | undefined)?.isYangDun ? '阳遁' : '阴遁';
  const markers = arrayField<{ palaceName?: string; traditionalSignificance?: string }>(rec.personalMarkers)
    .slice(0, 2).map((marker) => `${marker.palaceName ?? ''}（${marker.traditionalSignificance ?? ''}）`).join('；');
  return extractDigest({ ...rec, dun, markers }, rules.qimenLifetime);
}
