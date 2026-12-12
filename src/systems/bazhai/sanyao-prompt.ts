import { deriveDaYouNianChain, deriveMultiCourtDaYouNian } from './dayounian';
import { analyzeYangZhaiSanYao } from './sanyao';

const DIR_TOKEN_SRC = '(?:东南|东北|西南|西北|正?[东南西北]|[坎艮震巽离坤兑乾](?=[宫方宅门主灶，、。；\\s]|$)|[子丑寅卯辰巳午未申酉戌亥](?=[山方宫]))';
const DOOR_RE = new RegExp(`(?:入户门|大门|正门|门位|门)(?:[在居落坐为朝：:])?\\s*(${DIR_TOKEN_SRC})`, 'u');
const MASTER_RE = new RegExp(`(?:主卧|主房|主人房|卧室|主)(?:[在居落坐为：:])?\\s*(${DIR_TOKEN_SRC})`, 'u');
const STOVE_RE = new RegExp(`(?:灶座|灶位|厨灶|炉灶|厨房|灶)(?:[在居落坐为：:])?\\s*(${DIR_TOKEN_SRC})`, 'u');
const STOVE_FACING_RE = new RegExp(`(?:灶口|炉口)(?:[朝向为在：:])+\\s*(${DIR_TOKEN_SRC})`, 'u');
const COURT_RE = new RegExp(`(?:[一二三四五]进|前院|中院|后院)(?:[在居落坐为：:])?\\s*(${DIR_TOKEN_SRC})`, 'gu');
const MULTI_COURT_LIST_RE = new RegExp(`(?:穿宫|多进)(?:[：:为在])?\\s*(${DIR_TOKEN_SRC}(?:\\s*[→、,，]\\s*${DIR_TOKEN_SRC})+)`, 'u');

/** 从提问文本中提取可选的门/主/灶/灶口与多进穿宫方位。 */
export function extractSanYaoAndCourtsFromQuestion(question: string): {
  door?: string;
  master?: string;
  stove?: string;
  stoveFacing?: string;
  courts?: string[];
  explicitSanYao: boolean;
  wantsSanYaoOrChain: boolean;
} {
  if (!question.trim()) return { explicitSanYao: false, wantsSanYaoOrChain: false };
  const door = DOOR_RE.exec(question)?.[1];
  const master = MASTER_RE.exec(question)?.[1];
  const stove = STOVE_RE.exec(question)?.[1];
  const stoveFacing = STOVE_FACING_RE.exec(question)?.[1];
  const courtMatches = [...question.matchAll(COURT_RE)].map((m) => m[1]!);
  const listMatch = MULTI_COURT_LIST_RE.exec(question)?.[1];
  const listedCourts = listMatch
    ? listMatch.split(/\s*[→、,，]\s*/u).filter(Boolean)
    : [];
  const rawCourts = listedCourts.length >= 2 ? listedCourts : courtMatches;
  const resolvedDoor = door ?? (listedCourts.length >= 2 ? listedCourts[0] : undefined);
  const courts = listedCourts.length >= 2 && resolvedDoor === listedCourts[0] ? listedCourts.slice(1) : rawCourts;
  return {
    door: resolvedDoor,
    master,
    stove,
    stoveFacing,
    courts: courts.length ? courts : undefined,
    explicitSanYao: Boolean(resolvedDoor && master && stove),
    wantsSanYaoOrChain: /(?:三要|阳宅三要|门主灶|大游年|翻卦|穿宫|多进)/u.test(question) || Boolean(resolvedDoor && master && stove) || courts.length > 0,
  };
}

/** 统一格式化大游年翻卦链、阳宅三要门主灶定格与多进穿宫核验，供八宅与住宅合参复用。 */
export function formatYangZhaiSanYaoPromptLines(params: {
  baseGuaForChain?: string;
  door: string;
  master: string;
  stove: string;
  stoveFacing?: string;
  house?: string;
  mingGua?: string;
  isTheoreticalFallback?: boolean;
  courts?: readonly string[];
}): string[] {
  const lines: string[] = [];
  if (params.baseGuaForChain) {
    const chain = deriveDaYouNianChain(params.baseGuaForChain);
    lines.push(
      `大游年翻卦（${chain.baseGua}宫${chain.baseDirection}起·上→中→初→中→上→中→初）：${chain.steps.map((s) => `${s.flippedLine}→${s.toGua}${s.direction}(${s.label})`).join('、')}。`,
    );
  }
  const sanYao = analyzeYangZhaiSanYao({
    door: params.door,
    master: params.master,
    stove: params.stove,
    stoveFacing: params.stoveFacing,
    house: params.house,
    mingGua: params.mingGua,
  });
  const prefix = params.isTheoreticalFallback ? '理论选址阳宅三要核验：' : '实测阳宅三要核验：';
  const tabooText = sanYao.taboos.length
    ? `；忌讳：${sanYao.taboos.map((t) => `${t.title}(${t.remedy})`).join('；')}`
    : '；未触犯火烧天门/水火相射等三要重忌';
  lines.push(`${prefix}${sanYao.verdict.summary}${tabooText}。`);
  if (params.courts?.length) {
    const multi = deriveMultiCourtDaYouNian(params.door, params.courts);
    lines.push(
      `多进穿宫翻卦（门${sanYao.positions.door.gua}起逐进）：${multi.map((c) => `第${c.courtIndex}进${c.toGua}${c.toDirection}(逐进${c.label}·门直翻${c.fromDoorLabel})`).join('；')}。`,
    );
  }
  return lines;
}

/** 为八宅独立推演提取大游年翻卦链、阳宅三要与多进穿宫摘要行。 */
export function buildBazhaiSanYaoLines(params: {
  question: string;
  firstComparison?: { sitMountain: string; houseGua: string; mingGua: string; year: number | null; match: string };
  houseLuckyDirs: readonly string[];
  mingLuckyDirs: readonly string[];
  bedDir?: string;
  stoveDir?: string;
  fallbackGua?: string;
}): string[] {
  const parsed = extractSanYaoAndCourtsFromQuestion(params.question);
  if (params.firstComparison) {
    const door = parsed.door ?? params.houseLuckyDirs[0];
    const master = parsed.master ?? params.bedDir;
    const stove = parsed.stove ?? params.stoveDir;
    if (door && master && stove) {
      return formatYangZhaiSanYaoPromptLines({
        baseGuaForChain: params.firstComparison.houseGua,
        door,
        master,
        stove,
        stoveFacing: parsed.stoveFacing ?? (params.firstComparison.match === '同组' ? params.houseLuckyDirs[0] : params.mingLuckyDirs[0]),
        house: params.firstComparison.houseGua,
        mingGua: params.firstComparison.mingGua,
        isTheoreticalFallback: !parsed.explicitSanYao,
        courts: parsed.courts,
      });
    }
  }
  if (parsed.explicitSanYao && parsed.door && parsed.master && parsed.stove) {
    return formatYangZhaiSanYaoPromptLines({
      baseGuaForChain: params.fallbackGua,
      door: parsed.door,
      master: parsed.master,
      stove: parsed.stove,
      stoveFacing: parsed.stoveFacing,
      mingGua: params.fallbackGua,
      courts: parsed.courts,
    });
  }
  return params.fallbackGua
    ? formatYangZhaiSanYaoPromptLines({
        baseGuaForChain: params.fallbackGua,
        door: params.fallbackGua,
        master: params.fallbackGua,
        stove: params.fallbackGua,
        isTheoreticalFallback: true,
      }).slice(0, 1)
    : [];
}
