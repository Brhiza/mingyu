import tables from './data/evidence-data.json';
import { assessSchoolMove, concealedFocus, hiddenReference } from './school-focus';
import { najiaForHexagram } from './hexagram';
import { selectLiuyaoUsefulLine } from './useful-line';
import { classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus, type LiuyaoVoidAssessment } from './line-strength';
import { getBranchWuxing, isKe, isSheng } from './relations';
import type { LiuyaoChart } from './chart';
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
  const concealed = concealedFocus(hiddenReference(selectedCandidate), monthBranch, dayBranch);
  const focusYao = selectLiuyaoUsefulLine(data.yaosDetail, selectedCandidate);
  const focusLine = focusYao && lineFactsByPosition.get(focusYao.position);
  const focusLabel = selectedCandidate?.relative ? `主用神${selectedCandidate.label}` : selectedCandidate?.label ?? '事项用神';

  const describeMonthDay = (line: LiuyaoLineFact | undefined, title: string): string => {
    if (!line) return `${title}未定位`;
    const mTags = [line.monthState.seasonState, ...line.monthState.relations].filter(Boolean).join('、') || '平势';
    const dTags = line.dayState.relations.join('、') || '无特殊生克冲合';
    return `${title}（第${line.position}爻${line.sixRelative}${line.najia.branch}${line.najia.wuxing}）：月建${monthBranch}[${mTags}]，日辰${dayBranch}[${dTags}]${line.isVoid ? '，逢旬空' : ''}`;
  };

  return uniqueSchools.map((school) => {
    if (school === 'zengshanbuyi') {
      const findings: string[] = [];
      if (concealed) findings.push(`${concealed.label}（${concealed.hidden}）`);
      else if (focusLine) findings.push(describeMonthDay(focusLine, focusLabel));
      else findings.push(describeMonthDay(worldLine, '世爻参照'));
      if (responseLine && responseLine.position !== focusLine?.position) {
        findings.push(describeMonthDay(responseLine, '应爻'));
      }

      // 动爻与变爻回头生克、化进退神
      const supportedMoves: string[] = [];
      const harmedMoves: string[] = [];
      const otherMoves: string[] = [];
      for (const yao of data.yaosDetail) {
        if (!yao.isChanging) continue;
        const { tags, impaired, supported } = assessSchoolMove(yao, monthBranch);
        const desc = `第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}动变（${tags || '动变平势'}）`;
        (impaired ? harmedMoves : supported ? supportedMoves : otherMoves).push(desc);
      }
      if (supportedMoves.length) findings.push(`动变进生（须分用、原、忌）：${supportedMoves.join('；')}`);
      if (harmedMoves.length) findings.push(`动变退克/受制：${harmedMoves.join('；')}`);

      if (otherMoves.length) findings.push(`其他动变：${otherMoves.join('；')}`);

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
          if (yao.position === focusLine?.position) timingHints.push(`主用${yao.najiaDizhi}暗动，核当日或逢合日`);
        } else if (!yao.isChanging && yao.isDayBreak) {
          specialStates.push(`第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}休囚逢日冲作日破，目下失力`);
        }
        if (yao.isVoid) {
          const assessment = classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos: data.yaosDetail });
          if (yao.position === focusLine?.position) focusVoid = assessment;
          specialStates.push(`第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}属${assessment.status}（${assessment.reasons.join('、')}）`);
        }
      }
      if (specialStates.length) findings.push(`暗动/日破/旬空辨析：${specialStates.join('；')}`);

      if (!concealed && (!focusLine || !focusYao)) {
        findings.push('事项用神未定，世应仅作参照，不据世爻代定事项吉凶或应期');
        return { school, ...tables.schools.zengshanbuyi, findings };
      }
      if (concealed) {
        findings.push(concealed.timeUse
          ? `应期条件：先核${concealed.timeUse}的当令与冲合，伏神出伏条件分读，勿代用世爻旺衰`
          : `应期条件：核${concealed.ref.branch}伏于第${concealed.ref.position}爻的飞伏生克${concealed.ref.isVoid ? '、出空' : ''}${concealed.broken ? '、出月解破' : ''}及日月引拔`);
        return { school, ...tables.schools.zengshanbuyi, findings };
      }

      // 综合吉凶倾向与应期裁定
      const dayElem = getBranchWuxing(dayBranch);
      const focusStrong = Boolean(
        focusLine
        && (focusLine.monthState.seasonState === '旺'
          || focusLine.monthState.seasonState === '相'
          || (!focusYao?.isRiJue && isSheng(dayElem, focusLine.najia.wuxing))
          || focusLine.dayState.relations.some((r) => r === '值日辰' || r.includes('生') || r.includes('扶') || r.includes('合'))),
      );
      const focusBroken = Boolean(
        focusLine
        && (focusLine.monthState.relations.includes('月破')
          || focusLine.constraints.includes('日破')
          || focusLine.constraints.some((c) => c.includes('回头克') || c.includes('化退'))),
      );
      const focusLoss = focusYao?.isChanging && assessSchoolMove(focusYao, monthBranch).impaired;
      const constrained = focusLine && (isKe(dayElem, focusLine.najia.wuxing)
        || isKe(getBranchWuxing(monthBranch), focusLine.najia.wuxing));
      const verdict = focusBroken || focusLoss
        ? `吉凶倾向：${focusLabel}逢破或动变受制，阻力偏重、难速成，宜守避防损或待合破旺时再图`
        : focusYao?.isRiMu || focusYao?.isDongMu || focusYao?.isRiJue
          ? `吉凶倾向：${focusLabel}见${[focusYao.isRiMu && '日墓', focusYao.isDongMu && '动墓', focusYao.isRiJue && '日绝'].filter(Boolean).join('、')}，核解墓或得生扶条件`
        : constrained
          ? `吉凶倾向：${focusLabel}有日月克制，须结合旺衰与救应分辨`
        : focusStrong && !focusLine?.isVoid
          ? `吉凶倾向：${focusLabel}有旺相或日辰助力，仍须兼核动爻对主用的生克`
          : focusStrong && focusVoid?.status === '假空'
            ? `吉凶倾向：${focusLabel}有助而逢假空，先核出空填实条件`
            : `吉凶倾向：${focusLabel}月令${focusLine?.monthState.seasonState ?? "待核"}，须分动爻生克方向，不按进退总数定吉凶`;
      if (focusYao?.isMonthBreak) {
        timingHints.push(evaluateLiuyaoMonthBreakStatus({ yao: focusYao, dayBranch, activeYaos: data.yaosDetail }).condition);
      }
      if (focusVoid) timingHints.push(focusVoid.condition);
      if (!timingHints.length) timingHints.push(`核${focusLabel}（${focusLine?.najia.branch ?? ''}）值日、逢生扶及制约解除之期`);
      findings.push(`${verdict}；应期条件：${[...new Set(timingHints)].join('；')}`);

      return { school, ...tables.schools.zengshanbuyi, findings };
    }
    if (school === 'bushizhengzong') {
      const findings: string[] = [];
      if (!data.guaShenAll.length) {
        findings.push(`月卦身${data.guaShenBranch}伏藏未上主卦，依《卜筮正宗》主事体尚缺依托或关键条件未显`);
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
    // 之卦纳甲随之卦上下经卦，变爻六亲仍以本宫为我。
    const moving = data.yaosDetail.filter(y => y.isChanging);
    const changed = moving.length && data.changedName ? najiaForHexagram(data.changedName) : [];
    const findings: string[] = [
      `卦属${data.palace.name}（${data.palaceStage}）`,
      `本卦纳甲（初至上）：${najiaForHexagram(data.originalName).join('、')}`,
      ...(changed.length ? [`动位所化（本宫定六亲）：${moving.map(y => `${y.position}爻${y.changedYao?.liuqin ?? ''}${changed[y.position - 1]}`).join('、')}`] : []),
      describeMonthDay(worldLine, '世爻'),
      describeMonthDay(responseLine, '应爻'),
      ...(focusLine && focusLine !== worldLine && focusLine !== responseLine ? [describeMonthDay(focusLine, focusLabel)] : []),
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
