import { sanitizeMinorRomanceWording } from '../minor-guard';
import { formatCappedList } from '../shared/list-format';
import { kvLines } from '../shared/declarative';
import {
  ZIWEI_GOOD_AUX_STARS as GOOD_AUX_STARS,
  ZIWEI_SHA_AUX_STARS as SHA_AUX_STARS,
  ZIWEI_VOID_STARS as VOID_STARS,
} from './constants';
import {
  resolveEffectivePalaceMajorStars,
  resolveHiddenCombinePalace,
  resolveOppositePalaceIndex,
} from './palace-utils';

type StarLike = { name: string; brightness?: string; mutagen?: string };
type FlyingTransformLike = { mutagen: string; star: string; targetIndex?: number; targetName: string; relation: string };

export type StructurePalaceInput = {
  index: number;
  name: string;
  heavenlyStem?: string;
  earthlyBranch: string;
  isBodyPalace?: boolean;
  isOriginalPalace?: boolean;
  majorStars: readonly StarLike[];
  minorStars: readonly StarLike[];
  adjectiveStars?: readonly { name: string; mutagen?: string; brightness?: string }[];
  flyingTransformations: readonly FlyingTransformLike[];
};

const CORE_ZIWEI_PALACES = new Set(['命宫', '财帛', '官禄', '夫妻', '福德', '迁移', '田宅']);
const MINOR_CORE_ZIWEI_PALACES = new Set(['命宫', '财帛', '官禄', '福德', '迁移', '田宅']);

const FLANK_SPECS: ReadonlyArray<{ a: string; b: string; highlightLabel: string; summaryLabel: string }> = [
  { a: '擎羊', b: '陀罗', highlightLabel: '羊陀夹', summaryLabel: '羊陀夹' },
  { a: '火星', b: '铃星', highlightLabel: '火铃夹', summaryLabel: '火铃夹' },
  { a: '地空', b: '地劫', highlightLabel: '空劫夹', summaryLabel: '空劫夹' },
  { a: '太阳', b: '太阴', highlightLabel: '日月夹', summaryLabel: '日月夹' },
  { a: '文昌', b: '文曲', highlightLabel: '昌曲夹', summaryLabel: '昌曲夹' },
  { a: '左辅', b: '右弼', highlightLabel: '左右夹', summaryLabel: '辅弼夹' },
  { a: '天魁', b: '天钺', highlightLabel: '魁钺夹', summaryLabel: '魁钺夹' },
];

const getAllStars = (p: StructurePalaceInput): readonly StarLike[] => [
  ...p.majorStars,
  ...p.minorStars,
  ...(p.adjectiveStars ?? []),
];

const hasMutagen = (p: StructurePalaceInput, mutagen: string) =>
  [...p.majorStars, ...p.minorStars].some((s) => s.mutagen === mutagen);

const hasStarMutagen = (p: StructurePalaceInput, starName: string, mutagen: string) =>
  [...p.majorStars, ...p.minorStars].some((s) => s.name === starName && s.mutagen === mutagen);

const hasFallenStar = (p: StructurePalaceInput, starName: string) =>
  [...p.majorStars, ...p.minorStars].some((s) => s.name === starName && s.brightness === '陷');

/** 共享夹宫检测（供结构核验与焦点宫摘要共用，杜绝重复判定）。 */
function evaluatePalaceFlankings(
  byIdx: ReadonlyMap<number, StructurePalaceInput>,
  palace: StructurePalaceInput,
  palaceLabel: string,
): { highlightTags: string[]; summaryTags: string[] } {
  const prev = byIdx.get((palace.index + 11) % 12);
  const next = byIdx.get((palace.index + 1) % 12);
  if (!prev || !next) return { highlightTags: [], summaryTags: [] };

  const prevSet = new Set(getAllStars(prev).map((s) => s.name));
  const nextSet = new Set(getAllStars(next).map((s) => s.name));
  const localNames = new Set(getAllStars(palace).map((s) => s.name));
  const hasVoidOrJi = localNames.has('地空') || localNames.has('地劫') || hasMutagen(palace, '忌');
  const highlightTags: string[] = [];
  const summaryTags: string[] = [];

  for (const spec of FLANK_SPECS) {
    const pairAB = prevSet.has(spec.a) && nextSet.has(spec.b);
    const pairBA = prevSet.has(spec.b) && nextSet.has(spec.a);
    if (!pairAB && !pairBA) continue;

    if (spec.highlightLabel === '羊陀夹') {
      const hasLocalSha = [...SHA_AUX_STARS].some((sha) => localNames.has(sha));
      if (hasMutagen(palace, '忌')) {
        highlightTags.push(`羊陀夹忌（${palaceLabel}坐生年化忌受邻宫羊陀夹制）`);
      } else if (hasLocalSha) {
        highlightTags.push(`羊陀夹煞（${palaceLabel}见煞受邻宫羊陀夹制）`);
      } else if (localNames.has('禄存')) {
        highlightTags.push(`羊陀夹禄（${palaceLabel}禄存守宫，护禄守成）`);
      } else {
        highlightTags.push(`${spec.highlightLabel}${palaceLabel}`);
      }
      summaryTags.push(spec.summaryLabel);
    } else if (spec.highlightLabel === '昌曲夹') {
      const jiBroken = hasStarMutagen(prev, '文昌', '忌') || hasStarMutagen(prev, '文曲', '忌')
        || hasStarMutagen(next, '文昌', '忌') || hasStarMutagen(next, '文曲', '忌');
      highlightTags.push(jiBroken || hasVoidOrJi
        ? `昌曲夹${palaceLabel}（见化忌/空劫破夹，不成纯吉夹）`
        : `${spec.highlightLabel}${palaceLabel}`);
      summaryTags.push(jiBroken ? '昌曲夹(带忌减力)' : spec.summaryLabel);
    } else if (spec.highlightLabel === '日月夹') {
      const sunMoonFallen = (pairAB && (hasFallenStar(prev, '太阳') || hasFallenStar(next, '太阴')))
        || (pairBA && (hasFallenStar(prev, '太阴') || hasFallenStar(next, '太阳')));
      const jiOrVoid = hasMutagen(prev, '忌') || hasMutagen(next, '忌') || localNames.has('地空') || localNames.has('地劫');
      highlightTags.push(sunMoonFallen || jiOrVoid
        ? `日月夹${palaceLabel}（见落陷/忌破夹，不成纯吉夹）`
        : `${spec.highlightLabel}${palaceLabel}`);
      const sunMoonSummaryFlaw = sunMoonFallen
        || hasStarMutagen(prev, '太阳', '忌') || hasStarMutagen(prev, '太阴', '忌')
        || hasStarMutagen(next, '太阳', '忌') || hasStarMutagen(next, '太阴', '忌')
        || jiOrVoid;
      summaryTags.push(sunMoonSummaryFlaw ? '日月夹(见落陷/忌破)' : spec.summaryLabel);
    } else {
      highlightTags.push(`${spec.highlightLabel}${palaceLabel}`);
      summaryTags.push(spec.summaryLabel);
    }
  }

  const positive = ['科', '权', '禄'] as const;
  if (positive.some((m) => hasMutagen(prev, m)) && positive.some((m) => hasMutagen(next, m))) {
    const found = positive.filter((m) => hasMutagen(prev, m) || hasMutagen(next, m));
    const flankPrefix = found.length === 3 ? '科权禄' : found.join('');
    const hasFlaw = hasMutagen(prev, '忌') || hasMutagen(next, '忌') || hasVoidOrJi;
    highlightTags.push(`${flankPrefix}夹${palaceLabel}${hasFlaw ? '（见忌/空劫破夹，不成纯吉夹）' : ''}`);
    summaryTags.push(`${flankPrefix}夹${hasFlaw ? '(带忌/空劫减力)' : ''}`);
  }

  if (palace.majorStars.some((s) => s.name === '天相')) {
    const hasCai = (pal: StructurePalaceInput) => new Set(getAllStars(pal).map((s) => s.name)).has('禄存') || hasMutagen(pal, '禄');
    if ((hasCai(prev) && nextSet.has('天梁')) || (hasCai(next) && prevSet.has('天梁'))) {
      const broken = hasMutagen(prev, '忌') || hasMutagen(next, '忌') || hasVoidOrJi;
      highlightTags.push(`财荫夹印${palaceLabel}${broken ? '（见忌/空劫破夹，不成纯吉夹）' : '（禄+天梁夹天相吉夹）'}`);
      summaryTags.push(`财荫夹印${broken ? '(见忌/空劫破夹)' : ''}`);
    }
    const hasXingSide = (pal: StructurePalaceInput, set: Set<string>) =>
      set.has('天梁') || set.has('天刑') || set.has('擎羊') || hasMutagen(pal, '忌');
    const xingJiClamp = (hasXingSide(prev, prevSet) && hasMutagen(next, '忌'))
      || (hasXingSide(next, nextSet) && hasMutagen(prev, '忌'))
      || ((prevSet.has('天刑') || prevSet.has('擎羊')) && nextSet.has('天梁') && (hasMutagen(prev, '忌') || hasMutagen(next, '忌') || hasMutagen(palace, '忌')))
      || ((nextSet.has('天刑') || nextSet.has('擎羊')) && prevSet.has('天梁') && (hasMutagen(prev, '忌') || hasMutagen(next, '忌') || hasMutagen(palace, '忌')));
    if (xingJiClamp) {
      highlightTags.push(`刑忌夹印${palaceLabel}（天相受邻宫刑/梁与化忌夹制，防文书契约官非）`);
      summaryTags.push('刑忌夹印');
    }
  }

  return { highlightTags, summaryTags };
}

/**
 * 紫微斗数确定性结构核验：空宫借星口径（借主星/四化/亮度、不借六煞与禄存）+ 夹宫（吉夹/凶夹/刑忌夹印）+ 自化、对宫射入与六合暗合宫联动。
 */
export function buildZiweiStructureHighlights(
  palaces: readonly StructurePalaceInput[],
  options?: { isMinor?: boolean },
): string {
  if (palaces.length !== 12) return '';
  const ordered = [...palaces].sort((a, b) => a.index - b.index);
  const palacesByIndex = new Map(ordered.map((palace) => [palace.index, palace]));
  const corePalaces = options?.isMinor ? MINOR_CORE_ZIWEI_PALACES : CORE_ZIWEI_PALACES;
  const core = ordered.filter((palace) => corePalaces.has(palace.name) || palace.isBodyPalace);
  const tag = (p: StructurePalaceInput) => (p.isBodyPalace ? `${p.name}(身)` : p.name);

  const emptyBorrows = core.filter((p) => !p.majorStars.length).flatMap((p) => {
    const { stars, sourcePalace: opposite } = resolveEffectivePalaceMajorStars(ordered, p);
    if (!opposite) return [];
    const borrowed = stars.map(({ name, brightness, mutagen }) =>
      `${name}${brightness === '不' ? '不得' : brightness ?? ''}${mutagen ? `·化${mutagen}` : ''}`).join('、') || '无主星';
    const names = new Set(getAllStars(p).map((s) => s.name));
    const localSha = [...SHA_AUX_STARS].some((sha) => names.has(sha));
    return `${tag(p)}空宫借对宫${opposite.name}[${borrowed}]（借主星四化亮度·不借六煞禄存·借星只作参照${localSha ? '，本宫见煞防破' : ''}）`;
  });

  const flankingHits: string[] = [];
  for (const p of core) {
    const label = tag(p);
    flankingHits.push(...evaluatePalaceFlankings(palacesByIndex, p, label).highlightTags);
    const localNames = new Set(getAllStars(p).map((s) => s.name));
    const hasLocalKongJie = localNames.has('地空') || localNames.has('地劫');
    const voidStarNames = ['空亡', '截空', '旬空', '截路'].filter((v) => localNames.has(v));
    if (localNames.has('天府') && hasLocalKongJie) {
      flankingHits.push(`天府逢空劫（${label}空库/露库，主库藏虚耗宜严控财务风险）`);
    } else if (localNames.has('天府') && voidStarNames.length) {
      flankingHits.push(`天府逢${voidStarNames.join('/')}（${label}空库/露库，主库藏虚耗宜严控财务风险）`);
    }
    if (localNames.has('紫微') && localNames.has('贪狼') && hasLocalKongJie) {
      flankingHits.push(`紫贪逢空劫（${label}主星见空劫破格，减权护身防虚浮）`);
    }
    if (localNames.has('禄存') && hasLocalKongJie) {
      flankingHits.push(`禄存逢空劫破禄（${label}正禄受损，防财库透支）`);
    }
  }

  const selfMutagens: string[] = [];
  const oppMutagens: string[] = [];
  const hiddenLinks: string[] = [];
  const coreSet = new Set(core.map((c) => c.index));
  const coreNameSet = new Set(core.map((c) => c.name));
  const selfCheckIdx = new Set([
    ...core.map((c) => c.index),
    ...ordered.filter((pal) => pal.name === '仆役').map((pal) => pal.index),
  ]);
  for (const p of ordered) {
    const hiddenOpp = resolveHiddenCombinePalace(ordered, p);
    for (const ft of p.flyingTransformations) {
      const checkSelf = selfCheckIdx.has(p.index)
        ? (ft.mutagen === '禄' || ft.mutagen === '忌' || ft.mutagen === '科' || ft.mutagen === '权')
        : ft.mutagen === '忌';
      if (checkSelf && ft.relation === 'self') {
        selfMutagens.push(`${p.name}离心自化${ft.mutagen}(${ft.star})`);
      } else if (
        ft.relation === 'opposite'
        && (ft.mutagen === '禄' || ft.mutagen === '忌' || ft.mutagen === '权' || ft.mutagen === '科')
        && (coreSet.has(p.index) || coreNameSet.has(ft.targetName) || p.name === '子女' || p.name === '田宅' || p.name === '兄弟')
      ) {
        oppMutagens.push(`${p.name}化${ft.mutagen}${ft.star}→对宫${ft.targetName}${ft.mutagen === '忌' ? `(冲本${p.name})` : ''}`);
      }
      if (
        hiddenOpp
        && (coreSet.has(p.index) || coreSet.has(hiddenOpp.index))
        && (ft.targetIndex === hiddenOpp.index || ft.targetName === hiddenOpp.name)
        && (ft.mutagen === '禄' || ft.mutagen === '忌')
      ) {
        hiddenLinks.push(`${p.name}(${p.earthlyBranch})化${ft.mutagen}${ft.star}→暗合${hiddenOpp.name}(${hiddenOpp.earthlyBranch})`);
      }
    }
  }

  const sortedOpp = [...oppMutagens].sort((a, b) => Number(b.includes('忌')) - Number(a.includes('忌')));
  const sortedHidden = [...hiddenLinks].sort((a, b) => Number(b.includes('化忌')) - Number(a.includes('化忌')));
  const out = kvLines([
    ['- 空宫借星', emptyBorrows.length ? `${emptyBorrows.join('；')}。` : undefined],
    ['- 夹宫格局', flankingHits.length ? `${flankingHits.join('、')}。` : undefined],
    ['- 核心离心自化', selfMutagens.length ? `${selfMutagens.join('、')}。` : undefined],
    ['- 对宫射入', sortedOpp.length ? `${formatCappedList(sortedOpp, 6)}。` : undefined],
    ['- 暗合宫联动', sortedHidden.length ? `${formatCappedList(sortedHidden, 4)}。` : undefined],
  ]).join('\n');
  return options?.isMinor ? sanitizeMinorRomanceWording(out) : out;
}

export interface ZiweiFocusPalaceSummaryItem {
  palaceName: string;
  heavenlyStem: string;
  earthlyBranch: string;
  isBodyPalace: boolean;
  isOriginalPalace: boolean;
  borrowedFrom?: string;
  sanFangMajors: string[];
  goodStars: string[];
  badStars: string[];
  natalMutagens: string[];
  flanking: string[];
  outgoingFlying: string[];
  incomingFlying: string[];
}

/**
 * 渲染期纯函数：按焦点宫列表预计算三方四正完整星群（主星+空宫借主星四化亮度不借煞禄+六吉+六煞+生年四化）、
 * 左右夹宫（含刑忌夹印）以及本宫飞出/他宫射入/对宫忌冲飞星汇总。
 */
export function buildZiweiFocusPalaceSummary(
  palaces: readonly StructurePalaceInput[],
  focusPalaceNames: readonly string[] = ['命宫', '身宫', '财帛', '官禄', '夫妻', '迁移'],
): ZiweiFocusPalaceSummaryItem[] {
  if (!palaces.length) return [];
  const indexed = palaces.map((p, arrayIndex) => ({ ...p, index: p.index ?? arrayIndex }));
  const byIdx = new Map(indexed.map((p) => [p.index, p]));
  const selected: StructurePalaceInput[] = [];
  const seenIdx = new Set<number>();

  for (const name of focusPalaceNames) {
    const target = name === '身宫'
      ? indexed.find((p) => p.isBodyPalace)
      : indexed.find((p) => p.name === name);
    if (target && !seenIdx.has(target.index)) {
      seenIdx.add(target.index);
      selected.push(target);
    }
  }

  return selected.map((palace) => {
    const oppIdx = resolveOppositePalaceIndex(palace.index);
    const opp = byIdx.get(oppIdx);
    const sanFangIdxs = [palace.index, (palace.index + 4) % 12, (palace.index + 8) % 12, oppIdx];
    const borrowedFrom = !palace.majorStars.length && opp
      ? `${opp.name}·${opp.majorStars.map((s) => s.name).join('·') || '空'}`
      : undefined;

    const sanFangMajors: string[] = [];
    const goodStars: string[] = [];
    const badStars: string[] = [];
    const natalMutagens: string[] = [];

    const palaceIsEmpty = !palace.majorStars.length;
    for (const sIdx of sanFangIdxs) {
      const sp = byIdx.get(sIdx);
      if (!sp) continue;
      const role = sIdx === palace.index ? '' : sIdx === oppIdx ? '(对)' : '(合)';
      const skipsCircularBorrow = !sp.majorStars.length && resolveOppositePalaceIndex(sp.index) === palace.index;
      if (!(palaceIsEmpty && sIdx === oppIdx) && !skipsCircularBorrow) {
        const { stars: effectiveMajors, isBorrowed } = resolveEffectivePalaceMajorStars(indexed, sp);
        for (const m of effectiveMajors) {
          const mut = m.mutagen ? `化${m.mutagen}` : '';
          const suffix = isBorrowed
            ? (sIdx === palace.index ? '(借对)' : '(借合)')
            : role;
          sanFangMajors.push(`${m.name}${mut}${suffix}`);
          // 合宫借其对宫时，来源宫不在本组三方四正内；只带主星生年化，不带源宫辅煞。
          if (isBorrowed && m.mutagen && sIdx !== palace.index) {
            natalMutagens.push(`${m.name}${mut}${suffix}`);
          }
        }
      }
      const spStars = getAllStars(sp);
      const spHasVoidOrKongJie = spStars.some((s) => VOID_STARS.has(s.name));
      for (const st of spStars) {
        if (st.name && GOOD_AUX_STARS.has(st.name)) {
          const mut = st.mutagen ? `化${st.mutagen}` : '';
          if (st.mutagen !== '忌') {
            const lucunBroken = st.name === '禄存' && spHasVoidOrKongJie ? '(逢空劫破)' : '';
            goodStars.push(`${st.name}${lucunBroken}${mut}${role}`);
          } else {
            badStars.push(`${st.name}${mut}${role}`);
          }
        }
        if (st.name && SHA_AUX_STARS.has(st.name)) badStars.push(`${st.name}${role}`);
        if (st.mutagen) natalMutagens.push(`${st.name}化${st.mutagen}${role}`);
      }
    }

    const { summaryTags: flanking } = evaluatePalaceFlankings(byIdx, palace, palace.name);

    const outgoingFlying: string[] = [];
    for (const f of palace.flyingTransformations ?? []) {
      if (f.relation === 'self') outgoingFlying.push(`自化${f.mutagen}${f.star}`);
      else if (f.mutagen === '禄' || f.mutagen === '忌') {
        const dirTag = f.relation === 'opposite' ? (f.mutagen === '忌' ? '(冲对)' : '(照对)') : '';
        outgoingFlying.push(`化${f.mutagen}${f.star}→${f.targetName}${dirTag}`);
      }
    }

    const incomingFlying: string[] = [];
    for (const src of indexed) {
      if (src.index === palace.index) continue;
      for (const f of src.flyingTransformations ?? []) {
        const tIdx = f.targetIndex ?? indexed.find((x) => x.name === f.targetName)?.index;
        if (tIdx === palace.index && (f.mutagen === '禄' || f.mutagen === '忌')) {
          incomingFlying.push(`${src.name}${f.mutagen}入(${f.star})`);
        } else if (tIdx === oppIdx && f.mutagen === '忌') {
          incomingFlying.push(`${src.name}忌冲(${f.star})`);
        }
      }
    }

    return {
      palaceName: palace.name,
      heavenlyStem: palace.heavenlyStem ?? '',
      earthlyBranch: palace.earthlyBranch,
      isBodyPalace: Boolean(palace.isBodyPalace),
      isOriginalPalace: Boolean(palace.isOriginalPalace),
      ...(borrowedFrom ? { borrowedFrom } : {}),
      sanFangMajors,
      goodStars,
      badStars,
      natalMutagens: [...new Set(natalMutagens)],
      flanking,
      outgoingFlying,
      incomingFlying,
    };
  });
}

export function formatZiweiFocusPalaceSummary(
  palaces: readonly StructurePalaceInput[],
  focusPalaceNames: readonly string[] = ['命宫', '身宫', '财帛', '官禄', '夫妻', '迁移'],
  options?: { omitOutgoing?: boolean },
): string {
  const items = buildZiweiFocusPalaceSummary(palaces, focusPalaceNames);
  return items.map((item) => {
    const tags = [
      item.isBodyPalace && item.palaceName !== '身宫' ? '身' : '',
      item.isOriginalPalace ? '来因' : '',
      item.borrowedFrom ? `借${item.borrowedFrom}` : '',
    ].filter(Boolean).join('·');
    const head = `${item.palaceName}${item.heavenlyStem}${item.earthlyBranch}${tags ? `(${tags})` : ''}`;
    const flying = [
      !options?.omitOutgoing && item.outgoingFlying.length ? `出:${item.outgoingFlying.join('、')}` : '',
      item.incomingFlying.length ? `入冲:${item.incomingFlying.join('、')}` : '',
    ].filter(Boolean).join('；');
    return `${head}｜三方[${item.sanFangMajors.join('、') || '空'}]${item.goodStars.length ? `｜吉[${item.goodStars.join('、')}]` : ''}${item.badStars.length ? `｜煞[${item.badStars.join('、')}]` : ''}${item.flanking.length ? `｜夹[${item.flanking.join('、')}]` : ''}${flying ? `｜飞[${flying}]` : ''}`;
  }).join('\n');
}
