import { selectLiuyaoUsefulLine } from '../liuyao/useful-line';
import type { analyzeLiuyaoEvidence } from '../liuyao/evidence';
import { evaluateSchoolRules, clampScore, compareWuxing, BRANCH_ELEMENT, signals, schoolNotes } from './shared';

type Line = {
  position: number; sixRelative: string; najiaDizhi: string; sixGod?: string; wuxing?: string;
  isWorld?: boolean; isResponse?: boolean; isChanging?: boolean; changeDirection?: string | null;
  isHuaMu?: boolean; changeRelations?: string[]; seasonState?: string;
  isMonthBreak?: boolean; isDayBreak?: boolean; isHiddenMove?: boolean; isVoid?: boolean;
};
type HiddenSpirit = { sixRelative: string; najiaDizhi: string; underYao: { najiaDizhi: string }; interactionEffect?: string };
const supports: Record<string, string> = { 官鬼: '妻财', 父母: '官鬼', 兄弟: '父母', 子孙: '兄弟', 妻财: '子孙' };
const opposes: Record<string, string> = { 官鬼: '子孙', 父母: '妻财', 兄弟: '官鬼', 子孙: '父母', 妻财: '兄弟' };
const strong = (yao?: Line) => ['旺', '相'].includes(yao?.seasonState ?? '');
const broken = (yao?: Line) => !!(yao?.isMonthBreak || yao?.isDayBreak);
const phase = (yao?: Line) => yao?.wuxing ?? BRANCH_ELEMENT[yao?.najiaDizhi ?? ''] ?? '';
const linePosition = (yao?: Line) => `第${yao?.position ?? '-'}爻`;

export function evaluateLiuyaoSchoolAlgorithms(
  data: { evidenceAnalysis?: Pick<ReturnType<typeof analyzeLiuyaoEvidence>, 'selectedCandidate'>;
    focusRelative?: string; yaosDetail: Line[]; hiddenSpirits?: HiddenSpirit[] },
  schools: readonly ('zengshanbuyi' | 'bushizhengzong' | 'huozhulin')[] | undefined,
) {
  if (!schools?.length) return [];

  const { yaosDetail: yaos, focusRelative, hiddenSpirits } = data;
  const shiYao = yaos.find((yao) => yao.isWorld), yingYao = yaos.find((yao) => yao.isResponse);
  const candidate = data.evidenceAnalysis?.selectedCandidate;
  const mainYao = selectLiuyaoUsefulLine(yaos, candidate, focusRelative);
  const focusYao = mainYao ?? shiYao ?? yaos[0];
  const focusRel = candidate?.relative ?? focusRelative ?? focusYao?.sixRelative ?? '世爻';
  const hiddenRef = candidate?.references.some((item) => item.source === '伏神');
  const focusLabel = !mainYao && hiddenRef ? `用神${focusRel}伏藏，借世爻核旺衰` : candidate || focusRelative ? '主用' + focusRel : '世爻核验';
  const yuanShenRel = supports[focusRel] ?? '', jiShenRel = opposes[focusRel] ?? '';
  const moving = yaos.filter((yao) => yao.isChanging);
  const goodMoves = moving.filter((yao) => yao.changeDirection === '化进神' || yao.changeRelations?.some((r) => ['回头生', '比和'].includes(r)));
  const badMoves = moving.filter((yao) => yao.changeDirection === '化退神' || yao.isHuaMu
    || yao.changeRelations?.some((r) => ['回头克', '化破', '化空', '化墓', '回头冲'].includes(r)));
  const hiddenMoves = yaos.filter((yao) => !yao.isChanging && yao.isHiddenMove), brokenYaos = yaos.filter(broken);
  const focusStrong = strong(focusYao), focusWeak = ['休', '囚', '死'].includes(focusYao?.seasonState ?? '');
  const focusBroken = broken(focusYao);
  const active = (yao: Line) => yao.isChanging || yao.isHiddenMove;
  const yuanYaos = yaos.filter((yao) => yao.sixRelative === yuanShenRel);
  const yuanActive = yuanYaos.some((yao) => active(yao) || strong(yao));
  const jiActive = yaos.some((yao) => yao.sixRelative === jiShenRel && active(yao));
  const liuyaoTone = (score: number, prefix: string) => prefix + '·' + (score >= 70 ? '偏吉可成' : score >= 50 ? '平势待时' : '受制偏阻');

  return evaluateSchoolRules('liuyao', schools, 'huozhulin', {
    zengshanbuyi: () => {
      const score = clampScore(58 + (focusStrong ? 14 : 0) - (focusWeak ? 8 : 0) - (focusBroken ? 20 : 0)
        + (focusYao?.isVoid ? (focusStrong || focusYao.isChanging ? -4 : -14) : 0)
        + goodMoves.length * 9 - badMoves.length * 10 + hiddenMoves.length * 5);
      const fav = signals(
        focusStrong && `用神${focusRel}(${focusYao?.najiaDizhi})得月日${focusYao?.seasonState}`,
        goodMoves.length && `动变进生(${goodMoves.length}爻)`,
        hiddenMoves.length && `旺相暗动(${hiddenMoves.map((y) => y.najiaDizhi).join('、')})`,
      );
      const risk = signals(
        focusBroken && `用神${focusRel}逢月破/日破`, badMoves.length && `动变退克受制(${badMoves.length}爻)`,
        focusYao?.isVoid && `用神逢旬空(${focusStrong ? '假空待填实' : '偏真空'})`,
      );
      const keyConclusion = focusBroken
        ? `《增删》重月日破损：用神逢破且综合${score}分，难速成宜守避`
        : score >= 70
          ? `《增删》重旺相动进：用神得令且动变有助（${score}分），整体偏吉可成`
          : `《增删》综合旺衰动变${score}分，宜待出空填实或旺相之时发力`;
      const details = signals(focusYao?.seasonState, focusBroken && '逢破', focusYao?.isVoid && '旬空');
      const focusDetails = linePosition(focusYao) + (focusYao?.najiaDizhi ?? '') + details.map((item) => '·' + item).join('');
      return { focusLabel, focusDetails, goodMoves, badMoves, hiddenMoves, brokenYaos, keyConclusion,
        stance: liuyaoTone(score, '增删旺衰动变'), fav, risk, score };
    },
    bushizhengzong: () => {
      // 《卜筮正宗》：重六亲生克链条（用神/原神/忌神）与飞伏露藏
      const hiddenFocus = hiddenSpirits?.find((h) => h.sixRelative === focusRel && !mainYao);
      const hiddenBlocked = Boolean(hiddenFocus?.interactionEffect && /飞克伏|受制|压制/.test(hiddenFocus.interactionEffect));
      const hiddenAided = Boolean(hiddenFocus?.interactionEffect && /飞生伏|透出|得生/.test(hiddenFocus.interactionEffect));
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
        mainYao, keyConclusion, stance: liuyaoTone(score, '正宗原忌飞伏'), fav, risk, score,
      };
    },
    huozhulin: () => {

      const shiGod = shiYao?.sixGod ?? '';
      const good = ['青龙', '朱雀'].includes(shiGod);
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
        stance: liuyaoTone(score, '火珠林世应主客'), fav, risk, score };
    },
  });
}
