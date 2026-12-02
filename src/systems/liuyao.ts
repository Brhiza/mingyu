import { makeSnapshotTimeBasis } from '../reprompt/snapshot-verifier';
import { LU_SHEN, SANHE_SHENSHA, tianyiBranches, wenchangBranch, YANG_REN } from './shared/shensha-tables';
import { evaluateLiuyaoSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import type { z } from 'zod';
import { castLiuyao, castYarrow } from './liuyao/cast';
import {
  classifyLiuyaoVoidStatus,
  evaluateLiuyaoMonthBreakStatus,
  generateLiuyaoChart,
  isLiuyaoHiddenMove,
} from './liuyao/chart';
import { collectLiuyaoInHexagramSanhe, getLiuyaoSanheWithTriggerFromEntries } from './liuyao/sanhe';
import { analyzeLiuyaoEvidence } from './liuyao/evidence';
import { getShiErGong } from './liuyao/life-stage';
import { isLiuhai } from './ganzhi-foundation';
import type { LiuyaoData } from './liuyao/types';
import { EARTHLY_BRANCHES, getBranchIndex, getBranchWuxing, getSeasonState, isChong, isHe, isKe, isPreGregorianReformUtc, isSheng, isXing } from './calendar';
import type { liuyaoInput } from '../schema';
import type { RuntimeContext } from '../runtime-context';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt-selection';
import {
  ensureYilinLoaded,
  formatClassicExcerpts,
  formatReferenceClassics,
  selectLiuyaoClassics,
  type ReferenceClassicEntry,
} from './classics';
import reference from './liuyao-reference.json';
import { parseQuestionContext } from './question-context';
import { buildMethodSituationDigest } from './situation-digest';

type Input = z.infer<typeof liuyaoInput>;
type Options = Input['prompt'];

type Evidence = ReturnType<typeof analyzeLiuyaoEvidence> & { hiddenSpiritVerdicts?: ReturnType<typeof adjudicateHiddenSpirits> };

const MONTH_TIANXI_MAP: Record<string, string> = {
  寅: '戌', 卯: '戌', 辰: '戌',
  巳: '丑', 午: '丑', 未: '丑',
  申: '辰', 酉: '辰', 戌: '辰',
  亥: '未', 子: '未', 丑: '未',
};

function buildLiuyaoGuaShenAndShenshaSummary(data: LiuyaoData): string {
  const gs = data.guaShen;
  const gsVoid = gs && data.voidBranches.includes(gs.branch) ? '（逢旬空）' : '';
  const guaShenLine = !gs
    ? '月卦身：伏藏未上主卦（《卜筮正宗》以卦身不现主事体未显或尚缺依托）。'
    : typeof gs.position === 'number'
      ? `月卦身：${gs.branch}（${gs.sixRelative}），落第${gs.position}爻${gsVoid}。`
      : `月卦身：${gs.branch}（${gs.sixRelative}），伏藏未上主卦${gsVoid}（《卜筮正宗》以卦身不现主事体未显或尚缺依托）。`;

  const shiYao = data.yaosDetail.find((y) => y.isWorld);
  const yingYao = data.yaosDetail.find((y) => y.isResponse);
  let shiYingLine = '';
  if (shiYao && yingYao) {
    const elemRel =
      shiYao.wuxing === yingYao.wuxing
        ? '世应比和'
        : isSheng(shiYao.wuxing, yingYao.wuxing)
          ? '世生应（我生彼，主我方主动付出或迁就）'
          : isSheng(yingYao.wuxing, shiYao.wuxing)
            ? '应生世（彼生我，主他方助益或事就我）'
            : isKe(shiYao.wuxing, yingYao.wuxing)
              ? '世克应（我克彼，主我方掌控或主动求取）'
              : '应克世（彼克我，主外境施压或对方占优）';
    const branchInteraction: string[] = [];
    if (isHe(shiYao.najiaDizhi, yingYao.najiaDizhi)) branchInteraction.push('世应六合');
    if (isChong(shiYao.najiaDizhi, yingYao.najiaDizhi)) branchInteraction.push('世应六冲');
    if (isXing(shiYao.najiaDizhi, yingYao.najiaDizhi)) branchInteraction.push('世应相刑');
    shiYingLine = `世应枢机：世居第${shiYao.position}爻${shiYao.sixRelative}${shiYao.najiaDizhi}${shiYao.wuxing}（${shiYao.sixGod}），应居第${yingYao.position}爻${yingYao.sixRelative}${yingYao.najiaDizhi}${yingYao.wuxing}（${yingYao.sixGod}）；${elemRel}${branchInteraction.length ? `，${branchInteraction.join('、')}` : ''}。`;
  }

  const dayStem = data.ganzhi.day[0] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const monthBranch = data.ganzhi.month[1] ?? '';
  const monthIdx = getBranchIndex(monthBranch);
  const tianyiBranch = monthIdx >= 0 ? EARTHLY_BRANCHES[(monthIdx + 11) % 12] : '';
  const tianxiBranch = MONTH_TIANXI_MAP[monthBranch] ?? '';
  const sanhe = SANHE_SHENSHA[dayBranch];

  const locateBranches = (branches: readonly string[]) => {
    const hits = data.yaosDetail
      .filter((y) => branches.includes(y.najiaDizhi))
      .map((y) => `${y.position}爻${y.sixRelative}${y.najiaDizhi}`);
    return hits.length ? `［临${hits.join('/')}］` : '';
  };

  const shenshaParts: string[] = [];
  const guiren = dayStem === '辛' ? ['午', '寅'] : tianyiBranches(dayStem)?.split('');
  if (guiren) shenshaParts.push(`天乙贵人${guiren.join('、')}${locateBranches(guiren)}`);
  const lushen = LU_SHEN[dayStem];
  if (lushen) shenshaParts.push(`禄神${lushen}${locateBranches([lushen])}`);
  const yangren = YANG_REN[dayStem];
  if (yangren) shenshaParts.push(`羊刃${yangren}${locateBranches([yangren])}`);
  const wenchang = wenchangBranch(dayStem);
  if (wenchang) shenshaParts.push(`文昌${wenchang}${locateBranches([wenchang])}`);
  if (sanhe) {
    shenshaParts.push(`驿马${sanhe.yima}${locateBranches([sanhe.yima])}`);
    shenshaParts.push(`桃花${sanhe.taohua}${locateBranches([sanhe.taohua])}`);
    shenshaParts.push(`华盖${sanhe.huagai}${locateBranches([sanhe.huagai])}`);
    shenshaParts.push(`将星${sanhe.jiangxing}${locateBranches([sanhe.jiangxing])}`);
    shenshaParts.push(`谋星${sanhe.mouxing}${locateBranches([sanhe.mouxing])}`);
    shenshaParts.push(`劫煞${sanhe.jiesha}${locateBranches([sanhe.jiesha])}`);
    shenshaParts.push(`灾煞${sanhe.zaisha}${locateBranches([sanhe.zaisha])}`);
  }
  if (tianyiBranch) shenshaParts.push(`天医（月）${tianyiBranch}${locateBranches([tianyiBranch])}`);
  if (tianxiBranch) shenshaParts.push(`天喜（月）${tianxiBranch}${locateBranches([tianxiBranch])}`);

  return [
    guaShenLine,
    shiYingLine,
    shenshaParts.length ? `常用神煞：${shenshaParts.join('；')}。` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildLiuyaoPatternRelations(data: LiuyaoData, evidence: Evidence): string {
  const monthBranch = data.ganzhi.month[1] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const monthElem = monthBranch ? getBranchWuxing(monthBranch) : '';
  const dayElem = dayBranch ? getBranchWuxing(dayBranch) : '';

  const movingYaos = data.yaosDetail.filter((y) => y.isChanging);
  const hiddenMoveYaos = data.yaosDetail.filter((y) => !y.isChanging && y.isHiddenMove);
  const activeYaos = [...movingYaos, ...hiddenMoveYaos];

  // 1. 主线格局与世应关系
  const motionPattern = data.specialPattern
    ? data.specialPattern
    : movingYaos.length === 1
      ? `独发（第${movingYaos[0].position}爻${movingYaos[0].sixRelative}${movingYaos[0].najiaDizhi}发动）`
      : `多动（共${movingYaos.length}爻明动：${movingYaos.map((y) => `第${y.position}爻${y.sixRelative}${y.najiaDizhi}`).join('、')}）`;
  const structureTags: string[] = [motionPattern];
  if (hiddenMoveYaos.length) {
    structureTags.push(
      `暗动${hiddenMoveYaos.map((y) => `第${y.position}爻${y.sixRelative}${y.najiaDizhi}`).join('、')}`,
    );
  }
  if (data.hexagramRelations?.transition) {
    structureTags.push(data.hexagramRelations.transition);
  } else {
    if (data.hexagramRelations?.original) structureTags.push(`主卦${data.hexagramRelations.original}`);
    if (data.hexagramRelations?.changed) structureTags.push(`变卦${data.hexagramRelations.changed}`);
  }
  if (data.fanfuRelations?.labels?.length) {
    structureTags.push(data.fanfuRelations.labels.join('、'));
  }
  if (data.sanheWithDay) structureTags.push(`日合${data.sanheWithDay.group}`);
  if (data.sanheWithMonth) structureTags.push(`月合${data.sanheWithMonth.group}`);
  if (data.sanheInHexagramAll && data.sanheInHexagramAll.length > 1) {
    structureTags.push(...data.sanheInHexagramAll.map(({ trigram, group }) => `${trigram}${group}`));
  } else if (data.sanheInHexagram) structureTags.push(`卦内${data.sanheInHexagram.group}`);

  const shiYao = data.yaosDetail.find((y) => y.isWorld);
  const yingYao = data.yaosDetail.find((y) => y.isResponse);
  let shiYingText = '';
  if (shiYao && yingYao) {
    const rel =
      shiYao.wuxing === yingYao.wuxing
        ? '世应比和'
        : isSheng(shiYao.wuxing, yingYao.wuxing)
          ? '世生应'
          : isSheng(yingYao.wuxing, shiYao.wuxing)
            ? '应生世'
            : isKe(shiYao.wuxing, yingYao.wuxing)
              ? '世克应'
              : '应克世';
    const branchTags = [
      isHe(shiYao.najiaDizhi, yingYao.najiaDizhi) ? '六合' : '',
      isChong(shiYao.najiaDizhi, yingYao.najiaDizhi) ? '六冲' : '',
      isXing(shiYao.najiaDizhi, yingYao.najiaDizhi) ? '相刑' : '',
    ].filter(Boolean);
    shiYingText = `世爻（第${shiYao.position}爻${shiYao.sixRelative}${shiYao.najiaDizhi}${shiYao.wuxing}）与应爻（第${yingYao.position}爻${yingYao.sixRelative}${yingYao.najiaDizhi}${yingYao.wuxing}）呈${rel}${branchTags.length ? `兼${branchTags.join('、')}` : ''}`;
  }
  const mainPatternLine = `- 主线格局与世应：${structureTags.join('；')}${shiYingText ? `；${shiYingText}` : ''}。`;

  // 确定核对主轴：选定用神优先，否则以世爻为主轴
  const selectedCandidate = evidence.selectionFact.selectedCandidateKey
    ? evidence.candidates.find((c) => c.key === evidence.selectionFact.selectedCandidateKey)
    : undefined;
  const targetVisibleYaos = selectedCandidate
    ? selectedCandidate.references
        .filter((r) => r.source === '本卦')
        .map((r) => data.yaosDetail.find((y) => y.position === r.position))
        .filter((y): y is NonNullable<typeof y> => Boolean(y))
    : shiYao
      ? [shiYao]
      : [];
  const targetHiddenSpirits = selectedCandidate
    ? selectedCandidate.references
        .filter((r) => r.source === '伏神')
        .map((r) =>
          (data.hiddenSpirits ?? []).find(
            (h) => h.position === r.position && h.sixRelative === r.sixRelative,
          ),
        )
        .filter((h): h is NonNullable<typeof h> => Boolean(h))
    : [];
  const targetLabel = selectedCandidate
    ? `用神${selectedCandidate.label}`
    : shiYao
      ? `世爻第${shiYao.position}爻${shiYao.sixRelative}${shiYao.najiaDizhi}`
      : '主轴爻';
  const targetElem =
    targetVisibleYaos[0]?.wuxing ?? targetHiddenSpirits[0]?.wuxing ?? shiYao?.wuxing ?? '';

  const supportChain: string[] = [];
  const resistanceChain: string[] = [];
  const rescueConditions: string[] = [];

  // 2. 逐个核对主轴明爻的成事链与阻力链
  for (const yao of targetVisibleYaos) {
    const tag = `第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}${yao.wuxing}`;
    const yaoSupports: string[] = [];
    const yaoResists: string[] = [];

    if (yao.seasonState === '旺' || yao.seasonState === '相') yaoSupports.push(`月令${yao.seasonState}`);
    else if (yao.seasonState) yaoResists.push(`月令${yao.seasonState}`);

    if (yao.najiaDizhi === monthBranch) yaoSupports.push('值月建');
    else if (monthElem && isSheng(monthElem, yao.wuxing)) yaoSupports.push(`月建${monthBranch}生扶`);
    else if (monthElem && isKe(monthElem, yao.wuxing)) yaoResists.push(`月建${monthBranch}克制`);

    if (yao.najiaDizhi === dayBranch) yaoSupports.push('值日辰');
    else if (dayElem && isSheng(dayElem, yao.wuxing)) yaoSupports.push(`日辰${dayBranch}生扶`);
    else if (dayElem && isKe(dayElem, yao.wuxing)) yaoResists.push(`日辰${dayBranch}克制`);

    if (isHe(yao.najiaDizhi, monthBranch)) yaoSupports.push('合月建');
    if (isHe(yao.najiaDizhi, dayBranch)) yaoSupports.push('合日辰');

    if (yao.isChanging) {
      const rels = yao.changeRelations ?? [];
      if (yao.changeDirection === '化进神') yaoSupports.push('发动化进神');
      if (rels.includes('回头生')) yaoSupports.push('化回头生');
      if (yao.changedLifeStage === '长生' || yao.changedLifeStage === '帝旺') {
        yaoSupports.push(`化${yao.changedLifeStage}`);
      }
      if (rels.includes('回头克')) yaoResists.push('化回头克');
      if (rels.includes('回头冲')) yaoResists.push('化回头冲');
      if (yao.changeDirection === '化退神') yaoResists.push('化退神');
      if (yao.isHuaMu) yaoResists.push('动而化墓');
      if (yao.changedLifeStage === '绝') yaoResists.push('动而化绝');
      if (rels.includes('化空') || yao.changedYao?.isVoid) yaoResists.push('化空');
    }

    if (yao.isMonthBreak) {
      yaoResists.push('月破');
      const mb = evaluateLiuyaoMonthBreakStatus({ yao, dayBranch, activeYaos });
      rescueConditions.push(`${tag}月破：${mb.condition}`);
    }
    if (yao.isDayBreak) yaoResists.push('日破');
    if (yao.isRiMu) yaoResists.push('入日墓');
    if (yao.isDongMu) yaoResists.push('入动墓');
    if (yao.isVoid) {
      const va = classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos });
      yaoResists.push(`旬空（${va.status}）`);
      rescueConditions.push(`${tag}${va.status}（${va.reasons.join('、')}）：${va.condition}`);
    }

    if (yaoSupports.length) supportChain.push(`${tag}得${yaoSupports.join('、')}`);
    if (yaoResists.length) resistanceChain.push(`${tag}见${yaoResists.join('、')}`);
  }

  // 3. 核对伏神飞伏生克与出伏条件
  for (const hidden of targetHiddenSpirits) {
    const hTag = `伏神第${hidden.position}爻${hidden.sixRelative}${hidden.najiaDizhi}${hidden.wuxing}`;
    const fTag = `飞神${hidden.underYao.sixRelative}${hidden.underYao.najiaDizhi}${hidden.underYao.wuxing}`;
    if (isSheng(hidden.underYao.wuxing, hidden.wuxing)) {
      supportChain.push(`${hTag}得${fTag}飞神生伏`);
    } else if (isKe(hidden.underYao.wuxing, hidden.wuxing)) {
      resistanceChain.push(`${hTag}受${fTag}飞神克伏`);
    } else if (isSheng(hidden.wuxing, hidden.underYao.wuxing)) {
      resistanceChain.push(`${hTag}生${fTag}泄气`);
    } else if (isKe(hidden.wuxing, hidden.underYao.wuxing)) {
      supportChain.push(`${hTag}克${fTag}（伏克飞为出暴）`);
    }
    if (monthElem && (isSheng(monthElem, hidden.wuxing) || monthElem === hidden.wuxing)) {
      supportChain.push(`${hTag}得月建${monthBranch}生扶`);
    }
    if (dayElem && (isSheng(dayElem, hidden.wuxing) || dayElem === hidden.wuxing)) {
      supportChain.push(`${hTag}得日辰${dayBranch}生扶`);
    }
    const flyingLine = data.yaosDetail.find((y) => y.position === hidden.position);
    const emergeHints: string[] = [];
    if (flyingLine?.isVoid) emergeHints.push('飞神旬空');
    if (flyingLine?.isMonthBreak) emergeHints.push('飞神月破');
    if (flyingLine?.isDayBreak || flyingLine?.isDayClash) emergeHints.push('飞神受日冲');
    if (hidden.isVoid) {
      resistanceChain.push(`${hTag}逢旬空`);
      emergeHints.push('伏神待出空');
    }
    rescueConditions.push(
      `${hTag}伏藏于${fTag}下${emergeHints.length ? `（现见${emergeHints.join('、')}）` : ''}：出伏须待飞神受冲克/空破或伏神得月日旺相生扶透出`,
    );
  }

  // 4. 核对卦中明动/暗动爻（原神/忌神/仇神）对主轴的作用与通关/自损救应
  if (targetElem) {
    const activeYuanShen = activeYaos.filter(
      (y) => !targetVisibleYaos.some((t) => t.position === y.position) && isSheng(y.wuxing, targetElem),
    );
    const activeJiShen = activeYaos.filter(
      (y) => !targetVisibleYaos.some((t) => t.position === y.position) && isKe(y.wuxing, targetElem),
    );

    for (const ys of activeYuanShen) {
      const mode = ys.isChanging ? '明动' : '暗动';
      const selfImpair =
        ys.isMonthBreak ||
        ys.isVoid ||
        ys.changeRelations?.includes('回头克') ||
        ys.changeDirection === '化退神';
      supportChain.push(
        `原神第${ys.position}爻${ys.sixRelative}${ys.najiaDizhi}${ys.wuxing}${mode}生扶${targetLabel}${selfImpair ? '（但原神自身带空破/退克，生力打折）' : ''}`,
      );
    }

    for (const js of activeJiShen) {
      const mode = js.isChanging ? '明动' : '暗动';
      const jsRels = js.changeRelations ?? [];
      const selfImpairTags = [
        jsRels.includes('回头克') ? '化回头克' : '',
        js.changeDirection === '化退神' ? '化退神' : '',
        jsRels.includes('化空') || js.changedYao?.isVoid ? '化空' : '',
        js.changedLifeStage === '绝' ? '化绝' : '',
        js.isMonthBreak ? '月破' : '',
        js.isVoid ? '自身旬空' : '',
      ].filter(Boolean);
      resistanceChain.push(
        `忌神第${js.position}爻${js.sixRelative}${js.najiaDizhi}${js.wuxing}${mode}克制${targetLabel}`,
      );
      if (selfImpairTags.length) {
        rescueConditions.push(
          `忌神第${js.position}爻${js.sixRelative}${js.najiaDizhi}虽动但见${selfImpairTags.join('、')}，克制${targetLabel}之力受限`,
        );
      }
    }

    // 贪生忘克 / 原神通关：忌神动克用神，且原神同动（忌神五行必生原神五行）
    if (activeJiShen.length > 0 && activeYuanShen.length > 0) {
      const jsList = activeJiShen.map((y) => `第${y.position}爻${y.sixRelative}${y.najiaDizhi}${y.wuxing}`).join('、');
      const ysList = activeYuanShen.map((y) => `第${y.position}爻${y.sixRelative}${y.najiaDizhi}${y.wuxing}`).join('、');
      rescueConditions.push(
        `贪生忘克通关：忌神${jsList}发动，但原神${ysList}同动通关，形成“忌神生原神→原神生${targetLabel}”转化链`,
      );
    }
  }

  // 非主轴动爻若落旬空也提示虚实
  for (const yao of activeYaos) {
    if (yao.isVoid && !targetVisibleYaos.some((t) => t.position === yao.position)) {
      const va = classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos });
      rescueConditions.push(
        `动爻第${yao.position}爻${yao.sixRelative}${yao.najiaDizhi}逢${va.status}（${va.reasons.join('、')}）：${va.condition}`,
      );
    }
  }

  if (activeYaos.length === 0) {
    rescueConditions.push('静卦无明动与暗动爻，生克制衡以月建、日辰、世应及伏神条件为主');
  }

  // 确定性应期地支候选窗（逢空填冲、月破逢合、合处逢冲、发动逢值/逢合、伏神冲飞）
  const CHONG_BRANCH: Record<string, string> = {
    子: '午', 午: '子', 丑: '未', 未: '丑', 寅: '申', 申: '寅',
    卯: '酉', 酉: '卯', 辰: '戌', 戌: '辰', 巳: '亥', 亥: '巳',
  };
  const HE_BRANCH: Record<string, string> = {
    子: '丑', 丑: '子', 寅: '亥', 亥: '寅', 卯: '戌', 戌: '卯',
    辰: '酉', 酉: '辰', 巳: '申', 申: '巳', 午: '未', 未: '午',
  };
  const yingQiHints: string[] = [];
  for (const yao of targetVisibleYaos.slice(0, 2)) {
    const z = yao.najiaDizhi;
    const chongZ = CHONG_BRANCH[z];
    const heZ = HE_BRANCH[z];
    if (data.voidBranches.includes(z)) {
      yingQiHints.push(`用神/主轴${z}逢空→待${z}（填实）或${chongZ}（冲空）月/日`);
    } else if (monthBranch && isChong(z, monthBranch)) {
      yingQiHints.push(`用神/主轴${z}月破→待${heZ}（合破）或${z}（出月填实）月/日`);
    } else if (isHe(z, dayBranch) || isHe(z, monthBranch)) {
      yingQiHints.push(`用神/主轴${z}逢合→待${chongZ}（合处逢冲）月/日引动`);
    } else if (yao.isChanging) {
      yingQiHints.push(`用神/主轴${z}发动→重点看${z}（逢值）或${heZ}（逢合）月/日`);
    } else {
      yingQiHints.push(`用神/主轴${z}静守→重点看${z}（值日/月）或${chongZ}（逢冲动起）`);
    }
  }
  for (const h of targetHiddenSpirits.slice(0, 1)) {
    const fly = data.yaosDetail.find((y) => y.position === h.position);
    const chongFly = fly ? CHONG_BRANCH[fly.najiaDizhi] : '';
    yingQiHints.push(
      `伏神${h.sixRelative}${h.najiaDizhi}→待${h.najiaDizhi}（值日透出）${chongFly ? `或${chongFly}（冲开飞神${fly?.najiaDizhi}）` : ''}月/日`,
    );
  }
  if (!yingQiHints.length && movingYaos.length === 1) {
    const m = movingYaos[0];
    yingQiHints.push(`独发第${m.position}爻${m.najiaDizhi}→看${m.najiaDizhi}（逢值）或${HE_BRANCH[m.najiaDizhi]}（逢合）月/日`);
  }

  return [
    mainPatternLine,
    `- 成事链（生扶与助力，主轴=${targetLabel}）：${supportChain.length ? supportChain.join('；') : '未见明显月日生扶或动变助益'}。`,
    `- 阻力链（克制与损耗，主轴=${targetLabel}）：${resistanceChain.length ? resistanceChain.join('；') : '未见明显忌神动克或空破退克阻力'}。`,
    `- 救应与转化条件：${rescueConditions.length ? rescueConditions.join('；') : '无特殊空破伏藏救应触发，按常规月日旺衰与动变直断'}。`,
    yingQiHints.length ? `- 应期地支候选窗：${yingQiHints.join('；')}。` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** 《增删卜易·飞伏神章》六项得用、五项不出合参。 */
export function adjudicateHiddenSpirits(data: LiuyaoData) {
  const hiddenSpirits = data.hiddenSpirits;
  if (!hiddenSpirits?.length) return [];
  const month = data.ganzhi.month[1], day = data.ganzhi.day[1];
  const clocks = [
    { name: '月建', branch: month, element: getBranchWuxing(month) },
    { name: '日辰', branch: day, element: getBranchWuxing(day) },
  ];
  const active = data.yaosDetail.filter((line) => (line.isChanging || line.isHiddenMove) &&
    !line.isVoid && !line.isMonthBreak && !line.isDayBreak &&
    !line.changeRelations?.includes('回头克') && line.changeDirection !== '化退神');
  return hiddenSpirits.map((hidden) => {
    const { position, najiaDizhi: branch, wuxing: element, underYao: flying } = hidden;
    const fly = data.yaosDetail.find((line) => line.position === position);
    const season = getSeasonState(element, month);
    const traps: string[] = [], conditions: string[] = [], counters: string[] = [], pending: string[] = [];
    if (season === '旺' || season === '相') conditions.push(`伏神月令${season}`);
    else counters.push(`伏神月令${season}`);
    const flySuppression = clocks.filter((item) => isChong(item.branch, flying.najiaDizhi) || isKe(item.element, flying.wuxing))
      .map((item) => `${item.name}${item.branch}冲克飞神`);
    for (const item of clocks) {
      const label = `${item.name}${item.branch}`;
      if (item.element === element || isSheng(item.element, element)) conditions.push(`${label}生扶伏神`);
      if (isChong(item.branch, branch) || isKe(item.element, element)) traps.push(`${label}冲克伏神`);
      if (isLiuhai(item.branch, branch)) counters.push(`${label}与伏神相害`);
      const stage = getShiErGong(element, item.branch);
      if (stage === '墓' || stage === '绝') traps.push(`伏神于${label}临${stage}`);
      if (stage === '长生') conditions.push(`伏神于${label}得长生`);
    }
    const flyStage = getShiErGong(element, flying.najiaDizhi);
    if (flyStage === '墓' || flyStage === '绝') traps.push(`伏神于飞神${flying.najiaDizhi}临${flyStage}`);
    if (flyStage === '长生') conditions.push('伏神于飞神得长生');
    for (const line of active) {
      if (line.position === position) continue;
      if (isSheng(line.wuxing, element)) conditions.push(`第${line.position}爻发动生伏`);
      if (isKe(line.wuxing, element) || isChong(line.najiaDizhi, branch)) counters.push(`第${line.position}爻发动冲克伏神`);
      if (isKe(line.wuxing, flying.wuxing) || isChong(line.najiaDizhi, flying.najiaDizhi)) flySuppression.push(`第${line.position}爻发动冲克飞神`);
    }
    if (fly?.isVoid) flySuppression.push('飞神旬空');
    if (fly?.isMonthBreak) flySuppression.push('飞神月破');
    if (fly?.seasonState && ['休', '囚', '死'].includes(fly.seasonState)) flySuppression.push(`飞神月令${fly.seasonState}`);
    if (fly?.isRiMu || fly?.isDongMu || fly?.isHuaMu || fly?.isRuMu) flySuppression.push('飞神入墓');
    if (fly?.dayLifeStage === '绝' || fly?.changedLifeStage === '绝') flySuppression.push('飞神临绝');
    // 飞神为生源时，受制会削弱生扶，不能同时把它当成压伏解除。
    if (isSheng(flying.wuxing, element)) {
      if (!flySuppression.length) conditions.push('飞神生伏');
      else counters.push(`飞神生伏受限（${flySuppression.join('、')}）`);
    } else {
      conditions.push(...flySuppression);
    }
    if (isKe(flying.wuxing, element) || isLiuhai(flying.najiaDizhi, branch)) {
      if (flySuppression.length) counters.push('飞神克害伏神，现有制飞条件');
      else if (fly?.seasonState === '旺' || fly?.seasonState === '相') traps.push('旺相飞神克害伏神');
      else counters.push('飞神克害伏神');
      if (!flySuppression.length) pending.push('待飞神受冲克或失势');
    } else if (isSheng(element, flying.wuxing)) {
      counters.push('伏神生飞而泄气');
    }
    if (hidden.isVoid) {
      counters.push('伏神旬空');
      pending.push('待伏神出空、填实或冲实');
    }
    const monthBreak = isChong(month, branch);
    if (monthBreak) {
      counters.push('伏神月破');
      pending.push('待伏神出月或逢合填实');
    }
    counters.push(...traps);
    const hasVitality = conditions.some((condition) => !flySuppression.includes(condition));
    if (!hasVitality) pending.push('待伏神得日月或有效动爻生扶');
    if (traps.length) pending.push('待解除伏神所受冲克、墓绝或飞神压制');
    const verdict = !hasVitality ? '难出或无用' : pending.length ? '待时出用' : '有用';
    return { position, sixRelative: hidden.sixRelative, branch, verdict, conditions, counters, pending };
  });
}

export function buildLiuyaoEvidence(data: Parameters<typeof analyzeLiuyaoEvidence>[0], options: Parameters<typeof analyzeLiuyaoEvidence>[1]) {
  return { ...analyzeLiuyaoEvidence(data, options), hiddenSpiritVerdicts: adjudicateHiddenSpirits(data) };
}

export async function buildPrompt(data: LiuyaoData, evidence: Evidence, question: string, options: Options, now: string, timeLabel = '起卦', context?: RuntimeContext) {
  const selection = resolvePromptSelection('liuyao', options);
  const parsed = parseQuestionContext(question);
  const template = options?.liuyaoTemplate ?? (parsed.inferredTopic === 'ganqing' || parsed.inferredTopic === 'shiye' || parsed.inferredTopic === 'caifu' || parsed.inferredTopic === 'guaishen' ? parsed.inferredTopic : 'general');
  const schools = formatSchoolGuidance(options?.schools, reference.schools, {
    multiNote: '多口径合参：分别依据各口径判断，再比较共同点、分歧与对应卦爻依据。',
  });
  const changingCount = data.changingYaos.filter((line) => line.isChanging).length;
  const hasVoidYao = data.yaosDetail.some((y) => y.isVoid);
  const hasMonthBreakYao = data.yaosDetail.some((y) => y.isMonthBreak);
  const hasClashOrPunishment = evidence.lineFacts.some((l) =>
    l.constraints.some((c) => /日冲|月冲|三刑|自刑|相刑/u.test(c)),
  );
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'liuyao-select-use-deity') {
            const matched = Boolean(
              data.palace?.name && data.yaosDetail.length === 6 && evidence.candidates.length > 0,
            );
            return {
              matched,
              matchedCondition: `纳甲装卦完整（${data.palace.name}宫${data.originalName}），已列出 ${evidence.candidates.length} 项用神候选与世应定位`,
            };
          }
          if (entry.id === 'liuyao-strength-and-change') {
            const triggers = [
              changingCount > 0 ? `${changingCount} 爻发动` : '',
              hasVoidYao ? '旬空' : '',
              hasMonthBreakYao ? '月破' : '',
              hasClashOrPunishment ? '冲刑' : '',
            ].filter(Boolean);
            return {
              matched: triggers.length > 0,
              matchedCondition: `本卦实测存在${triggers.join('、')}条件`,
            };
          }
          return false;
        },
        '经典依据',
      )
    : '';
  let zhouyi = '';
  let zhouyiEdition: Awaited<ReturnType<(typeof import('./zhouyi-text'))['ensureZhouyiLoaded']>> | undefined;
  let yilinEntries: Awaited<ReturnType<typeof ensureYilinLoaded>> | undefined;
  if (options?.includeClassics) {
    const zhouyiMod = await import('./zhouyi-text');
    [zhouyiEdition, yilinEntries] = await Promise.all([
      zhouyiMod.ensureZhouyiLoaded(context?.staticDataset),
      ensureYilinLoaded(context?.staticDataset),
    ]);
    zhouyi = zhouyiMod.hexagramClassics(
      data.originalName,
      data.changedName!,
      data.changingYaos.filter((line) => line.isChanging).map((line) => line.position),
      zhouyiEdition.hexagrams,
    );
  }
  const actualChangeTypes: string[] = data.yaosDetail
    .filter((y) => y.isChanging)
    .flatMap((y) => [y.changeDirection, ...(y.changeRelations ?? [])])
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  const structSummary = evidence.structureFacts.map((s) => s.promptText).join(' ');
  const focusCandidate = evidence.selectedCandidate ?? evidence.candidates[0];
  const focusConstraints = focusCandidate?.constraints ?? [];
  const voidStatusHint = focusConstraints.find((c) => c.includes('本爻空亡'))
    ?? evidence.lineFacts.flatMap((l) => l.constraints).find((c) => c.includes('本爻空亡'));
  const monthBreakConstraint = focusConstraints.find((c) => c.includes('月破'))
    ?? evidence.lineFacts.flatMap((l) => l.constraints).find((c) => c.includes('月破'));
  const tabooCounter = evidence.counterEvidenceFacts.find((c) => c.key === 'liuyao:counter:taboo-active');
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectLiuyaoClassics({
          movingCount: changingCount,
          hasFuShen: evidence.hiddenSpiritFacts.length > 0,
          category: parsed.liuyaoCategory ?? (template === 'general' ? undefined : template),
          changeTypes: actualChangeTypes,
          isSixClash: structSummary.includes('六冲'),
          isSixHarmony: structSummary.includes('六合'),
          fanFuYin: structSummary,
          originalHexagram: data.originalName,
          changedHexagram: data.changedName ?? data.originalName,
          hasVoid: Boolean(voidStatusHint) || hasVoidYao,
          voidStatus: voidStatusHint,
          hasMonthBreak: Boolean(monthBreakConstraint) || hasMonthBreakYao,
          monthBreakRescued: Boolean(monthBreakConstraint?.includes('有救')),
          hasTabooClash: Boolean(tabooCounter),
          tabooMitigation: tabooCounter?.detail,
          schools: options.schools?.map((s) => reference.schools[s]?.label ?? s),
          zhouyiEdition,
          yilinEntries,
        }),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const digestLines = buildMethodSituationDigest('liuyao', { ...data, evidenceAnalysis: evidence }, question);
  const schoolAlgorithmsText = evidence.schoolAlgorithms?.length
    ? `【流派算法口径核验】\n${evidence.schoolAlgorithms.map((item) => `${item.label}：卦身口径＝${item.guaShenRule}；日冲口径＝${item.dayClashRule}；本盘核验：${item.findings.join('；')}。`).join('\n')}`
    : '';
  const timeDesc = data.timeContext
    ? `真太阳时（经度 ${data.timeContext.longitude}°，总修正 ${data.timeContext.totalCorrectionMinutes.toFixed(1)} 分钟）`
    : `时区偏移：UTC${(data.timezoneOffsetMinutes ?? 480) >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(data.timezoneOffsetMinutes ?? 480) / 60)).padStart(2, '0')}:${String(Math.abs(data.timezoneOffsetMinutes ?? 480) % 60).padStart(2, '0')}`;
  const sections = [
    '【传统依据】\n依八宫纳甲、六亲世应、月日旺衰与动变取证；用神须结合实际所问事项。',
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【时间】\n${timeLabel}：${new Date(data.timestamp).toISOString()}；${timeDesc}；提示词时间：${now}。`,
    `【起卦方式】\n${evidence.generationFact.promptText}`,
    `【卦盘】\n主卦：${data.originalName}；变卦：${data.changedName}；互卦：${data.interName}；卦宫：${data.palace.name}（${data.palace.wuxing}），${data.palaceStage}。\n干支：${[data.ganzhi.year, data.ganzhi.month, data.ganzhi.day, data.ganzhi.hour].join(' ')}；旬空：${data.voidBranches.join('、')}；六爻值（初至上）：${data.yaoArray.join('、')}。\n${buildLiuyaoGuaShenAndShenshaSummary(data)}`,
    `【逐爻与伏神】\n${evidence.lineFacts.map((item) => item.promptText).join('\n')}${evidence.hiddenSpiritFacts.length ? `\n伏神：${evidence.hiddenSpiritFacts.map((item) => item.promptText).join('；')}` : '\n伏神：无已记录伏神。'}`,
    (evidence.hiddenSpiritVerdicts ?? adjudicateHiddenSpirits(data))
      .map((item, index) => `${index === 0 ? '【伏神出用裁决】\n' : ''}第${item.position}爻${item.sixRelative}${item.branch} ${item.verdict}${item.conditions.length ? `，成立条件 ${item.conditions.join('、')}` : ''}${item.counters.length ? `，反证 ${item.counters.join('、')}` : ''}${item.pending.length ? `，尚待 ${item.pending.join('、')}` : ''}`).join('\n'),
    `【用神与作用链】\n${parsed.liuyaoRelativeReason ? `${parsed.liuyaoRelativeReason}\n` : ''}${evidence.selectionFact.promptText}\n${evidence.candidates.map((item) => item.promptText).join('\n')}${evidence.godChain.length ? `\n${evidence.godChain.map((item) => item.promptText).join('；')}` : ''}`,
    `【卦象组合与生克制衡关系】\n${buildLiuyaoPatternRelations(data, evidence)}`,
    evidence.structureFacts.length ? `【卦内结构】\n${evidence.structureFacts.map((item) => item.promptText).join('；')}` : '',
    evidence.counterEvidenceFacts.length ? `【反证条件】\n${evidence.counterEvidenceFacts.map((item) => item.promptText).join('；')}` : '',
    evidence.timingFacts.length ? `【应期条件】\n${evidence.timingFacts.map((item) => item.promptText).join('；')}` : '',
    `【问题范围】\n${reference.templates[template]}`,
    selection ? `【解读选择】\n${selection.section}` : '',
    schools,
    formatSchoolAlgorithmSection(evaluateLiuyaoSchoolAlgorithms({ ...data, evidenceAnalysis: evidence }, options?.schools)),
    schoolAlgorithmsText,
    classics,
    zhouyi ? `【周易经文】\n${zhouyi}` : '',
    classicExcerpts,
    `【任务】\n围绕问题先定世应和用神候选，逐项核对月日、动变、空破、伏神及支持和反证；区分传统取义、现实事实和成立条件。${selection ? `\n${selection.task}` : ''}\n应期只按已列触发条件讨论，不将爻位或空亡机械换算成确定日期。`,
    `【问题】\n${question}`,
  ].filter(Boolean);
  const user = sections.join('\n\n');
  return { text: user };
}

// Wave 1-B restricted weak moving lines that change back into overcoming
// from lending support. Reproduce the old fields from verified chart facts.
function legacyLiuyaoMovingSupport(chart: ReturnType<typeof generateLiuyaoChart>) {
  const { sanheInHexagram: _sanhe, sanheInHexagramAll: _all, ...base } = chart;
  const day = chart.ganzhi.day[1], month = chart.ganzhi.month[1];
  const moving = chart.yaosDetail.filter((line) => line.isChanging);
  const yaosDetail = chart.yaosDetail.map((line) => {
    if (line.isChanging || !line.isDayClash) return line;
    const supported = moving.some((donor) => isSheng(donor.wuxing, line.wuxing));
    const isHiddenMove = isLiuyaoHiddenMove(line.najiaDizhi, month, day, false, line.isVoid, supported);
    return { ...line, isHiddenMove, isDayBreak: !isHiddenMove };
  });
  const active = yaosDetail.filter((line) => line.isChanging || line.isHiddenMove);
  const entries = active.flatMap((line) => [
    { position: line.position, branch: line.najiaDizhi },
    ...(line.changedYao ? [{ position: line.position, branch: line.changedYao.dizhi }] : []),
  ]);
  const sanheInHexagramAll = collectLiuyaoInHexagramSanhe(active.map((line) => ({
    position: line.position, branch: line.najiaDizhi, changedBranch: line.changedYao?.dizhi, isChanging: line.isChanging,
  })));
  const first = sanheInHexagramAll[0];
  return {
    ...base, yaosDetail,
    sanheWithDay: getLiuyaoSanheWithTriggerFromEntries(entries, day, '日辰'),
    sanheWithMonth: getLiuyaoSanheWithTriggerFromEntries(entries, month, '月建'),
    ...(first ? { sanheInHexagram: { group: first.group, members: [...first.members], description: first.description }, sanheInHexagramAll } : {}),
  };
}

export function reconstruct(data: LiuyaoData & { evidenceAnalysis?: unknown }, allowLegacyMovingSupport = true) {
  if (!data || !Number.isSafeInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime()) || !Number.isInteger(data.timezoneOffsetMinutes) || data.timezoneOffsetMinutes! < -720 || data.timezoneOffsetMinutes! > 840 || !data.generation) {
    throw new Error('六爻结果缺少有效的起卦时间、时区或起卦记录。');
  }
  const generation = data.generation;
  let cast: ReturnType<typeof castLiuyao>;
  if (generation.method === 'manual') {
    cast = castLiuyao(data.timestamp, { method: 'manual', yaos: data.yaoArray });
  } else if (generation.method === 'time') {
    cast = castLiuyao(data.timestamp, { method: 'time' });
  } else if (generation.method === 'coins') {
    if (!Array.isArray(generation.coinThrows)) throw new Error('六爻结果缺少三钱记录。');
    if (!['user-record', 'simulated'].includes(generation.coinSource ?? '')) throw new Error('六爻结果缺少有效的三钱来源。');
    const reconstructed = castLiuyao(data.timestamp, { method: 'coins', coinThrows: generation.coinThrows });
    cast = { ...reconstructed, generation: { ...reconstructed.generation, coinSource: generation.coinSource } };
  } else if (generation.method === 'yarrow') {
    const saved = generation.yarrow;
    if (!saved || !Array.isArray(saved.lines) || saved.lines.length !== 6 || !saved.lines.every((line) => Array.isArray(line?.changes) && line.changes.length === 3) || !['手工分堆', '余数等概率，类内分堆等概率'].includes(saved.samplingModel)) {
      throw new Error('六爻结果缺少有效的蓍草分堆记录。');
    }
    const reconstructed = castYarrow(saved.lines.flatMap((line) => line.changes.map((change) => change.left)));
    const yarrow = { ...reconstructed, samplingModel: saved.samplingModel };
    cast = { yaos: yarrow.yaos, generation: { method: 'yarrow', yarrow } };
  } else {
    throw new Error('六爻结果的起卦方式无效。');
  }
  if (data.ziHourMode !== undefined && data.ziHourMode !== '23:00' && data.ziHourMode !== '00:00') {
    throw new Error('六爻结果的早晚子时换日口径无效。');
  }
  const timeCtx = data.timeContext;
  if (
    timeCtx &&
    (timeCtx.standard !== 'true-solar' ||
      !Number.isFinite(timeCtx.longitude) ||
      timeCtx.longitude < -180 ||
      timeCtx.longitude > 180)
  ) {
    throw new Error('六爻结果的真太阳时经度无效。');
  }
  const chart = generateLiuyaoChart(
    new Date(data.timestamp),
    cast,
    data.timezoneOffsetMinutes,
    data.ziHourMode,
    timeCtx ? { timeStandard: 'true-solar', longitude: timeCtx.longitude } : undefined,
  );
  const { evidenceAnalysis: _cached, ...saved } = data;
  const normalizeSanhe = (candidate: typeof chart) =>
    saved.sanheInHexagramAll === undefined ? { ...candidate, sanheInHexagramAll: undefined } : candidate;
  const matches = (candidate: typeof chart) => sameJsonValue(saved, normalizeSanhe(candidate))
    || (allowLegacyMovingSupport && sameJsonValue(saved, normalizeSanhe(legacyLiuyaoMovingSupport(candidate))));
  if (!matches(chart)) {
    const timeOpt = timeCtx ? { timeStandard: 'true-solar' as const, longitude: timeCtx.longitude } : undefined;
    const preGregorian = isPreGregorianReformUtc(data.timestamp);
    const legacyAttempts: Array<[boolean, boolean]> = [
      ...(timeCtx ? [[false, true] as [boolean, boolean]] : []),
      ...(preGregorian ? [[true, false] as [boolean, boolean]] : []),
      ...(timeCtx && preGregorian ? [[true, true] as [boolean, boolean]] : []),
    ];
    for (const [legacyCal, legacyTrueSolar] of legacyAttempts) {
      try {
        const legacyChart = generateLiuyaoChart(
          new Date(data.timestamp),
          cast,
          data.timezoneOffsetMinutes,
          data.ziHourMode,
          timeOpt,
          legacyCal,
          legacyTrueSolar,
        );
        if (matches(legacyChart)) {
          return { chart: legacyChart, cast };
        }
      } catch {
        // 尝试下一种旧口径组合
      }
    }
    throw new Error('六爻卦盘与起卦记录不一致。');
  }
  return { chart, cast };
}

export function liuyaoTimeOptions(settings?: Input['liuyao']) {
  return settings?.timeStandard === 'true-solar' && settings.longitude !== undefined
    ? { timeStandard: 'true-solar' as const, longitude: settings.longitude }
    : undefined;
}

export function calculateLiuyaoChart(date: Date, cast: ReturnType<typeof castLiuyao>, settings?: Input['liuyao'], legacyCalendar = false) {
  return generateLiuyaoChart(date, cast, settings?.timezoneOffsetMinutes, settings?.ziHourMode, liuyaoTimeOptions(settings), legacyCalendar);
}

export async function liuyao(input: Input, now: string, context?: RuntimeContext) {
  if (input.range) return (await import('./liuyao-range')).calculateLiuyaoRange(input, now, context);
  const date = new Date(input.divinationTime ?? now);
  const cast = castLiuyao(date.getTime(), input.liuyao);
  const data = calculateLiuyaoChart(date, cast, input.liuyao);
  const parsed = parseQuestionContext(input.question);
  const hasExplicitBackground = input.question.includes('【求测背景】');
  const topic =
    input.prompt?.liuyaoTemplate ??
    (parsed.inferredTopic === 'ganqing' || parsed.inferredTopic === 'shiye' || parsed.inferredTopic === 'caifu' || parsed.inferredTopic === 'guaishen'
      ? parsed.inferredTopic
      : 'general');
  const evidenceAnalysis = buildLiuyaoEvidence(data, {
    topic,
    ...(hasExplicitBackground && parsed.liuyaoRelative ? { usefulGodRelative: parsed.liuyaoRelative } : {}),
    ...(input.prompt?.schools?.length ? { schools: input.prompt.schools } : {}),
  });
  const summary = {
    title: '六爻起卦结果',
    tags: [`主卦：${data.originalName}`, `变卦：${data.changedName}`, `互卦：${data.interName}`],
    lines: [evidenceAnalysis.selectionFact.promptText, ...evidenceAnalysis.structureFacts.map((item) => item.promptText)],
  };
  return { timeBasis: makeSnapshotTimeBasis(now, input.divinationTime, '起盘时间无效。').timeBasis, data: { ...data, evidenceAnalysis }, summary, prompt: await buildPrompt(data, evidenceAnalysis, input.question, input.prompt, now, '起卦', context) };
}

export function promptForLiuyao(value: unknown, question: string, options: Options, now: string, context?: RuntimeContext, allowLegacyMovingSupport = true) {
  const { pointSnapshotTime: _pointSnapshotTime, ...saved } = (value && typeof value === 'object' ? value : {}) as
    LiuyaoData & { evidenceAnalysis?: unknown; pointSnapshotTime?: unknown };
  const { chart } = reconstruct(saved, allowLegacyMovingSupport);
  const parsed = parseQuestionContext(question);
  const hasExplicitBackground = question.includes('【求测背景】');
  const topic =
    options?.liuyaoTemplate ??
    (parsed.inferredTopic === 'ganqing' || parsed.inferredTopic === 'shiye' || parsed.inferredTopic === 'caifu' || parsed.inferredTopic === 'guaishen'
      ? parsed.inferredTopic
      : 'general');
  return buildPrompt(
    chart,
    buildLiuyaoEvidence(chart, {
      topic,
      ...(hasExplicitBackground && parsed.liuyaoRelative ? { usefulGodRelative: parsed.liuyaoRelative } : {}),
      ...(options?.schools?.length ? { schools: options.schools } : {}),
    }),
    question,
    options,
    now,
    '起卦',
    context,
  );
}
