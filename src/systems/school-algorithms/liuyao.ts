import { selectLiuyaoUsefulLine } from '../liuyao/useful-line';
import type { analyzeLiuyaoEvidence } from '../liuyao/evidence';
import { clampScore, compareWuxing, BRANCH_ELEMENT } from './shared';
import type { SchoolAlgorithmEvaluation } from './shared';

const LIUYAO_GEN_MAP: Record<string, string> = {
  官鬼: '妻财', 父母: '官鬼', 兄弟: '父母', 子孙: '兄弟', 妻财: '子孙',
};
const LIUYAO_KE_MAP: Record<string, string> = {
  官鬼: '子孙', 父母: '妻财', 兄弟: '官鬼', 子孙: '父母', 妻财: '兄弟',
};

export function evaluateLiuyaoSchoolAlgorithms(
  data: {
    evidenceAnalysis?: Pick<ReturnType<typeof analyzeLiuyaoEvidence>, 'selectedCandidate'>;
    focusRelative?: string;
    yaosDetail: Array<{
      position: number;
      sixRelative: string;
      sixGod?: string;
      najiaDizhi: string;
      wuxing?: string;
      isWorld?: boolean;
      isResponse?: boolean;
      isChanging?: boolean;
      changeDirection?: string | null;
      isHuaMu?: boolean;
      changeRelations?: string[];
      seasonState?: string;
      isMonthBreak?: boolean;
      isDayBreak?: boolean;
      isHiddenMove?: boolean;
      isVoid?: boolean;
    }>;
    hiddenSpirits?: Array<{
      sixRelative: string;
      najiaDizhi: string;
      underYao: { najiaDizhi: string };
      interactionEffect?: string;
    }>;
  },
  schools: readonly ('zengshanbuyi' | 'bushizhengzong' | 'huozhulin')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  if (!unique.length) return [];

  const shiYao = data.yaosDetail.find((y) => y.isWorld);
  const yingYao = data.yaosDetail.find((y) => y.isResponse);
  const candidate = data.evidenceAnalysis?.selectedCandidate;
  const mainYao = selectLiuyaoUsefulLine(data.yaosDetail, candidate, data.focusRelative);
  const focusYao = mainYao ?? shiYao ?? data.yaosDetail[0];
  const hiddenRef = candidate?.references.find((r) => r.source === '伏神');
  const focusRel = candidate?.relative ?? data.focusRelative ?? focusYao?.sixRelative ?? '世爻';
  const focusLabel = !mainYao && hiddenRef ? '用神' + focusRel + '伏藏，借世爻核旺衰' : candidate || data.focusRelative ? '主用' + focusRel : '世爻核验';
  const yuanShenRel = LIUYAO_GEN_MAP[focusRel] ?? '';
  const jiShenRel = LIUYAO_KE_MAP[focusRel] ?? '';

  const changingYaos = data.yaosDetail.filter((y) => y.isChanging);
  const goodMoves = changingYaos.filter(
    (y) => y.changeDirection === '化进神' || (y.changeRelations ?? []).some((r) => r === '回头生' || r === '比和'),
  );
  const badMoves = changingYaos.filter(
    (y) => y.changeDirection === '化退神' || y.isHuaMu || (y.changeRelations ?? []).some((r) => ['回头克', '化破', '化空', '化墓', '回头冲'].includes(r)),
  );
  const hiddenMoves = data.yaosDetail.filter((y) => !y.isChanging && y.isHiddenMove);
  const brokenYaos = data.yaosDetail.filter((y) => y.isMonthBreak || y.isDayBreak);

  const focusStrong = Boolean(focusYao && (focusYao.seasonState === '旺' || focusYao.seasonState === '相'));
  const focusWeak = Boolean(focusYao && (focusYao.seasonState === '休' || focusYao.seasonState === '囚' || focusYao.seasonState === '死'));
  const focusBroken = Boolean(focusYao && (focusYao.isMonthBreak || focusYao.isDayBreak));

  const yuanYaos = data.yaosDetail.filter((y) => y.sixRelative === yuanShenRel);
  const jiYaos = data.yaosDetail.filter((y) => y.sixRelative === jiShenRel);
  const yuanActive = yuanYaos.some((y) => y.isChanging || y.isHiddenMove || y.seasonState === '旺' || y.seasonState === '相');
  const jiActive = jiYaos.some((y) => y.isChanging || y.isHiddenMove);

  const shiElem = shiYao?.wuxing ?? BRANCH_ELEMENT[shiYao?.najiaDizhi ?? ''] ?? '';
  const yingElem = yingYao?.wuxing ?? BRANCH_ELEMENT[yingYao?.najiaDizhi ?? ''] ?? '';
  const shiYingRel = shiElem && yingElem ? compareWuxing(shiElem, yingElem) : '未明';

  const liuyaoTone = (score: number, prefix: string): string =>
    score >= 70 ? `${prefix}·偏吉可成` : score >= 50 ? `${prefix}·平势待时` : `${prefix}·受制偏阻`;

  return unique.map((school) => {
    if (school === 'zengshanbuyi') {
      // 《增删卜易》：重月日旺衰、动变进退回头生克、暗动日破与旬空真假
      let score = 58;
      if (focusStrong) score += 14;
      if (focusWeak) score -= 8;
      if (focusBroken) score -= 20;
      if (focusYao?.isVoid) score += focusStrong || focusYao.isChanging ? -4 : -14;
      score += goodMoves.length * 9 - badMoves.length * 10 + hiddenMoves.length * 5;
      score = clampScore(score);

      const fav: string[] = [];
      const risk: string[] = [];
      if (focusStrong) fav.push(`用神${focusRel}(${focusYao?.najiaDizhi})得月日${focusYao?.seasonState}`);
      if (goodMoves.length) fav.push(`动变进生(${goodMoves.length}爻)`);
      if (hiddenMoves.length) fav.push(`旺相暗动(${hiddenMoves.map((y) => y.najiaDizhi).join('、')})`);
      if (focusBroken) risk.push(`用神${focusRel}逢月破/日破`);
      if (badMoves.length) risk.push(`动变退克受制(${badMoves.length}爻)`);
      if (focusYao?.isVoid) risk.push(`用神逢旬空(${focusStrong ? '假空待填实' : '偏真空'})`);

      const keyConclusion = focusBroken
        ? `《增删》重月日破损：用神逢破且综合${score}分，难速成宜守避`
        : score >= 70
          ? `《增删》重旺相动进：用神得令且动变有助（${score}分），整体偏吉可成`
          : `《增删》综合旺衰动变${score}分，宜待出空填实或旺相之时发力`;

      return {
        school,
        label: '《增删卜易》口径',
        ruleFocus: '重月建日辰旺衰、动变进退神与回头生克、暗动日破及旬空真假',
        findings: [
          `${focusLabel}（第${focusYao?.position ?? '-'}爻${focusYao?.najiaDizhi ?? ''}${focusYao?.seasonState ? `·${focusYao.seasonState}` : ''}${focusBroken ? '·逢破' : ''}${focusYao?.isVoid ? '·旬空' : ''}）`,
          `动变态势：进生${goodMoves.length}爻、退克${badMoves.length}爻、暗动${hiddenMoves.length}爻、破损${brokenYaos.length}爻`,
          keyConclusion,
        ],
        structuredVerdict: {
          stance: liuyaoTone(score, '增删旺衰动变'),
          primaryFocus: '月日旺衰、动变进退与暗动日破',
          favorableSignals: fav.length ? fav : ['用神无显性破损'],
          riskSignals: risk,
          score,
          keyConclusion,
        },
      };
    }

    if (school === 'bushizhengzong') {
      // 《卜筮正宗》：重六亲生克链条（用神/原神/忌神）与飞伏露藏
      const hiddenFocus = data.hiddenSpirits?.find((h) => h.sixRelative === focusRel && !mainYao);
      const hiddenBlocked = Boolean(hiddenFocus?.interactionEffect && /飞克伏|受制|压制/.test(hiddenFocus.interactionEffect));
      const hiddenAided = Boolean(hiddenFocus?.interactionEffect && /飞生伏|透出|得生/.test(hiddenFocus.interactionEffect));
      let score = 56;
      if (yuanActive) score += 14;
      if (jiActive) score -= 14;
      if (!yuanYaos.length) score -= 6;
      if (hiddenFocus) score += hiddenAided ? 8 : hiddenBlocked ? -14 : -6;
      if (focusStrong) score += 8;
      if (focusBroken) score -= 12;
      score = clampScore(score);

      const fav: string[] = [];
      const risk: string[] = [];
      if (yuanActive) fav.push(`原神${yuanShenRel}旺动生扶用神`);
      if (!jiActive) fav.push(`忌神${jiShenRel}安静未动`);
      if (hiddenAided && hiddenFocus) fav.push(`伏神${hiddenFocus.sixRelative}(${hiddenFocus.najiaDizhi})得飞神生扶`);
      if (jiActive) risk.push(`忌神${jiShenRel}发动克制用神`);
      if (!yuanYaos.length) risk.push(`卦中缺原神${yuanShenRel}接续`);
      if (hiddenBlocked && hiddenFocus) risk.push(`伏神${hiddenFocus.sixRelative}受飞神压制难出`);

      const keyConclusion = jiActive && !yuanActive
        ? `《正宗》重原忌生克：忌神${jiShenRel}发动而原神无力（${score}分），须先制忌护用`
        : yuanActive && !jiActive
          ? `《正宗》重原忌生克：原神${yuanShenRel}旺相护用且忌神安静（${score}分），生克有情偏吉`
          : `《正宗》六亲链条与飞伏综合${score}分，重在平衡原神续力与伏神透出时机`;

      return {
        school,
        label: '《卜筮正宗》口径',
        ruleFocus: '重用神/原神/忌神六亲生克链条与伏神飞神露藏关系',
        findings: [
          `六亲链条：用神${focusRel}、原神${yuanShenRel || '无'}(${yuanActive ? '旺动得力' : yuanYaos.length ? '静弱' : '不上卦'})、忌神${jiShenRel || '无'}(${jiActive ? '发动克用' : '安静'})`,
          hiddenFocus
            ? `伏神核验：${hiddenFocus.sixRelative}${hiddenFocus.najiaDizhi}伏于飞神${hiddenFocus.underYao.najiaDizhi ?? ''}下（${hiddenFocus.interactionEffect ?? '待引拔透出'}）`
            : mainYao ? '用神明现本卦' : '事项用神待定，先核世爻',
          keyConclusion,
        ],
        structuredVerdict: {
          stance: liuyaoTone(score, '正宗原忌飞伏'),
          primaryFocus: '用神/原神/忌神生克链与飞伏关系',
          favorableSignals: fav.length ? fav : ['六亲生克基本平衡'],
          riskSignals: risk,
          score,
          keyConclusion,
        },
      };
    }

    // 《火珠林》：重世应主客生克、六神取象与古法动静
    let score = 56;
    if (shiYingRel === '客生主' || shiYingRel === '比和') score += 14;
    else if (shiYingRel === '主克客') score += 6;
    else if (shiYingRel === '主生客') score -= 4;
    else if (shiYingRel === '客克主') score -= 14;
    const shiGod = shiYao?.sixGod ?? '';
    const isGoodSixGod = ['青龙', '朱雀'].includes(shiGod);
    const isHardSixGod = ['白虎', '玄武', '螣蛇', '腾蛇'].includes(shiGod);
    if (isGoodSixGod) score += 6;
    if (isHardSixGod) score -= 6;
    if (shiYao?.isVoid) score -= 10;
    if (yingYao?.isVoid) score -= 5;
    score = clampScore(score);

    const fav: string[] = [];
    const risk: string[] = [];
    if (shiYingRel === '客生主') fav.push('应爻生世（对方/事体向我）');
    if (shiYingRel === '比和') fav.push('世应比和（主客同心）');
    if (isGoodSixGod) fav.push(`世临${shiGod}主吉象助力`);
    if (shiYingRel === '客克主') risk.push('应爻克世（对方/外境牵制）');
    if (isHardSixGod) risk.push(`世临${shiGod}主变动/虚惊/阻滞`);
    if (shiYao?.isVoid) risk.push('世爻旬空（己方底气未实）');

    const shiYingText = shiYingRel === '客生主'
      ? '应生世（客来就主·偏利）'
      : shiYingRel === '比和'
        ? '世应比和（主客谐同）'
        : shiYingRel === '主克客'
          ? '世克应（我方主动控局）'
          : shiYingRel === '主生客'
            ? '世生应（我方付出偏多）'
            : shiYingRel === '客克主'
              ? '应克世（外境压制主位）'
              : '世应五行平势';
    const keyConclusion = `《火珠林》重世应主客与六神：${shiYingText}${shiGod ? `、世临${shiGod}` : ''}，主客态势分${score}/100`;

    return {
      school,
      label: '《火珠林》口径',
      ruleFocus: '重世应主客生克、六神取象与静动古法断应',
      findings: [
        `世应主客：世爻第${shiYao?.position ?? '-'}爻(${shiYao?.najiaDizhi ?? ''}${shiGod ? `·${shiGod}` : ''}) vs 应爻第${yingYao?.position ?? '-'}爻(${yingYao?.najiaDizhi ?? ''}${yingYao?.sixGod ? `·${yingYao.sixGod}` : ''})→${shiYingText}`,
        keyConclusion,
      ],
      structuredVerdict: {
        stance: liuyaoTone(score, '火珠林世应主客'),
        primaryFocus: '世应主客生克与六神取象',
        favorableSignals: fav.length ? fav : ['世应无直接相克'],
        riskSignals: risk,
        score,
        keyConclusion,
      },
    };
  });
}
