import { inputError } from '../../core/domain-error-base';
import { isKe, isSheng } from '../calendar';
import {
  deriveDaYouNianChain,
  resolveBazhaiGua,
  type BazhaiStarLabel,
  type DaYouNianStep,
  type ResolvedBazhaiGua,
} from './dayounian';

export type ElementInteractionKind = '比和' | '相生（前生后）' | '相生（后生前）' | '相克（前克后）' | '相克（后克前）';

export interface YangZhaiSanYaoInput {
  /** 大门（或入户门）所在方位、八卦或二十四山。 */
  door: string;
  /** 主房/主卧所在方位、八卦或二十四山。 */
  master: string;
  /** 灶座/厨房所在方位、八卦或二十四山。 */
  stove: string;
  /** 可选：灶口朝向（点火操作面向之方位/八卦/二十四山）。 */
  stoveFacing?: string;
  /** 可选：住宅坐山或宅卦（用于比对静宅《八宅明镜》坐山与《阳宅三要》门起游年）。 */
  house?: string;
  /** 可选：宅主命卦（八卦）。 */
  mingGua?: string;
}

export interface ElementPairRelation {
  fromLabel: string;
  fromElement: string;
  toLabel: string;
  toElement: string;
  kind: ElementInteractionKind;
  isHarmonious: boolean;
  clearanceElement: string | null;
  summary: string;
}

export interface SanYaoPairEvaluation {
  baseRole: '门' | '主';
  targetRole: '主' | '灶';
  youNian: DaYouNianStep;
  elementRelation: ElementPairRelation;
  sameGroup: boolean;
  /** 对灶座而言，压门/压主之凶方为合用（压凶）；对主房而言，得门之吉星为合用。 */
  favorableInSanYao: boolean;
  summary: string;
}

export interface SanYaoTabooFlag {
  code: 'FIRE_BURNS_HEAVEN_GATE' | 'FIRE_OVERCOMES_DUI_METAL' | 'WATER_FIRE_CLASH' | 'DOOR_MASTER_IN_CHALLENGE' | 'DOOR_MASTER_CLASH' | 'STOVE_PRESSES_LUCKY' | 'EAST_WEST_MIXED';
  title: string;
  severity: '高危' | '警戒';
  detail: string;
  remedy: string;
}

const CLEARANCE_BY_CLASH: Record<string, { element: string; hint: string }> = {
  '木-土': { element: '火', hint: '以红/暖光火气通关（木生火、火生土）' },
  '土-木': { element: '火', hint: '以红/暖光火气通关（木生火、火生土）' },
  '火-金': { element: '土', hint: '以陶瓷/米黄土气通关（火生土、土生金）' },
  '金-火': { element: '土', hint: '以陶瓷/米黄土气通关（火生土、土生金）' },
  '土-水': { element: '金', hint: '以金属/素白金气通关（土生金、金生水）' },
  '水-土': { element: '金', hint: '以金属/素白金气通关（土生金、金生水）' },
  '金-木': { element: '水', hint: '以静水/黑蓝水气通关（金生水、水生木）' },
  '木-金': { element: '水', hint: '以静水/黑蓝水气通关（金生水、水生木）' },
  '水-火': { element: '木', hint: '以绿植/木质木气通关（水生木、木生火）' },
  '火-水': { element: '木', hint: '以绿植/木质木气通关（水生木、木生火）' },
};

const LUCKY_STARS: ReadonlySet<BazhaiStarLabel> = new Set(['生气', '延年', '天医', '伏位']);
const STRONG_LUCKY_STARS: ReadonlySet<BazhaiStarLabel> = new Set(['生气', '延年', '天医']);

function comparePairElements(
  fromLabel: string,
  fromElement: string,
  toLabel: string,
  toElement: string,
): ElementPairRelation {
  if (fromElement === toElement) {
    return {
      fromLabel, fromElement, toLabel, toElement,
      kind: '比和',
      isHarmonious: true,
      clearanceElement: null,
      summary: `${fromLabel}(${fromElement})与${toLabel}(${toElement})五行比和`,
    };
  }
  if (isSheng(fromElement, toElement)) {
    return {
      fromLabel, fromElement, toLabel, toElement,
      kind: '相生（前生后）',
      isHarmonious: true,
      clearanceElement: null,
      summary: `${fromLabel}(${fromElement})生${toLabel}(${toElement})`,
    };
  }
  if (isSheng(toElement, fromElement)) {
    return {
      fromLabel, fromElement, toLabel, toElement,
      kind: '相生（后生前）',
      isHarmonious: true,
      clearanceElement: null,
      summary: `${toLabel}(${toElement})生${fromLabel}(${fromElement})`,
    };
  }
  const clashMeta = CLEARANCE_BY_CLASH[`${fromElement}-${toElement}`];
  const forwardKe = isKe(fromElement, toElement);
  return {
    fromLabel, fromElement, toLabel, toElement,
    kind: forwardKe ? '相克（前克后）' : '相克（后克前）',
    isHarmonious: false,
    clearanceElement: clashMeta?.element ?? null,
    summary: forwardKe
      ? `${fromLabel}(${fromElement})克${toLabel}(${toElement})`
      : `${toLabel}(${toElement})克${fromLabel}(${fromElement})`,
  };
}

function classifyGroupConsistency(door: ResolvedBazhaiGua, master: ResolvedBazhaiGua, stove: ResolvedBazhaiGua) {
  if (door.group === master.group && master.group === stove.group) {
    return `三要纯清（全${door.group}）` as const;
  }
  if (door.group === master.group) return '门主同组灶异组' as const;
  if (door.group === stove.group) return '门灶同组主异组' as const;
  return '主灶同组门异组' as const;
}

/** 《阳宅三要》（赵九峰）结构化底层分析：门起大游年配主、主灶及门灶生克、灶口向吉与经典三要忌讳。 */
export function analyzeYangZhaiSanYao(input: YangZhaiSanYaoInput) {
  if (!input || !input.door || !input.master || !input.stove) {
    throw inputError('阳宅三要分析须提供门、主、灶三项方位或卦名。', 'house');
  }
  const door = resolveBazhaiGua(input.door);
  const master = resolveBazhaiGua(input.master);
  const stove = resolveBazhaiGua(input.stove);
  const stoveFacing = input.stoveFacing ? resolveBazhaiGua(input.stoveFacing) : null;
  const house = input.house ? resolveBazhaiGua(input.house) : null;
  const ming = input.mingGua ? resolveBazhaiGua(input.mingGua) : null;

  const doorChain = deriveDaYouNianChain(door.gua);
  const masterChain = deriveDaYouNianChain(master.gua);
  const houseChain = house ? deriveDaYouNianChain(house.gua) : null;
  const mingChain = ming ? deriveDaYouNianChain(ming.gua) : null;

  const d2mStar = doorChain.palaceMap[master.gua];
  const d2mElem = comparePairElements('门宫', door.element, '主宫', master.element);
  const doorToMaster: SanYaoPairEvaluation = {
    baseRole: '门',
    targetRole: '主',
    youNian: d2mStar,
    elementRelation: d2mElem,
    sameGroup: door.group === master.group,
    favorableInSanYao: LUCKY_STARS.has(d2mStar.label) && d2mElem.isHarmonious,
    summary: `门(${door.gua}/${door.direction})翻至主(${master.gua}/${master.direction})得「${d2mStar.label}·${d2mStar.starName}」（${d2mStar.luck}，${d2mStar.starPalaceRelation}）；${d2mElem.summary}`,
  };

  const d2sStar = doorChain.palaceMap[stove.gua];
  const d2sElem = comparePairElements('门宫', door.element, '灶宫', stove.element);
  const doorToStove: SanYaoPairEvaluation = {
    baseRole: '门',
    targetRole: '灶',
    youNian: d2sStar,
    elementRelation: d2sElem,
    sameGroup: door.group === stove.group,
    favorableInSanYao: !LUCKY_STARS.has(d2sStar.label),
    summary: `门(${door.gua})翻至灶座(${stove.gua}/${stove.direction})落「${d2sStar.label}·${d2sStar.starName}」（${!LUCKY_STARS.has(d2sStar.label) ? '压门之凶方合宜' : '灶压门之吉方泄气'}）；${d2sElem.summary}`,
  };

  const m2sStar = masterChain.palaceMap[stove.gua];
  const m2sElem = comparePairElements('主宫', master.element, '灶宫', stove.element);
  const masterToStove: SanYaoPairEvaluation = {
    baseRole: '主',
    targetRole: '灶',
    youNian: m2sStar,
    elementRelation: m2sElem,
    sameGroup: master.group === stove.group,
    // 灶座重「坐凶压凶」：对主房而言落凶星即合压凶，不再要求宫位五行与主宫相生比和（否则震/巽木主在西四金土宫数学恒假）。
    favorableInSanYao: !LUCKY_STARS.has(m2sStar.label),
    summary: `主(${master.gua})翻至灶座(${stove.gua})落「${m2sStar.label}·${m2sStar.starName}」（${!LUCKY_STARS.has(m2sStar.label) ? '压主之凶方合宜' : '压主之吉方'}）；${m2sElem.summary}`,
  };

  const stoveFacingRank: Record<BazhaiStarLabel, number> = { 生气: 4, 延年: 3, 天医: 2, 伏位: 1, 祸害: 0, 六煞: 0, 五鬼: 0, 绝命: 0 };
  const allFacingCandidates = (['坎', '艮', '震', '巽', '离', '坤', '兑', '乾'] as const).map((gua) => {
    const resolved = resolveBazhaiGua(gua);
    const doorStar = doorChain.palaceMap[gua].label;
    const masterStar = masterChain.palaceMap[gua].label;
    const mingStar = mingChain?.palaceMap[gua].label ?? null;
    const hits = Number(LUCKY_STARS.has(doorStar)) + Number(LUCKY_STARS.has(masterStar)) + (mingStar ? Number(LUCKY_STARS.has(mingStar)) : 0);
    const needed = mingStar ? 3 : 2;
    const weight = stoveFacingRank[doorStar] + stoveFacingRank[masterStar] + (mingStar ? stoveFacingRank[mingStar] : 0);
    return { gua, direction: resolved.direction, doorStar, masterStar, mingStar, hits, needed, weight };
  });
  const commonLucky = allFacingCandidates.filter((c) => c.hits === c.needed).sort((a, b) => b.weight - a.weight);
  const partialLucky = allFacingCandidates.filter((c) => c.hits > 0 && c.hits < c.needed).sort((a, b) => b.hits - a.hits || b.weight - a.weight);
  const allAvoid = allFacingCandidates.filter((c) => c.hits === 0);
  const fmtFacing = (c: typeof allFacingCandidates[number]) =>
    `${c.direction}(${c.gua}:门${c.doorStar}/主${c.masterStar}${c.mingStar ? `/命${c.mingStar}` : ''})`;
  const allowedStoveFacings = {
    commonLucky,
    partialLucky,
    allAvoid,
    summary: commonLucky.length
      ? `允许向吉方位（交集）：${commonLucky.map(fmtFacing).join('、')}`
      : partialLucky.length
        ? `无全交集向吉方，次优并集：${partialLucky.slice(0, 3).map(fmtFacing).join('、')}`
        : '无门/主/命任一方游年吉向',
  };

  const stoveMouth = stoveFacing
    ? (() => {
        const fromDoor = doorChain.palaceMap[stoveFacing.gua];
        const fromMaster = masterChain.palaceMap[stoveFacing.gua];
        const fromMing = mingChain?.palaceMap[stoveFacing.gua] ?? null;
        const facesLucky = LUCKY_STARS.has(fromDoor.label) || LUCKY_STARS.has(fromMaster.label) || (fromMing ? LUCKY_STARS.has(fromMing.label) : false);
        return {
          facing: stoveFacing,
          fromDoorStar: fromDoor.label,
          fromMasterStar: fromMaster.label,
          fromMingStar: fromMing?.label ?? null,
          facesLucky,
          summary: `灶口朝${stoveFacing.direction}(${stoveFacing.gua}宫)：门游年「${fromDoor.label}」、主游年「${fromMaster.label}」${fromMing ? `、命游年「${fromMing.label}」` : ''}（${facesLucky ? '合灶口向吉' : '灶口向凶，宜调向'}）`,
        };
      })()
    : null;

  const groupConsistency = classifyGroupConsistency(door, master, stove);
  const isPureSameGroup = door.group === master.group && master.group === stove.group;
  const houseStoveStar = houseChain?.palaceMap[stove.gua].label;
  const schoolCalibers = {
    sanYaoSameGroup: {
      matched: isPureSameGroup,
      verdict: isPureSameGroup ? '合三要同组纯清' : '未成三要纯清',
      note: isPureSameGroup
        ? `门、主、灶同属${door.group}，按《阳宅三要》同组一气法论纯清，不因灶落同组吉星作降格忌讳。`
        : `当前为${groupConsistency}，未成三要同组纯清。`,
    },
    bazhaiSuppressEvil: {
      doorPressesEvil: !LUCKY_STARS.has(d2sStar.label),
      masterPressesEvil: !LUCKY_STARS.has(m2sStar.label),
      housePressesEvil: houseStoveStar ? !LUCKY_STARS.has(houseStoveStar) : null,
      note: !LUCKY_STARS.has(d2sStar.label)
        ? `灶落门游年「${d2sStar.label}」凶方，合八宅压凶法。`
        : `灶落门游年「${d2sStar.label}」${houseStoveStar && STRONG_LUCKY_STARS.has(houseStoveStar) ? `（宅游年「${houseStoveStar}」）` : ''}吉方，若采八宅压凶法须另注泄吉（宜灶口向吉）。`,
    },
  };
  const taboos: SanYaoTabooFlag[] = [];

  if (stove.gua === '乾') {
    taboos.push({
      code: 'FIRE_BURNS_HEAVEN_GATE',
      title: '灶落乾宫（火烧天门）',
      severity: '高危',
      detail: '乾为老父天门金位，灶火克乾金，最易伤长辈尊长肺首与家运权威。',
      remedy: '宜移灶避乾宫；无法改移时以陶瓷土器、黄/米色调泄火生金，重排烟降燥。',
    });
  }
  if (stove.gua === '兑') {
    taboos.push({
      code: 'FIRE_OVERCOMES_DUI_METAL',
      title: '灶落兑宫（火克兑金）',
      severity: '警戒',
      detail: '兑为少女金位，阳灶火性克金，须防口舌、咽肺燥热与少女性情压抑。',
      remedy: '宜用陶瓷土质或米黄台面泄火生金，或改灶口朝向门/命吉方。',
    });
  }
  if ((door.gua === '坎' && stove.gua === '离') || (master.gua === '坎' && stove.gua === '离') || (door.gua === '离' && stove.gua === '坎') || (master.gua === '离' && stove.gua === '坎')) {
    taboos.push({
      code: 'WATER_FIRE_CLASH',
      title: '水火相射（坎离直冲）',
      severity: '警戒',
      detail: '门/主属坎水而灶居离火（或门离灶坎），水火相冲易致心肾、脾胃与家人躁郁。',
      remedy: '以绿植木气（水生木、木生火）在门灶动线之间温和通关。',
    });
  }
  if (!LUCKY_STARS.has(d2mStar.label)) {
    taboos.push({
      code: 'DOOR_MASTER_IN_CHALLENGE',
      title: `门主游年犯「${d2mStar.label}」`,
      severity: d2mStar.label === '绝命' || d2mStar.label === '五鬼' ? '高危' : '警戒',
      detail: `《阳宅三要》重门主相配，现门(${door.gua})翻主(${master.gua})得${d2mStar.label}凶星。`,
      remedy: '若入户门不可改，可于室内调整主卧房门朝向（小太极）或改用门主同组吉方作主卧。',
    });
  }
  if (!d2mElem.isHarmonious) {
    const clashHint = CLEARANCE_BY_CLASH[`${door.element}-${master.element}`];
    taboos.push({
      code: 'DOOR_MASTER_CLASH',
      title: `门主宫位五行相克（${d2mElem.summary}）`,
      severity: '警戒',
      detail: '大门宫位与主房宫位五行相战，主气口与静室难以顺承相生。',
      remedy: clashHint ? `于门厅玄关或主卧门区${clashHint.hint}。` : '以通关五行软装调和门主气场。',
    });
  }
  // 三要同组纯清局灶必落同组吉方，按「三要同组法」不作降格忌讳，仅于口径字段中对照八宅压凶法。
  if (!isPureSameGroup && (STRONG_LUCKY_STARS.has(d2sStar.label) || (houseStoveStar && STRONG_LUCKY_STARS.has(houseStoveStar)))) {
    taboos.push({
      code: 'STOVE_PRESSES_LUCKY',
      title: '灶座压吉方（泄耗吉神）',
      severity: '警戒',
      detail: `灶宜压凶不宜压吉，现灶落${STRONG_LUCKY_STARS.has(d2sStar.label) ? `门游年「${d2sStar.label}」` : ''}${houseStoveStar && STRONG_LUCKY_STARS.has(houseStoveStar) ? `宅游年「${houseStoveStar}」` : ''}吉方。`,
      remedy: '保持灶台洁净通风，并将灶口/主要操作面朝向生气、延年或天医吉方以引吉补偏。',
    });
  }
  if (door.group !== master.group) {
    taboos.push({
      code: 'EAST_WEST_MIXED',
      title: `门主东西四混杂（${door.gua}${door.group}门配${master.gua}${master.group}主）`,
      severity: '警戒',
      detail: '门主分属东四、西四两组，易现气场各行其是。',
      remedy: '外门从宅气，室内卧室与床头朝向另依居住人命卦四吉方补足。',
    });
  }

  const clashes = [d2mElem, d2sElem, m2sElem].filter((rel) => !rel.isHarmonious);
  const elementChain = {
    sequence: [door.element, master.element, stove.element] as const,
    doorToMaster: d2mElem,
    doorToStove: d2sElem,
    masterToStove: m2sElem,
    isContinuousSheng: isSheng(door.element, master.element) && isSheng(master.element, stove.element),
    clashes: clashes.map((c) => ({
      pair: `${c.fromLabel}↔${c.toLabel}`,
      relation: c.summary,
      clearanceElement: c.clearanceElement,
      remedy: CLEARANCE_BY_CLASH[`${c.fromElement}-${c.toElement}`]?.hint ?? '温和五行通关',
    })),
  };

  const favorableFactors: string[] = [];
  if (LUCKY_STARS.has(d2mStar.label)) favorableFactors.push(`门主得「${d2mStar.label}」吉星`);
  if (d2mElem.isHarmonious) favorableFactors.push(d2mElem.summary);
  if (!LUCKY_STARS.has(d2sStar.label) && stove.gua !== '乾' && stove.gua !== '兑') {
    favorableFactors.push(`灶座压门之「${d2sStar.label}」凶方且避开乾兑金位`);
  }
  if (stoveMouth?.facesLucky) favorableFactors.push('灶口朝向吉方');
  if (elementChain.isContinuousSheng) favorableFactors.push(`门→主→灶（${elementChain.sequence.join('→')}）连环相生`);
  if (groupConsistency.startsWith('三要纯清')) favorableFactors.push(groupConsistency);

  const highRiskCount = taboos.filter((t) => t.severity === '高危').length;
  const level: '上吉' | '中平' | '凶' = highRiskCount > 0 || !LUCKY_STARS.has(d2mStar.label)
    ? '凶'
    : taboos.length === 0
      ? '上吉'
      : '中平';

  const riskFactors = taboos.map((t) => `${t.title}（${t.severity}）`);
  const remedies = [...new Set(taboos.map((t) => t.remedy))];

  return {
    positions: { door, master, stove, stoveFacing, house, ming },
    doorToMaster,
    doorToStove,
    masterToStove,
    allowedStoveFacings,
    stoveMouth,
    houseContext: houseChain ? {
      houseGua: house!.gua,
      doorStar: houseChain.palaceMap[door.gua].label,
      masterStar: houseChain.palaceMap[master.gua].label,
      stoveStar: houseChain.palaceMap[stove.gua].label,
    } : null,
    mingContext: mingChain ? {
      mingGua: ming!.gua,
      doorStar: mingChain.palaceMap[door.gua].label,
      masterStar: mingChain.palaceMap[master.gua].label,
      stoveStar: mingChain.palaceMap[stove.gua].label,
    } : null,
    groupConsistency,
    schoolCalibers,
    elementChain,
    taboos,
    verdict: {
      level,
      favorableFactors,
      riskFactors,
      remedies,
      summary: `阳宅三要定格「${level}」（${groupConsistency}）：${doorToMaster.summary}；${doorToStove.summary}${stoveMouth ? `；${stoveMouth.summary}` : ''}${isPureSameGroup ? '；口径对照：三要同组法论纯清，八宅压凶法另注灶居吉方（宜灶口向吉调和）' : ''}。`,
    },
  };
}
