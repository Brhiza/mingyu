import { formatCappedList } from './shared/list-format';
import catalog from './ziwei/data/independent-ziwei-synastry-catalog.json';
import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses } from './question-context';
import { civilYmdFromIso, resolveIsMinor } from './minor-guard';
import { natalCivilDay } from './shared/natal-age';
import { substituteSynastryNames } from './shared/declarative';
import { promptSynastryNames } from '../prompt/prompt-question';
import { formatZiweiStarLabel } from './ziwei/palace-utils';
import { normalizeZiweiPalaceName, resolveEffectivePalaceMajorStars } from './ziwei/index';
import { locateCrossFlying } from './ziwei-cross-flying';
import { buildZiweiSynastryFlyingBalance, MARRIAGE_MOBILITY_RE } from './ziwei-synastry-balance';
import type { ZiweiSynastryData, ZiweiSynastryPersonId } from './ziwei-synastry';

export type ZiweiSynastryRelationshipKey = keyof typeof catalog.roles;

type SelectedNatal = NonNullable<ZiweiSynastryData['selected']>['natal']['person1'];
type NatalPalace = SelectedNatal['palaces'][number];
type StarCluster = '杀破狼' | '机月同梁' | '紫府廉相' | '日月巨门' | '空宫借星';

const MALEFIC_STARS = new Set(catalog.maleficStars);
const RELATION_FOCUS_PALACES = catalog.RELATION_FOCUS_PALACES as Record<ZiweiSynastryRelationshipKey, readonly string[]>;
const roles = catalog.roles;

const CLUSTER_CONTRAST_NOTES: Record<string, string> = {
  '杀破狼|机月同梁': '一动一静：杀破狼偏主动突破与直接表态，机月同梁偏谋定统筹与稳态承接',
  '杀破狼|紫府廉相': '开拓遇掌权：杀破狼重破局推进，紫府廉相重秩序主导与资源统筹',
  '杀破狼|日月巨门': '冲劲遇思辨：杀破狼重行动决断，日月巨门重表达沟通与是非核对',
  '紫府廉相|机月同梁': '统筹遇协理：紫府廉相偏定调担当，机月同梁偏细部执行与规则配合',
  '紫府廉相|日月巨门': '定调遇明察：紫府廉相偏主控大局，日月巨门偏声望曝光与言语辨析',
  '机月同梁|日月巨门': '谋划遇表达：机月同梁偏温和协调，日月巨门偏外显沟通与观点碰撞',
};

export function isMinorZiweiSynastryCase(data: ZiweiSynastryData, question: string, currentTime?: string): boolean {
  const reference = data.input.referenceTime ?? currentTime;
  return (['person1', 'person2'] as const).some((id) => {
    const { birth, candidateIndex } = data.input[id];
    const chart = data.charts[id];
    const start = 'basis' in chart ? chart.basis.utcDateTime : chart.unknown.candidates[candidateIndex ?? 0]?.startTimestamp;
    const birthday = start !== undefined ? natalCivilDay(start, birth) : birth;
    const ref = reference ? natalCivilDay(reference, birth)
      : data.input.syncYears ? { year: data.input.syncYears.startYear, month: 1, day: 1 } : civilYmdFromIso(undefined, true);
    return resolveIsMinor({ birth: birthday, ref, question });
  });
}

export function resolveEffectiveZiweiSynastryRelationship(
  relationship: ZiweiSynastryRelationshipKey | undefined,
  question: string,
): ZiweiSynastryRelationshipKey {
  const base = relationship ?? 'general';
  if (base !== 'general') return base;
  const cleaned = stripNegatedClauses(question);
  if (!cleaned.trim() || isGenericOverviewOnly(cleaned)) return 'general';
  const inferred = parseQuestionContext(question).synastryRelationship;
  return inferred && inferred !== 'general' ? inferred : 'general';
}

function sanitizeChildrenWording(text: string): string {
  return text
    .replace(/夫妻宫/g, '人际互动位')
    .replace(/夫妻/g, '人际互动位')
    .replace(/配偶/g, '对方')
    .replace(/婚恋|姻缘|婚姻|合婚|恋爱|桃花|红鸾|天喜/g, '亲缘互动');
}

function formatDisplayPalaceName(name: string, isChildren: boolean): string {
  if (isChildren && normalizeZiweiPalaceName(name) === '夫妻') return '人际互动位';
  return name === '仆役' ? '仆役(交友)' : name;
}

function classifyPalaceCluster(
  palaces: readonly NatalPalace[],
  palace: NatalPalace,
): { cluster: StarCluster; borrowedCluster?: Exclude<StarCluster, '空宫借星'> } {
  const detect = (stars: readonly { name: string }[]): Exclude<StarCluster, '空宫借星'> => {
    const names = new Set(stars.map((s) => s.name));
    if (['七杀', '破军', '贪狼'].some((s) => names.has(s))) return '杀破狼';
    if (['紫微', '天府', '廉贞', '天相', '武曲'].some((s) => names.has(s))) return '紫府廉相';
    const hasSunOrJu = names.has('太阳') || names.has('巨门');
    const hasJiYueTongLiang = ['天机', '天同', '天梁'].some((s) => names.has(s));
    if (hasSunOrJu && !hasJiYueTongLiang) return '日月巨门';
    if (['天机', '太阴', '天同', '天梁'].some((s) => names.has(s))) return '机月同梁';
    return '日月巨门';
  };
  if (palace.majorStars.length === 0) {
    const { stars } = resolveEffectivePalaceMajorStars(palaces, palace);
    return {
      cluster: '空宫借星',
      ...(stars.length ? { borrowedCluster: detect(stars) } : {}),
    };
  }
  return { cluster: detect(palace.majorStars) };
}

function describeClusterContrast(
  a: ReturnType<typeof classifyPalaceCluster>,
  b: ReturnType<typeof classifyPalaceCluster>,
): string {
  if (a.cluster === '空宫借星' || b.cluster === '空宫借星') {
    if (a.cluster === '空宫借星' && b.cluster === '空宫借星') return '双方皆为空宫借星，易随外在环境与对宫动态调整节奏';
    return '一实一借：空宫借星方更具弹性，易受主星坐守方节奏牵引';
  }
  if (a.cluster === b.cluster) return `同属${a.cluster}节奏，内在步调相近`;
  return CLUSTER_CONTRAST_NOTES[`${a.cluster}|${b.cluster}`]
    ?? CLUSTER_CONTRAST_NOTES[`${b.cluster}|${a.cluster}`]
    ?? `${a.cluster}与${b.cluster}节奏对照`;
}

function formatCorePalaceProfile(
  palaces: readonly NatalPalace[],
  palace: NatalPalace | undefined,
  isChildren: boolean,
): { text: string; clusterInfo: ReturnType<typeof classifyPalaceCluster> } {
  if (!palace) {
    return { text: '未定位', clusterInfo: { cluster: '空宫借星' } };
  }
  const { stars, isBorrowed, sourcePalace } = resolveEffectivePalaceMajorStars(palaces, palace);
  const starText = stars.map((s) => formatZiweiStarLabel(s)).join('、');
  const clusterInfo = classifyPalaceCluster(palaces, palace);
  const clusterTag = clusterInfo.borrowedCluster
    ? `空宫借星·借${clusterInfo.borrowedCluster}`
    : clusterInfo.cluster;
  const majorText = isBorrowed && sourcePalace
    ? `空宫借对宫${formatDisplayPalaceName(sourcePalace.name, isChildren)}(${sourcePalace.earthlyBranch})[${starText || '无主星'}]`
    : (starText || '空宫无主星');
  const minorHits: string[] = [];
  for (const s of [...(palace.minorStars ?? []), ...(palace.adjectiveStars ?? [])]) {
    if (s.mutagen) minorHits.push(formatZiweiStarLabel(s));
    else if (MALEFIC_STARS.has(s.name)) minorHits.push(s.name);
  }
  const shaNote = minorHits.length ? `；辅煞[${[...new Set(minorHits)].join('、')}]` : '';
  const palTag = `${formatDisplayPalaceName(palace.name, isChildren)}(${palace.heavenlyStem}${palace.earthlyBranch}${palace.isBodyPalace ? '·身' : ''})`;
  return { text: `${palTag}：${majorText}${shaNote}｜${clusterTag}`, clusterInfo };
}

function stripBorrowSuffix(target: string): string {
  return target.replace(/(?:\(空宫借星\))+$/u, '');
}

/**
 * 构建紫微双人合盘「关系专轴合参」计算块：
 * - 仅在选定双盘且非纯 general 场景输出；纯 general 零开销返回空串。
 * - children 场景严格过滤婚恋/姻缘/配偶/夫妻措辞，且不做跨体系打分。
 */
export function buildZiweiSynastryRelationshipBlock(
  data: ZiweiSynastryData,
  question: string,
  peopleInput?: Record<ZiweiSynastryPersonId, string>,
  currentTime?: string,
  preparedCrossFlying?: ReturnType<typeof locateCrossFlying>,
): string {
  if (!data.selected) return '';
  let relationship = resolveEffectiveZiweiSynastryRelationship(data.input.relationship, question);
  if (relationship === 'general') return '';
  const isMinorCase = isMinorZiweiSynastryCase(data, question, currentTime);
  if (isMinorCase && (relationship === 'marriage' || relationship === 'inlaws')) relationship = 'children';
  const role = roles[relationship];
  if (!role) return '';

  const isChildren = relationship === 'children';
  const suppressRomantic = isChildren || isMinorCase;
  const people: Record<ZiweiSynastryPersonId, string> = peopleInput ?? promptSynastryNames(data.input);
  const replaceNames = (text: string) => substituteSynastryNames(text, people);

  const focusList = [...(RELATION_FOCUS_PALACES[relationship] ?? ['命', '夫妻'])];
  if (relationship === 'marriage' && /(?:异地|跨城|同城|定居|搬迁|迁居|两地|出差|出海)/u.test(stripNegatedClauses(question))) {
    if (!focusList.includes('迁移')) focusList.push('迁移');
    if (!focusList.includes('田宅')) focusList.push('田宅');
  }
  const focusNormSet = new Set(focusList.map((name) => normalizeZiweiPalaceName(name)));

  const { person1: p1Natal, person2: p2Natal } = data.selected.natal;
  const p1ByBranch = new Map(p1Natal.palaces.map((p) => [p.earthlyBranch, p]));
  const p2ByBranch = new Map(p2Natal.palaces.map((p) => [p.earthlyBranch, p]));

  // 1. 双方关系核心宫位配置、亮度、生年四化、煞忌与星群节奏对照
  const coreCompareLines = focusList.map((rawKey) => {
    const norm = normalizeZiweiPalaceName(rawKey);
    const p1Pal = p1Natal.palaces.find((p) => normalizeZiweiPalaceName(p.name) === norm);
    const p2Pal = p2Natal.palaces.find((p) => normalizeZiweiPalaceName(p.name) === norm);
    const prof1 = formatCorePalaceProfile(p1Natal.palaces, p1Pal, suppressRomantic);
    const prof2 = formatCorePalaceProfile(p2Natal.palaces, p2Pal, suppressRomantic);
    const keyLabel = formatDisplayPalaceName(rawKey === '命' ? '命宫' : rawKey, suppressRomantic);
    const contrast = describeClusterContrast(prof1.clusterInfo, prof2.clusterInfo);
    return `  - ${keyLabel}对照：${people.person1} ${prof1.text} ｜ ${people.person2} ${prof2.text}（${contrast}）`;
  });

  // 2. 提取直接命中关系核心宫位的双向同支叠合
  const formatOverlayMajors = (palaces: readonly NatalPalace[], pal: NatalPalace | undefined, fallbackStars: readonly string[]) => {
    if (!pal) return fallbackStars.join('、') || '空宫';
    const { stars, isBorrowed, sourcePalace } = resolveEffectivePalaceMajorStars(palaces, pal);
    if (!stars.length) return '空宫';
    const text = stars.map((s) => formatZiweiStarLabel(s)).join('、');
    return isBorrowed && sourcePalace
      ? `空借${formatDisplayPalaceName(sourcePalace.name, suppressRomantic)}[${text}]`
      : text;
  };
  const coreOverlayEntries = data.selected.evidence.overlays
    .filter((o) => o.sourcePerson === 'person1')
    .map((o) => {
      const hit1 = focusNormSet.has(normalizeZiweiPalaceName(o.sourcePalace));
      const hit2 = focusNormSet.has(normalizeZiweiPalaceName(o.targetPalace));
      return { o, hit1, hit2, weight: (hit1 ? 1 : 0) + (hit2 ? 1 : 0) };
    })
    .filter((item) => item.weight > 0)
    .sort((a, b) => b.weight - a.weight);

  const overlayLines = coreOverlayEntries.map(({ o, hit1, hit2 }) => {
    const p1Pal = p1ByBranch.get(o.earthlyBranch);
    const p2Pal = p2ByBranch.get(o.earthlyBranch);
    const s1 = formatOverlayMajors(p1Natal.palaces, p1Pal, o.sourceMajorStars);
    const s2 = formatOverlayMajors(p2Natal.palaces, p2Pal, o.targetMajorStars);
    const mutual = hit1 && hit2 ? '［双方核心互叠］' : '';
    return `  - ${people.person1}${formatDisplayPalaceName(o.sourcePalace, suppressRomantic)}${o.sourceBody ? '(身)' : ''}(${s1}) ↔ ${people.person2}${formatDisplayPalaceName(o.targetPalace, suppressRomantic)}${o.targetBody ? '(身)' : ''}(${s2}) 于${o.earthlyBranch}宫${mutual}`;
  });

  // 3. 复用 flyingBalance / crossFlying 提炼直落关系核心宫位的双向飞禄、飞权科、飞忌与叠忌承压点
  const crossFlying = preparedCrossFlying ?? data.selected.evidence.crossFlying ?? locateCrossFlying(p1Natal, p2Natal);
  const needsMobilityBalance = relationship === 'marriage' && MARRIAGE_MOBILITY_RE.test(question);
  const balance = relationship !== data.selected.evidence.flyingBalance.relationship || needsMobilityBalance
    ? buildZiweiSynastryFlyingBalance(p1Natal, p2Natal, relationship, crossFlying, data.selected.evidence.crossMutagens, question)
    : data.selected.evidence.flyingBalance;

  const isCoreTarget = (palaceName: string, oppClashTarget?: string) => {
    if (focusNormSet.has(normalizeZiweiPalaceName(palaceName))) return true;
    if (!oppClashTarget) return false;
    return focusNormSet.has(normalizeZiweiPalaceName(stripBorrowSuffix(oppClashTarget)));
  };

  const sortBySourceFocus = <T extends { sourcePalace: string }>(items: readonly T[]) =>
    [...items].sort((a, b) =>
      Number(focusNormSet.has(normalizeZiweiPalaceName(b.sourcePalace)))
      - Number(focusNormSet.has(normalizeZiweiPalaceName(a.sourcePalace))));

  const formatCrossDir = (dir: ZiweiSynastryPersonId, mutagens: ReadonlySet<string>) => {
    const hits = sortBySourceFocus(
      crossFlying.paths.filter((p) =>
        p.sourcePerson === dir
        && mutagens.has(p.mutagen)
        && focusNormSet.has(normalizeZiweiPalaceName(p.targetPalace))),
    );
    return hits.map((p) =>
      `${formatDisplayPalaceName(p.sourcePalace, suppressRomantic)}飞${p.mutagen}(${p.star})→${formatDisplayPalaceName(p.targetPalace, suppressRomantic)}${p.targetBody ? '(身)' : ''}(${p.targetBranch})`);
  };

  const natalLuFor = (items: readonly string[]) =>
    items
      .filter((item) => {
        const m = /^生年化禄\(([^)]+)\)入(.+)$/.exec(item);
        if (!m) return false;
        const target = m[2]!.replace(/\(身\)$/, '');
        return focusNormSet.has(normalizeZiweiPalaceName(target));
      })
      .map((item) => item.replace(/\)入(.+)$/, (_, target: string) => {
        const hasBody = target.endsWith('(身)');
        const clean = target.replace(/\(身\)$/, '');
        return `)入${formatDisplayPalaceName(clean, suppressRomantic)}${hasBody ? '(身)' : ''}`;
      }));

  const p1Lu = [...formatCrossDir('person1', new Set(['禄'])), ...natalLuFor(balance.p1ToP2Lu)];
  const p2Lu = [...formatCrossDir('person2', new Set(['禄'])), ...natalLuFor(balance.p2ToP1Lu)];
  const p1QuanKe = formatCrossDir('person1', new Set(['权', '科']));
  const p2QuanKe = formatCrossDir('person2', new Set(['权', '科']));

  const coreJi = balance.jiModulations
    .filter((m) => isCoreTarget(m.targetPalace, m.oppClashTarget))
    .sort((a, b) => {
      const rank = (m: (typeof balance.jiModulations)[number]) =>
        m.status === '叠忌承压' ? 0 : (m.aggravationFactors ?? []).some((f) => /叠忌|自化忌|夹制/.test(f)) ? 1 : 2;
      return rank(a) - rank(b);
    });
  const stressJi = coreJi.filter((m) =>
    m.status === '叠忌承压'
    || (m.aggravationFactors ?? []).some((f) => /叠忌|自化忌|夹制/.test(f)));

  const formatJiItem = (m: (typeof coreJi)[number]) => {
    const from = m.direction === 'person1->person2' ? people.person1 : people.person2;
    const to = m.direction === 'person1->person2' ? people.person2 : people.person1;
    const srcPal = m.sourcePalace.replace(/\(来因同源生年\)$/, '');
    const srcLabel = `${formatDisplayPalaceName(srcPal, suppressRomantic)}${m.sourcePalace.includes('来因同源生年') ? '(来因同源生年)' : ''}`;
    const oppClean = m.oppClashTarget ? stripBorrowSuffix(m.oppClashTarget) : '';
    const oppTag = m.oppClashTarget
      ? `［忌冲${formatDisplayPalaceName(oppClean, suppressRomantic)}${m.oppClashTarget.includes('(空宫借星)') ? '(空宫借星)' : ''}］`
      : '';
    const aggr = m.aggravationFactors?.length
      ? `｜叠险：${m.aggravationFactors.slice(0, 2).map(replaceNames).join('、')}`
      : '';
    const relief = m.reliefFactors.length
      ? m.reliefFactors.slice(0, 3).map(replaceNames).join('、')
      : '无明解';
    return `${from}${srcLabel}${m.sourceType}(${m.star})→${to}${formatDisplayPalaceName(m.targetPalace, suppressRomantic)}${m.targetBody ? '(身)' : ''}${oppTag}(${m.targetBranch})［${m.status}：${relief}${aggr}］`;
  };

  const lines = [
    `【关系专轴合参·${role.label}】`,
    ...(isChildren ? ['注：亲子专轴聚焦教养互动、代际沟通与家庭照护边界，不做量化打分。'] : []),
    `核心宫位配置与星群节奏（${focusList.map((n) => formatDisplayPalaceName(n === '命' ? '命宫' : n, suppressRomantic)).join(' / ')}）：`,
    ...coreCompareLines,
    `核心宫位双向同支叠合：`,
    ...(overlayLines.length ? overlayLines : ['  - 双方当前核心宫位未见直接同支叠合']),
    `核心宫位双向飞化牵引（直落或忌冲核心宫）：`,
    `  - 双向飞禄：${people.person1}→${people.person2}[${p1Lu.join('、') || '无'}] ｜ ${people.person2}→${people.person1}[${p2Lu.join('、') || '无'}]`,
    `  - 双向飞权科：${people.person1}→${people.person2}[${formatCappedList(p1QuanKe, 6) || '无'}] ｜ ${people.person2}→${people.person1}[${formatCappedList(p2QuanKe, 6) || '无'}]`,
    `  - 双向飞忌与叠忌承压：${coreJi.length ? formatCappedList(coreJi, 10, { sep: '；', unit: '条', render: formatJiItem }) : '未见飞忌或生年化忌直落/忌冲本关系核心宫位'}`,
    `  - 叠忌承压焦点：${stressJi.length ? stressJi.map((m) => {
      const from = m.direction === 'person1->person2' ? people.person1 : people.person2;
      const to = m.direction === 'person1->person2' ? people.person2 : people.person1;
      const src = formatDisplayPalaceName(m.sourcePalace.replace(/\(来因同源生年\)$/, ''), suppressRomantic);
      const reason = (m.aggravationFactors ?? []).filter((f) => /叠忌|自化忌|夹制/.test(f)).slice(0, 2).map(replaceNames).join('、');
      return `${to}${formatDisplayPalaceName(m.targetPalace, suppressRomantic)}(${m.targetBranch})受${from}${src}${m.star}忌[${m.status}${reason ? `：${reason}` : ''}]`;
    }).join('；') : '本关系核心宫位未检出叠忌承压点'}`,
  ];

  const output = lines.join('\n');
  return suppressRomantic ? sanitizeChildrenWording(output) : output;
}
