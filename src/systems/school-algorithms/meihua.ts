import { clampScore, compareWuxing, evaluateSchoolRules, renderNote, schoolNotes, signals } from './shared';
import { TRIGRAM_ELEMENTS as elements } from '../trigrams';
type Trigram = { name: string; element: string };
type Hexagram = { upper: string; lower: string };

export function evaluateMeihuaSchoolAlgorithms(
  data: {
    originalName: string; interName: string; changedName: string; tiGua: Trigram; yongGua: Trigram;
    movingYao: { position: number; text?: string }; interHexagram?: Hexagram; changedHexagram?: Hexagram;
    yaosDetail?: ReadonlyArray<{ position: number; yaoType: '阴' | '阳' }>;
    analysis: { tiYongRaw: string; tiSeasonState?: string; yongSeasonState?: string; tiYongSeasonEvaluation?: string;
      timelineTrend?: { trend: string; summary: string }; yingQi?: readonly string[] };
    evidenceAnalysis?: { candidateTriggers?: ReadonlyArray<{ kind: string; condition?: string }> };
  },
  schools: readonly ('tiyong' | 'xiangshu' | 'yaoci')[] | undefined,
) {
  if (!schools?.length) return [];
  const { analysis, interHexagram: inter, changedHexagram: changed, tiGua, yongGua } = data;
  const { position } = data.movingYao;
  const notes = schoolNotes.meihua;
  const { tiSeasonState: season, tiYongRaw, timelineTrend } = analysis;
  const strong = !!season && /旺|相/.test(season), weak = !!season && /休|囚|死/.test(season);
  const tiElem = tiGua.element || elements[tiGua.name] || '', yongElem = yongGua.element || elements[yongGua.name] || '';
  const upperMoves = position > 3;
  const changedName = changed?.[upperMoves ? 'upper' : 'lower'] ?? '';
  const assess = (element: string) => notes.relations[compareWuxing(tiElem, element)];
  const assessName = (trigram: string) => assess(elements[trigram] ?? '');
  const start = assess(yongElem), end = elements[changedName] ? assessName(changedName) : start;
  const middleScore = inter ? Math.round((assessName(inter.upper).score + assessName(inter.lower).score) / 2) : 55;
  const interSummary = inter ? renderNote(notes.inter, {
    ...inter, upperElement: elements[inter.upper] ?? '', lowerElement: elements[inter.lower] ?? '',
    upperRelation: assessName(inter.upper).text, lowerRelation: assessName(inter.lower).text,
  }) : renderNote(notes.interFallback, data);
  const changedSummary = changedName
    ? renderNote(notes.changed, { name: changedName, element: elements[changedName] ?? '', relation: assessName(changedName).text })
    : renderNote(notes.changedFallback, data);
  const stage = notes.stages[start.tone + end.tone as keyof typeof notes.stages];
  const stageVerdict = start.tone === '吉' && end.tone === '吉' ? (weak ? notes.weakStart : stage)
    : start.tone === '阻' && end.tone === '阻' && strong ? notes.strongEnd : stage ?? notes.final[end.tone as keyof typeof notes.final];
  const centered = [2, 5].includes(position), crossing = [3, 4].includes(position);
  const polarity = data.yaosDetail?.find((line) => line.position === position)?.yaoType;
  const correctPosition = polarity === undefined ? undefined : (polarity === '阳') === (position % 2 === 1);
  const yaoPosition = `${centered ? '得中' : ''}${correctPosition === undefined ? '' : correctPosition ? '得位' : '失位'}`;
  const stageHint = renderNote(notes.yao[position === 1 ? 'first' : centered ? 'centered' : crossing ? 'crossing' : 'last'], { position });
  const yaoStageHint = yaoPosition ? `第${position}爻${yaoPosition}，${stageHint}` : stageHint;
  const delta = end.score - start.score;
  const tiyongScore = clampScore(start.score * 0.3 + middleScore * 0.25 + end.score * 0.45 + (strong ? 8 : weak ? -8 : 0));
  const xiangshuScore = clampScore(start.score * 0.25 + middleScore * 0.45 + end.score * 0.3 + Math.sign(delta) * 6);
  const yaociScore = clampScore(start.score * 0.2 + end.score * 0.65 + middleScore * 0.15 + (centered ? 8 : crossing ? -5 : 0));
  const tone = (score: number, prefix: string) => prefix + '·' + (score >= 72 ? '偏吉可成' : score >= 52 ? '平势缓进' : '偏阻宜守');
  const label = changedName || data.changedName;
  const meihuaFav = signals(start.tone === '吉' && `主卦体用偏利（${tiYongRaw}）`,
    end.tone === '吉' && `变卦终局扶体（${label}）`, strong && `体卦得月令${season}`);
  const meihuaRisk = signals(start.tone === '阻' && `主卦用克体受制（${tiYongRaw}）`,
    end.tone === '阻' && `变卦终局克体（${label}）`, weak && `体卦失令（${season}）`);
  const transitionTag = delta > 8 ? '先抑后扬' : delta < -8 ? '先扬后抑' : '全程平推';
  const yongSeasonNote = analysis.yongSeasonState ? `用卦${yongGua.name}月令${analysis.yongSeasonState}` : '';
  const triggerSummary = data.evidenceAnalysis?.candidateTriggers?.slice(0, 3).map((t) => t.kind).join('、');
  const tiyongExtras = signals(
    yongSeasonNote && `体用旺衰对照：体${season ?? '未定'} vs ${yongSeasonNote}`,
    triggerSummary && `应期触发因子：${triggerSummary}`,
  );
  const xiangshuExtras = signals(
    analysis.timelineTrend?.summary && `三段演化：${analysis.timelineTrend.summary}`,
  );

  return evaluateSchoolRules('meihua', schools, 'yaoci', {
    tiyong: () => ({
      data, tiElem, yongElem, interSummary, changedSummary, stageVerdict, meihuaFav, meihuaRisk, tiyongScore,
      seasonNote: season ? `·月令${season}` : '', trendNote: timelineTrend ? `（阶段总势：${timelineTrend.trend}）` : '',
      stance: tone(tiyongScore, '体用三段生克'), baseStageScore: start.score, interStageScore: middleScore, changedStageScore: end.score,
      extra: tiyongExtras,
    }),
    xiangshu: () => ({
      data, interSummary, stageVerdict, transitionTag, xiangshuScore, interStageScore: middleScore,
      motion: upperMoves ? notes.motion.upper : notes.motion.lower,
      stance: tone(xiangshuScore, `象数演进(${transitionTag})`),
      middleFavorable: middleScore >= 65, improves: delta > 0, middleRisk: middleScore < 45, declines: delta < 0,
      meihuaFav: meihuaFav.slice(0, 2), meihuaRisk: meihuaRisk.slice(0, 2), initiative: upperMoves ? '外境先动' : '内因先动',
      extra: xiangshuExtras,
    }),
    yaoci: () => ({
      data, yaoStageHint, changedSummary, stageVerdict, stance: tone(yaociScore, `第${position}爻动变`),
      correctPosition, incorrectPosition: correctPosition === false, yaoPosition,
      crossing, endFavorable: end.tone === '吉', endRisk: end.tone === '阻', yaociScore,
    }),
  });
}
