import { selectLiuyaoUsefulLine } from '../liuyao/useful-line';
import { classifyLiuyaoVoidStatus, isEffectiveLiuyaoMover } from '../liuyao/line-strength';
import { isLiuchong } from '../liuyao/relations';
import { collectLiuyaoInHexagramSanhe, collectLiuyaoPendingSanhe } from '../liuyao/sanhe';
import type { analyzeLiuyaoEvidence } from '../liuyao/evidence';
import { evaluateSchoolRules, clampScore, compareWuxing, BRANCH_ELEMENT, signals, schoolNotes } from './shared';

type Line = {
  position: number; sixRelative: string; najiaDizhi: string; sixGod?: string; wuxing?: string;
  isWorld?: boolean; isResponse?: boolean; isChanging?: boolean; changeDirection?: string | null;
  isHuaMu?: boolean; changeRelations?: readonly string[]; seasonState?: string;
  changedLifeStage?: string; changedYao?: { dizhi?: string; isVoid?: boolean } | null;
  isMonthBreak?: boolean; isDayBreak?: boolean; isDayClash?: boolean; isHiddenMove?: boolean; isVoid?: boolean;
};
type HiddenSpirit = { sixRelative: string; najiaDizhi: string; wuxing?: string; underYao: { najiaDizhi: string; wuxing?: string }; interactionEffect?: string };
const supports: Record<string, string> = { 官鬼: '妻财', 父母: '官鬼', 兄弟: '父母', 子孙: '兄弟', 妻财: '子孙' };
const opposes: Record<string, string> = { 官鬼: '子孙', 父母: '妻财', 兄弟: '官鬼', 子孙: '父母', 妻财: '兄弟' };
const strong = (yao?: Line) => ['旺', '相'].includes(yao?.seasonState ?? '');
const broken = (yao?: Line) => !!(yao?.isMonthBreak || yao?.isDayBreak);
const phase = (yao?: Line) => yao?.wuxing ?? BRANCH_ELEMENT[yao?.najiaDizhi ?? ''] ?? '';
const linePosition = (yao?: Line) => `第${yao?.position ?? '-'}爻`;

export function evaluateLiuyaoSchoolAlgorithms(
  data: { evidenceAnalysis?: Pick<ReturnType<typeof analyzeLiuyaoEvidence>, 'selectedCandidate'>;
    focusRelative?: string; yaosDetail: Line[]; hiddenSpirits?: HiddenSpirit[]; ganzhi?: { month?: string; day?: string } },
  schools: readonly ('zengshanbuyi' | 'bushizhengzong' | 'huozhulin')[] | undefined,
) {
  if (!schools?.length) return [];

  const { yaosDetail: yaos, focusRelative, hiddenSpirits } = data;
  const monthBranch = data.ganzhi?.month?.slice(1) ?? '';
  const dayBranch = data.ganzhi?.day?.slice(1) ?? '';
  const shiYao = yaos.find((yao) => yao.isWorld), yingYao = yaos.find((yao) => yao.isResponse);
  const candidate = data.evidenceAnalysis?.selectedCandidate;
  const mainYao = selectLiuyaoUsefulLine(yaos, candidate, focusRelative);
  const focusYao = mainYao ?? shiYao ?? yaos[0];
  const focusRel = candidate?.relative ?? focusRelative ?? focusYao?.sixRelative ?? '世爻';
  const hiddenRef = candidate?.references.some((item) => item.source === '伏神');
  const focusLabel = !mainYao && hiddenRef ? `用神${focusRel}伏藏，借世爻核旺衰` : candidate || focusRelative ? '主用' + focusRel : '世爻核验';
  const yuanShenRel = supports[focusRel] ?? '', jiShenRel = opposes[focusRel] ?? '';
  const moving = yaos.filter((yao) => yao.isChanging);
  const isHuaJue = (yao: Line) => yao.changedLifeStage === '绝' && !yao.changeRelations?.includes('回头生');
  const isHuaPo = (yao: Line) => Boolean(monthBranch && yao.changedYao?.dizhi && isLiuchong(yao.changedYao.dizhi, monthBranch));
  const goodMoves = moving.filter((yao) => yao.changeDirection === '化进神' || yao.changeRelations?.some((r) => ['回头生', '比和'].includes(r)));
  const badMoves = moving.filter((yao) => yao.changeDirection === '化退神' || yao.isHuaMu || isHuaJue(yao) || isHuaPo(yao)
    || yao.changeRelations?.some((r) => ['回头克', '化破', '化空', '化墓', '回头冲'].includes(r)));
  const hiddenMoves = yaos.filter((yao) => !yao.isChanging && yao.isHiddenMove), brokenYaos = yaos.filter(broken);
  const focusStrong = strong(focusYao), focusWeak = ['休', '囚', '死'].includes(focusYao?.seasonState ?? '');
  const focusBroken = broken(focusYao);
  type VoidLineParam = Parameters<typeof classifyLiuyaoVoidStatus>[0]['yao'];
  const focusVoidStatus = focusYao?.isVoid
    ? (monthBranch && dayBranch
      ? classifyLiuyaoVoidStatus({
        yao: {
          position: focusYao.position,
          najiaDizhi: focusYao.najiaDizhi,
          wuxing: phase(focusYao),
          isChanging: Boolean(focusYao.isChanging),
          isHiddenMove: Boolean(focusYao.isHiddenMove),
          isMonthBreak: Boolean(focusYao.isMonthBreak),
          isDayClash: Boolean(focusYao.isDayClash ?? focusYao.isDayBreak),
          seasonState: (focusYao.seasonState || undefined) as VoidLineParam['seasonState'],
          changeRelations: (focusYao.changeRelations ?? []) as VoidLineParam['changeRelations'],
          changeDirection: (focusYao.changeDirection ?? null) as VoidLineParam['changeDirection'],
          changedLifeStage: focusYao.changedLifeStage,
        },
        monthBranch,
        dayBranch,
        activeYaos: yaos.map((yao) => ({
          position: yao.position,
          wuxing: phase(yao),
          isChanging: Boolean(yao.isChanging),
          isHiddenMove: Boolean(yao.isHiddenMove),
          seasonState: yao.seasonState,
          changeRelations: yao.changeRelations,
        })),
      }).status
      : (focusStrong || Boolean(focusYao.isHiddenMove)
        || (Boolean(focusYao.isChanging) && isEffectiveLiuyaoMover(focusYao)
          && focusYao.changeDirection !== '化退神' && !isHuaJue(focusYao)))
        ? '假空'
        : '真空')
    : undefined;
  const yuanYaos = yaos.filter((yao) => yao.sixRelative === yuanShenRel);
  const yuanActive = yuanYaos.some((yao) => isEffectiveLiuyaoMover(yao) || strong(yao));
  const jiActive = yaos.some((yao) => yao.sixRelative === jiShenRel && isEffectiveLiuyaoMover(yao));
  const matchedFocusYaos = candidate
    ? yaos.filter((yao) => candidate.references.some((ref) => ref.source === '本卦' && ref.position === yao.position))
    : focusRelative
      ? yaos.filter((yao) => yao.sixRelative === focusRelative)
      : [];
  const dualFocusNote = matchedFocusYaos.length >= 2 && mainYao
    ? (() => {
        const others = matchedFocusYaos.filter((yao) => yao.position !== mainYao.position);
        const reason = mainYao.isChanging && !others.every((o) => o.isChanging)
          ? '明动优先'
          : mainYao.isHiddenMove && !others.some((o) => o.isChanging || o.isHiddenMove)
            ? '暗动优先'
            : !(mainYao.isVoid || broken(mainYao)) && others.some((o) => o.isVoid || broken(o))
              ? '不空不破优先'
              : mainYao.isWorld
                ? '持世优先'
                : '旺相优先';
        const secText = others.map((o) => `第${o.position}爻${o.najiaDizhi}(${o.isChanging ? '动' : o.isVoid ? '空' : '静'})`).join('、');
        return `用神两现主用：主取第${mainYao.position}爻${mainYao.najiaDizhi}（${reason}），兼现${secText}`;
      })()
    : '';
  const activeMovers = yaos.filter((yao) => yao.isChanging || yao.isHiddenMove);
  const inHexSanhe = activeMovers.length >= 2
    ? collectLiuyaoInHexagramSanhe(activeMovers.map((yao) => ({
        position: yao.position,
        branch: yao.najiaDizhi,
        changedBranch: yao.changedYao?.dizhi,
        isVoid: yao.isVoid,
        isBroken: broken(yao),
        isTomb: yao.isHuaMu,
        isChanging: Boolean(yao.isChanging),
      })))
    : [];
  const pendingSanhe = activeMovers.length >= 2
    ? collectLiuyaoPendingSanhe(activeMovers, monthBranch || undefined, dayBranch || undefined)
    : [];
  const sanheInHexNote = inHexSanhe.length ? `卦内三合：${inHexSanhe.map((item) => item.description).join('；')}` : '';
  const sanhePendingNote = pendingSanhe.length ? `三合虚一待用：${pendingSanhe.map((item) => item.description).join('；')}` : '';
  const sharedExtras = signals(dualFocusNote, sanheInHexNote, sanhePendingNote);
  const liuyaoTone = (score: number, prefix: string) => prefix + '·' + (score >= 70 ? '偏吉可成' : score >= 50 ? '平势待时' : '受制偏阻');

  return evaluateSchoolRules('liuyao', schools, 'huozhulin', {
    zengshanbuyi: () => {
      const focusElem = focusYao ? phase(focusYao) : '';
      const moveWeight = (yao: typeof yaos[number]) => {
        if (yao.sixRelative === focusRelative || yao.sixRelative === yuanShenRel) return 1;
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
      const score = clampScore(58 + (focusStrong ? 14 : 0) - (focusWeak ? 8 : 0) - (focusBroken ? 20 : 0)
        + (focusVoidStatus ? (focusVoidStatus === '假空' ? -4 : -14) : 0)
        + moveDelta);
      const fav = signals(
        focusStrong && `用神${focusRel}(${focusYao?.najiaDizhi})得月日${focusYao?.seasonState}`,
        goodMoves.length && `动变进生(${goodMoves.length}爻)`,
        hiddenMoves.length && `旺相暗动(${hiddenMoves.map((y) => y.najiaDizhi).join('、')})`,
        inHexSanhe.length && inHexSanhe[0]!.description,
      );
      const risk = signals(
        focusBroken && `用神${focusRel}逢月破/日破`, badMoves.length && `动变退克受制(${badMoves.length}爻)`,
        focusVoidStatus && `用神逢旬空(${focusVoidStatus === '假空' ? '假空待填实' : '偏真空'})`,
        pendingSanhe.length && `三合缺${pendingSanhe[0]!.missingBranch}待填实(${pendingSanhe[0]!.group})`,
      );
      const keyConclusion = focusBroken
        ? `《增删》重月日破损：用神逢破且综合${score}分，难速成宜守避`
        : score >= 70
          ? `《增删》重旺相动进：用神得令且动变有助（${score}分），整体偏吉可成`
          : `《增删》综合旺衰动变${score}分，宜待出空填实或旺相之时发力`;
      const details = signals(focusYao?.seasonState, focusBroken && '逢破', focusYao?.isVoid && '旬空');
      const focusDetails = linePosition(focusYao) + (focusYao?.najiaDizhi ?? '') + details.map((item) => '·' + item).join('');
      return { focusLabel, focusDetails, goodMoves, badMoves, hiddenMoves, brokenYaos, keyConclusion,
        stance: liuyaoTone(score, '增删旺衰动变'), fav, risk, score, extra: sharedExtras };
    },
    bushizhengzong: () => {
      // 《卜筮正宗》：重六亲生克链条（用神/原神/忌神）与飞伏露藏
      const hiddenFocus = hiddenSpirits?.find((h) => h.sixRelative === focusRel && !mainYao);
      const hiddenElem = hiddenFocus ? (hiddenFocus.wuxing ?? BRANCH_ELEMENT[hiddenFocus.najiaDizhi] ?? '') : '';
      const flyingElem = hiddenFocus ? (hiddenFocus.underYao.wuxing ?? BRANCH_ELEMENT[hiddenFocus.underYao.najiaDizhi] ?? '') : '';
      const flyHiddenRel = hiddenElem && flyingElem ? compareWuxing(flyingElem, hiddenElem) : '未明';
      const hiddenBlocked = flyHiddenRel === '主克客'
        || (flyHiddenRel === '未明' && Boolean(hiddenFocus?.interactionEffect && /飞神?克伏|受制|压制/.test(hiddenFocus.interactionEffect)));
      const hiddenAided = flyHiddenRel === '主生客'
        || (flyHiddenRel === '未明' && Boolean(hiddenFocus?.interactionEffect && /飞神?生伏|飞神生扶|透出|得生/.test(hiddenFocus.interactionEffect)));
      const score = clampScore(56 + (yuanActive ? 14 : 0) - (jiActive ? 14 : 0) - (yuanYaos.length ? 0 : 6)
        + (hiddenFocus ? (hiddenAided ? 8 : hiddenBlocked ? -14 : -6) : 0) + (focusStrong ? 8 : 0) - (focusBroken ? 12 : 0));
      const fav = signals(
        yuanActive && `原神${yuanShenRel}旺动生扶用神`, !jiActive && `忌神${jiShenRel}安静未动`,
        hiddenAided && hiddenFocus && `伏神${hiddenFocus.sixRelative}(${hiddenFocus.najiaDizhi})得飞神生扶`,
      );
      const risk = signals(
        jiActive && `忌神${jiShenRel}发动克制用神`, !yuanYaos.length && `卦中缺原神${yuanShenRel}接续`,
        hiddenBlocked && hiddenFocus && `伏神${hiddenFocus.sixRelative}受飞神压制难出`,
      );
      const keyConclusion = jiActive && !yuanActive
        ? `《正宗》重原忌生克：忌神${jiShenRel}发动而原神无力（${score}分），须先制忌护用`
        : yuanActive && !jiActive
          ? `《正宗》重原忌生克：原神${yuanShenRel}旺相护用且忌神安静（${score}分），生克有情偏吉`
          : `《正宗》六亲链条与飞伏综合${score}分，重在平衡原神续力与伏神透出时机`;
      return {
        focusRel, yuanShen: yuanShenRel || '无', yuanState: yuanActive ? '旺动得力' : yuanYaos.length ? '静弱' : '不上卦',
        jiShen: jiShenRel || '无', jiState: jiActive ? '发动克用' : '安静',
        hiddenFocus, flyingBranch: hiddenFocus?.underYao.najiaDizhi ?? '', hiddenEffect: hiddenFocus?.interactionEffect ?? '待引拔透出',
        mainYao, keyConclusion, stance: liuyaoTone(score, '正宗原忌飞伏'), fav, risk, score, extra: sharedExtras,
      };
    },
    huozhulin: () => {

      const shiGod = shiYao?.sixGod ?? '';
      const good = ['青龙'].includes(shiGod);
      const hard = ['白虎', '玄武', '螣蛇', '腾蛇'].includes(shiGod);
      const relation = schoolNotes.worldResponse[compareWuxing(phase(shiYao), phase(yingYao))];
      const score = clampScore(56 + relation.score + (good ? 6 : 0) - (hard ? 6 : 0)
        - (shiYao?.isVoid ? 10 : 0) - (yingYao?.isVoid ? 5 : 0));
      const fav = signals(relation.favor, good && `世临${shiGod}主吉象助力`, inHexSanhe.length && inHexSanhe[0]!.description);
      const risk = signals(relation.risk, hard && `世临${shiGod}主变动/虚惊/阻滞`, shiYao?.isVoid && '世爻旬空（己方底气未实）');
      const shiYingText = relation.text;
      const keyConclusion = `《火珠林》重世应主客与六神：${shiYingText}${shiGod ? `、世临${shiGod}` : ''}，主客态势分${score}/100`;
      const describe = (yao?: Line) => linePosition(yao) + `(${yao?.najiaDizhi ?? ''}${yao?.sixGod ? '·' + yao.sixGod : ''})`;
      return { world: describe(shiYao), response: describe(yingYao), shiYingText, keyConclusion,
        stance: liuyaoTone(score, '火珠林世应主客'), fav, risk, score, extra: signals(sanheInHexNote, sanhePendingNote) };
    },
  });
}
