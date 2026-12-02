import { normalizeZiweiRules } from './ziwei/index';
import type { z } from 'zod';
import type { ziweiSynastryIndependentInput } from '../schema';
import type { RuntimeContext } from '../runtime-context';
import { sameJsonValue } from '../json-value';
import { calculateZiweiCandidateData, calculateZiweiIndependentData, type ZiweiBirthSegments, legacyZiweiSnapshotOptions, normalizeSavedZiweiAdvisory, selectZiweiClassicsForPalaces, type ZiweiExactData } from './ziwei';
import { formatNatalFlying, formatScopeMutagens } from './ziwei-flying';
import { formatCrossFlying, locateCrossFlying } from './ziwei-cross-flying';
import { formatFixedTimezoneOffset, resolveCivilDayStart } from './huangji/civil-time';
import { birthTimezoneOrDefault, isChinaHistoricalDstZone, isLunarDateDiscrepancyWarning } from './birth-time';
import { dedupeExcerpts, formatClassicExcerpts, selectZiweiClassics } from './classics';
import { buildMethodSituationDigest } from './situation-digest';

type Input = z.infer<typeof ziweiSynastryIndependentInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'relationship' | 'referenceTime' | 'syncYears' | 'compareCandidates' | 'comparisonPage' | 'prompt'>;
type PersonId = 'person1' | 'person2';
type Natal = ZiweiExactData['natal'];
const roles = {
  general: {
    label: '综合',
    task: '优先对照双方命宫、福德宫、夫妻宫、交友宫与官禄宫的同支叠合与跨盘生年/飞星四化（禄权科忌流向），客观梳理双方的脾气性格互补度、沟通互动与日常摩擦点，不预设具体关系身份。',
  },
  marriage: {
    label: '婚恋',
    task: '优先对照双方命宫、夫妻宫与福德宫的同支叠合与跨盘生年/飞星四化（禄权科忌流向），结合真实意愿、沟通和边界讨论合婚契合度与磨合重点，不预设必然结果。',
  },
  career: {
    label: '合作',
    task: '优先对照双方官禄宫、财帛宫、交友宫（奴仆宫）与迁移宫的跨盘叠合与化禄/化忌流向，结合职责分工、资源互补、决策权与退出机制讨论合伙共事，不保证商业收益。',
  },
  workplace: {
    label: '职场',
    task: '优先对照双方官禄宫、交友宫、父母宫（长官上司位）与迁移宫的同支叠合与四化流向，分析职责协作、汇报顺畅度与职场沟通边界。',
  },
  friendship: {
    label: '友情',
    task: '优先对照双方交友宫、福德宫与命宫叠合四化，结合相处方式、情绪支持与心理边界讨论友情搭档。',
  },
  children: {
    label: '亲子',
    task: '优先对照双方子女宫、田宅宫与命宫叠合四化，先确认双方亲子角色与成长阶段，再结合真实相处情况讨论沟通教养方式。',
  },
  parents: {
    label: '父母',
    task: '优先对照双方父母宫、疾厄宫与田宅宫叠合四化，先确认代际角色，再结合照护分担与家庭现实互动讨论。',
  },
  siblings: {
    label: '兄弟姐妹',
    task: '优先对照双方兄弟宫、田宅宫与财帛宫叠合四化，结合日常分工、责任界线与家庭背景分析。',
  },
  mentor: {
    label: '师生',
    task: '优先对照双方父母宫（师长位）、官禄宫、交友宫与命宫的同支叠合与化禄化忌，分析指导吸收度、教学节奏差异与相处分寸。',
  },
  inlaws: {
    label: '姻亲',
    task: '优先对照双方父母宫、田宅宫、夫妻宫与福德宫的跨盘叠合四化，识别两代生活习惯与家庭边界冲突点。',
  },
} as const;
const schools = { sanhe: '三合：结合两盘同支宫位及各自三方四正核对。', feixing: '飞星：分别核对两人本命宫干四化，并按来源宫干将化星定位到对方本命盘；跨盘定位不等于本盘自化。', sihua: '四化：区分来源方的生年四化与对方同名星曜的实际落宫。', zhongzhou: '中州：兼看双方对宫借星、夹宫与双星组合的跨盘呼应。' } as const;
const stars = (palace: Natal['palaces'][number]) => [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars];
const AUSPICIOUS_RELIEF_STARS = new Set(['禄存', '左辅', '右弼', '天魁', '天钺', '文昌', '文曲']);
const SELF_KEY_PALACES = new Set(['命', '夫妻', '财帛', '官禄', '福德', '田宅']);
const RELATION_FOCUS_PALACES: Record<keyof typeof roles, string[]> = {
  general: ['命', '福德', '夫妻', '交友', '官禄'],
  marriage: ['命', '夫妻', '福德'],
  career: ['命', '官禄', '财帛', '交友'],
  workplace: ['命', '官禄', '交友', '父母'],
  friendship: ['命', '交友', '福德'],
  children: ['命', '子女', '田宅'],
  parents: ['命', '父母', '田宅'],
  siblings: ['命', '兄弟', '田宅'],
  mentor: ['命', '父母', '交友', '官禄'],
  inlaws: ['命', '父母', '田宅', '夫妻'],
};

function normalizeZiweiPalaceName(name: string): string {
  const bare = name.endsWith('宫') ? name.slice(0, -1) : name;
  return bare === '仆役' ? '交友' : bare;
}

export interface ZiweiSynastryJiModulation {
  direction: 'person1->person2' | 'person2->person1';
  sourceType: '宫干飞忌' | '生年化忌';
  sourcePalace: string;
  star: string;
  targetPalace: string;
  targetBranch: string;
  targetBody: boolean;
  status: '有缓冲' | '吉煞并见（须防叠忌/交战）' | '叠忌承压' | '无明解';
  reliefFactors: string[];
  aggravationFactors?: string[];
}

export interface ZiweiSynastryFlyingBalance {
  relationship: keyof typeof roles;
  luPattern: '双向互禄' | '单向飞禄牵引（第一人→第二人）' | '单向飞禄牵引（第二人→第一人）' | '未见核心宫位互禄';
  p1ToP2Lu: string[];
  p2ToP1Lu: string[];
  jiModulations: ZiweiSynastryJiModulation[];
  coreOverlays: string[];
}

export function buildZiweiSynastryFlyingBalance(
  first: Natal,
  second: Natal,
  relationship: keyof typeof roles,
  crossFlyingInput?: ReturnType<typeof locateCrossFlying>,
  crossMutagensInput?: ReturnType<typeof compatibility>['crossMutagens'],
): ZiweiSynastryFlyingBalance {
  const crossFlying = crossFlyingInput ?? locateCrossFlying(first, second);
  const crossMutagens = crossMutagensInput ?? compatibility(first, second).crossMutagens;
  const focusSet = new Set(RELATION_FOCUS_PALACES[relationship] ?? ['命', '夫妻']);
  const targetKeySet = new Set([...SELF_KEY_PALACES, ...focusSet]);
  const natals: Record<PersonId, Natal> = { person1: first, person2: second };

  const isSourceFocus = (palaceName: string, person: PersonId) => {
    const norm = normalizeZiweiPalaceName(palaceName);
    if (focusSet.has(norm)) return true;
    const palace = natals[person].palaces.find((p) => normalizeZiweiPalaceName(p.name) === norm);
    return Boolean(palace?.isBodyPalace);
  };

  const isTargetKey = (palaceName: string, isBody: boolean) =>
    isBody || targetKeySet.has(normalizeZiweiPalaceName(palaceName));

  // 1. 双向飞禄与生年化禄统计（核心来源宫 -> 对方关键宫）
  const p1ToP2Lu: string[] = [];
  const p2ToP1Lu: string[] = [];

  for (const path of crossFlying.paths) {
    if (path.mutagen !== '禄') continue;
    if (!isSourceFocus(path.sourcePalace, path.sourcePerson) || !isTargetKey(path.targetPalace, path.targetBody)) continue;
    const label = `${path.sourcePalace}飞禄(${path.star})→${path.targetPalace}${path.targetBody ? '(身)' : ''}`;
    if (path.sourcePerson === 'person1') p1ToP2Lu.push(label);
    else p2ToP1Lu.push(label);
  }
  for (const item of crossMutagens) {
    if (item.mutagen !== '禄') continue;
    if (!isTargetKey(item.targetPalace, item.targetBody)) continue;
    const label = `生年化禄(${item.star})入${item.targetPalace}${item.targetBody ? '(身)' : ''}`;
    if (item.sourcePerson === 'person1') p1ToP2Lu.push(label);
    else p2ToP1Lu.push(label);
  }

  const luPattern: ZiweiSynastryFlyingBalance['luPattern'] =
    p1ToP2Lu.length > 0 && p2ToP1Lu.length > 0
      ? '双向互禄'
      : p1ToP2Lu.length > 0
        ? '单向飞禄牵引（第一人→第二人）'
        : p2ToP1Lu.length > 0
          ? '单向飞禄牵引（第二人→第一人）'
          : '未见核心宫位互禄';

  // 2. 飞忌/生年忌落入关键宫位时的缓解核查（飞禄/飞科/本命吉星吉化，兼查叠忌/煞星/禄忌交战）
  const MALEFIC_STARS = new Set(['擎羊', '陀罗', '火星', '铃星', '地空', '地劫']);
  const findTargetPalaceModulation = (targetPerson: PersonId, targetPalaceName: string, targetBranch: string) => {
    const factors: string[] = [];
    const aggravations: string[] = [];
    const targetNorm = normalizeZiweiPalaceName(targetPalaceName);

    for (const p of crossFlying.paths) {
      if (
        p.targetPerson === targetPerson &&
        (p.mutagen === '禄' || p.mutagen === '科') &&
        p.targetBranch === targetBranch
      ) {
        factors.push(`对方${p.sourcePalace}飞${p.mutagen}(${p.star})同宫缓解`);
      }
    }
    for (const m of crossMutagens) {
      if (
        m.targetPerson === targetPerson &&
        (m.mutagen === '禄' || m.mutagen === '科') &&
        m.targetEarthlyBranch === targetBranch
      ) {
        factors.push(`对方生年化${m.mutagen}(${m.star})同宫缓解`);
      }
    }
    const palace = natals[targetPerson].palaces.find(
      (p) => p.earthlyBranch === targetBranch || normalizeZiweiPalaceName(p.name) === targetNorm,
    );
    if (palace) {
      const allStars = stars(palace);
      for (const s of allStars) {
        if (s.mutagen === '忌') aggravations.push(`本命${s.name}化忌（形成叠忌）`);
        else if (s.mutagen === '禄') {
          factors.push(`本命${s.name}化禄`);
          aggravations.push(`同宫本命${s.name}化禄（须防禄忌交战）`);
        } else if (s.mutagen === '权' || s.mutagen === '科') {
          factors.push(`本命${s.name}化${s.mutagen}`);
        }
        if (AUSPICIOUS_RELIEF_STARS.has(s.name)) factors.push(`本命${s.name}`);
        if (MALEFIC_STARS.has(s.name)) aggravations.push(`本命${s.name}`);
      }
    }

    return {
      reliefFactors: [...new Set(factors)],
      aggravationFactors: [...new Set(aggravations)],
    };
  };

  const resolveJiModulationStatus = (
    reliefFactors: readonly string[],
    aggravationFactors: readonly string[],
  ): ZiweiSynastryJiModulation['status'] => {
    const hasRelief = reliefFactors.length > 0;
    const hasAggravation = aggravationFactors.length > 0;
    if (hasRelief && hasAggravation) return '吉煞并见（须防叠忌/交战）';
    if (hasRelief) return '有缓冲';
    if (aggravationFactors.some((f) => f.includes('叠忌'))) return '叠忌承压';
    return '无明解';
  };

  const jiModulations: ZiweiSynastryJiModulation[] = [];
  const seenJi = new Set<string>();

  for (const path of crossFlying.paths) {
    if (path.mutagen !== '忌') continue;
    if (!isSourceFocus(path.sourcePalace, path.sourcePerson) || !isTargetKey(path.targetPalace, path.targetBody)) continue;
    const key = `fly:${path.sourcePerson}:${path.sourcePalace}:${path.star}:${path.targetBranch}`;
    if (seenJi.has(key)) continue;
    seenJi.add(key);
    const mod = findTargetPalaceModulation(path.targetPerson, path.targetPalace, path.targetBranch);
    jiModulations.push({
      direction: path.sourcePerson === 'person1' ? 'person1->person2' : 'person2->person1',
      sourceType: '宫干飞忌',
      sourcePalace: path.sourcePalace,
      star: path.star,
      targetPalace: path.targetPalace,
      targetBranch: path.targetBranch,
      targetBody: path.targetBody,
      status: resolveJiModulationStatus(mod.reliefFactors, mod.aggravationFactors),
      reliefFactors: mod.reliefFactors,
      ...(mod.aggravationFactors.length ? { aggravationFactors: mod.aggravationFactors } : {}),
    });
  }

  for (const item of crossMutagens) {
    if (item.mutagen !== '忌') continue;
    if (!isTargetKey(item.targetPalace, item.targetBody)) continue;
    const key = `birth:${item.sourcePerson}:${item.star}:${item.targetEarthlyBranch}`;
    if (seenJi.has(key)) continue;
    seenJi.add(key);
    const mod = findTargetPalaceModulation(item.targetPerson, item.targetPalace, item.targetEarthlyBranch);
    jiModulations.push({
      direction: item.sourcePerson === 'person1' ? 'person1->person2' : 'person2->person1',
      sourceType: '生年化忌',
      sourcePalace: item.sourcePalace,
      star: item.star,
      targetPalace: item.targetPalace,
      targetBranch: item.targetEarthlyBranch,
      targetBody: item.targetBody,
      status: resolveJiModulationStatus(mod.reliefFactors, mod.aggravationFactors),
      reliefFactors: mod.reliefFactors,
      ...(mod.aggravationFactors.length ? { aggravationFactors: mod.aggravationFactors } : {}),
    });
  }

  // 3. 关系核心宫位同支叠合呼应
  const byBranchSecond = new Map(second.palaces.map((p) => [p.earthlyBranch, p]));
  const coreOverlays: string[] = [];
  for (const p1 of first.palaces) {
    const p2 = byBranchSecond.get(p1.earthlyBranch);
    if (!p2) continue;
    const hit1 = focusSet.has(normalizeZiweiPalaceName(p1.name)) || p1.isBodyPalace;
    const hit2 = focusSet.has(normalizeZiweiPalaceName(p2.name)) || p2.isBodyPalace;
    if (!hit1 && !hit2) continue;
    const s1 = p1.majorStars.map((s) => s.name).join('、') || '空宫';
    const s2 = p2.majorStars.map((s) => s.name).join('、') || '空宫';
    coreOverlays.push(
      `第一人${p1.name}${p1.isBodyPalace ? '(身)' : ''}（${s1}）叠第二人${p2.name}${p2.isBodyPalace ? '(身)' : ''}（${s2}）于${p1.earthlyBranch}宫`,
    );
  }

  return {
    relationship,
    luPattern,
    p1ToP2Lu,
    p2ToP1Lu,
    jiModulations,
    coreOverlays,
  };
}

function formatZiweiSynastryFlyingBalance(balance: ZiweiSynastryFlyingBalance, people: Record<PersonId, string>): string {
  const replaceNames = (text: string) =>
    text.replace(/第一人|第二人/g, (t) => (t === '第一人' ? people.person1 : people.person2));
  const luLine = `- 互禄与飞禄牵引方向：${replaceNames(balance.luPattern)}；${people.person1}→${people.person2}：${balance.p1ToP2Lu.slice(0, 4).join('、') || '无核心宫位飞禄'}；${people.person2}→${people.person1}：${balance.p2ToP1Lu.slice(0, 4).join('、') || '无核心宫位飞禄'}。`;

  const formatSideJi = (dir: 'person1->person2' | 'person2->person1', limit = 5) => {
    const list = balance.jiModulations.filter((item) => item.direction === dir);
    if (!list.length) return [];
    const shown = list.slice(0, limit).map((item) => {
      const from = dir === 'person1->person2' ? people.person1 : people.person2;
      const to = dir === 'person1->person2' ? people.person2 : people.person1;
      const aggr = item.aggravationFactors?.length ? `｜叠险：${item.aggravationFactors.slice(0, 3).join('、')}` : '';
      const relief = item.reliefFactors.length
        ? `［${item.status}：${item.reliefFactors.slice(0, 4).join('、')}${aggr}］`
        : `［${item.status}：未见同宫飞禄/飞科或本命吉星吉化缓冲${aggr}］`;
      return `${from}${item.sourcePalace}${item.sourceType}(${item.star})→${to}${item.targetPalace}${item.targetBody ? '(身)' : ''}(${item.targetBranch})${relief}`;
    });
    if (list.length > limit) shown.push(`${dir === 'person1->person2' ? people.person1 : people.person2}侧另有 ${list.length - limit} 项飞忌`);
    return shown;
  };
  const balancedJiLines = [...formatSideJi('person1->person2'), ...formatSideJi('person2->person1')];
  const jiLines = balancedJiLines.length ? balancedJiLines : ['未检出核心宫位飞忌或生年化忌直入对方关键宫位'];

  const overlayLine = `- 核心宫位叠合：${balance.coreOverlays.slice(0, 6).map(replaceNames).join('；') || '无'}。`;
  return [luLine, `- 飞忌冲击与缓解制衡：${jiLines.join('；')}。`, overlayLine].join('\n');
}

function direction(from: PersonId, to: PersonId, source: Natal, target: Natal) {
  const byBranch = new Map(target.palaces.map((palace) => [palace.earthlyBranch, palace]));
  if (source.palaces.length !== 12 || byBranch.size !== 12 || new Set(source.palaces.map((palace) => palace.earthlyBranch)).size !== 12) throw new Error('紫微双盘须各有十二个不同地支宫位。');
  const overlays = source.palaces.map((palace) => {
    const match = byBranch.get(palace.earthlyBranch);
    if (!match) throw new Error('紫微双盘缺少相同地支宫位。');
    return { kind: 'palace-overlay' as const, sourcePerson: from, targetPerson: to, sourcePalace: palace.name, sourceBody: palace.isBodyPalace,
      earthlyBranch: palace.earthlyBranch, targetPalace: match.name, targetBody: match.isBodyPalace,
      sourceMajorStars: palace.majorStars.map((star) => star.name), targetMajorStars: match.majorStars.map((star) => star.name) };
  });
  const targetStars = new Map<string, Natal['palaces']>();
  for (const palace of target.palaces) for (const star of stars(palace)) {
    const matches = targetStars.get(star.name) ?? [];
    if (!matches.some((item) => item.index === palace.index)) matches.push(palace);
    targetStars.set(star.name, matches);
  }
  const placements = [], gaps = [];
  for (const palace of source.palaces) for (const star of stars(palace)) {
    if (!star.mutagen) continue;
    const matches = targetStars.get(star.name) ?? [];
    const common = { sourcePerson: from, targetPerson: to, star: star.name, mutagen: star.mutagen, sourcePalace: palace.name, sourceBody: palace.isBodyPalace };
    if (matches.length === 1) {
      const match = matches[0];
      placements.push({ kind: 'cross-mutagen' as const, ...common, targetPalace: match.name, targetBody: match.isBodyPalace, targetEarthlyBranch: match.earthlyBranch });
    } else gaps.push({ kind: 'cross-mutagen-gap' as const, ...common, reason: matches.length ? '目标盘同名星曜落宫不唯一' : '目标盘缺少同名星曜', candidatePalaces: matches.map((match) => `${match.name}（${match.earthlyBranch}）`) });
  }
  return { overlays, placements, gaps };
}
function compatibility(first: Natal, second: Natal) {
  const a = direction('person1', 'person2', first, second), b = direction('person2', 'person1', second, first);
  return { overlays: [...a.overlays, ...b.overlays], crossMutagens: [...a.placements, ...b.placements], gaps: [...a.gaps, ...b.gaps],
    limitation: '同支叠宫仅表示宫位对应；跨盘四化只表示同名星曜定位，不证明关系吉凶、意愿、事件结果或应期。' };
}
type Evidence = ReturnType<typeof compatibility>;
type Fact = Evidence['overlays'][number] | Evidence['crossMutagens'][number] | Evidence['gaps'][number];
type Variant = { index: number | null; chart: ZiweiExactData };
function aggregate(first: Variant[], second: Variant[], page?: Input['comparisonPage']) {
  const total = first.length * second.length;
  if (total > 1024) throw new Error('出生候选组合超过 1024 组，请缩小出生时段。');
  const facts = new Map<string, { fact: Fact; count: number; example: { person1Index: number | null; person2Index: number | null } }>();
  for (const a of first) for (const b of second) {
    const evidence = compatibility(a.chart.natal, b.chart.natal), seen = new Set<string>();
    for (const fact of [...evidence.overlays, ...evidence.crossMutagens, ...evidence.gaps]) {
      const key = JSON.stringify(fact);
      if (seen.has(key)) continue;
      seen.add(key);
      const item = facts.get(key);
      if (item) item.count++; else facts.set(key, { fact, count: 1, example: { person1Index: a.index, person2Index: b.index } });
    }
  }
  const all = [...facts.values()], variable = all.filter((item) => item.count < total), offset = page?.offset ?? 0, limit = page?.limit ?? 100;
  if (offset > 0 && offset >= variable.length) throw new Error('候选变化事实分页偏移超出范围。');
  return { person1Candidates: first.length, person2Candidates: second.length, total, common: all.filter((item) => item.count === total), variable: variable.slice(offset, offset + limit),
    variableTotal: variable.length, page: { offset, limit, nextOffset: offset + limit < variable.length ? offset + limit : null },
    limitation: '组合仅列可能性；候选时长可能不同，组合出现次数不代表概率或现实关系结论。' };
}
function buildPersonHoroscope(chart: ZiweiExactData) {
  const ref = chart.reference;
  if (!ref) throw new Error('紫微双盘缺少参考时刻运限数据。');
  const summarize = (scope: 'decadal' | 'yearly') => {
    const layer = ref.layers[scope];
    return {
      index: layer.index,
      heavenlyStem: layer.heavenlyStem,
      earthlyBranch: layer.earthlyBranch,
      natalPalace: chart.natal.palaces[layer.index]?.name ?? '',
      palaceNames: layer.palaceNames,
      mutagen: layer.mutagen,
      mutagenPlacements: layer.mutagenPlacements,
    };
  };
  return {
    localDateTime: ref.localDateTime,
    timezone: ref.timezone,
    decadal: summarize('decadal'),
    decadalPeriod: ref.decadalPeriod,
    yearly: summarize('yearly'),
  };
}

const periodName = (period: ReturnType<typeof buildPersonHoroscope>['decadalPeriod']) =>
  period.kind === 'childhood' ? '童限' : '大限';
const periodLabel = (period: ReturnType<typeof buildPersonHoroscope>['decadalPeriod']) =>
  `${periodName(period)}（${period.range.join('–')}岁）`;

type SavedContract = 'local-year' | 'utc-year' | 'midyear-v2';
const utcYearLimitation = '多年流年同步按各公历年与双方有效运限的交集选取代表瞬时，定位双方大限、流年宫位及四化。';
const v2YearLimitation = '多年流年同步按公历年中定位双方大限与流年宫位及四化，不代表固定日期或必然结果。';

async function calculateData(input: Source, context?: RuntimeContext, contract: SavedContract = 'local-year', archived = false, legacyAsiaShanghaiDst = false) {
  const source = { person1: input.person1, person2: input.person2, relationship: input.relationship ?? 'general' as const,
    ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}),
    ...(input.syncYears ? { syncYears: input.syncYears } : {}),
    ...(input.compareCandidates !== undefined ? { compareCandidates: input.compareCandidates } : {}), ...(input.comparisonPage ? { comparisonPage: input.comparisonPage } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) };
  const shouldCompare = input.compareCandidates ?? (!!input.comparisonPage || [source.person1, source.person2]
    .some((value) => value.birth.clock.kind !== 'exact' && value.candidateIndex === undefined));
  let firstSegments: ZiweiBirthSegments | undefined;
  let secondSegments: ZiweiBirthSegments | undefined;
  if (context?.checkCandidatePairs && shouldCompare && source.person1.birth.clock.kind !== 'exact' && source.person2.birth.clock.kind !== 'exact') {
    const { ziweiBirthSegments } = await import('./ziwei-birth-range');
    [firstSegments, secondSegments] = await Promise.all([
      ziweiBirthSegments(source.person1.birth, normalizeZiweiRules(source.person1.rules), { legacyAsiaShanghaiDst }),
      ziweiBirthSegments(source.person2.birth, normalizeZiweiRules(source.person2.rules), { legacyAsiaShanghaiDst }),
    ]);
    context.checkCandidatePairs(firstSegments.segments.length, secondSegments.segments.length);
  }
  const person = async (value: Input['person1'], prepared?: ZiweiBirthSegments) => {
    const calcOptions = { ...(archived ? legacyZiweiSnapshotOptions : {}), legacyAsiaShanghaiDst };
    const natalSource = { birth: value.birth, gender: value.gender, rules: value.rules };
    const useSelectedWindow = value.birth.clock.kind !== 'exact' && value.candidateIndex !== undefined;
    const data = await calculateZiweiIndependentData({ ...natalSource, referenceTime: useSelectedWindow && contract !== 'midyear-v2' ? undefined : input.referenceTime }, undefined, prepared, undefined, calcOptions);
    const variants: Variant[] = 'unknown' in data ? data.unknown.candidates.map((item, index) => ({ index, chart: item.chart })) : [{ index: null, chart: data }];
    if (value.candidateIndex !== undefined && !variants[value.candidateIndex]) throw new Error(`紫微出生候选索引超出范围：共有 ${variants.length} 项。`);
    const chosen = 'unknown' in data ? (value.candidateIndex === undefined ? null : variants[value.candidateIndex]) : variants[0];
    const segment = 'unknown' in data && chosen ? data.unknown.candidates[chosen.index!] : undefined;
    const validFrom = segment ? segment.endTimestamp - 1000 : chosen ? Date.parse(chosen.chart.basis.utcDateTime) : Infinity;
    const horoscopeAt = async (timestamp: number) => {
      if (timestamp < validFrom) throw new Error('运限参考时刻不得早于所选出生区间内的最晚候选瞬时。');
      const sourceAt = { ...natalSource, referenceTime: new Date(timestamp).toISOString() };
      const chart = segment
        ? await calculateZiweiCandidateData(sourceAt, segment, undefined, calcOptions)
        : timestamp === Date.parse(input.referenceTime ?? '') && chosen?.chart.reference
          ? chosen.chart
          : await calculateZiweiIndependentData(sourceAt, undefined, undefined, undefined, calcOptions) as ZiweiExactData;
      return buildPersonHoroscope(chart);
    };
    const legacyHoroscopeAt = async (timestamp: number) => {
      const at = await calculateZiweiIndependentData({ ...natalSource, referenceTime: new Date(timestamp).toISOString() }, undefined, undefined, undefined, calcOptions);
      return buildPersonHoroscope('unknown' in at ? at.unknown.candidates[chosen!.index!]!.chart : at);
    };
    const { timeZoneId } = value.birth;
    const timezone = birthTimezoneOrDefault(value.birth.timezone);
    const zone = timeZoneId ? { timeZoneId } : { timezone };
    const yearStart = (year: number) => resolveCivilDayStart({ year, month: 1, day: 1, ...zone }).utcTimestamp;
    const zoneLabel = timeZoneId ?? `UTC${formatFixedTimezoneOffset(timezone)}`;
    return { data, variants, chosen, validFrom, horoscopeAt, legacyHoroscopeAt, yearStart, zoneLabel };
  };
  const first = await person(source.person1, firstSegments), second = await person(source.person2, secondSegments);
  if (!shouldCompare && (!first.chosen || !second.chosen)) throw new Error('不比较全部候选时，须为出生时间不确定者指定候选。');
  const selected = first.chosen && second.chosen ? (() => {
    const baseEvidence = compatibility(first.chosen.chart.natal, second.chosen.chart.natal);
    const crossFlyingAll = locateCrossFlying(first.chosen.chart.natal, second.chosen.chart.natal);
    const flyingBalance = buildZiweiSynastryFlyingBalance(
      first.chosen.chart.natal,
      second.chosen.chart.natal,
      source.relationship,
      crossFlyingAll,
      baseEvidence.crossMutagens,
    );
    return {
      person1Index: first.chosen.index,
      person2Index: second.chosen.index,
      natal: { person1: first.chosen.chart.natal, person2: second.chosen.chart.natal },
      evidence: {
        ...baseEvidence,
        flyingBalance,
        ...(input.prompt?.schools?.includes('feixing') ? { crossFlying: crossFlyingAll } : {}),
      },
    };
  })() : null;
  const horoscopeComparison = selected && input.referenceTime ? {
    referenceTime: input.referenceTime,
    person1: contract === 'midyear-v2' ? buildPersonHoroscope(first.chosen!.chart) : await first.horoscopeAt(Date.parse(input.referenceTime)),
    person2: contract === 'midyear-v2' ? buildPersonHoroscope(second.chosen!.chart) : await second.horoscopeAt(Date.parse(input.referenceTime)),
    limitation: '运限合参仅列双方阶段运限与流年宫位及四化定位，不代表事件应期或关系结果。',
  } : null;
  const annualSync = selected && input.syncYears ? await (async () => {
    const years = await Promise.all(
      Array.from({ length: input.syncYears!.endYear - input.syncYears!.startYear + 1 }, async (_, i) => {
        const year = input.syncYears!.startYear + i;
        const local = contract === 'local-year';
        const v2 = contract === 'midyear-v2';
        const startTimestamp = Math.max(first.validFrom, second.validFrom,
          local ? first.yearStart(year) : Date.UTC(year, 0, 1),
          local ? second.yearStart(year) : Date.UTC(year, 0, 1));
        const endTimestamp = local ? Math.min(first.yearStart(year + 1), second.yearStart(year + 1)) : Date.UTC(year + 1, 0, 1);
        if (!v2 && startTimestamp >= endTimestamp) {
          return { year, status: 'no_overlap' as const, sampleTimestamp: null, reason: '该公历年内双方有效运限没有共同时间区间。' };
        }
        const preferred = Date.UTC(year, 5, 15, 4);
        const sampleTimestamp = v2 || (preferred >= startTimestamp && preferred < endTimestamp)
          ? preferred : Math.floor((startTimestamp + endTimestamp) / 2);
        const [h1, h2] = await Promise.all([
          v2 ? first.legacyHoroscopeAt(sampleTimestamp) : first.horoscopeAt(sampleTimestamp),
          v2 ? second.legacyHoroscopeAt(sampleTimestamp) : second.horoscopeAt(sampleTimestamp),
        ]);
        const p1YearlyOnP2 = selected.natal.person2.palaces.find((p) => p.earthlyBranch === h1.yearly.earthlyBranch)?.name ?? '';
        const p2YearlyOnP1 = selected.natal.person1.palaces.find((p) => p.earthlyBranch === h2.yearly.earthlyBranch)?.name ?? '';
        const p1DecadalOnP2 = selected.natal.person2.palaces.find((p) => p.earthlyBranch === h1.decadal.earthlyBranch)?.name ?? '';
        const p2DecadalOnP1 = selected.natal.person1.palaces.find((p) => p.earthlyBranch === h2.decadal.earthlyBranch)?.name ?? '';
        return {
          year, ...(!v2 ? { status: 'ok' as const, sampleTimestamp, window: { startTimestamp, endTimestamp } } : {}),
          person1: { decadalPeriod: h1.decadalPeriod, decadal: `${h1.decadal.heavenlyStem}${h1.decadal.earthlyBranch}(${h1.decadal.natalPalace})`, yearly: `${h1.yearly.heavenlyStem}${h1.yearly.earthlyBranch}(${h1.yearly.natalPalace})`, yearlyMutagen: h1.yearly.mutagen },
          person2: { decadalPeriod: h2.decadalPeriod, decadal: `${h2.decadal.heavenlyStem}${h2.decadal.earthlyBranch}(${h2.decadal.natalPalace})`, yearly: `${h2.yearly.heavenlyStem}${h2.yearly.earthlyBranch}(${h2.yearly.natalPalace})`, yearlyMutagen: h2.yearly.mutagen },
          decadalOverlap: {
            sameDecadalBranch: h1.decadal.earthlyBranch === h2.decadal.earthlyBranch,
            person1DecadalOnPerson2Palace: p1DecadalOnP2,
            person2DecadalOnPerson1Palace: p2DecadalOnP1,
          },
          yearlyOverlap: {
            sameBranch: h1.yearly.earthlyBranch === h2.yearly.earthlyBranch,
            yearlyBranch: h1.yearly.earthlyBranch,
            person1YearlyOnPerson2Palace: p1YearlyOnP2,
            person2YearlyOnPerson1Palace: p2YearlyOnP1,
          },
        };
      }),
    );
    return {
      startYear: input.syncYears!.startYear,
      endYear: input.syncYears!.endYear,
      years,
      ...(contract === 'local-year' ? { timeZones: { person1: first.zoneLabel, person2: second.zoneLabel } } : {}),
      limitation: contract === 'local-year'
        ? `多年流年同步取双方出生时区（甲方 ${first.zoneLabel}，乙方 ${second.zoneLabel}）的同名公历年半开区间，与双方出生后的有效运限求交。`
        : contract === 'utc-year' ? utcYearLimitation : v2YearLimitation,
    };
  })() : undefined;
  const compact = (data: typeof first.data) => 'unknown' in data ? { input: data.input, unknown: { source: data.unknown.source, possible: data.unknown.possible, limitation: data.unknown.limitation,
    candidates: data.unknown.candidates.map(({ chart, ...segment }) => ({ ...segment, soulBranch: chart.natal.soulBranch, bodyBranch: chart.natal.bodyBranch, fiveElementsClass: chart.natal.fiveElementsClass })) } } : data;
  const horoscopeNote = horoscopeComparison
    ? `运限合参仅含${[horoscopeComparison.person1, horoscopeComparison.person2].some(({ decadalPeriod }) => decadalPeriod.kind === 'childhood') ? '阶段运限' : '大限'}与流年，完整专业证据尚未迁移。`
    : '运限合参与完整专业证据尚未迁移。';
  const calendarWarnings = [...new Set([...first.variants, ...second.variants].flatMap((item) => item.chart.limitations).filter(isLunarDateDiscrepancyWarning))];
  return { input: source, charts: { person1: compact(first.data), person2: compact(second.data) }, selected,
    ...(horoscopeComparison ? { horoscopeComparison } : {}),
    ...(annualSync ? { annualSync } : {}),
    comparison: shouldCompare ? aggregate(first.variants, second.variants, input.comparisonPage) : null,
    limitation: `独立紫微双盘提供双方各自本命宫干四化、宫位叠合、生年四化及选定双盘的宫干化星跨盘定位；全部候选比较不汇总宫干飞化。不确定出生仅返回候选摘要，完整候选盘可通过独立紫微单盘获取。${horoscopeNote}${calendarWarnings.length ? `\n${calendarWarnings.join('\n')}` : ''}` };
}
type Data = Awaited<ReturnType<typeof calculateData>>;
function render(data: Data, question: string, options?: Input['prompt']) {
  const people = { person1: data.input.person1.name ?? '第一人', person2: data.input.person2.name ?? '第二人' };
  const factText = (fact: Fact) => {
    const from = people[fact.sourcePerson], to = people[fact.targetPerson], body = fact.sourceBody ? '（身宫同宫）' : '';
    if (fact.kind === 'palace-overlay') return `${from}${fact.sourcePalace}${body}与${to}${fact.targetPalace}${fact.targetBody ? '（身宫同宫）' : ''}同处${fact.earthlyBranch}支；双方主星分别为${fact.sourceMajorStars.join('、') || '无'} / ${fact.targetMajorStars.join('、') || '无'}`;
    if (fact.kind === 'cross-mutagen') return `${from}${fact.sourcePalace}${body}的${fact.star}生年化${fact.mutagen}；同名星在${to}${fact.targetPalace}${fact.targetBody ? '（身宫同宫）' : ''}（${fact.targetEarthlyBranch}）`;
    return `${from}${fact.sourcePalace}${body}的${fact.star}化${fact.mutagen}：${fact.reason}${fact.candidatePalaces.length ? `（${fact.candidatePalaces.join('、')}）` : ''}`;
  };
  const selected = data.selected;
  const chosenHeader = selected
    ? `${people.person1}：命宫${selected.natal.person1.soulBranch}、身宫${selected.natal.person1.bodyBranch}、命主${selected.natal.person1.soul}、身主${selected.natal.person1.body}、${selected.natal.person1.fiveElementsClass}；${people.person2}：命宫${selected.natal.person2.soulBranch}、身宫${selected.natal.person2.bodyBranch}、命主${selected.natal.person2.soul}、身主${selected.natal.person2.body}、${selected.natal.person2.fiveElementsClass}。`
    : '';
  const chosen = selected ? `【所选双盘】\n候选索引 ${selected.person1Index ?? '精确'} / ${selected.person2Index ?? '精确'}；若为时段候选，仅代表各自所选时段。\n${chosenHeader}\n【同支宫位】\n${selected.evidence.overlays.filter((item) => item.sourcePerson === 'person1').map(factText).join('\n')}\n【跨盘生年四化】\n${selected.evidence.crossMutagens.map(factText).join('\n') || '未形成可定位的跨盘四化。'}\n【双方各自本命宫干四化】\n${people.person1}：\n${formatNatalFlying(selected.natal.person1.palaces)}\n${people.person2}：\n${formatNatalFlying(selected.natal.person2.palaces)}\n【定位缺口】\n${selected.evidence.gaps.map(factText).join('\n') || '未见缺口。'}` : '';
  const crossFlying = options?.schools?.includes('feixing')
    ? selected ? `【宫干化星跨盘定位】\n按来源宫干四化表，在对方本命盘查找同名星曜；不判断跨盘自化，也不计算运限。\n${formatCrossFlying(selected.evidence.crossFlying ?? locateCrossFlying(selected.natal.person1, selected.natal.person2), people)}`
      : '【宫干化星跨盘定位】\n尚未选定双方出生候选；全部候选比较不汇总此项，选定双方候选后可查看。'
    : '';
  const formatHoroscopePerson = (label: string, h: ReturnType<typeof buildPersonHoroscope>) =>
    `${label}（当地 ${h.localDateTime}，UTC${h.timezone >= 0 ? '+' : ''}${h.timezone}）：\n`
    + `  ${periodName(h.decadalPeriod)}：${h.decadal.heavenlyStem}${h.decadal.earthlyBranch}（本命${h.decadal.natalPalace}，${h.decadalPeriod.range.join('–')}岁），四化禄权科忌依序为${h.decadal.mutagen.join('、')}；${formatScopeMutagens(h.decadal.mutagenPlacements)}\n`
    + `  流年：${h.yearly.heavenlyStem}${h.yearly.earthlyBranch}（本命${h.yearly.natalPalace}），四化禄权科忌依序为${h.yearly.mutagen.join('、')}；${formatScopeMutagens(h.yearly.mutagenPlacements)}`;
  const horoscopeText = data.horoscopeComparison
    ? `【运限合参】\n参考时刻 ${data.horoscopeComparison.referenceTime}\n${formatHoroscopePerson(people.person1, data.horoscopeComparison.person1)}\n${formatHoroscopePerson(people.person2, data.horoscopeComparison.person2)}\n${data.horoscopeComparison.limitation}`
    : data.input.referenceTime
      ? '【运限合参】\n尚未选定双方出生候选；全部候选比较不汇总运限合参，选定双方候选后可查看。'
      : '';
  const comparison = data.comparison;
  const factLine = (item: NonNullable<typeof comparison>['common'][number]) => `${factText(item.fact)}（${item.count}/${comparison!.total} 组；示例候选 ${item.example.person1Index ?? '精确'} / ${item.example.person2Index ?? '精确'}）`;
  const variable = comparison && options?.detailMode !== 'full' ? comparison.variable.slice(0, 30) : comparison?.variable;
  const comparing = comparison ? `【全部出生候选比较】\n${people.person1} ${comparison.person1Candidates} 段、${people.person2} ${comparison.person2Candidates} 段，共 ${comparison.total} 组。\n每组共同事实：\n${comparison.common.map(factLine).join('\n') || '无'}\n部分组合事实（当前页 ${comparison.variable.length} / 全部 ${comparison.variableTotal} 项，偏移 ${comparison.page.offset}）：\n${variable!.map(factLine).join('\n') || '无'}${comparison.variable.length > variable!.length ? `\n本页另有 ${comparison.variable.length - variable!.length} 项见结构化结果，可用 detailMode=full 列出本页。` : ''}${comparison.page.nextOffset === null ? '' : `\n下一页 comparisonPage.offset=${comparison.page.nextOffset}。`}\n${comparison.limitation}` : '';
  const task = roles[data.input.relationship];
  const situationLines = buildMethodSituationDigest('ziwei-synastry', data, question);
  const schoolText = options?.schools?.map((school) => schools[school]).join('\n');
  const classics = options?.includeClassics
    ? (() => {
        const excerpts = selected
          ? [
              ...selectZiweiClassicsForPalaces(selected.natal.person1.palaces, {
                schools: options?.schools,
                isUnknownTime: selected.person1Index !== null,
              }),
              ...selectZiweiClassicsForPalaces(selected.natal.person2.palaces, {
                schools: options?.schools,
                isUnknownTime: selected.person2Index !== null,
              }),
            ]
          : [
              ...(['person1', 'person2'] as const).flatMap((id) =>
                'natal' in data.charts[id]
                  ? selectZiweiClassicsForPalaces(data.charts[id].natal.palaces, {
                      schools: options?.schools,
                      isUnknownTime: true,
                    })
                  : [],
              ),
              ...(data.comparison
                ? [...data.comparison.common, ...data.comparison.variable]
                    .map((item) => item.fact)
                    .filter((fact): fact is Extract<Fact, { kind: 'palace-overlay' }> => fact.kind === 'palace-overlay')
                    .flatMap((fact) =>
                      selectZiweiClassics(
                        [
                          ...(fact.sourcePalace === '命宫' || fact.sourceBody ? fact.sourceMajorStars : []),
                          ...(fact.targetPalace === '命宫' || fact.targetBody ? fact.targetMajorStars : []),
                        ],
                        4,
                        {
                          hasZiFuSamePalace: false,
                          hasHuoTanSamePalace: false,
                          hasChangQuOrFuBiFocus: false,
                          hasYangTuoJiaJi: false,
                          isUnknownTime: true,
                          schools: options?.schools,
                          topicLabel: task.label,
                        },
                      ),
                    )
                : []),
            ];
        return formatClassicExcerpts(
          dedupeExcerpts(excerpts).slice(0, 8),
          '典籍片段',
          { showEmptyNote: true, emptyNote: '当前紫微合盘焦点宫位未命中已录典籍条目；请以实算宫位叠合与跨盘四化为准。' },
        );
      })()
    : '';
  const sync = data.annualSync;
  const hasChildhood = sync?.years.some((item) => item.status !== 'no_overlap' &&
    [item.person1, item.person2].some(({ decadalPeriod }) => decadalPeriod.kind === 'childhood'));
  const syncText = sync
    ? [
        `【多年${hasChildhood ? '运限' : '大限'}与流年同步（${sync.startYear}–${sync.endYear}）】`,
        ...sync.years.map((item) => {
          if (item.status === 'no_overlap') return `${item.year}年：${item.reason}`;
          const { person1, person2, decadalOverlap, yearlyOverlap } = item;
          const summarize = (person: typeof person1) => `${periodLabel(person.decadalPeriod)}${person.decadal}，流年${person.yearly}，四化${person.yearlyMutagen.join('、')}`;
          const overlap = `${people.person1}${periodName(person1.decadalPeriod)}入${people.person2}本命${decadalOverlap.person1DecadalOnPerson2Palace}，${people.person2}${periodName(person2.decadalPeriod)}入${people.person1}本命${decadalOverlap.person2DecadalOnPerson1Palace}`;
          return `${item.year}年：${people.person1}[${summarize(person1)}]；${people.person2}[${summarize(person2)}]；${[person1, person2].every(({ decadalPeriod }) => decadalPeriod.kind === 'decadal') ? '大限' : '运限'}互落：${overlap}${decadalOverlap.sameDecadalBranch ? '（同支叠合）' : ''}；太岁同临（${yearlyOverlap.yearlyBranch}）：${people.person1}本命${yearlyOverlap.person2YearlyOnPerson1Palace} / ${people.person2}本命${yearlyOverlap.person1YearlyOnPerson2Palace}。`;
        }),
        sync.limitation,
      ].join('\n')
    : data.input.syncYears
      ? '【多年运限与流年同步】\n尚未选定双方出生候选；选定双方候选后可查看。'
      : '';
  const flyingBalanceText = selected
    ? `【双向飞化与宫位制衡关系】\n${formatZiweiSynastryFlyingBalance(selected.evidence.flyingBalance, people)}`
    : '';
  const g1 = data.input.person1.gender === 'male' ? '（男）' : data.input.person1.gender === 'female' ? '（女）' : '';
  const g2 = data.input.person2.gender === 'male' ? '（男）' : data.input.person2.gender === 'female' ? '（女）' : '';
  const text = [`【紫微双人合盘】\n${people.person1}${g1}与${people.person2}${g2}；双方候选区间及摘要见结构化结果，选定双盘时包含各自本命盘。`,
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    chosen, flyingBalanceText, crossFlying, horoscopeText, syncText, comparing,
    schoolText ? `【解读口径】\n${schoolText}` : '', classics,
    `【${task.label}任务】\n${task.task} 区分盘面定位、传统取象和现实资料；资料缺项时按已列双盘事实作条件说明。`,
    `【限制】\n${data.limitation}\n同支宫位与跨盘四化不代表关系结果；未命中也不代表有利或不利。`, `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export async function ziweiSynastryIndependent(input: Input, context?: RuntimeContext) {
  const data = await calculateData(input, context);
  return { data, summary: { title: '紫微双人合盘', lines: [data.selected ? `已选择双盘：${data.selected.evidence.overlays.length} 条宫位叠合` : '出生候选尚未确定', ...(data.comparison ? [`候选组合：${data.comparison.total}`] : [])] }, prompt: render(data, input.question, input.prompt) };
}
function normalizeLegacySynastryCharts(savedCharts: Record<PersonId, unknown> | undefined, expectedCharts: Data['charts']) {
  const project = (savedChart: unknown, expectedChart: Data['charts']['person1']) => {
    if (!savedChart || typeof savedChart !== 'object' || 'unknown' in expectedChart) {
      return { saved: savedChart, expected: expectedChart };
    }
    const savedRef = (savedChart as { reference?: Record<string, unknown> }).reference;
    const expectedRef = (expectedChart as { reference?: Record<string, unknown> }).reference;
    if (!savedRef || !expectedRef || savedRef.decadalPeriod !== undefined || savedRef.monthLabel !== undefined) {
      return { saved: savedChart, expected: expectedChart };
    }
    const { decadalPeriod: _period, monthLabel: _label, ...reference } = expectedRef;
    return { saved: savedChart, expected: { ...expectedChart, reference } };
  };
  const p1 = project(savedCharts?.person1, expectedCharts.person1);
  const p2 = project(savedCharts?.person2, expectedCharts.person2);
  return {
    savedCharts: savedCharts ? { ...savedCharts, person1: p1.saved, person2: p2.saved } : savedCharts,
    expectedCharts: { person1: p1.expected, person2: p2.expected },
  };
}

function toArchivedSynastry(data: Omit<Data, 'charts'> & { charts: unknown }) {
  const withoutPeriod = <T extends { decadalPeriod: unknown }>({ decadalPeriod: _period, ...item }: T) => item;
  const { horoscopeComparison, annualSync } = data;
  return {
    ...data,
    limitation: data.limitation.replace('运限合参仅含阶段运限与流年', '运限合参仅含大限与流年'),
    ...(horoscopeComparison ? { horoscopeComparison: {
      ...horoscopeComparison,
      limitation: horoscopeComparison.limitation.replace('双方阶段运限与流年', '双方大限与流年'),
      person1: withoutPeriod(horoscopeComparison.person1),
      person2: withoutPeriod(horoscopeComparison.person2),
    } } : {}),
    ...(annualSync ? { annualSync: {
      ...annualSync,
      years: annualSync.years.map((item) => item.status === 'no_overlap' ? item : {
        ...item, person1: withoutPeriod(item.person1), person2: withoutPeriod(item.person2),
      }),
    } } : {}),
  };
}

export async function promptForSavedZiweiSynastryIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const expected = await calculateData(source, context);
  if (!sameJsonValue(data, expected)) {
    const saved = data as Partial<Data> | null;
    const limitation = saved?.annualSync?.limitation;
    const contracts: SavedContract[] = limitation === utcYearLimitation ? ['utc-year']
      : limitation === v2YearLimitation ? ['midyear-v2']
      : !saved?.annualSync && source.referenceTime ? ['local-year', 'midyear-v2']
      : ['local-year'];
    let matched = false;
    if (sameJsonValue(saved?.input, expected.input)) {
      const normalizedCharts = saved?.charts && {
        ...saved.charts,
        person1: normalizeSavedZiweiAdvisory(saved.charts.person1),
        person2: normalizeSavedZiweiAdvisory(saved.charts.person2),
      };
      const canUseLegacyDst = [source.person1, source.person2].some(({ birth }) => isChinaHistoricalDstZone(birth.timeZoneId));
      for (const legacyAsiaShanghaiDst of canUseLegacyDst ? [false, true] : [false]) {
        for (const contract of contracts) {
          for (const archived of [false, true]) {
            const candidate = contract === 'local-year' && !archived && !legacyAsiaShanghaiDst ? expected : await calculateData(source, context, contract, archived, legacyAsiaShanghaiDst);
            const { savedCharts, expectedCharts } = contract === 'midyear-v2'
              ? normalizeLegacySynastryCharts(normalizedCharts, candidate.charts)
              : { savedCharts: normalizedCharts, expectedCharts: candidate.charts };
            const comparable = { ...candidate, charts: expectedCharts };
            if (sameJsonValue({ ...saved, charts: savedCharts }, comparable)
                || (archived && sameJsonValue({ ...saved, charts: savedCharts }, toArchivedSynastry(comparable)))) {
              matched = true;
              break;
            }
          }
          if (matched) break;
        }
        if (matched) break;
      }
    }
    if (!matched) throw new Error('紫微双盘与双方出生资料不一致。');
  }
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return render(expected, question, options ?? fallback);
}
