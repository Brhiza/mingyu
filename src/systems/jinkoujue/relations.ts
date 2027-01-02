import { matchRules } from '../shared/declarative';
import { getElementLifeStage, isLiuhai, SANHE_GROUPS, TIAN_GAN_HE, type HeavenlyStem } from '../ganzhi-foundation';
import { findNearestGanzhiDates, formatNearestGanzhiMatches } from '../shared/ganzhi-date-scan';
import { LU_SHEN, MONTH_TIAN_MA, SANHE_SHENSHA } from '../shared/shensha-tables';
import { EARTHLY_BRANCHES, getBranchIndex, getHistoricalBeijingDateTimeParts, getSolarYmdDaySixtyCycle, isChong, isHe, isKe, isSheng, isXing } from '../calendar';
import type { futureDayReferences } from '../../router-model/relative-day';
import { analyzeFourGreatVoid } from './evidence';
import { getJinkoujueUseMonthState } from './chart';
import type { JinkoujueData } from './types';
import { getJinkouPosition } from './utils';

type VerticalLinkKind = '上生下' | '下生上' | '上克下' | '下克上' | '比和';

function classifyVerticalLink(upperElement: string, lowerElement: string): VerticalLinkKind {
  if (upperElement === lowerElement) return '比和';
  if (isSheng(upperElement, lowerElement)) return '上生下';
  if (isSheng(lowerElement, upperElement)) return '下生上';
  if (isKe(upperElement, lowerElement)) return '上克下';
  return '下克上';
}

export function analyzeJinkoujueRelations(data: JinkoujueData, fourGreatVoid = analyzeFourGreatVoid(data)) {
  const { renYuan, guiShen, jiangShen, diFen } = data.positions;
  const verticalPairs = [
    { upper: renYuan, lower: guiShen },
    { upper: guiShen, lower: jiangShen },
    { upper: jiangShen, lower: diFen },
  ].map(({ upper, lower }) => {
    const kind = classifyVerticalLink(upper.element, lower.element);
    return {
      upper: upper.name,
      lower: lower.name,
      upperElement: upper.element,
      lowerElement: lower.element,
      kind,
      label: `${upper.name}（${upper.element}）↔${lower.name}（${lower.element}）：${kind}`,
    };
  });

  const shengCount = verticalPairs.filter((p) => p.kind === '上生下' || p.kind === '下生上').length;
  const keCount = verticalPairs.filter((p) => p.kind === '上克下' || p.kind === '下克上').length;
  const biCount = verticalPairs.filter((p) => p.kind === '比和').length;
  const mixedDirection = verticalPairs.some(p => p.kind === '上生下') && verticalPairs.some(p => p.kind === '下生上');
  let chainPattern: string;
  if (verticalPairs.every((p) => p.kind === '上生下')) chainPattern = '上生下连环递生（人元递生至地分）';
  else if (verticalPairs.every((p) => p.kind === '下生上')) chainPattern = '下生上连环递生（地分递生至人元）';
  else if (biCount === 3) chainPattern = '四位同气比和';
  else if (keCount === 3) chainPattern = '相邻三段克战';
  else if (keCount === 0) chainPattern = `${mixedDirection ? '上下生向交错' : '相生兼比和'}（生${shengCount}段、比和${biCount}段，无相邻克战）`;
  else if (shengCount === 0) chainPattern = `克战偏重（克${keCount}段${biCount ? `、比和${biCount}段` : ''}，无相邻相生）`;
  else chainPattern = `生克交错（生${shengCount}段、克${keCount}段${biCount ? `、比和${biCount}段` : ''}）`;

  const hostGuestRelation = classifyVerticalLink(renYuan.element, diFen.element);
  const guest = `人元（客，${renYuan.element}）`;
  const host = `地分（主，${diFen.element}）`;
  const hostGuestText = {
    上克下: `${guest}克${host}，客克主`,
    下克上: `${host}克${guest}，主克客`,
    上生下: `${guest}生${host}，客生主`,
    下生上: `${host}生${guest}，主生客`,
    比和: `${guest}与${host}比和`,
  }[hostGuestRelation];
  const innerOuterText = isKe(jiangShen.element, guiShen.element)
    ? `内外制衡：内将神（${jiangShen.element}）克外贵神（${guiShen.element}），属财动·内克外（利主动求财谈判得利）`
    : isKe(guiShen.element, jiangShen.element)
      ? `内外制衡：外贵神（${guiShen.element}）克内将神（${jiangShen.element}），属贼动·外克内（防外部消耗掣肘）`
      : isSheng(jiangShen.element, guiShen.element)
        ? `内外制衡：内将神（${jiangShen.element}）生外贵神（${guiShen.element}）`
        : isSheng(guiShen.element, jiangShen.element)
          ? `内外制衡：外贵神（${guiShen.element}）生内将神（${jiangShen.element}）`
          : `内外制衡：内将神（${jiangShen.element}）与外贵神（${guiShen.element}）比和`;

  const middlePositions = [guiShen, jiangShen];
  const allPositions = [renYuan, ...middlePositions, diFen];
  const usePos = getJinkouPosition(data.positions, data.yinYangUse.usePosition);
  if (!usePos) throw new Error('金口诀发用位与四位资料不符。');
  const others = allPositions.filter((position) => position.name !== usePos.name);
  const influences = (positions: typeof allPositions, element: string, sheng: string, ke: string) => {
    const support: string[] = [];
    const restraint: string[] = [];
    for (const position of positions) {
      const same = position.element === element;
      if (same || isSheng(position.element, element)) {
        support.push(`${position.name}（${position.element}${same ? '比和' : sheng}）`);
      }
      if (isKe(position.element, element)) restraint.push(`${position.name}（${position.element}${ke}）`);
    }
    return [support, restraint] as const;
  };
  const otherHostGuestPositions = [guiShen, jiangShen];
  const [assistGuest, restrainGuest] = influences(otherHostGuestPositions, renYuan.element, '生', '克');
  const [assistHost, restrainHost] = influences(otherHostGuestPositions, diFen.element, '生', '克');
  const [useSupporters, useRestrainers] = influences(others, usePos.element, '生扶', '克制');
  const useStrong = usePos.seasonState === '旺' || usePos.seasonState === '相';
  const { isMonthBreak } = getJinkoujueUseMonthState(usePos, data.ganzhi.month[1]);
  const useLimits = [
    ...usePos.constraints,
    ...(fourGreatVoid.usePositionIsVoid ? [`落四大空亡（${fourGreatVoid.voidElement}）`] : []),
    ...(isMonthBreak ? ['月破'] : []),
    ...(useRestrainers.length ? [`受${useRestrainers.join('、')}`] : []),
  ];
  const voidCondition = usePos.isVoid
    ? useStrong
      ? `用爻${usePos.name}（${usePos.branch}）落日旬空，但月令${usePos.seasonState}（旺相假空，待出空填实）`
      : `用爻${usePos.name}（${usePos.branch}）落日旬空且月令${usePos.seasonState}（休囚落空，受制偏重）`
    : `用爻${usePos.name}不落日旬空，月令${usePos.seasonState}（${useStrong ? '得令旺相' : '失令休囚'}）`;
  const fourGreatVoidCondition = fourGreatVoid.usePositionIsVoid
    ? `用爻${usePos.name}落四大空亡（${fourGreatVoid.voidElement}）`
    : `用爻${usePos.name}不涉四大空亡`;
  const otherVoids = others.filter((p) => p.isVoid).map((p) => `${p.name}（${p.branch}）`);
  const useMovements = data.movements
    .filter((m) => m.from === usePos.name || m.to === usePos.name)
    .map((m) => `${m.name}（${m.trigger}）`);

  const lines = [
    `上下递生与克战链：${chainPattern}；逐段：${verticalPairs.map((p) => p.label).join('；')}。`,
    `主客体用制衡：${hostGuestText}；${innerOuterText}；将神与贵神对干方作用——助客：${assistGuest.join('、') || '无'}，克客：${restrainGuest.join('、') || '无'}；助主：${assistHost.join('、') || '无'}，克主：${restrainHost.join('、') || '无'}。`,
    `用爻旺衰与空亡受制：${voidCondition}；${fourGreatVoidCondition}${otherVoids.length ? `；其余落日旬空位：${otherVoids.join('、')}` : '；其余诸位均不在日旬空'}；课内生扶用爻：${useSupporters.join('、') || '无'}；克制用爻：${useRestrainers.join('、') || '无'}${useMovements.length ? `；涉入动爻：${useMovements.join('、')}` : ''}。`,
  ];

  return {
    verticalPairs,
    chainPattern,
    hostGuestRelation,
    assistGuest,
    restrainGuest,
    assistHost,
    restrainHost,
    usePosition: usePos.name,
    usePos,
    useLimits,
    useStrong,
    useIsVoid: usePos.isVoid,
    useIsFourGreatVoid: fourGreatVoid.usePositionIsVoid,
    useSupporters,
    useRestrainers,
    otherVoids,
    text: lines.join('\n'),
  };
}

const SANHE_ENTRIES = Object.entries(SANHE_GROUPS).map(
  ([bureau, members]) => [members[0] as string, members[1] as string, members[2] as string, bureau.replace('局', '')] as const,
);

export function resolveJinkouTargetDays(timestamp: number, days: ReturnType<typeof futureDayReferences>) {
  return days.map(({ offset, label }) => {
    const parts = getHistoricalBeijingDateTimeParts(timestamp + offset * 86_400_000);
    const dateStr = `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
    const dayGanZhi = getSolarYmdDaySixtyCycle(parts.year, parts.month, parts.day, 12);
    return { label, dateStr, dayGanZhi, dayBranch: dayGanZhi.slice(-1) };
  });
}

export function buildJinkoujueExtendedNotes(
  data: JinkoujueData,
  includeClassics?: boolean,
  targetDays: ReturnType<typeof resolveJinkouTargetDays> = [],
): string {
  const { renYuan, guiShen, jiangShen, diFen } = data.positions;
  const branchPairs = [[guiShen, jiangShen], [jiangShen, diFen], [guiShen, diFen]];
  const seenHalfPairs = new Set<string>();
  const branchInteractions: string[] = [];
  for (const [left, right] of branchPairs) {
    const pair = `${left.name}${left.branch}与${right.name}${right.branch}`;
    const hits = matchRules([left.branch, right.branch] as const, [
      { when: ([a, b]) => a === b, produce: `${left.name}与${right.name}同支（${left.branch}）` },
      { when: ([a, b]) => isHe(a, b), produce: `${pair}六合（主和合牵连）` },
      { when: ([a, b]) => isChong(a, b), produce: `${pair}六冲（主散动变迁）` },
      { when: ([a, b]) => isXing(a, b), produce: `${pair}相刑（主阻滞拧巴）` },
      { when: ([a, b]) => isLiuhai(a, b), produce: `${pair}六害（主暗损拆台）` },
    ]);
    branchInteractions.push(...hits);
    if (left.branch !== right.branch) {
      const unordered = [left.branch, right.branch].sort().join('-');
      if (!seenHalfPairs.has(unordered)) {
        const half = SANHE_ENTRIES.find((g) => g.slice(0, 3).includes(left.branch) && g.slice(0, 3).includes(right.branch));
        if (half) {
          seenHalfPairs.add(unordered);
          branchInteractions.push(`${left.branch}${right.branch}半合${half[3]}局`);
        }
      }
    }
  }

  const dayStem = data.ganzhi.day[0] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const monthBranch = data.ganzhi.month[1] ?? '';
  const chartTs = data.timestamp;
  const tzOffset = data.timezoneOffsetMinutes ?? 480;
  const nearBranchDate = (branch: string) =>
    formatNearestGanzhiMatches(findNearestGanzhiDates(chartTs, {
      branches: [branch],
      timezoneOffsetMinutes: tzOffset,
      ziHourMode: '23:00',
      maxDays: 30,
      limit: 1,
    }));

  const refInteractions: string[] = [];
  for (const pos of [guiShen, jiangShen, diFen]) {
    if (!pos.branch) continue;
    for (const [refLabel, refBranch] of [['月建', monthBranch], ['日支', dayBranch]] as const) {
      if (!refBranch) continue;
      const tags = matchRules([pos.branch, refBranch] as const, [
        { when: ([a, b]) => a === b, produce: '值临' },
        { when: ([a, b]) => isHe(a, b), produce: '六合' },
        { when: ([a, b]) => isChong(a, b), produce: '六冲' },
        { when: ([a, b]) => isXing(a, b), produce: '相刑' },
        { when: ([a, b]) => isLiuhai(a, b), produce: '六害' },
      ]);
      if (pos.branch !== refBranch) {
        const half = SANHE_ENTRIES.find((g) => g.slice(0, 3).includes(pos.branch) && g.slice(0, 3).includes(refBranch));
        if (half) tags.push(`半合${half[3]}局`);
      }
      if (tags.length) refInteractions.push(`${pos.name}${pos.branch}与${refLabel}${refBranch}${tags.join('·')}`);
    }
  }
  const lifeStageItems = [renYuan, guiShen, jiangShen, diFen].map((pos) => {
    const mStage = monthBranch ? getElementLifeStage(pos.element, monthBranch, 'follow-water') : '';
    const dStage = dayBranch ? getElementLifeStage(pos.element, dayBranch, 'follow-water') : '';
    return `${pos.name}${pos.element}(${mStage}/${dStage})`;
  });

  const chartBranches = new Set([guiShen.branch, jiangShen.branch, diFen.branch]);
  for (const [b1, b2, b3, elem] of SANHE_ENTRIES) {
    const missing = [b1, b2, b3].filter(b => !chartBranches.has(b));
    if (missing.length > 1) continue;
    const missingBranch = missing[0];
    const srcs = missingBranch ? [
      ...(missingBranch === monthBranch ? [`月建${monthBranch}`] : []),
      ...targetDays.filter(d => d.dayBranch === missingBranch).map(d => `${d.label}${d.dayGanZhi}`),
    ] : [];
    const nearMissing = missingBranch ? nearBranchDate(missingBranch) : '';
    if (!missingBranch) {
      branchInteractions.push(`${b1}${b2}${b3}三合${elem}局（课内成局）`);
    } else if (srcs.length || nearMissing) {
      const detail = [
        srcs.length ? `课内两支逢${srcs.join('或')}补齐` : `课内缺${missingBranch}`,
        nearMissing ? `最近${nearMissing}` : '',
      ].filter(Boolean).join('，');
      branchInteractions.push(`${b1}${b2}${b3}三合${elem}局（${detail}）`);
    }
  }
  for (const targetDay of targetDays) {
    const voidHits = [guiShen, jiangShen, diFen].filter((p) => p.isVoid && p.branch === targetDay.dayBranch).map((p) => `${p.name}${p.branch}`);
    if (voidHits.length) branchInteractions.push(`${targetDay.label}支${targetDay.dayBranch}填实${voidHits.join('、')}旬空`);
  }

  const monthIdx = getBranchIndex(monthBranch);
  const tianyiBranch = monthIdx >= 0 ? EARTHLY_BRANCHES[(monthIdx + 11) % 12] : '';

  const rawShensha: Array<[string, string | undefined]> = [
    ['日禄', LU_SHEN[dayStem]],
    ['日马', SANHE_SHENSHA[dayBranch]?.yima],
    ['咸池桃花', SANHE_SHENSHA[dayBranch]?.taohua],
    ['华盖', SANHE_SHENSHA[dayBranch]?.huagai],
    ['劫煞', SANHE_SHENSHA[dayBranch]?.jiesha],
    ['月天马', MONTH_TIAN_MA[monthBranch]],
    ['天医', tianyiBranch],
  ];
  const stemHeHits: string[] = [];
  const stemCandidates = [renYuan, guiShen, jiangShen].filter((p) => Boolean(p.stem));
  for (let i = 0; i < stemCandidates.length; i++) {
    for (let j = i + 1; j < stemCandidates.length; j++) {
      const a = stemCandidates[i]!;
      const b = stemCandidates[j]!;
      const he = a.stem ? TIAN_GAN_HE[a.stem as HeavenlyStem] : undefined;
      if (a.stem && b.stem && he?.partner === b.stem) {
        stemHeHits.push(`${a.name}${a.stem}与${b.name}${b.stem}五合化${he.wuxing}(可解克)`);
      }
    }
  }
  const inChartShensha: string[] = [];
  const outChartShensha: string[] = [];
  for (const [label, branch] of rawShensha) {
    if (!branch) continue;
    const hits = [guiShen, jiangShen, diFen].filter((pos) => pos.branch === branch).map((pos) => pos.name);
    if (hits.length) inChartShensha.push(`${label}${branch}［入${hits.join('/')}］`);
    else {
      const near = nearBranchDate(branch);
      outChartShensha.push(`${label}${branch}${near ? `(${near})` : ''}`);
    }
  }

  return [
    data.bihePoem
      ? `五行比合：${data.bihePoem}${includeClassics ? '（《入式歌》按同气多寡参详气势聚散）' : ''}。`
      : '五行比合：四位五行各异，无同气重见。',
    branchInteractions.length ? `四位支系冲合刑：${[...new Set(branchInteractions)].join('；')}。` : '',
    refInteractions.length ? `四位与月日冲合刑：${refInteractions.join('；')}。` : '',
    monthBranch || dayBranch ? `四位十二长生（月${monthBranch || '-'}/日${dayBranch || '-'}）：${lifeStageItems.join('、')}。` : '',
    stemHeHits.length ? `四位天干五合：${stemHeHits.join('；')}。` : '',
    `课内命中神煞：${inChartShensha.length ? inChartShensha.join('、') : '无'}${outChartShensha.length ? `；课外待应神煞：${outChartShensha.join('、')}` : ''}。`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function summarizeJinkoujueActionVerdict(data: JinkoujueData, fourGreatVoid: ReturnType<typeof analyzeFourGreatVoid>): string {
  const rel = analyzeJinkoujueRelations(data, fourGreatVoid);
  const moveNames = data.movements.map((m) => m.name);
  const hostNote = rel.hostGuestRelation === '上生下' ? '客生主'
    : rel.hostGuestRelation === '下生上' ? '主生客'
      : rel.hostGuestRelation === '上克下' ? '客克主(外压)'
        : rel.hostGuestRelation === '下克上' ? '主克客(我占主)' : '主客比和';
  const useState = rel.useLimits.length
    ? `用爻${rel.usePosition}受限（${rel.useLimits.join('、')}）`
    : `用爻${rel.usePosition}月令${rel.usePos.seasonState}`;
  return `动象总断：${moveNames.length ? `触发${moveNames.join('、')}` : '无五动三动'}；${hostNote}；${useState}；${rel.chainPattern}。`;
}
