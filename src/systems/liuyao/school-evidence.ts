import tables from './data/evidence-data.json';
import { selectLiuyaoUsefulLine } from './useful-line';
import { classifyLiuyaoVoidStatus, type LiuyaoVoidAssessment } from './line-strength';
import { getBranchWuxing, isLiuchong, isSheng } from './relations';
import { getLiuyaoGuaShenBranch, type LiuyaoChart } from './chart';
import type { indexLiuyaoLines } from './line-index';
import type {
  LiuyaoLineFact, LiuyaoHiddenSpiritFact, LiuyaoUsefulGodCandidate,
  LiuyaoSchoolId, LiuyaoSchoolAlgorithmEvaluation,
} from './evidence-types';

export function buildLiuyaoSchoolAlgorithms(
  data: LiuyaoChart,
  lineFacts: readonly LiuyaoLineFact[],
  lines: ReturnType<typeof indexLiuyaoLines>,
  hiddenSpiritFacts: readonly LiuyaoHiddenSpiritFact[],
  selectedCandidate: LiuyaoUsefulGodCandidate | null,
  monthBranch: string,
  dayBranch: string,
  schools: readonly LiuyaoSchoolId[] | undefined,
): LiuyaoSchoolAlgorithmEvaluation[] {
  const uniqueSchools = [...new Set(schools ?? [])];
  if (!uniqueSchools.length) return [];

  const lineFactsByPosition = new Map<number, LiuyaoLineFact>();
  let worldLine: LiuyaoLineFact | undefined;
  let responseLine: LiuyaoLineFact | undefined;
  for (const line of lineFacts) {
    if (!lineFactsByPosition.has(line.position)) lineFactsByPosition.set(line.position, line);
    if (line.roles.includes('世爻')) worldLine ??= line;
    if (line.roles.includes('应爻')) responseLine ??= line;
  }
  const focusPos = selectLiuyaoUsefulLine(data.yaosDetail, selectedCandidate)?.position ?? worldLine?.position;
  const focusLine = (focusPos === undefined ? undefined : lineFactsByPosition.get(focusPos)) ?? worldLine;
  const focusLabel = selectedCandidate?.references.some((r) => r.source === '本卦')
    ? `主用神${selectedCandidate.label}`
    : '世爻';

  const describeMonthDay = (line: LiuyaoLineFact | undefined, title: string): string => {
    if (!line) return `${title}未定位`;
    const mTags = [line.monthState.seasonState, ...line.monthState.relations].filter(Boolean).join('、') || '平势';
    const dTags = line.dayState.relations.join('、') || '无特殊生克冲合';
    return `${title}（第${line.position}爻${line.sixRelative}${line.najia.branch}${line.najia.wuxing}）：月建${monthBranch}[${mTags}]，日辰${dayBranch}[${dTags}]${line.isVoid ? '，逢旬空' : ''}`;
  };

  return uniqueSchools.map((school) => {
    if (school === 'zengshanbuyi') {
      const findings: string[] = [];
      findings.push(describeMonthDay(focusLine, focusLabel));
      if (responseLine && responseLine.position !== focusLine?.position) {
        findings.push(describeMonthDay(responseLine, '应爻'));
      }

      // 动爻与变爻回头生克、化进退神
      const usefulMoves: string[] = [];
      const harmedMoves: string[] = [];
      for (const yao of data.yaosDetail) {
        if (!yao.isChanging) continue;
        const rels = yao.changeRelations ?? [];
        const isHuaJue = yao.changedLifeStage === '绝' && !rels.includes('回头生');
        const isHuaPo = Boolean(yao.changedYao && isLiuchong(yao.changedYao.dizhi, monthBranch));
        const isBadMove = yao.changeDirection === '化退神'
          || Boolean(yao.isHuaMu)
          || isHuaJue
          || isHuaPo
          || rels.some((r) => ['化破', '化空', '回头克', '回头冲', '化墓'].includes(r));
        const tags = [
          yao.changeDirection,
          ...rels,
          yao.isHuaMu ? '化墓' : '',
          isHuaJue ? '化绝' : '',
          isHuaPo ? '化破' : '',
        ].filter(Boolean).join('、') || '动变平势';
        const desc = `第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}动变（${tags}）`;
        (isBadMove ? harmedMoves : usefulMoves).push(desc);
      }
      if (usefulMoves.length) findings.push(`动变有用/进生：${usefulMoves.join('；')}`);
      if (harmedMoves.length) findings.push(`动变退克/受制：${harmedMoves.join('；')}`);

      // 暗动、日破与旬空真假判别
      const specialStates: string[] = [];
      const timingHints: string[] = [];
      let focusVoid: LiuyaoVoidAssessment | undefined;
      for (const yao of data.yaosDetail) {
        if (!yao.isChanging && yao.isMonthBreak && yao.isDayClash) {
          specialStates.push(`第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}月破又逢日冲，依《增删卜易》定作日破不起用，不作暗动`);
        } else if (yao.isHiddenMove) {
          const basis = lineFacts[yao.position - 1]?.hiddenMoveBasis?.map((reason) =>
            reason.kind === '明动生扶' ? reason.positions.map((position) => `第${position}爻`).join('、') + '明动生扶'
              : reason.kind === '月令旺相' ? `月令${reason.seasonState}` : reason.kind);
          specialStates.push(`第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}月令${yao.seasonState}，逢日冲暗动${basis?.length ? `（依据：${basis.join('、')}）` : ''}`);
          timingHints.push(`暗动${yao.najiaDizhi}主事态速动或当日/逢合日应`);
        } else if (!yao.isChanging && yao.isDayBreak) {
          specialStates.push(`第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}休囚逢日冲作日破，目下失力`);
        }
        if (yao.isVoid) {
          const assessment = classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos: data.yaosDetail });
          if (yao.position === focusLine?.position) focusVoid = assessment;
          specialStates.push(`第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}属${assessment.status}（${assessment.reasons.join('、')}）`);
          if (assessment.status === '假空') {
            timingHints.push(`${yao.najiaDizhi}旬空待出空、填实或冲实之日应验`);
          }
        }
      }
      if (specialStates.length) findings.push(`暗动/日破/旬空辨析：${specialStates.slice(0, 4).join('；')}`);

      // 综合吉凶倾向与应期裁定
      const dayElem = getBranchWuxing(dayBranch);
      const focusStrong = Boolean(
        focusLine
        && (focusLine.monthState.seasonState === '旺'
          || focusLine.monthState.seasonState === '相'
          || (dayElem && isSheng(dayElem, focusLine.najia.wuxing))
          || focusLine.dayState.relations.some((r) => r === '值日辰' || r.includes('生') || r.includes('扶') || r.includes('合'))),
      );
      const focusBroken = Boolean(
        focusLine
        && (focusLine.monthState.relations.includes('月破')
          || focusLine.constraints.includes('日破')
          || focusLine.constraints.some((c) => c.includes('回头克') || c.includes('化退'))),
      );
      const verdict = focusBroken
        ? `吉凶倾向：${focusLabel}逢破或受动变回头克退，阻力偏重、难速成，宜守避防损或待合破旺时再图`
        : focusStrong && !focusLine?.isVoid
          ? `吉凶倾向：${focusLabel}得月日生扶且无破空拖累，根基扎实，整体偏吉可成`
          : focusStrong && focusVoid?.status === '假空'
            ? `吉凶倾向：${focusLabel}旺相逢假空，属先虚后实之象，出空填实后可成`
            : harmedMoves.length > usefulMoves.length
              ? `吉凶倾向：盘面动变多见退破受制，推进易生折损，宜收紧预期稳步核验`
              : `吉凶倾向：${focusLabel}旺衰持平，宜凭动爻指向与世应协调稳健推进`;
      if (!timingHints.length) {
        if (focusLine?.monthState.relations.includes('月破')) {
          timingHints.push(`月破之爻须待出月、填实或逢合之日缓解`);
        } else if (focusVoid?.status === '真空') {
          timingHints.push(focusVoid.condition);
        } else if (usefulMoves.length) {
          timingHints.push(`以发动有用之爻值日、逢合或冲开羁绊之时为应期`);
        } else {
          timingHints.push(`静卦或平势以${focusLabel}（${focusLine?.najia.branch ?? ''}）值日、逢生扶之期应验`);
        }
      }
      findings.push(`${verdict}；应期条件：${[...new Set(timingHints)].slice(0, 3).join('；')}`);

      return { school, ...tables.schools.zengshanbuyi, findings };
    }
    if (school === 'bushizhengzong') {
      const findings: string[] = [];
      if (!data.guaShenAll.length) {
        const guaShenBranch = data.guaShenBranch
          ?? data.guaShen?.branch
          ?? (lines.isWorld ? getLiuyaoGuaShenBranch(lines.isWorld.position, lines.isWorld.yaoType === '阳') : '');
        findings.push(`月卦身${guaShenBranch}伏藏未上主卦，依《卜筮正宗》主事体尚缺依托或关键条件未显`);
      }
      for (const gs of data.guaShenAll) {
        const yao = lines.byPosition.get(gs.position);
        const gsVoid = data.voidBranches.includes(gs.branch) ? '逢旬空' : '';
        const gsFlags = [
          yao?.isWorld ? '临世' : yao?.isResponse ? '临应' : '',
          gsVoid,
          yao?.isMonthBreak ? '月破' : '',
          yao?.isDayBreak ? '日破' : '',
        ].filter(Boolean);
        findings.push(`月卦身${gs.branch}（${gs.sixRelative}）落第${gs.position}爻${gsFlags.length ? `［${gsFlags.join('、')}］` : '（未见空破）'}`);
      }
      findings.push(describeMonthDay(worldLine, '世爻'));
      for (const hs of hiddenSpiritFacts) {
        findings.push(hs.promptText);
      }
      return { school, ...tables.schools.bushizhengzong, findings };
    }
    // huozhulin
    const findings: string[] = [
      `卦属${data.palace.name}（${data.palaceStage}）`,
      describeMonthDay(focusLine, focusLabel),
    ];
    for (const yao of data.yaosDetail) {
      if (!yao.isChanging && yao.isDayBreak) {
        findings.push(`第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}休囚逢日冲（增删法作日破，古法结合神煞与旺衰细辨冲散或微动）`);
      }
    }
    for (const gs of data.guaShenAll) {
      findings.push(`月卦身${gs.branch}（落第${gs.position}爻）`);
    }
    return { school, ...tables.schools.huozhulin, findings };
  });
}
