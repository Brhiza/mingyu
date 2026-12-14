import { selectLiuyaoUsefulLine, usefulLineReason } from '../liuyao/useful-line';
import { classifyLiuyaoVoidStatus, isEffectiveLiuyaoMover, isUnimpededLiuyaoMover, moverLimits, sourceStageLimit } from '../liuyao/line-strength';
import { godRelatives } from '../liuyao/god-roles';
import { assessSchoolMove, concealedFocus, hiddenReference } from '../liuyao/school-focus';
import type { LiuyaoData, LiuyaoYaoDetail as Line } from '../liuyao/types';
import type { analyzeLiuyaoEvidence } from '../liuyao/evidence';
import { selectedSchools } from '../shared/school-selection';
import definitions from './definitions.json';
import { evaluateSchoolRules, clampScore, compareWuxing, BRANCH_ELEMENT, signals, schoolNotes, type SchoolAlgorithmEvaluation } from './shared';

const strong = (yao?: Line) => ['旺', '相'].includes(yao?.seasonState ?? '');
const broken = (yao?: Line) => !!(yao?.isMonthBreak || yao?.isDayBreak);
const phase = (yao?: Line) => yao?.wuxing ?? '';
const linePosition = (yao?: Line) => `第${yao?.position ?? '-'}爻`;

export function evaluateLiuyaoSchoolAlgorithms(
  data: LiuyaoData & {
    evidenceAnalysis: Pick<ReturnType<typeof analyzeLiuyaoEvidence>, 'selectedCandidate' | 'hiddenSpiritVerdicts'>;
  },
  schools: readonly ('zengshanbuyi' | 'bushizhengzong' | 'huozhulin')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  if (!schools?.length) return [];

  const { yaosDetail: yaos, hiddenSpirits } = data;
  const monthBranch = data.ganzhi.month[1]!;
  const dayBranch = data.ganzhi.day[1]!;
  const shiYao = yaos.find((yao) => yao.isWorld), yingYao = yaos.find((yao) => yao.isResponse);
  const candidate = data.evidenceAnalysis.selectedCandidate;
  const mainYao = selectLiuyaoUsefulLine(yaos, candidate);
  const hiddenRef = hiddenReference(candidate);
  const focusRel = candidate?.relative ?? hiddenRef?.sixRelative ?? mainYao?.sixRelative ?? '';
  const hiddenFocus = hiddenRef
    ? hiddenSpirits?.find(h => h.position === hiddenRef.position && h.sixRelative === hiddenRef.sixRelative) : undefined;
  const concealed = concealedFocus(hiddenRef, monthBranch, dayBranch);
  const hiddenVerdict = hiddenRef && data.evidenceAnalysis.hiddenSpiritVerdicts.find(item => item.position === hiddenRef.position && item.sixRelative === focusRel);
  const focusYao = mainYao;
  const focusStage = signals(focusYao?.isRiMu && '入日墓', focusYao?.isDongMu && '入动墓',
    focusYao?.isHuaMu && '化墓', focusYao?.isRiJue && '日绝', focusYao?.isHuaJue && '化绝').join('、');
  const hasRelative = Boolean(candidate?.relative);
  const axis = candidate?.label ?? '主用';
  const focusLabel = concealed?.label ?? (hasRelative ? '主用' + focusRel : axis);
  const { source: yuanShenRel, taboo: jiShenRel } = godRelatives(focusRel);
  const moving = yaos.filter((yao) => yao.isChanging);
  const assess = (line: Line) => assessSchoolMove(line, monthBranch);
  const goodMoves = moving.filter(yao => assess(yao).supported);
  const badMoves = moving.filter(yao => assess(yao).impaired);
  const otherMoves = moving.length - goodMoves.length - badMoves.length;
  const hiddenMoves = yaos.filter((yao) => !yao.isChanging && yao.isHiddenMove), brokenYaos = yaos.filter(broken);
  const season = concealed?.season ?? focusYao?.seasonState;
  const focusStrong = season === '旺' || season === '相';
  const focusWeak = ['休', '囚', '死'].includes(season ?? '');
  const focusBroken = concealed?.broken ?? broken(focusYao);
  const focusVoidStatus = focusYao?.isVoid
    ? classifyLiuyaoVoidStatus({ yao: focusYao, monthBranch, dayBranch, activeYaos: yaos }).status
    : undefined;
  const yuanYaos = yaos.filter((yao) => yao.sixRelative === yuanShenRel);
  const jiYaos = yaos.filter(yao => yao.sixRelative === jiShenRel);
  const matchedFocusYaos = candidate
    ? yaos.filter((yao) => candidate.references.some((ref) => ref.source === '本卦' && ref.position === yao.position))
    : [];
  const dualFocusNote = matchedFocusYaos.length >= 2 && mainYao
    ? (() => {
        const others = matchedFocusYaos.filter((yao) => yao.position !== mainYao.position);
        const reason = usefulLineReason(mainYao, others);
        const secText = others.map(o => `第${o.position}爻${o.najiaDizhi}(${signals(o.isChanging ? '动' : o.isHiddenMove ? '暗动' : '静', o.isVoid && '空', broken(o) && '破').join('·')})`).join('、');
        return `用神两现主用：主取第${mainYao.position}爻${mainYao.najiaDizhi}（${reason}），兼现${secText}`;
      })()
    : '';
  const { sanheInHexagramAll: inHexSanhe, pendingSanhe } = data;
  const sanheInHexNote = inHexSanhe.length ? `卦内三合：${inHexSanhe.map((item) => item.description).join('；')}` : '';
  const sanhePendingNote = pendingSanhe.length ? `三合虚一待用：${pendingSanhe.map((item) => item.description).join('；')}` : '';
  const sharedExtras = signals(dualFocusNote, sanheInHexNote, sanhePendingNote);
  const liuyaoTone = (score: number, prefix: string, limited = false) => prefix + '·'
    + (score >= 70 ? limited ? '得分偏高仍有制约' : '偏吉可成' : score >= 50 ? '平势待时' : '受制偏阻');

  // 火珠林的世应主客独立于事项取用。另两派未定主用时只列盘面事实，不能拿世爻替代评分。
  const chosen = selectedSchools(schools);
  const pending = !mainYao && !hiddenRef;
  const evaluated = evaluateSchoolRules('liuyao', pending ? chosen.filter(s => s === 'huozhulin') : chosen, 'huozhulin', {
    zengshanbuyi: () => {
      const focusElem = concealed?.ref.wuxing ?? phase(focusYao);
      const focusLoss = focusYao?.isChanging && assess(focusYao).impaired;
      const moveWeight = (yao: typeof yaos[number]) => {
        if (yao.sixRelative === focusRel || yao.sixRelative === yuanShenRel) return 1;
        if (yao.sixRelative === jiShenRel) return -1;
        if (focusElem) {
          const rel = compareWuxing(phase(yao), focusElem);
          if (rel === '主生客') return 0.8;
          if (rel === '主克客') return -0.8;
        }
        return 0.4;
      };
      const moveDelta = Math.round(
        goodMoves.reduce((sum, y) => sum + 9 * moveWeight(y), 0)
        - badMoves.reduce((sum, y) => sum + 10 * moveWeight(y), 0)
        + hiddenMoves.reduce((sum, y) => sum + 5 * moveWeight(y), 0),
      );
      // 日月同类取用时，伏支本身的空破仅作旁证，不能转嫁给月建、日辰。
      const focusDelta = concealed?.timeUse ? 0
        : (focusStrong ? 14 : 0) - (focusWeak ? 8 : 0) - (focusBroken ? 20 : 0)
          - (concealed?.ref.isVoid ? 14 : 0);
      const score = clampScore(58 + focusDelta
        + (focusVoidStatus ? (focusVoidStatus === '假空' ? -4 : -14) : 0)
        + moveDelta);
      // 忌神进生减分、受制反为缓解。信号必须与该动爻对主用的方向一致。
      const movementGroups: [Line[], number, string][] = [
        [goodMoves, 1, '动变进生'], [badMoves, -1, '动变退克受制'], [hiddenMoves, 1, '暗动'],
      ];
      const moveSignals = (positive: boolean) => movementGroups.flatMap(([lines, direction, label]) => {
        const relevant = lines.filter(line => (moveWeight(line) * direction > 0) === positive);
        return relevant.length ? [`${label}(${relevant.length}爻)：${relevant.map(y => y.position + '爻' + y.sixRelative + y.najiaDizhi).join('、')}${direction < 0 && positive ? '（克用减力）' : ''}`] : [];
      });
      const fav = signals(
        concealed?.timeUse && `${concealed.timeUse}与所缺用神同气`,
        concealed && !concealed.timeUse && focusStrong && `伏神${focusRel}${concealed.ref.branch}月令${season}`,
        !concealed && focusStrong && `${focusLabel}(${focusYao?.najiaDizhi})月令${focusYao?.seasonState}`,
        ...moveSignals(true),
      );
      const risk = signals(
        !concealed && focusBroken && `用神${focusRel}逢月破/日破`,
        focusStage && `${focusLabel}${focusStage}，先核解墓或生扶`,
        concealed && !concealed.timeUse && `用神伏藏，${hiddenVerdict?.verdict ?? '须核飞伏'}${concealed.ref.isVoid ? '·旬空' : ''}${concealed.broken ? '·月破' : ''}`,
        ...moveSignals(false),
        focusVoidStatus && `用神逢旬空(${focusVoidStatus === '假空' ? '假空待填实' : '偏真空'})`,
      );
      const keyConclusion = concealed
        ? `《增删》${concealed.source}，${concealed.timeUse ? '伏支空破不移作日月空破' : '须结合飞伏出用条件'}`
        : focusStage ? `《增删》${focusLabel}${focusStage}（${score}分），须辨墓绝救应`
        : focusBroken || focusLoss
        ? `《增删》重月日破损与动变：${focusLabel}${focusBroken ? '逢破' : '动变受制'}且综合${score}分，先核救应条件`
        : score >= 70
          ? `《增删》重旺衰动变：${focusLabel}月令${focusYao?.seasonState ?? "未列"}（${score}分），另核动爻生克`
          : `《增删》综合旺衰动变${score}分，${focusVoidStatus ? '宜待出空填实或旺相之时发力' : '再核旺衰与动爻生克'}`;
      const details = signals(focusYao?.seasonState, focusBroken && '逢破', focusYao?.isVoid && '旬空');
      const focusDetails = concealed?.hidden ?? linePosition(focusYao) + (focusYao?.najiaDizhi ?? '') + details.map((item) => '·' + item).join('');
      return { focusLabel, focusDetails, goodMoves, badMoves, otherMoves, hiddenMoves, brokenYaos, keyConclusion,
        stance: liuyaoTone(score, '增删旺衰动变', risk.length > 0 || (!concealed?.timeUse && (focusLoss || focusWeak))), fav, risk, score, extra: sharedExtras };
    },
    bushizhengzong: () => {
      // 《卜筮正宗》：重六亲生克链条（用神/原神/忌神）与飞伏露藏
      const flyHiddenRel = hiddenFocus ? compareWuxing(hiddenFocus.underYao.wuxing, hiddenFocus.wuxing) : '未明';
      const hiddenBlocked = flyHiddenRel === '主克客';
      const limitedSupport = hiddenVerdict?.supportLimit;
      const hiddenAided = hiddenVerdict?.flyingSupports;
      // 《卜筮正宗》卷五原忌仇神论。发动资格、月令和受制分别陈述，旺静、休囚动、动化克不能互换。
      const moves = (line: Line) => Boolean(line.isChanging || line.isHiddenMove);
      const damage = (line: Line) => moverLimits(line, monthBranch);
      const source = (line: Line) => {
        const state = line.isChanging ? '明动' : line.isHiddenMove ? '暗动' : '静';
        const factors = damage(line);
        const target = focusYao ?? hiddenFocus;
        const stageLimit = target && moves(line) && sourceStageLimit(line, target, monthBranch);
        if (stageLimit) factors.push(stageLimit);
        const suppressed = [monthBranch,dayBranch].some(p => compareWuxing(BRANCH_ELEMENT[p] ?? '', phase(line)) === '主克客');
        if (suppressed) factors.push('日或月克');
        const ready = !factors.length && isEffectiveLiuyaoMover(line);
        const strength = strong(line) ? '旺相' : moves(line) ? '动而休囚' : '休囚';
        return {
          ready, strong: strong(line),
          label: [linePosition(line) + line.najiaDizhi, line.seasonState, state, strength, ...factors].filter(Boolean).join('·'),
        };
      };
      const sources = yuanYaos.map(source);
      const yuanActive = sources.some(line => line.ready);
      const yuanStrong = sources.some(line => line.ready && line.strong);
      const jiActive = jiYaos.some(line => isUnimpededLiuyaoMover(line, monthBranch));
      const jiMoves = jiYaos.some(moves);
      const jiState = jiActive ? '发动克用' : jiMoves ? '动而受制' : jiYaos.length ? '安静' : '不上卦';
      const jiLimits = jiYaos.filter(moves).map(line => [linePosition(line) + line.najiaDizhi, line.seasonState,
        line.isHiddenMove ? '暗动' : '明动', ...damage(line)].filter(Boolean).join('·'));
      const score = clampScore(56 + (yuanActive ? 14 : 0) - (jiActive ? 14 : 0) - (yuanYaos.length ? 0 : 6)
        + (hiddenFocus ? (hiddenAided ? 8 : hiddenBlocked ? -14 : -6) : 0) + (focusStrong ? 8 : 0) - (focusBroken ? 12 : 0) - (concealed?.ref.isVoid ? 10 : 0));
      const fav = signals(
        yuanActive && `原神${yuanShenRel}${yuanStrong ? '旺相发动' : '动而休囚，生扶力度待核'}`,
        !jiMoves && jiYaos.length && `忌神${jiShenRel}安静未动`,
        hiddenAided && hiddenFocus && `伏神${hiddenFocus.sixRelative}(${hiddenFocus.najiaDizhi})得飞神生扶`,
      );
      const risk = signals(
        jiActive && `忌神${jiShenRel}发动克制用神，须核${jiLimits.join("、")}`, !yuanYaos.length && `卦中缺原神${yuanShenRel}接续`,
        limitedSupport, focusStage && `${focusLabel}${focusStage}`, concealed?.ref.isVoid && '伏神旬空', concealed?.broken && '伏神月破',
        hiddenBlocked && hiddenFocus && `伏神${hiddenFocus.sixRelative}受飞神压制难出`,
      );
      const keyConclusion = jiActive && !yuanActive
        ? `《正宗》重原忌生克：忌神${jiShenRel}发动，原神未见无碍发动（${score}分），须先制忌护用`
        : yuanActive && !jiActive
          ? `《正宗》重原忌生克：原神${yuanShenRel}${yuanStrong ? "旺相发动" : "动而休囚"}，忌神${jiState}（${score}分），再察原神实助`
          : `《正宗》六亲链条与飞伏综合${score}分，重在平衡原神续力与伏神透出时机`;
      return {
        focusRel, chainLabel: hasRelative ? '用神' : `按${axis}取用神`, yuanShen: yuanShenRel || '无', yuanState: sources.map(line => line.label).join('、') || '不上卦',
        jiShen: jiShenRel || '无', jiState,
        hiddenFocus, flyingBranch: hiddenFocus?.underYao.najiaDizhi ?? '', hiddenEffect: hiddenFocus?.interactionEffect ?? '待引拔透出',
        mainYao, keyConclusion, stance: liuyaoTone(score, '正宗原忌飞伏', (yuanActive && !yuanStrong) || focusBroken || hiddenBlocked || Boolean(focusVoidStatus || focusStage || limitedSupport)), fav, risk, score,
        extra: [...sharedExtras, ...signals(concealed?.hidden, hiddenVerdict && `飞伏出用：${hiddenVerdict.verdict}`), ...jiLimits.map(value => '忌神实况：' + value)],
      };
    },
    huozhulin: () => {

      const shiGod = shiYao?.sixGod ?? '';
      const good = ['青龙'].includes(shiGod);
      const hard = ['白虎', '玄武', '螣蛇', '腾蛇'].includes(shiGod);
      const relation = schoolNotes.worldResponse[compareWuxing(phase(shiYao), phase(yingYao))];
      const score = clampScore(56 + relation.score + (good ? 6 : 0) - (hard ? 6 : 0)
        - (shiYao?.isVoid ? 10 : 0) - (yingYao?.isVoid ? 5 : 0));
      const fav = signals(relation.favor, good && `世临${shiGod}主吉象助力`);
      const risk = signals(relation.risk, hard && `世临${shiGod}主变动/虚惊/阻滞`, shiYao?.isVoid && '世爻旬空（己方底气未实）');
      const shiYingText = relation.text;
      const keyConclusion = `《火珠林》重世应主客与六神：${shiYingText}${shiGod ? `、世临${shiGod}` : ''}，主客态势分${score}/100`;
      const describe = (yao?: Line) => linePosition(yao) + `(${yao?.najiaDizhi ?? ''}${yao?.sixGod ? '·' + yao.sixGod : ''})`;
      return { world: describe(shiYao), response: describe(yingYao), shiYingText, keyConclusion,
        stance: liuyaoTone(score, '火珠林世应主客'), fav, risk, score, extra: signals(sanheInHexNote, sanhePendingNote) };
    },
  });
  if (!pending) return evaluated;
  return chosen.map(school => {
    if (school === 'huozhulin') return evaluated[0]!;
    const { label, ruleFocus } = definitions.liuyao[school];
    const reference = school === 'zengshanbuyi'
      ? `明动${moving.length}爻、暗动${hiddenMoves.length}爻、月破或日破${brokenYaos.length}爻`
      : `本卦六亲${[...new Set(yaos.map(y => y.sixRelative))].join('、')}；伏神${hiddenSpirits?.map(h => h.sixRelative + h.najiaDizhi).join('、') || '未见'}`;
    return { school, label, ruleFocus, findings: [reference, ...sharedExtras, '事项用神未定，不立原忌或判分'] };
  });
}
