import { isChong } from '../calendar';
import { isKe, isSheng } from '../ganzhi-foundation';
import { getDunJiaStem } from '../qimen/layout';
import { branchPalaces, getOppositePalace, QIMEN_PALACE_ELEMENTS } from '../qimen/palace';

export interface QimenGongLike {
  gong?: number; name?: string; element?: string; palaceNumber?: number; palaceName?: string; diZhi?: string[];
  tianPan?: { stem?: string; companionStem?: string; star?: string; companionStar?: string };
  diPan?: { stem?: string }; renPan?: { door?: string }; jiuXing?: { star?: string }; shenPan?: { god?: string };
  horse?: boolean; isVoid?: boolean; isEmpty?: boolean;
}

export const palaceNumber = (palace: QimenGongLike) => palace.gong ?? palace.palaceNumber;
export const stars = (palace: QimenGongLike) => [palace.tianPan?.star, palace.tianPan?.companionStar, palace.jiuXing?.star]
  .filter((star): star is string => Boolean(star));
export const hasStem = (palace: QimenGongLike, stem: string) => palace.tianPan?.stem === stem || palace.tianPan?.companionStem === stem;

const isGongVoid = (gong: QimenGongLike, voidBranches: readonly string[]) => {
  const number = palaceNumber(gong);
  const branches = gong.diZhi ?? Object.keys(branchPalaces).filter((branch) => branchPalaces[branch] === number);
  return Boolean(gong.isVoid || gong.isEmpty || branches.some((branch) => voidBranches.includes(branch)));
};

const gongClashedByTime = (gong: QimenGongLike, ganzhi?: { month?: string; day?: string }) => {
  const number = palaceNumber(gong);
  const branches = gong.diZhi ?? Object.keys(branchPalaces).filter((branch) => branchPalaces[branch] === number);
  const mBr = ganzhi?.month?.[1];
  const dBr = ganzhi?.day?.[1];
  return branches.some((b) => (mBr && isChong(b, mBr)) || (dBr && isChong(b, dBr)));
};

export function describePair(
  aLabel: string,
  a: QimenGongLike,
  bLabel: string,
  b: QimenGongLike,
  voidBranches: readonly string[] = [],
  ganzhi?: { month?: string; day?: string },
  compact = false,
): string {
  const aNum = palaceNumber(a), bNum = palaceNumber(b);
  if (!aNum || !bNum) return '';
  if (aNum === bNum) return `${aLabel}与${bLabel}同落${aNum}宫（紧贴联动）`;
  const first = a.element ?? QIMEN_PALACE_ELEMENTS[aNum] ?? '', second = b.element ?? QIMEN_PALACE_ELEMENTS[bNum] ?? '';
  const left = `${aLabel}[${aNum}宫${first}]`, right = `${bLabel}[${bNum}宫${second}]`;
  const aVoid = isGongVoid(a, voidBranches), bVoid = isGongVoid(b, voidBranches);
  const aVoidClashed = aVoid && gongClashedByTime(a, ganzhi);
  const bVoidClashed = bVoid && gongClashedByTime(b, ganzhi);
  const deathOrXuanTag = (g: QimenGongLike) => {
    const hits = [
      g.renPan?.door === '死门' ? '死门' : '',
      g.shenPan?.god?.includes('玄武') ? '玄武' : '',
    ].filter(Boolean);
    return hits.length ? `（值${hits.join('/')}·防暗耗）` : '（事来就我）';
  };
  const hasObstacleOnB = compact && (
    hasStem(b, '庚')
    || b.renPan?.door === '伤门' || b.renPan?.door === '死门' || b.renPan?.door === '惊门' || b.renPan?.door === '杜门'
    || Boolean(b.shenPan?.god?.includes('白虎') || b.shenPan?.god?.includes('玄武'))
  );
  const relation = first === second ? `${left}与${right}比和`
    : isSheng(first, second) ? `${left}生${right}（主动付出）${aVoid ? (aVoidClashed ? '[施生逢冲空]' : '[施生空]') : ''}`
      : isSheng(second, first) ? `${right}生${left}${deathOrXuanTag(b)}${bVoid ? (bVoidClashed ? '[施生逢冲空]' : '[施生空]') : ''}`
        : isKe(first, second) ? `${left}克${right}${bVoid ? (bVoidClashed ? '（空逢月/日冲·暂动仍待填实）' : '（克空难实）') : hasObstacleOnB ? '（宫克但临庚/凶门难轻控）' : '（可掌控费力）'}` : `${right}克${left}（外境施压）`;
  return relation + (getOppositePalace(aNum) === bNum ? '兼对宫相冲' : '');
}

export interface QimenRelationFactLike {
  fromGong?: number;
  toGong?: number;
  promptText: string;
}

function replacePalaceRoleLabels(
  palace: QimenGongLike | undefined,
  text: string,
  ganzhi: { year?: string; month?: string; day?: string; hour?: string },
): string {
  if (!palace) return text;
  const roleMap: Array<[string, string | undefined]> = [
    ['日干落宫', ganzhi.day],
    ['时干落宫', ganzhi.hour],
    ['年干落宫', ganzhi.year],
    ['月干落宫', ganzhi.month],
  ];
  let result = text;
  for (const [label, cycle] of roleMap) {
    if (!result.includes(label) || !cycle) continue;
    const stem = cycle[0] === '甲' ? getDunJiaStem(cycle) : cycle[0];
    const inTian = hasStem(palace, stem);
    const inDi = palace.diPan?.stem === stem;
    const exact = inTian && inDi ? `${label.slice(0, 2)}天地同宫` : inTian ? `天盘${label.slice(0, 2)}` : inDi ? `地盘${label.slice(0, 2)}` : label;
    result = result.replaceAll(label, exact);
  }
  return result;
}

function disambiguateQimenRelationText(
  gongs: readonly QimenGongLike[],
  ganzhi: { year?: string; month?: string; day?: string; hour?: string } | undefined,
  fact: QimenRelationFactLike,
): string {
  if (!ganzhi) return fact.promptText;
  if (fact.promptText.includes('[')) {
    return fact.promptText.replace(/([坎坤震巽中乾兑艮离][一二三四五六七八九]宫)\[([^\]]+)\]/gu, (full, palaceName: string, body: string) => {
      const palace = gongs.find((g) => (g.name ?? g.palaceName) === palaceName);
      if (!palace) return full;
      return `${palaceName}[${replacePalaceRoleLabels(palace, body, ganzhi)}]`;
    });
  }
  if (!fact.toGong) return fact.promptText;
  const palace = gongs.find((g) => palaceNumber(g) === fact.toGong);
  return replacePalaceRoleLabels(palace, fact.promptText, ganzhi);
}

export function refineQimenCandidateRelations(
  gongs: readonly QimenGongLike[],
  ganzhi: { year?: string; month?: string; day?: string; hour?: string } | undefined,
  relations: ReadonlyArray<string | QimenRelationFactLike>,
  coveredPairs?: ReadonlySet<string>,
): string[] {
  const seenPairs = new Set<string>();
  const out: string[] = [];
  for (const rel of relations) {
    const fact: QimenRelationFactLike = typeof rel === 'string' ? { promptText: rel } : rel;
    if (fact.fromGong && fact.toGong) {
      const a = Math.min(fact.fromGong, fact.toGong);
      const b = Math.max(fact.fromGong, fact.toGong);
      const undirected = `${a}-${b}`;
      if (coveredPairs?.has(undirected)) continue;
      if (seenPairs.has(undirected)) continue;
      seenPairs.add(undirected);
    }
    out.push(disambiguateQimenRelationText(gongs, ganzhi, fact));
  }
  return out;
}
