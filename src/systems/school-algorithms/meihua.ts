import { clampScore, compareWuxing } from './shared';
import type { SchoolAlgorithmEvaluation } from './shared';

const TRIGRAM_ELEMENT: Record<string, string> = {
  乾: '金', 兑: '金', 离: '火', 震: '木', 巽: '木', 坎: '水', 艮: '土', 坤: '土',
};

function tiYongRelationLabel(tiElement: string, otherElement: string): string {
  const rel = compareWuxing(tiElement, otherElement);
  if (rel === '比和') return '体用比和（助益顺和）';
  if (rel === '客生主') return '用生体（得外助力·偏吉）';
  if (rel === '主克客') return '体克用（主动可控·劳而有成）';
  if (rel === '主生客') return '体生用（耗泄付出·进缓）';
  if (rel === '客克主') return '用克体（受制承压·防阻）';
  return '体用五行持平';
}

function tiYongPolarity(tiElement: string, otherElement: string): '吉' | '平' | '阻' {
  const rel = compareWuxing(tiElement, otherElement);
  if (rel === '比和' || rel === '客生主' || rel === '主克客') return '吉';
  if (rel === '客克主') return '阻';
  return '平';
}

export function evaluateMeihuaSchoolAlgorithms(
  data: {
    originalName: string;
    interName: string;
    changedName: string;
    tiGua: { name: string; element: string };
    yongGua: { name: string; element: string };
    movingYao: { position: number; text?: string };
    interHexagram?: { upper: string; lower: string };
    changedHexagram?: { upper: string; lower: string };
    analysis: {
      tiYongRaw: string;
      tiSeasonState?: string;
      tiSeason?: string;
      tiYongSeasonEvaluation?: string;
      timelineTrend?: { trend: string; summary: string };
    };
  },
  schools: readonly ('tiyong' | 'xiangshu' | 'yaoci')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  if (!unique.length) return [];
  const tiElem = data.tiGua.element || TRIGRAM_ELEMENT[data.tiGua.name] || '';
  const yongElem = data.yongGua.element || TRIGRAM_ELEMENT[data.yongGua.name] || '';
  const isUpperMoving = data.movingYao.position > 3;
  // 体卦不动：上卦动则下卦为体，变卦中与体相对的为变用卦（上卦）
  const changedOtherName = data.changedHexagram
    ? (isUpperMoving ? data.changedHexagram.upper : data.changedHexagram.lower)
    : '';
  const changedOtherElem = TRIGRAM_ELEMENT[changedOtherName] ?? '';
  const interUpperElem = data.interHexagram ? (TRIGRAM_ELEMENT[data.interHexagram.upper] ?? '') : '';
  const interLowerElem = data.interHexagram ? (TRIGRAM_ELEMENT[data.interHexagram.lower] ?? '') : '';

  const startTone = tiYongPolarity(tiElem, yongElem);
  const endTone = changedOtherElem ? tiYongPolarity(tiElem, changedOtherElem) : startTone;
  const tiSeason = data.analysis.tiSeasonState ?? data.analysis.tiSeason;
  const tiStrong = Boolean(tiSeason && /旺|相/.test(tiSeason));
  const tiWeak = Boolean(tiSeason && /休|囚|死/.test(tiSeason));

  const stageVerdict = (() => {
    if (startTone === '吉' && endTone === '吉') {
      return tiWeak ? '主变皆扶助体卦，虽月令体气偏弱仍可借外力顺成' : '主变皆利体卦，体旺用扶，事态推进顺畅可成';
    }
    if (startTone === '阻' && endTone === '吉') {
      return '初起受制而变卦转扶体卦，属先难后易、中后段见转机之象';
    }
    if (startTone === '吉' && endTone === '阻') {
      return '初势虽顺而变卦转克体卦，属先易后难，须防后劲不足或尾段生变';
    }
    if (startTone === '阻' && endTone === '阻') {
      return tiStrong ? '用变皆克体而体卦得月令之气，主阻力显著但尚能顶压周旋，宜缓不宜急' : '主变皆克体且体气失令，阻力偏重，宜守避止损、待旺时再图';
    }
    return endTone === '吉'
      ? '初段耗泄持平而终局得变卦扶助，宜先蓄力投入再收成果'
      : endTone === '阻'
        ? '初段耗力而终局承压，须控制投入边界以防徒耗'
        : '全盘体用耗泄平衡，主缓慢推进、以稳取胜';
  })();

  const interSummary = data.interHexagram
    ? `互卦上${data.interHexagram.upper}(${interUpperElem})下${data.interHexagram.lower}(${interLowerElem})对体呈「${tiYongRelationLabel(tiElem, interUpperElem)}／${tiYongRelationLabel(tiElem, interLowerElem)}」`
    : `互卦${data.interName}主中程隐性酝酿与过程转折`;
  const changedSummary = changedOtherName
    ? `变卦之用${changedOtherName}(${changedOtherElem})对体呈「${tiYongRelationLabel(tiElem, changedOtherElem)}」`
    : `变卦${data.changedName}定最终归宿`;

  const yaoStageHint = data.movingYao.position === 1
    ? '初爻发动主事态萌芽起手，宜早作布局'
    : data.movingYao.position === 2 || data.movingYao.position === 5
      ? `第${data.movingYao.position}爻居中得位发动，主核心枢纽转化、主线明朗`
      : data.movingYao.position === 3 || data.movingYao.position === 4
        ? `第${data.movingYao.position}爻居内外卦交界发动，主过渡转折、多生反复需稳控节奏`
        : '上爻发动主事态近尾声或物极必反，宜收口防变';

  // 本、互、变三段体用走势量化评分（0~100）
  const relScore = (ti: string, other: string): number => {
    const r = compareWuxing(ti, other);
    if (r === '客生主') return 88;
    if (r === '比和') return 80;
    if (r === '主克客') return 68;
    if (r === '主生客') return 48;
    if (r === '客克主') return 26;
    return 55;
  };
  const baseStageScore = relScore(tiElem, yongElem);
  const interStageScore = data.interHexagram
    ? Math.round((relScore(tiElem, interUpperElem) + relScore(tiElem, interLowerElem)) / 2)
    : 55;
  const changedStageScore = changedOtherElem ? relScore(tiElem, changedOtherElem) : baseStageScore;
  const seasonBonus = tiStrong ? 8 : tiWeak ? -8 : 0;

  const tiyongScore = clampScore(baseStageScore * 0.3 + interStageScore * 0.25 + changedStageScore * 0.45 + seasonBonus);
  const xiangshuScore = clampScore(baseStageScore * 0.25 + interStageScore * 0.45 + changedStageScore * 0.3 + (changedStageScore > baseStageScore ? 6 : changedStageScore < baseStageScore ? -6 : 0));
  const yaoPosBonus = (data.movingYao.position === 2 || data.movingYao.position === 5)
    ? 8
    : (data.movingYao.position === 3 || data.movingYao.position === 4)
      ? -5
      : 0;
  const yaociScore = clampScore(baseStageScore * 0.2 + changedStageScore * 0.65 + interStageScore * 0.15 + yaoPosBonus);

  const toneStance = (score: number, prefix: string): string =>
    score >= 72 ? `${prefix}·偏吉可成` : score >= 52 ? `${prefix}·平势缓进` : `${prefix}·偏阻宜守`;

  const meihuaFav: string[] = [];
  const meihuaRisk: string[] = [];
  if (startTone === '吉') meihuaFav.push(`主卦体用偏利（${data.analysis.tiYongRaw}）`);
  if (startTone === '阻') meihuaRisk.push(`主卦用克体受制（${data.analysis.tiYongRaw}）`);
  if (endTone === '吉') meihuaFav.push(`变卦终局扶体（${changedOtherName || data.changedName}）`);
  if (endTone === '阻') meihuaRisk.push(`变卦终局克体（${changedOtherName || data.changedName}）`);
  if (tiStrong) meihuaFav.push(`体卦得月令${tiSeason}`);
  if (tiWeak) meihuaRisk.push(`体卦失令（${tiSeason}）`);

  return unique.map((school) => {
    if (school === 'tiyong') {
      return {
        school,
        label: '体用生克派口径',
        ruleFocus: '以体卦为主、用卦为客，逐段裁定主/互/变体用生克比和与月令旺衰成败',
        findings: [
          `主卦：体卦${data.tiGua.name}（${tiElem}${tiSeason ? `·月令${tiSeason}` : ''}）与用卦${data.yongGua.name}（${yongElem}）呈「${data.analysis.tiYongRaw}」`,
          `过程与终局：${interSummary}；${changedSummary}`,
          `综合裁定：${stageVerdict}${data.analysis.timelineTrend ? `（阶段总势：${data.analysis.timelineTrend.trend}）` : ''}`,
        ],
        structuredVerdict: {
          stance: toneStance(tiyongScore, '体用三段生克'),
          primaryFocus: '主互变体用生克与体气旺衰',
          favorableSignals: meihuaFav.length ? meihuaFav : ['体用耗泄持平'],
          riskSignals: meihuaRisk,
          score: tiyongScore,
          keyConclusion: `本(${baseStageScore})→互(${interStageScore})→变(${changedStageScore})三段体用综合${tiyongScore}分；${stageVerdict}`,
        },
      };
    }
    if (school === 'xiangshu') {
      const transitionTag = changedStageScore > baseStageScore + 8
        ? '先抑后扬'
        : changedStageScore < baseStageScore - 8
          ? '先扬后抑'
          : '全程平推';
      return {
        school,
        label: '象数互变派口径',
        ruleFocus: '重本卦起点、互卦隐性过程转折、变卦终局归宿与八宫物象连动',
        findings: [
          `演进链：本卦${data.originalName}（现状）→ 互卦${data.interName}（中程暗流）→ 变卦${data.changedName}（终局落点）`,
          `动爻落第${data.movingYao.position}爻（${isUpperMoving ? '上卦动、下卦为体，主外境/对方先行变化' : '下卦动、上卦为体，主内因/基础层面先行启动'}）；${interSummary}`,
          `转折要点：${stageVerdict}`,
        ],
        structuredVerdict: {
          stance: toneStance(xiangshuScore, `象数演进(${transitionTag})`),
          primaryFocus: '本互变过程转折与内外动向',
          favorableSignals: [
            ...(interStageScore >= 65 ? [`互卦中程顺势(${data.interName})`] : []),
            ...(changedStageScore > baseStageScore ? ['终局优于起点'] : []),
            ...meihuaFav.slice(0, 2),
          ],
          riskSignals: [
            ...(interStageScore < 45 ? [`互卦中程隐阻(${data.interName})`] : []),
            ...(changedStageScore < baseStageScore ? ['后段势能回落'] : []),
            ...meihuaRisk.slice(0, 2),
          ],
          score: xiangshuScore,
          keyConclusion: `${isUpperMoving ? '外境先动' : '内因先动'}、演进呈「${transitionTag}」，互卦中程权重分${interStageScore}，综合${xiangshuScore}分。`,
        },
      };
    }
    return {
      school,
      label: '爻辞动变派口径',
      ruleFocus: '结合动爻爻位进退、体用生克与《周易》对应动爻爻辞参断节奏',
      findings: [
        `动爻为${data.originalName}第${data.movingYao.position}爻（之卦${data.changedName}）：${yaoStageHint}`,
        ...(data.movingYao.text ? [`动爻标志：${data.movingYao.text}`] : []),
        `动变指向：${changedSummary}；${stageVerdict}`,
      ],
      structuredVerdict: {
        stance: toneStance(yaociScore, `第${data.movingYao.position}爻动变`),
        primaryFocus: '动爻爻位进退与之卦归宿',
        favorableSignals: [
          ...(yaoPosBonus > 0 ? [`第${data.movingYao.position}爻居中得位`] : []),
          ...(endTone === '吉' ? [`之卦${data.changedName}归宿扶体`] : []),
        ],
        riskSignals: [
          ...(yaoPosBonus < 0 ? [`第${data.movingYao.position}爻居交界易反复`] : []),
          ...(endTone === '阻' ? [`之卦${data.changedName}终局克体`] : []),
        ],
        score: yaociScore,
        keyConclusion: `${yaoStageHint}；动变终局分${yaociScore}分。`,
      },
    };
  });
}
