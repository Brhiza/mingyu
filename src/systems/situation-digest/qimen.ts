import { isKe, isSheng } from '../calendar';
import { selectQimenClassics } from '../classics/qimen';
import { isPublishableClassicExcerpt } from '../classics/types';
import { parseQuestionContext } from '../question-context';
import { analyzeQimenPatternRelations } from '../qimen/patterns';
import { getDunJiaStem } from '../qimen/layout';
import { branchPalaces, QIMEN_PALACE_ELEMENTS, getOppositePalace } from '../qimen/palace';
import type { QimenData } from '../qimen/types';
import type { DigestRecord } from './types';

interface QimenGongLike {
  gong?: number;
  name?: string;
  element?: string;
  palaceNumber?: number;
  palaceName?: string;
  diZhi?: string[];
  tianPan?: { stem?: string; companionStem?: string; star?: string; companionStar?: string };
  diPan?: { stem?: string };
  renPan?: { door?: string };
  jiuXing?: { star?: string };
  shenPan?: { god?: string };
  horse?: boolean;
  isVoid?: boolean;
  isEmpty?: boolean;
}


function describeQimenPalacePair(aLabel: string, a: QimenGongLike, bLabel: string, b: QimenGongLike): string {
  const numA = a.gong ?? a.palaceNumber ?? 0;
  const numB = b.gong ?? b.palaceNumber ?? 0;
  if (!numA || !numB) return '';
  if (numA === numB) return `${aLabel}与${bLabel}同落${numA}宫（紧贴联动）`;
  const elA = a.element ?? QIMEN_PALACE_ELEMENTS[numA] ?? '';
  const elB = b.element ?? QIMEN_PALACE_ELEMENTS[numB] ?? '';
  const opp = getOppositePalace(numA) === numB ? '兼对宫相冲' : '';
  const rel =
    elA === elB
      ? `${aLabel}(${elA})与${bLabel}(${elB})比和`
      : isSheng(elA, elB)
        ? `${aLabel}(${elA})生${bLabel}(${elB})（主主动付出或事顺）`
        : isSheng(elB, elA)
          ? `${bLabel}(${elB})生${aLabel}(${elA})（事来就我、得助）`
          : isKe(elA, elB)
            ? `${aLabel}(${elA})克${bLabel}(${elB})（主可掌控但须费力）`
            : `${bLabel}(${elB})克${aLabel}(${elA})（外境/事体施压受阻）`;
  return `${rel}${opp}`;
}

/**
 * 按用户问题与当前背景自动定位奇门遁甲「日干主位 + 时干事体 + 事项核心用神」落宫及其宫间生克链。
 */
export function resolveQimenMatterFocus(
  question: string,
  gongs: readonly QimenGongLike[],
  voidBranches: readonly string[] = [],
  zhiFu?: string,
  ganzhi?: { day?: string; hour?: string },
) {
  const ctx = parseQuestionContext(question);
  const intent = ctx.qimenMatterIntent;

  const getStars = (g: QimenGongLike): string[] =>
    [g.tianPan?.star, g.tianPan?.companionStar, g.jiuXing?.star].filter((s): s is string => Boolean(s));
  const hasStarMatch = (g: QimenGongLike, predicate: (star: string) => boolean) =>
    getStars(g).some(predicate);

  const findByGanZhi = (gz: string | undefined) => {
    if (!gz) return undefined;
    const stem = gz[0];
    const effective = stem === '甲' ? getDunJiaStem(gz) : stem;
    return gongs.find(
      (g) =>
        (g.gong ?? g.palaceNumber) !== 5 &&
        (g.tianPan?.stem === effective
          || g.tianPan?.companionStem === effective
          || (stem === '甲' && Boolean(zhiFu) && hasStarMatch(g, (s) => s === zhiFu))),
    );
  };

  const dayStem = ganzhi?.day?.[0];
  const hourStem = ganzhi?.hour?.[0];
  const dayGong = findByGanZhi(ganzhi?.day);
  const hourGong = findByGanZhi(ganzhi?.hour);

  const targets: Array<{ label: string; test: (g: QimenGongLike) => boolean }> = [];
  if (intent === 'wealth') {
    targets.push({ label: '求财门神（生门）', test: (g) => g.renPan?.door?.includes('生') ?? false });
    targets.push({ label: '资本本金（甲子戊）', test: (g) => g.tianPan?.stem === '戊' || g.tianPan?.companionStem === '戊' });
  } else if (intent === 'career') {
    targets.push({ label: '官禄就业（开门）', test: (g) => g.renPan?.door?.includes('开') ?? false });
    if (zhiFu) {
      targets.push({ label: `上级主事（${zhiFu}）`, test: (g) => (g.gong ?? g.palaceNumber) !== 5 && hasStarMatch(g, (s) => s === zhiFu) });
    }
  } else if (intent === 'relationship') {
    targets.push({ label: '姻缘媒合（六合）', test: (g) => g.shenPan?.god?.includes('六合') ?? false });
    targets.push({ label: '女方/阴方用神（乙奇）', test: (g) => g.tianPan?.stem === '乙' || g.tianPan?.companionStem === '乙' });
    targets.push({ label: '男方/夫星用神（庚金）', test: (g) => g.tianPan?.stem === '庚' || g.tianPan?.companionStem === '庚' });
  } else if (intent === 'health') {
    targets.push({ label: '病神所在（天芮星）', test: (g) => (g.gong ?? g.palaceNumber) !== 5 && hasStarMatch(g, (s) => s.includes('芮')) });
    targets.push({ label: '良医医药（乙奇）', test: (g) => g.tianPan?.stem === '乙' || g.tianPan?.companionStem === '乙' });
  } else if (intent === 'academic') {
    targets.push({ label: '考试主星（天辅星）', test: (g) => (g.gong ?? g.palaceNumber) !== 5 && hasStarMatch(g, (s) => s.includes('辅')) });
    targets.push({ label: '文书考卷（景门）', test: (g) => g.renPan?.door?.includes('景') ?? false });
  } else if (intent === 'travel') {
    targets.push({ label: '出行主门（开门）', test: (g) => g.renPan?.door?.includes('开') ?? false });
  }

  const formatGongLine = (label: string, gong: QimenGongLike) => {
    const tStem = gong.tianPan?.stem ?? '';
    const dStem = gong.diPan?.stem ?? '';
    const pair = tStem && dStem ? `${tStem}+${dStem}` : '';
    const patternHit = pair
      ? selectQimenClassics({ stemPairs: [pair] }).find(isPublishableClassicExcerpt)
      : undefined;
    const num = gong.gong ?? gong.palaceNumber;
    const branches: string[] =
      gong.diZhi ?? (num ? Object.entries(branchPalaces).filter(([, p]) => p === num).map(([b]) => b) : []);
    const isVoid =
      gong.isVoid ||
      gong.isEmpty ||
      branches.some((z: string) => voidBranches.includes(z));
    const starDisplay = [...new Set(getStars(gong))].join('/');
    const tags = [
      gong.shenPan?.god,
      starDisplay,
      gong.renPan?.door,
      pair ? `天盘${tStem}加地盘${dStem}` : '',
      patternHit ? `【${patternHit.title.replace(/^[^（]+（|）$/gu, '')}】` : '',
      isVoid ? '逢空亡' : '',
      gong.horse ? '带驿马' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const pName = gong.name ?? gong.palaceName;
    const palaceDesc = pName ? `落${pName}` : num ? `落${num}宫` : '落宫';
    return `- ${label}${palaceDesc}：${tags}`;
  };

  const lines: string[] = [];
  if (dayGong && dayStem) lines.push(formatGongLine(`求测人/日干（${dayStem}）`, dayGong));
  if (hourGong && hourStem) lines.push(formatGongLine(`事体/时干（${hourStem}）`, hourGong));

  const matchedMatterGongs: Array<{ label: string; gong: QimenGongLike }> = [];
  for (const t of targets) {
    const gong = gongs.find(t.test);
    if (!gong) continue;
    matchedMatterGongs.push({ label: t.label, gong });
    lines.push(formatGongLine(t.label, gong));
  }

  const pairNotes: string[] = [];
  if (dayGong && hourGong) {
    const r = describeQimenPalacePair('日干宫', dayGong, '时干宫', hourGong);
    if (r) pairNotes.push(r);
  }
  if (dayGong && matchedMatterGongs[0]) {
    const r = describeQimenPalacePair('日干宫', dayGong, matchedMatterGongs[0].label.split('（')[0]!, matchedMatterGongs[0].gong);
    if (r) pairNotes.push(r);
  }
  if (pairNotes.length) {
    lines.push(`- 主客与用神生克链：${pairNotes.join('；')}。`);
  }

  const primary = matchedMatterGongs[0]?.gong;
  return {
    text: lines.length ? `【事项用神落宫】\n${lines.join('\n')}` : '',
    primaryPalace: primary?.gong ?? primary?.palaceNumber,
  };
}

export function buildQimenMatterFocusSection(...args: Parameters<typeof resolveQimenMatterFocus>): string {
  return resolveQimenMatterFocus(...args).text;
}

export function digestQimen(rec: DigestRecord): string[] {
  if (typeof rec.juShu !== 'number' || typeof rec.zhiFu !== 'string' || typeof rec.zhiShi !== 'string') return [];
  const lines: string[] = [];
  const dun = rec.isYangDun ? `阳遁${rec.juShu ?? ''}局` : `阴遁${rec.juShu ?? ''}局`;
  const rawTags = Array.isArray(rec.patternTags) ? (rec.patternTags as string[]) : [];
  const simplifyQimenTag = (tag: string) =>
    tag
      .replace(/^三奇得（/, '三奇得吉门（')
      .replace(/（[^（）]*（[^）]*）[^）]*）/gu, '')
      .replace(/^([^（]+)（([^）]+)）$/u, '$1·$2')
      .trim();
  const tags = [...new Set(rawTags.map(simplifyQimenTag).filter(Boolean))];
  const ev = rec.evidenceAnalysis as { timingFacts?: Array<{ promptText?: string }> } | undefined;
  lines.push(
    `局势总览：${dun}，值符 ${String(rec.zhiFu ?? '')}、值使 ${String(rec.zhiShi ?? '')}${tags.length ? `；要点：${tags.slice(0, 3).join('、')}` : ''}。`,
  );
  if (Array.isArray(rec.jiuGongGe)) {
    const qmRel = analyzeQimenPatternRelations(rec as unknown as QimenData);
    const balanceParts: string[] = [];
    if (qmRel.globalConstraints.length) {
      balanceParts.push(`全局约束：${qmRel.globalConstraints.slice(0, 2).join('；')}`);
    }
    if (qmRel.damagedGoodPalaces.length) {
      balanceParts.push(
        `吉格折损：${qmRel.damagedGoodPalaces.slice(0, 2).map((d) => `${d.palaceName}${d.verdict}（${d.goodPatterns.join('、')}遇${d.negativeFactors.slice(0, 2).join('、')}）`).join('；')}`,
      );
    } else if (qmRel.badRescuePalaces.length) {
      const firstBad = qmRel.badRescuePalaces[0];
      balanceParts.push(
        firstBad.hasRescue
          ? `凶格救应：${firstBad.palaceName}${firstBad.badPatterns.join('、')}得${firstBad.rescueFactors.slice(0, 2).join('、')}通关`
          : `凶象无明救：${firstBad.palaceName}${firstBad.badPatterns.join('、')}`,
      );
    }
    if (balanceParts.length) {
      lines.push(`格局制衡：${balanceParts.join('｜')}。`);
    }
  }
  const ying = ev?.timingFacts?.find((f) => f.promptText)?.promptText;
  if (ying) lines.push(ying);
  return lines;
}

export function digestQimenLifetime(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const base = rec.baseChart as { isYangDun?: boolean; juShu?: number; zhiFu?: string; zhiShi?: string } | undefined;
  const markers = Array.isArray(rec.personalMarkers)
    ? (rec.personalMarkers as Array<{ palaceName?: string; traditionalSignificance?: string }>)
    : [];
  if (base) {
    lines.push(
      `终身盘骨架：${base.isYangDun ? `阳遁${base.juShu ?? ''}局` : `阴遁${base.juShu ?? ''}局`}，值符 ${base.zhiFu ?? ''}、值使 ${base.zhiShi ?? ''}。`,
    );
  }
  if (markers.length) {
    lines.push(
      `个人核心落宫：${markers.slice(0, 2).map((m) => `${m.palaceName ?? ''}（${m.traditionalSignificance ?? ''}）`).join('；')}。`,
    );
  }
  return lines;
}
