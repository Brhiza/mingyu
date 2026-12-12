import { getBranchIndex, getBranchWuxing, getSeasonState, getStemWuxing, isChong, isHe, isKe, isSheng, isXing } from '../calendar';
import { EARTHLY_BRANCHES, getElementLifeStage, isLiuhai, isStem } from '../ganzhi-foundation';
import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { LIUREN_RI_DE, LU_SHEN, SANHE_SHENSHA } from '../shared/shensha-tables';
import { getDayStemResidence, isLiurenNoblemanReversed } from './plate';
import ruleData from './prompt-topics.json';
import { liurenSixRelative } from './prompt-verdict';
import type { LiurenData, LiurenPlateItem } from './types';

export type LiurenTopicKey =
  | 'shiye' | 'caifu' | 'ganqing' | 'guaishen' | 'lost' | 'litigation'
  | 'academic' | 'house' | 'travel' | 'family' | 'social' | 'decision';

const BRANCH_DIR: Readonly<Record<string, string>> = {
  子: '正北', 丑: '东北', 寅: '东北', 卯: '正东', 辰: '东南', 巳: '东南',
  午: '正南', 未: '西南', 申: '西南', 酉: '正西', 戌: '西北', 亥: '西北',
};
const TOPIC_LABELS = ruleData.LIUREN_TOPIC_CLASS_GODS as Record<string, { label: string }>;
const EXPLICIT_TOPIC_RULES: ReadonlyArray<[LiurenTopicKey, RegExp]> = [
  ['lost', /(?:失物|遗失|寻人|走失|弄丢|找不到|不见了|落在哪)/u],
  ['litigation', /(?:官非|官司|诉讼|词讼|起诉|仲裁|维权|纠纷|被告|原告|法院|报警)/u],
  ['guaishen', /(?:生病|疾病|健康|身体|看病|就医|手术|体检|康复|痊愈|病情|医药)/u],
  ['academic', /(?:考试|考研|考公|考编|高考|中考|留学|录取|上岸|学业|升学|论文|答辩|成绩)/u],
  ['house', /(?:家宅|搬家|乔迁|买房|卖房|租房|装修|住宅|房子|宅运|阳宅|入住)/u],
  ['travel', /(?:出行|出差|旅游|旅行|远行|出国|自驾|航班|出发|动身|迁移|行程)/u],
  ['family', /(?:父母|爸妈|父亲|母亲|长辈|子女|孩子|儿子|女儿|备孕|怀孕|婆媳|家人|家庭|亲属|手足|兄弟姐妹)/u],
  ['social', /(?:人际|社交|小人|是非|口舌|贵人|朋友|闺蜜|室友|同事关系|拉黑)/u],
  ['ganqing', /(?:感情|婚姻|恋爱|复合|分手|离婚|结婚|对象|伴侣|桃花|正缘|相亲|暗恋|暧昧)/u],
  ['caifu', /(?:求财|财运|财富|赚钱|投资|理财|股票|基金|盈利|亏损|回款|尾款|讨债|借钱|欠款|生意|发财)/u],
  ['shiye', /(?:事业|工作|职场|跳槽|升职|晋升|求职|面试|录用|创业|签单|转行|离职|offer|薪资|薪酬)/iu],
  ['decision', /(?:该不该|要不要|去还是留|选哪|二选一|抉择|做决定|取舍|行动|出手|放弃|坚持)/u],
];

function resolveTopic(question: string): { topic: LiurenTopicKey; gender?: '男' | '女'; hasHealthSecondary: boolean } | null {
  const trimmed = question.trim();
  if (!trimmed) return null;
  const ctx = parseQuestionContext(trimmed);
  const semantic = stripNegatedClauses(ctx.cleanQuestion || trimmed);
  if (!semantic.trim() || isGenericOverviewOnly(semantic)) return null;
  const hasHealthSecondary = ctx.inferredTopic !== 'guaishen' && Boolean(ctx.allTopics?.includes('guaishen'));
  if (ctx.inferredTopic !== 'general') return { topic: ctx.inferredTopic as LiurenTopicKey, gender: ctx.gender, hasHealthSecondary };
  const hit = EXPLICIT_TOPIC_RULES.find(([, re]) => re.test(semantic));
  return hit ? { topic: hit[0], gender: ctx.gender, hasHealthSecondary } : null;
}

function elemPair(fromEl: string, toEl: string): '生' | '被生' | '克' | '被克' | '比和' {
  if (!fromEl || !toEl || fromEl === toEl) return '比和';
  if (isSheng(fromEl, toEl)) return '生';
  if (isSheng(toEl, fromEl)) return '被生';
  return isKe(fromEl, toEl) ? '克' : '被克';
}

function dayRelTag(br: string, dayElem: string): string {
  const r = elemPair(getBranchWuxing(br), dayElem);
  return r === '生' ? '生我' : r === '克' ? '克我' : r === '被生' ? '我生' : r === '被克' ? '我克' : '比和';
}

function pairText(a: string, b: string, aLabel: string, bLabel: string): string {
  const rel = elemPair(getBranchWuxing(a), getBranchWuxing(b));
  const wx = rel === '比和' ? `${aLabel}与${bLabel}比和` : rel === '生' ? `${aLabel}生${bLabel}`
    : rel === '被生' ? `${bLabel}生${aLabel}` : rel === '克' ? `${aLabel}克${bLabel}` : `${bLabel}克${aLabel}`;
  const zhi = [
    a === b ? '同支' : '', isHe(a, b) ? '六合' : '', isChong(a, b) ? '六冲' : '',
    isXing(a, b) ? '相刑' : '', isLiuhai(a, b) ? '六害' : '',
  ].filter(Boolean);
  return zhi.length ? `${wx}（${zhi.join('·')}）` : wx;
}

function buildChartHelper(data: LiurenData) {
  const dayStem = data.ganzhi.day?.[0] ?? '';
  const dayBranch = data.ganzhi.day?.slice(-1) ?? '';
  const monthBranch = data.ganzhi.month?.slice(-1) ?? '';
  const dayElem = dayStem ? getStemWuxing(dayStem) : '';
  const xunKong = data.xunKong ?? [];
  const plateByGod = new Map<string, LiurenPlateItem>(data.heavenlyPlate.map((p) => [p.god, p]));
  const plateByBranch = new Map<string, LiurenPlateItem>(data.heavenlyPlate.map((p) => [p.branch, p]));

  const seasonOf = (br: string) => (br && monthBranch ? getSeasonState(getBranchWuxing(br), monthBranch) : '');
  const isTomb = (br: string, under?: string) => {
    const el = br ? getBranchWuxing(br) : '';
    return Boolean(el && ((under && getElementLifeStage(el, under, 'follow-fire') === '墓')
      || (dayBranch && getElementLifeStage(el, dayBranch, 'follow-fire') === '墓')));
  };
  const isControlled = (br: string, under?: string) => {
    const el = br ? getBranchWuxing(br) : '';
    return Boolean(el && ((under && isKe(getBranchWuxing(under), el))
      || (monthBranch && isKe(getBranchWuxing(monthBranch), el))
      || data.threeTransmissions.some((t) => t.branch !== br && isKe(getBranchWuxing(t.branch), el))));
  };
  const statusTags = (br: string, under?: string, extra = false) => [
    seasonOf(br) ? `月${seasonOf(br)}` : '',
    xunKong.includes(br) ? '旬空' : '',
    monthBranch && isChong(br, monthBranch) ? '月破' : '',
    under && xunKong.includes(under) ? `坐「${under}」空` : '',
    extra && isTomb(br, under) ? '入墓' : '',
    extra && isControlled(br, under) ? '受克' : '',
  ].filter(Boolean).join('·');

  const locateGod = (god: string) => {
    const p = plateByGod.get(god);
    if (!p) return null;
    const trans = data.threeTransmissions.filter((t) => t.god === god).map((t) => t.stage);
    const lessons = data.fourLessons.filter((l) => l.god === god).map((l) => l.name);
    const pos = trans.length ? trans.join('/') : lessons.length ? lessons.join('/') : `临「${p.under}」`;
    const tags = statusTags(p.branch, p.under);
    return { ...p, pos, trans, lessons, tags, text: `${god}「${p.branch}」(${pos}${tags ? `·${tags}` : ''})` };
  };
  const godsText = (names: readonly string[]) => names.map((g) => locateGod(g)?.text).filter(Boolean).join('、');
  const activeGods = (names: readonly string[]) => names.map((g) => locateGod(g))
    .filter((x): x is NonNullable<typeof x> => Boolean(x && (x.trans.length || x.lessons.length))).map((x) => x.text);

  const locateRelative = (rel: string, limit = 2, checkExtra = false) => {
    const inTrans = data.threeTransmissions
      .filter((t) => liurenSixRelative(dayElem, t.wuxing || getBranchWuxing(t.branch)) === rel)
      .map((t) => {
        const tags = statusTags(t.branch, plateByBranch.get(t.branch)?.under, checkExtra);
        return `${t.stage}「${t.branch}」(${t.god}${tags ? `·${tags}` : ''})`;
      });
    if (inTrans.length) return { scope: '入传', items: inTrans, inTrans: true };
    const xunHits = data.threeTransmissions
      .filter((t) => t.xunStem && liurenSixRelative(dayElem, getStemWuxing(t.xunStem)) === rel)
      .map((t) => `${t.stage}遁干${t.xunStem}(「${t.branch}」${t.god})`);
    const inLessons = data.fourLessons
      .filter((l) => liurenSixRelative(dayElem, getBranchWuxing(l.upper)) === rel)
      .map((l) => `${l.name}「${l.upper}」(${l.god}${statusTags(l.upper, l.lower, checkExtra) ? `·${statusTags(l.upper, l.lower, checkExtra)}` : ''})`);
    if (xunHits.length || inLessons.length) {
      return { scope: xunHits.length ? '遁干/四课' : '四课', items: [...xunHits, ...inLessons].slice(0, limit), inTrans: false };
    }
    const onPlate = data.heavenlyPlate
      .filter((p) => liurenSixRelative(dayElem, getBranchWuxing(p.branch)) === rel).slice(0, limit)
      .map((p) => `天盘「${p.branch}」(${p.god}${statusTags(p.branch, p.under, checkExtra) ? `·${statusTags(p.branch, p.under, checkExtra)}` : ''})`);
    return { scope: '天盘隐伏', items: onPlate, inTrans: false };
  };

  const branchHits = (br: string) => {
    const inTrans = data.threeTransmissions.filter((t) => t.branch === br).map((t) => t.stage);
    const inLessons = data.fourLessons.filter((l) => l.upper === br).map((l) => l.name);
    const p = plateByBranch.get(br);
    return {
      inTrans, inLessons, tags: statusTags(br, p?.under),
      place: inTrans.length ? inTrans.join('/') : inLessons.length ? inLessons.join('/') : p ? `临「${p.under}」(${p.god})` : '',
    };
  };

  const deLuSummary = () => {
    const out: string[] = [];
    for (const [label, br] of [['日德', LIUREN_RI_DE[dayStem]], ['日禄', LU_SHEN[dayStem]]] as const) {
      if (!br) continue;
      const h = branchHits(br);
      if (h.inTrans.length || h.inLessons.length || xunKong.includes(br)) out.push(`${label}「${br}」(${h.place}${h.tags ? `·${h.tags}` : ''})`);
    }
    for (const f of (data.shenShaFacts ?? []).filter((s) => s.name === '天德' || s.name === '月德')) {
      let br = f.target;
      if (isStem(br)) { try { br = getDayStemResidence(br); } catch { continue; } }
      const h = branchHits(br);
      if ((h.inTrans.length || h.inLessons.length) && !xunKong.includes(br)) out.push(`${f.name}「${br}」(${h.place})`);
    }
    return [...new Set(out)];
  };

  const [l1, , l3] = data.fourLessons;
  const [chu, , mo] = data.threeTransmissions;
  return {
    dayStem, dayBranch, monthBranch, dayElem, xunKong, l1, l3, chu, mo,
    statusTags, locateGod, godsText, activeGods, locateRelative, branchHits, deLuSummary,
  };
}

type Helper = ReturnType<typeof buildChartHelper>;

function renderTopicLines(topic: LiurenTopicKey, data: LiurenData, question: string, h: Helper, gender?: '男' | '女'): string[] {
  const { dayStem, dayBranch, monthBranch, dayElem, xunKong, l1, l3, chu, mo } = h;
  const ganEl = l1 ? getBranchWuxing(l1.upper) : '';
  const zhiEl = l3 ? getBranchWuxing(l3.upper) : '';
  const title = TOPIC_LABELS[topic]?.label ?? topic;
  const gzPair = l1 && l3 ? pairText(l1.upper, l3.upper, `干上「${l1.upper}」`, `支上「${l3.upper}」`) : '四课未备';

  switch (topic) {
    case 'shiye': {
      const guan = h.locateRelative('官鬼');
      const fu = h.locateRelative('父母');
      const dir = data.noblemanGroundBranch ? (isLiurenNoblemanReversed(data.noblemanGroundBranch) ? '逆行' : '顺行') : '';
      const guanBr = data.threeTransmissions.find((t) => liurenSixRelative(dayElem, getBranchWuxing(t.branch)) === '官鬼')?.branch
        ?? data.fourLessons.find((l) => liurenSixRelative(dayElem, getBranchWuxing(l.upper)) === '官鬼')?.upper
        ?? data.heavenlyPlate.find((p) => liurenSixRelative(dayElem, getBranchWuxing(p.branch)) === '官鬼')?.branch;
      const ganVsGuan = l1 && guanBr ? pairText(l1.upper, guanBr, `干上「${l1.upper}」`, `官星「${guanBr}」`) : '';
      const deLu = h.deLuSummary();
      return [
        `- 专轴（${title}）：官鬼(${guan.scope})见${guan.items.join('、') || '隐伏'}；父母(${fu.scope})见${fu.items.join('、') || '隐伏'}。`,
        `- 权柄与救应：${h.locateGod('贵人')?.text ?? '贵人未列'}${dir ? `[${dir}]` : ''}、${h.godsText(['朱雀', '青龙'])}；${ganVsGuan ? `${ganVsGuan}；` : ''}德禄：${deLu.length ? deLu.join('、') : '未显入课传（平势自力）'}。`,
      ];
    }
    case 'caifu': {
      const cai = h.locateRelative('妻财', 2, true);
      const zi = h.locateRelative('子孙');
      const xiong = h.locateRelative('兄弟');
      const tagCai = (g: string) => {
        const hit = h.locateGod(g);
        return hit ? `${hit.text}${liurenSixRelative(dayElem, getBranchWuxing(hit.branch)) === '妻财' ? '[临财]' : ''}` : '';
      };
      return [
        `- 专轴（${title}）：妻财(${cai.scope})见${cai.items.join('、') || '隐伏'}；${[tagCai('青龙'), tagCai('太常')].filter(Boolean).join('、')}。`,
        `- 生耗与守财：子孙财源(${zi.inTrans ? '入传' : zi.scope})${zi.items[0] ?? '未显'}；兄弟耗财(${xiong.inTrans ? '入传防分夺' : xiong.scope})${xiong.items[0] ?? '未显'}。`,
      ];
    }
    case 'ganqing': {
      const lovePair = l1 && l3 ? pairText(l1.upper, l3.upper, `干上「${l1.upper}」(我/阳)`, `支上「${l3.upper}」(彼/阴)`) : '四课未备';
      const cai = h.locateRelative('妻财');
      const guan = h.locateRelative('官鬼');
      const roleHint = gender === '男' ? '男占重妻财' : gender === '女' ? '女占重官鬼' : '兼察财官';
      const taoHits = [...new Set([SANHE_SHENSHA[dayBranch]?.taohua, SANHE_SHENSHA[monthBranch]?.taohua].filter(Boolean))].map((br) => {
        const th = h.branchHits(br!);
        return `桃花「${br}」(${th.place || '课外'}${th.tags ? `·${th.tags}` : ''})`;
      });
      return [
        `- 专轴（${title}）：${lovePair}；${h.godsText(['六合', '天后'])}。`,
        `- 情缘信号（${roleHint}）：妻财(${cai.inTrans ? '入传' : cai.scope})${cai.items[0] ?? '隐'}、官鬼(${guan.inTrans ? '入传' : guan.scope})${guan.items[0] ?? '隐'}；${taoHits.join('、') || '桃花未见'}。`,
      ];
    }
    case 'guaishen': {
      const guan = h.locateRelative('官鬼');
      const zi = h.locateRelative('子孙');
      const mIdx = getBranchIndex(monthBranch);
      const tianyiBr = mIdx >= 0 ? EARTHLY_BRANCHES[(mIdx + 11) % 12] : '';
      const tyHit = tianyiBr ? h.branchHits(tianyiBr) : null;
      return [
        `- 专轴（${title}）：病机官鬼(${guan.scope})${guan.items[0] ?? '隐'}，${h.locateGod('白虎')?.text ?? ''}；子孙医药(${zi.inTrans ? '入传有救' : zi.scope})${zi.items[0] ?? '未入传'}。`,
        `- 调养定位：天医「${tianyiBr || '?'}」(${tyHit?.place || '盘外'}${tyHit?.tags ? `·${tyHit.tags}` : ''})；干上「${l1?.upper ?? '?'}」(${l1 ? h.statusTags(l1.upper, l1.lower) || '平' : '平'})（传统象意仅供参考，不做医疗诊断）。`,
      ];
    }
    case 'lost': {
      const xuwu = h.locateGod('玄武');
      const targetRel = /(?:证件|合同|文件|文书|书信|护照|身份证|档案)/u.test(question) ? '父母' : '妻财';
      const target = h.locateRelative(targetRel, 2, true);
      const dirText = xuwu ? `天盘「${xuwu.branch}」(${BRANCH_DIR[xuwu.branch] ?? ''})临地盘「${xuwu.under}」(${BRANCH_DIR[xuwu.under] ?? ''})` : '玄武未列';
      const yima = SANHE_SHENSHA[dayBranch]?.yima;
      const moToDay = Boolean(mo && dayBranch && (mo.branch === dayBranch || isHe(mo.branch, dayBranch) || isSheng(getBranchWuxing(mo.branch), dayElem)));
      const moOut = Boolean((yima && data.threeTransmissions.some((t) => t.branch === yima)) || data.transmissionPattern === '反吟' || (mo && dayBranch && isChong(mo.branch, dayBranch)));
      const tend = data.transmissionPattern === '伏吟' || moToDay ? '偏内聚（宜室内或原处近寻）'
        : moOut ? '偏外散（防流转外出，须速追寻）' : '动静互参（依玄武与末传方位排查）';
      return [
        `- 专轴（${title}）：玄武落${dirText}${xuwu?.tags ? `(${xuwu.tags})` : ''}；${targetRel}用神(${target.scope})${target.items[0] ?? '隐'}。`,
        `- 聚散倾向：初传「${chu?.branch ?? '?'}」至末传「${mo?.branch ?? '?'}」${tend}。`,
      ];
    }
    case 'litigation': {
      const l1State = l1 ? h.statusTags(l1.upper, l1.lower) || '平' : '平';
      const l3State = l3 ? h.statusTags(l3.upper, l3.lower) || '平' : '平';
      const courtPair = l1 && l3 ? pairText(l1.upper, l3.upper, `干上「${l1.upper}」(我/原告·${l1State})`, `支上「${l3.upper}」(彼/被告·${l3State})`) : '';
      const gui = h.locateGod('贵人');
      const guiEl = gui ? getBranchWuxing(gui.branch) : '';
      const bias = !gui ? '贵人未列'
        : gui.lessons.some((n) => n === '一课' || n === '二课') || isSheng(guiEl, dayElem) ? '贵人偏助干方(我)'
        : gui.lessons.some((n) => n === '三课' || n === '四课') || (zhiEl && isSheng(guiEl, zhiEl)) ? '贵人偏助支方(彼)'
        : '贵人居中待引';
      return [
        `- 专轴（${title}）：${courtPair}；${gui?.text ?? ''}（${bias}）。`,
        `- 讼象神将：${h.locateGod('朱雀')?.text ?? ''}（词讼）、${h.locateGod('勾陈')?.text ?? ''}（缠讼）、${h.locateGod('白虎')?.text ?? ''}（刑责压力）。`,
      ];
    }
    case 'academic': {
      const fu = h.locateRelative('父母');
      const guan = h.locateRelative('官鬼');
      const ganSupport = ganEl ? (isSheng(ganEl, dayElem) || ganEl === dayElem ? '干上生扶日干' : isKe(ganEl, dayElem) ? '干上克日干须抗压' : '干上泄气宜蓄力') : '';
      const luBr = LU_SHEN[dayStem];
      const luHit = luBr ? h.branchHits(luBr) : null;
      return [
        `- 专轴（${title}）：父母文书(${fu.scope})${fu.items[0] ?? '隐'}；官鬼名次(${guan.scope})${guan.items[0] ?? '隐'}。`,
        `- 助力核验：${h.godsText(['朱雀', '贵人', '太常'])}；${ganSupport}${luBr ? `，日禄「${luBr}」(${luHit?.place || '课外'}${luHit?.tags ? `·${luHit.tags}` : ''})` : ''}。`,
      ];
    }
    case 'house': {
      const houseRel = ganEl && zhiEl && l1 && l3 ? (() => {
        const r = elemPair(zhiEl, ganEl);
        const tag = r === '生' ? '宅生人（聚气安居）' : r === '被生' ? '人生宅（主耗泄操心）' : r === '克' ? '宅克人（防压抑不适）' : r === '被克' ? '人克宅（操劳整修）' : '人宅比和（平稳）';
        return `${pairText(l1.upper, l3.upper, `干上「${l1.upper}」(人)`, `支上「${l3.upper}」(宅)`)}→${tag}`;
      })() : '';
      const lessonVoids = data.fourLessons.filter((l) => xunKong.includes(l.upper)).map((l) => `${l.name}「${l.upper}」`);
      return [
        `- 专轴（${title}）：${houseRel}；四课旬空：${lessonVoids.length ? lessonVoids.join('、') : '四课不空'}。`,
        `- 宅神照临：${h.godsText(['太常', '青龙', '白虎', '螣蛇'])}。`,
      ];
    }
    case 'travel': {
      const horses = [...new Set([SANHE_SHENSHA[dayBranch]?.yima, SANHE_SHENSHA[monthBranch]?.yima].filter(Boolean))].map((br) => {
        const hh = h.branchHits(br!);
        return `驿马「${br}」(${hh.inTrans.length ? `入${hh.inTrans.join('/')}` : hh.place || '未入传'}${hh.tags ? `·${hh.tags}` : ''})`;
      });
      const moveDesc = data.transmissionPattern === '伏吟' ? '伏吟主静守滞留' : data.transmissionPattern === '反吟' ? '反吟主奔波折返'
        : l1 && dayBranch && isChong(l1.upper, dayBranch) ? `干上「${l1.upper}」冲日支主动身` : l1 ? `干上「${l1.upper}」(${l1.god})` : '';
      const blocks = h.activeGods(['白虎', '玄武', '勾陈']);
      const trend = chu && mo ? `初「${chu.branch}」→末「${mo.branch}」${mo.isVoid || (monthBranch && isChong(mo.branch, monthBranch)) ? '末传空破防阻滞' : '末传落势尚可'}` : '';
      return [
        `- 专轴（${title}）：${horses.join('、') || '驿马未列'}；${moveDesc}。`,
        `- 沿途阻滞与趋势：${blocks.length ? blocks.join('、') : '虎玄勾未入课传'}；${trend}。`,
      ];
    }
    case 'family': {
      const targetRel = /(?:子女|孩子|儿子|女儿|备孕|怀孕|育儿|亲子)/u.test(question) ? '子孙'
        : /(?:哥|姐|弟|妹|手足|同胞|兄弟)/u.test(question) ? '兄弟'
        : /(?:配偶|伴侣|夫妻|爱人|老公|老婆)/u.test(question) ? '妻财' : '父母';
      const relInfo = h.locateRelative(targetRel);
      return [
        `- 专轴（${title}·重${targetRel}）：${targetRel}(${relInfo.scope})${relInfo.items.join('、') || '隐伏'}；${gzPair}。`,
        `- 家门和合：${h.godsText(['六合', '太常'])}。`,
      ];
    }
    case 'social': {
      const friction = h.activeGods(['勾陈', '玄武', '朱雀']);
      return [
        `- 专轴（${title}）：${gzPair}；助力见${h.godsText(['六合', '贵人'])}。`,
        `- 摩擦排查：${friction.length ? `${friction.join('、')}入课传，防口舌牵扯或虚实落差` : '勾玄朱未入课传（是非偏轻）'}。`,
      ];
    }
    case 'decision': {
      const chuTag = chu && dayElem ? dayRelTag(chu.branch, dayElem) : '比和';
      const moTag = mo && dayElem ? dayRelTag(mo.branch, dayElem) : '比和';
      const chuGood = (chuTag === '生我' || chuTag === '比和') && !chu?.isVoid;
      const moGood = (moTag === '生我' || moTag === '比和') && !mo?.isVoid;
      const arc = chu?.isVoid || mo?.isVoid ? '传见旬空（宜先核实条件、待出空填实再决）'
        : chuGood && moGood ? '全程顺生（利果断推进）' : !chuGood && moGood ? '先难后易（宜稳步蓄势、忌急功近利）'
        : chuGood && !moGood ? '初利末阻（防虎头蛇尾，须预留收口）' : '初末偏耗克（宜审慎守成、另寻破局点）';
      const patHint = data.transmissionPattern === '伏吟' ? '伏吟课体（宜静不宜动）'
        : data.transmissionPattern === '反吟' ? '反吟课体（防反复生变）'
        : data.transmissionRule?.includes('涉害') ? '涉害取传（多端牵涉，宜先清障碍）' : `${data.transmissionRule ?? '常规取传'}（按三传缓急落地）`;
      return [
        `- 专轴（${title}）：初「${chu?.branch ?? '?'}」(${chuTag})→末「${mo?.branch ?? '?'}」(${moTag})：${arc}。`,
        `- 主客与课体：主干上「${l1?.upper ?? '?'}」(${l1 ? h.statusTags(l1.upper, l1.lower) || '平' : ''}) vs 客支上「${l3?.upper ?? '?'}」(${l3 ? h.statusTags(l3.upper, l3.lower) || '平' : ''})；${patHint}；${h.godsText(['贵人', '青龙', '白虎'])}。`,
      ];
    }
  }
}

export function buildLiurenTopicFocusBlock(data: LiurenData, question: string): string {
  const resolved = resolveTopic(question);
  if (!resolved || !data.fourLessons?.length || !data.threeTransmissions?.length || !data.heavenlyPlate?.length) return '';
  const semanticQ = stripNegatedClauses(stripQuestionBackground(question));
  const lines = renderTopicLines(resolved.topic, data, semanticQ, buildChartHelper(data), resolved.gender);
  if (!lines.length) return '';
  if (resolved.hasHealthSecondary && resolved.topic !== 'guaishen') {
    lines.push('- 医疗边界：大六壬仅作传统推演参考，非医疗诊断，身体不适请及时就医。');
  }
  return ['【六壬占事专轴】', ...lines].join('\n');
}
