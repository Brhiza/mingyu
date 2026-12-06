import tables from './data/liuyao-data.json';
import { indexBy, kvLines, matchRules } from '../shared/declarative';
import { renderNote } from '../school-algorithms/shared';
import { LU_SHEN, SANHE_SHENSHA, tianyiBranches, wenchangBranch, YANG_REN } from '../shared/shensha-tables';
import { EARTHLY_BRANCHES, getBranchIndex, getBranchWuxing, isChong, isHe, isKe, isSheng, isXing } from '../calendar';
import { LIUCHONG_MAP, LIUHE_MAP } from '../ganzhi-foundation';
import { classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus } from './line-strength';
import { indexLiuyaoLines } from './line-index';
import { findLiuyaoGuaShenMatches, getLiuyaoGuaShenBranch } from './chart';
import type { LiuyaoData } from './types';
import type { analyzeLiuyaoEvidence } from './evidence';

const MONTH_TIANXI_MAP: Record<string, string> = tables.MONTH_TIANXI_MAP;

const worldResponseNotes = tables.worldResponseNotes;
const text = tables.patternText;
type Line = LiuyaoData['yaosDetail'][number];
type LinePair = { world: Line; response: Line };
const worldResponseBranchRules = ([['六合', isHe], ['六冲', isChong], ['相刑', isXing]] as const)
  .map(([produce, relation]) => ({
    when: ({ world, response }: LinePair) => relation(world.najiaDizhi, response.najiaDizhi), produce,
  }));

function lineLabel(line: Pick<Line, 'position' | 'sixRelative' | 'najiaDizhi' | 'wuxing'>, withElement = true) {
  return `第${line.position}爻${line.sixRelative}${line.najiaDizhi}${withElement ? line.wuxing : ''}`;
}

function worldResponseRelations(world: Line, response: Line) {
  const relation: keyof typeof worldResponseNotes = world.wuxing === response.wuxing ? '世应比和'
    : isSheng(world.wuxing, response.wuxing) ? '世生应'
    : isSheng(response.wuxing, world.wuxing) ? '应生世'
    : isKe(world.wuxing, response.wuxing) ? '世克应' : '应克世';
  const branchTags = matchRules({ world, response }, worldResponseBranchRules);
  return { relation, branchTags };
}

export function buildLiuyaoGuaShenAndShenshaSummary(data: LiuyaoData): string {
  const { isWorld: shiYao, isResponse: yingYao } = indexLiuyaoLines(data.yaosDetail);
  const gs = data.guaShen;
  const guaShenBranch =
    (data as { guaShenBranch?: string }).guaShenBranch
    ?? gs?.branch
    ?? (shiYao ? getLiuyaoGuaShenBranch(shiYao.position, shiYao.yaoType === '阳') : undefined);
  const guaShenLines = guaShenBranch ? findLiuyaoGuaShenMatches(data.yaosDetail, guaShenBranch) : [];
  const voidNote = guaShenBranch && data.voidBranches.includes(guaShenBranch) ? '（逢旬空）' : '';
  const hiddenGuaShen = guaShenBranch && !guaShenLines.length
    ? (data.hiddenSpirits ?? []).filter((item) => item.najiaDizhi === guaShenBranch)
    : [];
  const hiddenNote = hiddenGuaShen.length
    ? `，见于伏神${hiddenGuaShen.map((item) => `第${item.position}爻${item.sixRelative}`).join('、')}`
    : '';
  const guaShenText = guaShenLines.length
    ? guaShenLines.map((match) => renderNote(text.guaShenVisible, { ...match, voidNote }))
    : [guaShenBranch
        ? `月卦身：${guaShenBranch}${gs?.sixRelative ? `（${gs.sixRelative}）` : ''}，伏藏未上主卦${hiddenNote}${voidNote}（《卜筮正宗》以卦身不现主事体未显或尚缺依托）。`
        : text.guaShenMissing];
  let shiYingLine = '';
  if (shiYao && yingYao) {
    const { relation, branchTags } = worldResponseRelations(shiYao, yingYao);
    const branchInteraction = branchTags.map((tag) => `世应${tag}`).join('、');
    shiYingLine = renderNote(text.worldResponse, {
      world: lineLabel(shiYao), worldGod: shiYao.sixGod, response: lineLabel(yingYao), responseGod: yingYao.sixGod,
      element: relation + worldResponseNotes[relation], branches: branchInteraction ? `，${branchInteraction}` : '',
    });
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

  const guiren = dayStem === '辛' ? ['午', '寅'] : tianyiBranches(dayStem)?.split('');
  const sanheNames = tables.sanheNames as Record<keyof NonNullable<typeof sanhe>, string>;
  const singles: [string, string | undefined][] = [
    ['禄神', LU_SHEN[dayStem]], ['羊刃', YANG_REN[dayStem]], ['文昌', wenchangBranch(dayStem)],
    ...(sanhe ? (Object.entries(sanheNames) as [keyof typeof sanhe, string][]).map(([key, label]): [string, string] =>
      [label, sanhe[key]]) : []),
    ['天医（月）', tianyiBranch], ['天喜（月）', tianxiBranch],
  ];
  const shenshaParts = [
    ...(guiren ? [`天乙贵人${guiren.join('、')}${locateBranches(guiren)}`] : []),
    ...singles.flatMap(([label, branch]) => branch ? [`${label}${branch}${locateBranches([branch])}`] : []),
  ];

  return [
    ...guaShenText,
    shiYingLine,
    shenshaParts.length ? `常用神煞：${shenshaParts.join('；')}。` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

const CHONG_BRANCH: Record<string, string> = LIUCHONG_MAP;
const HE_BRANCH: Record<string, string> = LIUHE_MAP;

export function buildLiuyaoPatternRelations(data: LiuyaoData, evidence: ReturnType<typeof analyzeLiuyaoEvidence>): string {
  const monthBranch = data.ganzhi.month[1] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const monthElem = monthBranch ? getBranchWuxing(monthBranch) : '';
  const dayElem = dayBranch ? getBranchWuxing(dayBranch) : '';

  const clocks = [['月建', monthBranch, monthElem], ['日辰', dayBranch, dayElem]];
  const movingYaos = data.yaosDetail.filter((y) => y.isChanging);
  const hiddenMoveYaos = data.yaosDetail.filter((y) => !y.isChanging && y.isHiddenMove);
  const activeYaos = [...movingYaos, ...hiddenMoveYaos];

  const motionPattern = data.specialPattern || (movingYaos.length === 1
    ? `独发（${lineLabel(movingYaos[0], false)}发动）`
    : `多动（共${movingYaos.length}爻明动：${movingYaos.map((line) => lineLabel(line, false)).join('、')}）`);
  const relation = data.hexagramRelations;
  const structureTags = [
    motionPattern,
    hiddenMoveYaos.length ? `暗动${hiddenMoveYaos.map((line) => lineLabel(line, false)).join('、')}` : '',
    ...(relation?.transition ? [relation.transition] : [
      relation?.original && `主卦${relation.original}`, relation?.changed && `变卦${relation.changed}`,
    ]),
    data.fanfuRelations?.labels?.join('、'),
    data.sanheWithDay && `日合${data.sanheWithDay.group}`,
    data.sanheWithMonth && `月合${data.sanheWithMonth.group}`,
    ...(data.sanheInHexagramAll && data.sanheInHexagramAll.length > 1
      ? data.sanheInHexagramAll.map(({ trigram, group }) => `${trigram}${group}`)
      : [data.sanheInHexagram && `卦内${data.sanheInHexagram.group}`]),
  ].filter(Boolean);

  const { isWorld: shiYao, isResponse: yingYao, byPosition } = indexLiuyaoLines(data.yaosDetail);
  let shiYingText = '';
  if (shiYao && yingYao) {
    const { relation: rel, branchTags } = worldResponseRelations(shiYao, yingYao);
    shiYingText = `世爻（${lineLabel(shiYao)}）与应爻（${lineLabel(yingYao)}）呈${rel}${branchTags.length ? `兼${branchTags.join('、')}` : ''}`;
  }
  const mainPatternLine = `- 主线格局与世应：${structureTags.join('；')}${shiYingText ? `；${shiYingText}` : ''}。`;

  // 确定核对主轴：选定用神优先，否则以世爻为主轴
  const selectedCandidate = evidence.selectionFact.selectedCandidateKey
    ? evidence.candidates.find((c) => c.key === evidence.selectionFact.selectedCandidateKey)
    : undefined;
  const targetVisibleYaos = selectedCandidate
    ? selectedCandidate.references
        .filter((r) => r.source === '本卦')
        .map((r) => byPosition.get(r.position))
        .filter((y): y is NonNullable<typeof y> => Boolean(y))
    : shiYao
      ? [shiYao]
      : [];
  const hiddenKey = ({ position, sixRelative }: { position: number; sixRelative: string }) =>
    `${position}:${sixRelative}`;
  const hiddenByKey = indexBy([...(data.hiddenSpirits ?? [])].reverse(), hiddenKey);
  const targetHiddenSpirits = (selectedCandidate?.references ?? [])
    .filter((reference) => reference.source === '伏神')
    .flatMap((reference) => hiddenByKey.get(hiddenKey(reference)) ?? []);
  const targetLabel = selectedCandidate
    ? `用神${selectedCandidate.label}`
    : shiYao
      ? `世爻${lineLabel(shiYao, false)}`
      : '主轴爻';
  const targetPositions = new Set(targetVisibleYaos.map((line) => line.position));
  const targetElem =
    targetVisibleYaos[0]?.wuxing ?? targetHiddenSpirits[0]?.wuxing ?? shiYao?.wuxing ?? '';

  const supportChain: string[] = [];
  const resistanceChain: string[] = [];
  const rescueConditions: string[] = [];

  // 2. 逐个核对主轴明爻的成事链与阻力链
  for (const yao of targetVisibleYaos) {
    const tag = lineLabel(yao);
    const yaoSupports: string[] = [];
    const yaoResists: string[] = [];

    if (yao.seasonState === '旺' || yao.seasonState === '相') yaoSupports.push(`月令${yao.seasonState}`);
    else if (yao.seasonState) yaoResists.push(`月令${yao.seasonState}`);

    for (const [label, branch, element] of clocks) {
      if (yao.najiaDizhi === branch) yaoSupports.push(`值${label}`);
      else if (element && isSheng(element, yao.wuxing)) yaoSupports.push(`${label}${branch}生扶`);
      else if (element && isKe(element, yao.wuxing)) yaoResists.push(`${label}${branch}克制`);
    }

    if (isHe(yao.najiaDizhi, monthBranch)) yaoSupports.push('合月建');
    if (isHe(yao.najiaDizhi, dayBranch)) yaoSupports.push('合日辰');

    if (yao.isChanging) {
      const rels = yao.changeRelations ?? [];
      const changedStage = yao.changedLifeStage;
      yaoSupports.push(...[
        yao.changeDirection === '化进神' && '发动化进神',
        rels.includes('回头生') && '化回头生',
        (changedStage === '长生' || changedStage === '帝旺') && `化${changedStage}`,
      ].filter((value): value is string => Boolean(value)));
      yaoResists.push(...[
        rels.includes('回头克') && '化回头克', rels.includes('回头冲') && '化回头冲',
        yao.changeDirection === '化退神' && '化退神', yao.isHuaMu && '动而化墓',
        changedStage === '绝' && '动而化绝', (rels.includes('化空') || yao.changedYao?.isVoid) && '化空',
      ].filter((value): value is string => Boolean(value)));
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
    const hTag = `伏神${lineLabel(hidden)}`;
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
    for (const [label, branch, element] of clocks) {
      if (element && (isSheng(element, hidden.wuxing) || element === hidden.wuxing)) {
        supportChain.push(`${hTag}得${label}${branch}生扶`);
      }
    }
    const flyingLine = byPosition.get(hidden.position);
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
      (y) => !targetPositions.has(y.position) && isSheng(y.wuxing, targetElem),
    );
    const activeJiShen = activeYaos.filter(
      (y) => !targetPositions.has(y.position) && isKe(y.wuxing, targetElem),
    );

    for (const ys of activeYuanShen) {
      const mode = ys.isChanging ? '明动' : '暗动';
      const selfImpair =
        ys.isMonthBreak ||
        ys.isVoid ||
        ys.changeRelations?.includes('回头克') ||
        ys.changeDirection === '化退神';
      supportChain.push(
        `原神${lineLabel(ys)}${mode}生扶${targetLabel}${selfImpair ? '（但原神自身带空破/退克，生力打折）' : ''}`,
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
        `忌神${lineLabel(js)}${mode}克制${targetLabel}`,
      );
      if (selfImpairTags.length) {
        rescueConditions.push(
          `忌神${lineLabel(js, false)}虽动但见${selfImpairTags.join('、')}，克制${targetLabel}之力受限`,
        );
      }
    }

    // 贪生忘克 / 原神通关：忌神动克用神，且原神同动（忌神五行必生原神五行）
    if (activeJiShen.length > 0 && activeYuanShen.length > 0) {
      const jsList = activeJiShen.map((line) => lineLabel(line)).join('、');
      const ysList = activeYuanShen.map((line) => lineLabel(line)).join('、');
      rescueConditions.push(
        `贪生忘克通关：忌神${jsList}发动，但原神${ysList}同动通关，形成“忌神生原神→原神生${targetLabel}”转化链`,
      );
    }
  }

  // 非主轴动爻若落旬空也提示虚实
  for (const yao of activeYaos) {
    if (yao.isVoid && !targetPositions.has(yao.position)) {
      const va = classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos });
      rescueConditions.push(
        `动爻${lineLabel(yao, false)}逢${va.status}（${va.reasons.join('、')}）：${va.condition}`,
      );
    }
  }

  if (!activeYaos.length) rescueConditions.push(text.staticRescue);

  // 确定性应期地支候选窗（逢空填冲、月破逢合、合处逢冲、发动逢值/逢合、伏神冲飞）
  const yingQiHints: string[] = [];
  for (const yao of targetVisibleYaos.slice(0, 2)) {
    const branch = yao.najiaDizhi;
    const kind = data.voidBranches.includes(branch) ? 'void'
      : monthBranch && isChong(branch, monthBranch) ? 'broken'
      : isHe(branch, dayBranch) || isHe(branch, monthBranch) ? 'combined'
      : yao.isChanging ? 'moving' : 'static';
    yingQiHints.push(renderNote(text.timing[kind], { branch, clash: CHONG_BRANCH[branch], combine: HE_BRANCH[branch] }));
  }
  for (const h of targetHiddenSpirits.slice(0, 1)) {
    const fly = byPosition.get(h.position);
    const chongFly = fly ? CHONG_BRANCH[fly.najiaDizhi] : '';
    yingQiHints.push(
      `伏神${h.sixRelative}${h.najiaDizhi}→待${h.najiaDizhi}（值日透出）${chongFly ? `或${chongFly}（冲开飞神${fly?.najiaDizhi}）` : ''}月/日`,
    );
  }
  if (!yingQiHints.length && movingYaos.length === 1) {
    const m = movingYaos[0];
    yingQiHints.push(`独发第${m.position}爻${m.najiaDizhi}→看${m.najiaDizhi}（逢值）或${HE_BRANCH[m.najiaDizhi]}（逢合）月/日`);
  }

  return [mainPatternLine, ...kvLines([
    [`- 成事链（生扶与助力，主轴=${targetLabel}）`, `${supportChain.join('；') || text.support}。`],
    [`- 阻力链（克制与损耗，主轴=${targetLabel}）`, `${resistanceChain.join('；') || text.resistance}。`],
    ['- 救应与转化条件', `${rescueConditions.join('；') || text.rescue}。`],
    ['- 应期地支候选窗', yingQiHints.length ? `${yingQiHints.join('；')}。` : undefined],
  ])].join('\n');
}
