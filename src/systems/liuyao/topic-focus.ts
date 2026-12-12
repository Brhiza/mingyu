import { parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { SANHE_SHENSHA } from '../shared/shensha-tables';
import { classifyLiuyaoVoidStatus, evaluateLiuyaoMonthBreakStatus, isEffectiveLiuyaoMover } from './line-strength';
import { indexLiuyaoLines } from './line-index';
import { getSeasonState, isKe, isLiuchong, isLiuhai, isLiuhe, isSheng } from './relations';
import { selectLiuyaoUsefulLine, summarizeMultiUsefulLines } from './useful-line';
import type { analyzeLiuyaoEvidence } from './evidence';
import type { LiuyaoEvidenceTopic } from './evidence-types';
import type { LiuyaoData, LiuyaoHiddenSpirit, LiuyaoYaoDetail } from './types';

type Evidence = ReturnType<typeof analyzeLiuyaoEvidence>;

const BRANCH_DIRECTIONS: Readonly<Record<string, string>> = {
  子: '正北', 丑: '东北偏北', 寅: '东北偏东', 卯: '正东', 辰: '东南偏东', 巳: '东南偏南',
  午: '正南', 未: '西南偏南', 申: '西南偏西', 酉: '正西', 戌: '西北偏西', 亥: '西北偏北',
};
const PALACE_DIRECTIONS: Readonly<Record<string, string>> = {
  乾: '西北·高处/公门', 坎: '正北·近水/暗处', 艮: '东北·山石/门旁', 震: '正东·木器/闹处',
  巽: '东南·通道/风口', 离: '正南·明处/电器', 坤: '西南·平地/柜内', 兑: '正西·缺口/金属',
};
const ORGAN_TENDENCIES: Readonly<Record<string, string>> = {
  木: '肝胆筋脉倾向', 火: '心血眼目炎热倾向', 土: '脾胃消化皮肤倾向', 金: '肺系呼吸骨骼倾向', 水: '肾系泌尿睡眠寒湿倾向',
};
const ELDER_RE = /(?:父母|爸|妈|父|母|爷|奶|外公|外婆|老人|长辈|公婆|婆婆)/u;
const CHILD_RE = /(?:孩子|子女|儿子|女儿|闺女|宝宝|小孩|娃|备孕|怀孕|育儿|亲子)/u;
const SPOUSE_RE = /(?:妻子|老婆|丈夫|老公|配偶|伴侣)/u;

interface FocusContext {
  data: LiuyaoData; evidence: Evidence; question: string; semanticQuestion: string; monthBranch: string; dayBranch: string;
  activeYaos: LiuyaoYaoDetail[]; shi?: LiuyaoYaoDetail; ying?: LiuyaoYaoDetail; byPosition: ReadonlyMap<number, LiuyaoYaoDetail>;
}

function summarizeLineState(yao: LiuyaoYaoDetail, ctx: FocusContext): string {
  const tags: string[] = [
    yao.seasonState ? `月${yao.seasonState}` : '',
    yao.najiaDizhi === ctx.monthBranch ? '值月' : isLiuhe(yao.najiaDizhi, ctx.monthBranch) ? '合月' : '',
    yao.najiaDizhi === ctx.dayBranch ? '值日' : isLiuhe(yao.najiaDizhi, ctx.dayBranch) ? '合日' : '',
    yao.isMonthBreak ? (evaluateLiuyaoMonthBreakStatus({ yao, dayBranch: ctx.dayBranch, activeYaos: ctx.activeYaos }).hasRescue ? '月破有救' : '月破无救') : '',
    yao.isDayBreak ? '日破' : '',
    yao.isVoid ? classifyLiuyaoVoidStatus({ yao, monthBranch: ctx.monthBranch, dayBranch: ctx.dayBranch, activeYaos: ctx.activeYaos }).status : '',
    yao.isRiMu ? '入日墓' : '', yao.isDongMu ? '入动墓' : '', yao.isHuaMu ? '化墓' : '',
  ].filter(Boolean);
  if (yao.isChanging) {
    const ch = [yao.changeDirection, ...(yao.changeRelations ?? [])].filter(Boolean);
    tags.push(ch.length ? `明动[${ch.slice(0, 2).join('·')}]` : '明动');
  } else {
    tags.push(yao.isHiddenMove ? '暗动' : '静');
  }
  return tags.join('·');
}

function summarizeHidden(spirit: LiuyaoHiddenSpirit, ctx: FocusContext): string {
  const fly = ctx.byPosition.get(spirit.position);
  const season = ctx.monthBranch ? getSeasonState(spirit.wuxing, ctx.monthBranch) : '';
  const rel = isSheng(spirit.underYao.wuxing, spirit.wuxing) ? '飞生伏'
    : isKe(spirit.underYao.wuxing, spirit.wuxing) ? '飞克伏'
    : isSheng(spirit.wuxing, spirit.underYao.wuxing) ? '伏生飞'
    : isKe(spirit.wuxing, spirit.underYao.wuxing) ? '伏克飞' : '比和';
  const tags = [
    season ? `月${season}` : '', rel, spirit.isVoid ? '伏空' : '',
    fly?.isVoid ? '飞空' : '', fly?.isMonthBreak ? '飞破' : '',
    fly?.isChanging || fly?.isHiddenMove ? '飞动' : '',
  ].filter(Boolean);
  return `伏${spirit.position}爻${spirit.underYao.sixRelative}${spirit.underYao.najiaDizhi}下·${tags.join('·')}`;
}

function findPrimaryRelative(relative: string, ctx: FocusContext) {
  const visible = ctx.data.yaosDetail.filter((y) => y.sixRelative === relative);
  if (visible.length) {
    const line = visible.length > 1 ? selectLiuyaoUsefulLine(ctx.data.yaosDetail, null, relative) ?? visible[0] : visible[0];
    return { kind: 'visible' as const, line, count: visible.length, wuxing: line.wuxing, branch: line.najiaDizhi, pos: line.position };
  }
  const spirit = (ctx.data.hiddenSpirits ?? []).find((h) => h.sixRelative === relative);
  return spirit
    ? { kind: 'hidden' as const, spirit, wuxing: spirit.wuxing, branch: spirit.najiaDizhi, pos: spirit.position }
    : { kind: 'none' as const, wuxing: '', branch: '', pos: 0 };
}

function formatRelativeBrief(relative: string, ctx: FocusContext): string {
  const hit = findPrimaryRelative(relative, ctx);
  if (hit.kind === 'visible') {
    const extra = hit.count > 1 ? `·共${hit.count}现` : '';
    return `${relative}${hit.pos}爻${hit.branch}${hit.wuxing}(${summarizeLineState(hit.line, ctx)}${extra})`;
  }
  if (hit.kind === 'hidden') return `${relative}${hit.branch}${hit.wuxing}(${summarizeHidden(hit.spirit, ctx)})`;
  return `${relative}本卦伏神均未现`;
}

function elementRelation(a: string, b: string): string {
  if (a === b) return '比和';
  if (isSheng(a, b)) return '生';
  return isSheng(b, a) ? '被生' : isKe(a, b) ? '克' : '被克';
}

function branchTags(a: string, b: string): string[] {
  return [isLiuhe(a, b) ? '六合' : '', isLiuchong(a, b) ? '六冲' : '', isLiuhai(a, b) ? '相害' : ''].filter(Boolean);
}

function worldResponseBrief(ctx: FocusContext): string {
  if (!ctx.shi || !ctx.ying) return '世应资料不全';
  const rel = ctx.shi.wuxing === ctx.ying.wuxing ? '世应比和'
    : isSheng(ctx.shi.wuxing, ctx.ying.wuxing) ? '世生应'
    : isSheng(ctx.ying.wuxing, ctx.shi.wuxing) ? '应生世'
    : isKe(ctx.shi.wuxing, ctx.ying.wuxing) ? '世克应' : '应克世';
  const bTags = branchTags(ctx.shi.najiaDizhi, ctx.ying.najiaDizhi);
  return `${rel}${bTags.length ? `(${bTags.join('·')})` : ''}`;
}

function describeWorldImpact(ctx: FocusContext): string {
  if (!ctx.shi) return '世爻未定';
  const impacts = ctx.activeYaos
    .filter((y) => y.position !== ctx.shi!.position && isEffectiveLiuyaoMover(y))
    .flatMap((y) => isSheng(y.wuxing, ctx.shi!.wuxing) ? [`${y.position}${y.sixRelative}动生世`]
      : isKe(y.wuxing, ctx.shi!.wuxing) ? [`${y.position}${y.sixRelative}动克世`] : []);
  return `世${ctx.shi.position}${ctx.shi.sixRelative}${ctx.shi.najiaDizhi}(${summarizeLineState(ctx.shi, ctx)})${impacts.length ? `·${impacts.join('、')}` : ''}`;
}

function checkTabooMitigation(ctx: FocusContext, targetRel: string, tabooRel: string, rescueRel: string): string {
  const taboos = ctx.activeYaos.filter((y) => y.sixRelative === tabooRel);
  if (!taboos.length) return `忌神${tabooRel}未发动克${targetRel}`;
  const impaired = taboos.every((y) => y.isVoid || y.isMonthBreak || y.isDayBreak
    || y.changeDirection === '化退神' || (y.changeRelations ?? []).some((r) => r === '回头克' || r === '化空'));
  const rescueActive = ctx.activeYaos.some((y) => y.sixRelative === rescueRel && isEffectiveLiuyaoMover(y));
  const selfRescue = ctx.activeYaos.some((y) => y.sixRelative === targetRel
    && ((y.changeRelations ?? []).includes('回头生') || y.changeDirection === '化进神'));
  const saves = [
    impaired ? '自损减力' : '',
    rescueActive ? `${rescueRel}动通关/制忌` : '',
    selfRescue ? `${targetRel}自化进/回头生` : '',
  ].filter(Boolean);
  return `忌神${tabooRel}${taboos.map((y) => `${y.position}${y.najiaDizhi}`).join('、')}动(${saves.length ? saves.join('·') : '未见通关或自损救应'})`;
}

function structureFlags(data: LiuyaoData): string {
  const tags = [
    data.hexagramRelations?.transition ?? data.hexagramRelations?.original ?? '',
    data.hexagramRelations?.changed && !data.hexagramRelations?.transition ? `变${data.hexagramRelations.changed}` : '',
    ...(data.fanfuRelations?.labels ?? []),
  ].filter(Boolean);
  return tags.length ? tags.join('·') : '无六合六冲反伏';
}

function compactRelativeTag(relative: string, ctx: FocusContext): string {
  const hit = findPrimaryRelative(relative, ctx);
  if (hit.kind === 'visible') {
    const y = hit.line;
    const f = [
      y.seasonState ?? '',
      y.isVoid ? '空' : '',
      y.isMonthBreak ? '破' : '',
      y.isRiMu || y.isDongMu || y.isHuaMu ? '墓' : '',
      y.isChanging ? '动' : y.isHiddenMove ? '暗' : '',
    ].filter(Boolean).join('');
    return `${relative.slice(0, 1)}${hit.pos}${hit.branch}${f}`;
  }
  return hit.kind === 'hidden' ? `${relative.slice(0, 1)}伏${hit.pos}${hit.branch}` : `${relative.slice(0, 1)}缺`;
}

function buildShiye(ctx: FocusContext): string[] {
  const shiTag = ctx.shi
    ? `世${ctx.shi.position}${ctx.shi.sixRelative.slice(0, 1)}${ctx.shi.najiaDizhi}${ctx.shi.seasonState ?? ''}${ctx.shi.isVoid ? '空' : ''}${ctx.shi.isChanging ? '动' : ctx.shi.isHiddenMove ? '暗' : ''}`
    : '世缺';
  const childActive = ctx.activeYaos.filter((y) => y.sixRelative === '子孙');
  const childTag = childActive.length
    ? `子${childActive.map((y) => `${y.position}`).join('/')}动${ctx.activeYaos.some((y) => y.sixRelative === '妻财') ? '财解' : ''}`
    : '子静';
  return [`- 官：${compactRelativeTag('官鬼', ctx)}｜${compactRelativeTag('父母', ctx)}｜${shiTag}｜${childTag}`];
}

function buildAcademic(ctx: FocusContext): string[] {
  return [
    `- 印官主参：试卷${formatRelativeBrief('父母', ctx)}；名次${formatRelativeBrief('官鬼', ctx)}。`,
    `- 世爻与制化：${describeWorldImpact(ctx)}；${checkTabooMitigation(ctx, '父母', '妻财', '官鬼')}。`,
  ];
}

function buildCaifu(ctx: FocusContext): string[] {
  const wealth = findPrimaryRelative('妻财', ctx);
  const broActive = ctx.activeYaos.filter((y) => y.sixRelative === '兄弟');
  const broTag = broActive.length
    ? `兄${broActive.map((y) => `${y.position}`).join('/')}动${ctx.activeYaos.some((y) => y.sixRelative === '官鬼') ? '官制' : ''}`
    : '兄静';
  let carry = '世缺';
  if (ctx.shi) {
    const strong = ctx.shi.seasonState === '旺' || ctx.shi.seasonState === '相' || ctx.shi.najiaDizhi === ctx.dayBranch;
    if (ctx.shi.sixRelative === '妻财') carry = `财持世${strong ? '旺' : '弱'}`;
    else if (wealth.wuxing) {
      const r = elementRelation(ctx.shi.wuxing, wealth.wuxing);
      carry = r === '克' ? `世克财${strong ? '胜' : '重'}` : r === '被生' ? '财生世' : r === '生' ? '世生财' : r === '被克' ? '财克世' : '世财比';
    }
  }
  return [`- 财：${compactRelativeTag('妻财', ctx)}｜源${compactRelativeTag('子孙', ctx)}｜${broTag}｜${carry}`];
}

function buildGanqing(ctx: FocusContext): string[] {
  const parsed = ctx.question ? parseQuestionContext(ctx.question) : undefined;
  const maleCue = /(?:男友|男朋友|老公|丈夫|未婚夫|前夫|男方|男生)/u.test(ctx.semanticQuestion);
  const femaleCue = /(?:女友|女朋友|老婆|妻子|未婚妻|前妻|女方|女生)/u.test(ctx.semanticQuestion);
  const mode = parsed?.gender === '男' ? 'male' : parsed?.gender === '女' ? 'female'
    : maleCue && !femaleCue ? 'female' : femaleCue && !maleCue ? 'male' : 'both';
  const godLine = mode === 'male' ? `男占取妻财：${formatRelativeBrief('妻财', ctx)}`
    : mode === 'female' ? `女占取官鬼：${formatRelativeBrief('官鬼', ctx)}`
    : `性别未明双看：${formatRelativeBrief('妻财', ctx)}；${formatRelativeBrief('官鬼', ctx)}`;
  const lo = ctx.shi && ctx.ying ? Math.min(ctx.shi.position, ctx.ying.position) : 0;
  const hi = ctx.shi && ctx.ying ? Math.max(ctx.shi.position, ctx.ying.position) : 0;
  const blockers = ctx.data.yaosDetail.filter((y) => y.position > lo && y.position < hi && (y.isChanging || y.isHiddenMove));
  const taohuaBr = SANHE_SHENSHA[ctx.dayBranch]?.taohua ?? '';
  const taohuaHits = taohuaBr ? ctx.data.yaosDetail.filter((y) => y.najiaDizhi === taohuaBr) : [];
  const taohuaNote = taohuaBr ? (taohuaHits.length
    ? `桃花${taohuaBr}临${taohuaHits.map((y) => `${y.position}${y.isWorld ? '世' : y.isResponse ? '应' : y.sixRelative}`).join('、')}`
    : `桃花${taohuaBr}未上卦`) : '';
  const hiddenCount = ctx.data.hiddenSpirits?.length ?? 0;
  return [
    `- 感情取用：${godLine}。`,
    `- 世应与阻隔：${worldResponseBrief(ctx)}；间爻${blockers.length ? blockers.map((y) => `${y.position}${y.sixRelative}动`).join('、') : '安静'}；${[taohuaNote, structureFlags(ctx.data), hiddenCount ? `伏神${hiddenCount}条` : ''].filter(Boolean).join('·')}。`,
  ];
}

function buildHouse(ctx: FocusContext): string[] {
  const l2 = ctx.byPosition.get(2);
  const l5 = ctx.byPosition.get(5);
  const relMap: Record<string, string> = { 比和: '二五比和', 生: '二生五(宅生人)', 被生: '五生二(人生宅)', 克: '二克五(宅克人)', 被克: '五克二(人克宅)' };
  const pairRel = l2 && l5
    ? `${relMap[elementRelation(l2.wuxing, l5.wuxing)] ?? ''}${branchTags(l2.najiaDizhi, l5.najiaDizhi).length ? `(${branchTags(l2.najiaDizhi, l5.najiaDizhi).join('·')})` : ''}`
    : '';
  return [
    `- 屋宅与资金：${formatRelativeBrief('父母', ctx)}；资金${formatRelativeBrief('妻财', ctx)}。`,
    `- 宅位人位：二爻宅位${l2 ? `${l2.sixRelative}${l2.najiaDizhi}·${l2.sixGod}(${summarizeLineState(l2, ctx)})` : '缺'}；五爻人位${l5 ? `${l5.sixRelative}${l5.najiaDizhi}·${l5.sixGod}(${summarizeLineState(l5, ctx)})` : '缺'}${pairRel ? `；${pairRel}` : ''}。`,
  ];
}

function buildGuaishen(ctx: FocusContext): string[] {
  const subjectPart = ELDER_RE.test(ctx.semanticQuestion) ? `代占长辈${compactRelativeTag('父母', ctx)}`
    : CHILD_RE.test(ctx.semanticQuestion) ? `代占晚辈${compactRelativeTag('子孙', ctx)}`
    : SPOUSE_RE.test(ctx.semanticQuestion) ? `代占配偶${compactRelativeTag('妻财', ctx)}/${compactRelativeTag('官鬼', ctx)}`
    : `自占${ctx.shi ? `世${ctx.shi.position}${ctx.shi.sixRelative.slice(0, 1)}${ctx.shi.najiaDizhi}${ctx.shi.seasonState ?? ''}` : '世未定'}`;
  const gui = findPrimaryRelative('官鬼', ctx);
  const child = findPrimaryRelative('子孙', ctx);
  const organ = gui.wuxing ? (ORGAN_TENDENCIES[gui.wuxing] ?? '脏腑参考').replace(/倾向$/u, '') : '';
  const organNote = gui.wuxing ? `官${gui.pos || ''}${gui.branch}·官鬼属${gui.wuxing}(${organ})` : '官鬼未显';
  const childActive = child.kind === 'visible' && (child.line.isChanging || child.line.isHiddenMove);
  const keGui = child.wuxing && gui.wuxing && isKe(child.wuxing, gui.wuxing) ? `子孙${childActive ? '发动' : ''}制鬼` : '子孙';
  const parentTaboo = ctx.activeYaos.some((y) => y.sixRelative === '父母') ? '忌父动防克子孙' : '忌父未动';
  return [
    `- 主轴与病象：${subjectPart}；${organNote}（非医学诊断或超自然归因）`,
    `- 医药与忌神：${keGui}·${compactRelativeTag('子孙', ctx).replace(/^子/u, '子孙')}；${parentTaboo}`,
  ];
}

function buildTravel(ctx: FocusContext): string[] {
  const yima = ctx.dayBranch ? (SANHE_SHENSHA[ctx.dayBranch]?.yima ?? '') : '';
  const yimaHits = yima ? ctx.data.yaosDetail.filter((y) => y.najiaDizhi === yima) : [];
  const yimaNote = yima ? (yimaHits.length
    ? `日马${yima}临${yimaHits.map((y) => `${y.position}${y.isWorld ? '世' : y.isResponse ? '应' : y.sixRelative}${y.isChanging ? '动' : ''}`).join('、')}`
    : `日马${yima}未上卦`) : '驿马未明';
  const blockers = [
    ...ctx.activeYaos.filter((y) => y.sixRelative === '官鬼' || y.sixGod === '白虎').map((y) => `${y.position}${y.sixGod}${y.sixRelative}动`),
    ctx.data.hexagramRelations?.original === '六冲卦' ? '主卦六冲' : '',
    ctx.shi && ctx.ying && isLiuchong(ctx.shi.najiaDizhi, ctx.ying.najiaDizhi) ? '世应六冲' : '',
  ].filter(Boolean);
  return [
    `- 身主与驿马：${describeWorldImpact(ctx)}；${yimaNote}。`,
    `- 车旅与阻滞：车船${formatRelativeBrief('父母', ctx)}；平安${formatRelativeBrief('子孙', ctx)}；${blockers.length ? `阻滞留意${blockers.join('·')}` : '官鬼白虎未动冲'}。`,
  ];
}

function buildLost(ctx: FocusContext): string[] {
  const rel = /(?:证件|身份证|护照|合同|文件|证书|发票|作业|试卷|钥匙|病历|户口|书|本子|卡|票)/u.test(ctx.semanticQuestion) ? '父母' : '妻财';
  const hit = findPrimaryRelative(rel, ctx);
  const scope = hit.pos ? (hit.pos <= 3 ? '内卦(近处/室内)' : '外卦(远处/室外)') : '位置未显';
  const dir = hit.branch ? `${hit.branch}方(${BRANCH_DIRECTIONS[hit.branch] ?? ''})` : '方位待参';
  const palaceDir = `${ctx.data.palace.name}宫(${PALACE_DIRECTIONS[ctx.data.palace.name] ?? ''})`;
  const xuanwu = ctx.data.yaosDetail.filter((y) => y.sixGod === '玄武');
  const guiMovers = ctx.activeYaos.filter((y) => y.sixRelative === '官鬼');
  const triggers = [
    hit.kind === 'hidden' ? '伏神待冲飞或值日透出' : '',
    hit.kind === 'visible' && hit.line.isVoid ? '旬空待出空冲实' : '',
    hit.kind === 'visible' && (hit.line.isRiMu || hit.line.isDongMu || hit.line.isHuaMu) ? '入墓待冲开' : '',
    hit.kind === 'visible' && !hit.line.isChanging && !hit.line.isHiddenMove ? '静待冲动或旺日' : '',
  ].filter(Boolean);
  return [
    `- 失物定位：${formatRelativeBrief(rel, ctx)}；${palaceDir}·${scope}·${dir}。`,
    `- 玄武与寻获：玄武临${xuanwu.map((y) => `${y.position}${y.sixRelative}${y.isChanging ? '动' : ''}`).join('、') || '无'}；官鬼${guiMovers.length ? guiMovers.map((y) => `${y.position}动`).join('、') : '未动'}；${triggers.join('·') || '按用神动变与日辰寻踪'}。`,
  ];
}

function buildLitigation(ctx: FocusContext): string[] {
  const gui = findPrimaryRelative('官鬼', ctx);
  let guiBias = '官鬼裁决待参';
  if (gui.wuxing && ctx.shi && ctx.ying) {
    const toShi = elementRelation(gui.wuxing, ctx.shi.wuxing);
    const toYing = elementRelation(gui.wuxing, ctx.ying.wuxing);
    guiBias = toShi === '生' && toYing !== '生' ? '官鬼生世(利我)'
      : toYing === '生' && toShi !== '生' ? '官鬼生应(利彼)'
      : toShi === '克' && toYing !== '克' ? '官鬼克世(压力在我)'
      : toYing === '克' && toShi !== '克' ? '官鬼克应(制约对方)' : `官鬼${toShi}世·${toYing}应`;
  }
  const godLines = ctx.data.yaosDetail.filter((y) => y.sixGod === '朱雀' || y.sixGod === '白虎')
    .map((y) => `${y.position}${y.sixGod}${y.sixRelative}${y.isChanging ? '动' : ''}`);
  return [
    `- 两造与裁决：${describeWorldImpact(ctx)} vs 应${ctx.ying ? `${ctx.ying.position}${ctx.ying.sixRelative}(${summarizeLineState(ctx.ying, ctx)})` : '未明'}；${worldResponseBrief(ctx)}；${guiBias}。`,
    `- 证据与走向：文书${formatRelativeBrief('父母', ctx)}；${godLines.join('·') || '朱雀白虎静'}；${structureFlags(ctx.data)}。`,
  ];
}

function buildFamily(ctx: FocusContext): string[] {
  const targets = [
    ELDER_RE.test(ctx.semanticQuestion) ? '父母' : '',
    CHILD_RE.test(ctx.semanticQuestion) ? '子孙' : '',
    /(?:兄弟|姐妹|哥哥|姐姐|弟弟|妹妹|手足|亲戚|大舅哥)/u.test(ctx.semanticQuestion) ? '兄弟' : '',
    SPOUSE_RE.test(ctx.semanticQuestion) ? '妻财' : '',
  ].filter(Boolean);
  const relNotes = (targets.length ? targets : ['父母', '子孙']).map((rel) => {
    const hit = findPrimaryRelative(rel, ctx);
    const link = hit.wuxing && ctx.shi ? `(${rel}与世${elementRelation(hit.wuxing, ctx.shi.wuxing)})` : '';
    return `${formatRelativeBrief(rel, ctx)}${link}`;
  });
  return [
    `- 亲缘定位：${relNotes.join('；')}。`,
    `- 世爻联动：${describeWorldImpact(ctx)}；${worldResponseBrief(ctx)}；${structureFlags(ctx.data)}。`,
  ];
}

function buildSocial(ctx: FocusContext): string[] {
  const keyGods = new Set(['青龙', '朱雀', '玄武', '勾陈']);
  const focusGods = ctx.data.yaosDetail
    .filter((y) => keyGods.has(y.sixGod) && (y.isWorld || y.isResponse || y.isChanging || y.isHiddenMove || y.sixRelative === '兄弟'))
    .slice(0, 4).map((y) => `${y.position}${y.sixGod}${y.sixRelative}${y.isChanging ? '动' : ''}`);
  return [
    `- 世应与同辈：${worldResponseBrief(ctx)}；${formatRelativeBrief('兄弟', ctx)}；${formatRelativeBrief('官鬼', ctx)}。`,
    `- 六神心性：${focusGods.join('·') || '四神安静'}（青龙重礼·朱雀口舌·玄武防隐·勾陈滞牵）。`,
  ];
}

function buildDecision(ctx: FocusContext): string[] {
  const moveTrends = ctx.activeYaos.map((y) => {
    const dir = y.changeDirection ?? (y.changeRelations ?? []).find((r) => r === '回头生' || r === '回头克' || r === '回头冲') ?? (y.isChanging ? '动变' : '暗动');
    return `${y.position}${y.sixRelative}${y.najiaDizhi}(${dir})`;
  });
  const struct = structureFlags(ctx.data);
  const stanceHint = ctx.activeYaos.length === 0 ? '静卦宜守中查证'
    : struct.includes('六冲') || struct.includes('反吟') ? '冲/反吟防反复变动'
    : struct.includes('六合') || struct.includes('伏吟') ? '合/伏吟偏稳滞守成' : '随动变趋向权衡进退';
  return [
    `- 双案对照：我方${describeWorldImpact(ctx)} vs 彼方应${ctx.ying ? `${ctx.ying.position}${ctx.ying.sixRelative}(${summarizeLineState(ctx.ying, ctx)})` : '未明'}；${worldResponseBrief(ctx)}。`,
    `- 动变依据：${moveTrends.join('、') || '六爻皆静'}；${struct}（${stanceHint}）。`,
  ];
}

const BUILDERS: Partial<Record<LiuyaoEvidenceTopic, (ctx: FocusContext) => string[]>> = {
  shiye: buildShiye, caifu: buildCaifu, ganqing: buildGanqing, academic: buildAcademic,
  house: buildHouse, guaishen: buildGuaishen, travel: buildTravel, lost: buildLost,
  litigation: buildLitigation, family: buildFamily, social: buildSocial, decision: buildDecision,
};

/** 生成六爻 12 类具体占事的紧凑盘面专轴核验块；general 主题直接返回空串。 */
export function buildLiuyaoTopicFocusBlock(
  data: LiuyaoData, evidence: Evidence, template: LiuyaoEvidenceTopic, question = '',
): string {
  if (template === 'general') return '';
  const builder = BUILDERS[template];
  if (!builder) return '';
  const { isWorld: shi, isResponse: ying, byPosition } = indexLiuyaoLines(data.yaosDetail);
  const semanticQuestion = stripNegatedClauses(stripQuestionBackground(question));
  const lines = builder({ data, evidence, question, semanticQuestion, monthBranch: data.ganzhi.month[1] ?? '', dayBranch: data.ganzhi.day[1] ?? '',
    activeYaos: data.yaosDetail.filter((y) => y.isChanging || y.isHiddenMove), shi, ying, byPosition }).filter(Boolean);
  const multiMap: Partial<Record<LiuyaoEvidenceTopic, readonly string[]>> = {
    caifu: ['妻财', '子孙'],
    shiye: ['官鬼', '父母'],
    ganqing: ['妻财', '官鬼'],
  };
  const multiRels = multiMap[template];
  if (lines.length && multiRels && /(?:兼|和|与|合|带|还是)/u.test(semanticQuestion)) {
    lines.push(`- 多用神协同：${summarizeMultiUsefulLines(data.yaosDetail, multiRels)}`);
  }
  return lines.length ? `【占事专轴核验】\n${lines.join('\n')}` : '';
}
