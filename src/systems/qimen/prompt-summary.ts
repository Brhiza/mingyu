import { isKe } from '../ganzhi-foundation';
import type { QimenDirectionFact } from './evidence-types';
import { getDunJiaStem } from './layout';
import { QIMEN_PUNISHMENTS, doorElements, getTianPanStems, hasTianPanStar, hasTianPanStem, stemTombs } from './palace';
import type { QimenData } from './types';

const QIMEN_INNER_YANG = new Set([1, 8, 3, 4]);
const QIMEN_INNER_YIN = new Set([9, 2, 7, 6]);
const QIMEN_SPATIAL_QUERY_RE = /(?:方位|方向|朝向|朝哪|哪里|何方|去哪|选址|出行|出差|旅游|搬家|迁居|座位|工位|求职|找工作|开店|买房)/u;

/** 逐宫扫描门迫、六仪击刑、入墓与旬空四害，供格局制衡与焦点经典抽取复用。 */
export function collectQimenFourHarms(data: QimenData, compact = false) {
  const harms: string[] = [];
  const voidSet = new Set((data.voidPalaces ?? []).map((v) => v.palace));
  let hasMenPo = false;
  let hasRuMu = false;
  let hasJiXing = false;
  let hasYinTombVariantPalace = false;
  const harmGongs = new Set<number>();

  for (const p of data.jiuGongGe) {
    if (p.gong === 5 && data.method !== 'feipan') continue;
    const tags: string[] = [];
    const stems = getTianPanStems(p);
    for (const stem of stems) {
      if (QIMEN_PUNISHMENTS[stem] === p.gong) {
        hasJiXing = true;
        tags.push(stem === p.tianPan.companionStem ? `寄干${stem}击刑` : '击刑');
      }
      const tombInfo = stemTombs[stem];
      if (tombInfo && tombInfo.palace === p.gong) {
        hasRuMu = true;
        const prefix = stem === p.tianPan.companionStem ? `天盘寄干${stem}` : `天盘${stem}`;
        tags.push(`${prefix}入墓(${tombInfo.branch})`);
      }
      if ((stem === '乙' && (p.gong === 2 || p.gong === 6)) || (stem === '辛' && (p.gong === 8 || p.gong === 4))) {
        hasYinTombVariantPalace = true;
      }
    }
    if (voidSet.has(p.gong)) tags.push('旬空');
    const doorEl = p.renPan.door ? doorElements[p.renPan.door] : undefined;
    if (doorEl && p.element && isKe(doorEl, p.element)) {
      hasMenPo = true;
      tags.push(compact ? `${p.renPan.door.replace(/门$/u, '')}·门迫` : `${p.renPan.door}门迫`);
    }
    if (tags.length) {
      harmGongs.add(p.gong);
      harms.push(compact ? `${p.name.replace(/宫$/u, '')}(${tags.join('+')})` : `${p.name}（${tags.join('＋')}）`);
    }
  }

  return { harms, hasMenPo, hasRuMu, hasJiXing, hasYinTombVariantPalace, harmGongs };
}

/** 汇总值符值使内外盘节奏与四害核查摘要。 */
export function buildQimenInnerOuterAndFourHarmsSummary(data: QimenData, compact = false): string {
  const innerSet = data.isYangDun ? QIMEN_INNER_YANG : QIMEN_INNER_YIN;
  const isInner = (gong: number) => innerSet.has(gong);
  const zhiFuPalace = data.jiuGongGe.find((p) => (data.method === 'feipan' || p.gong !== 5) && hasTianPanStar(p, data.zhiFu));
  const zhiShiPalace = data.jiuGongGe.find((p) => (data.method === 'feipan' || p.gong !== 5) && p.renPan.door === data.zhiShi);

  const scopeParts: string[] = [];
  const scopeLabel = (gong: number) => (gong === 5
    ? '中宫·盘内居中'
    : isInner(gong)
      ? (compact ? '内·快' : '内盘·主近主快')
      : (compact ? '外·慢' : '外盘·主远主慢'));
  if (zhiFuPalace) {
    scopeParts.push(`值符${data.zhiFu}落${compact ? zhiFuPalace.name.replace(/宫$/u, '') : zhiFuPalace.name}${compact ? `(${scopeLabel(zhiFuPalace.gong)})` : `（${scopeLabel(zhiFuPalace.gong)}）`}`);
  }
  if (zhiShiPalace) {
    scopeParts.push(`值使${data.zhiShi}落${compact ? zhiShiPalace.name.replace(/宫$/u, '') : zhiShiPalace.name}${compact ? `(${scopeLabel(zhiShiPalace.gong)})` : `（${scopeLabel(zhiShiPalace.gong)}）`}`);
  }
  let paceHint = '';
  if (zhiFuPalace && zhiShiPalace && zhiFuPalace.gong !== 5 && zhiShiPalace.gong !== 5) {
    const fIn = isInner(zhiFuPalace.gong);
    const sIn = isInner(zhiShiPalace.gong);
    paceHint = fIn && sIn
      ? (compact ? '（符使俱内近快）' : '（符使俱内，偏近快）')
      : !fIn && !sIn
        ? (compact ? '（符使俱外远慢）' : '（符使俱外，偏远防拖）')
        : (compact ? '（一内一外节奏异）' : '（符使一内一外，缓急或异地联动）');
  }

  const { harms, hasRuMu, hasYinTombVariantPalace } = collectQimenFourHarms(data, compact);
  const tombVariantNote = hasRuMu || hasYinTombVariantPalace
    ? (compact
        ? '- 墓与长生：主用阳顺阴逆（乙癸未2/丁己庚辛丑8/丙戊戌6/壬辰4）；《奇门统宗》丁己6/癸4双口径并存作参。'
        : '- 墓与长生双口径：十二长生按阳顺阴逆，主表与四害入墓均依乙癸未2、丙戊戌6、丁己庚辛丑8、壬辰4；另《奇门统宗》五行同墓异说作丁己乾6、癸巽4，二者流派口径并存、非排盘矛盾。')
    : '';

  return [
    scopeParts.length ? `- 内外盘与节奏：${scopeParts.join('；')}${paceHint}。` : '',
    harms.length ? `- ${compact ? '四害核查' : '四害核查(迫刑墓空)'}：${harms.join('；')}。` : '- 四害核查：未见门迫/击刑/入墓叠加。',
    tombVariantNote,
  ]
    .filter(Boolean)
    .join('\n');
}

/** 收集焦点宫（值符、值使、日时干、四害与经典格局落宫）供典籍筛选。 */
export function collectQimenFocalClassicInputs(data: QimenData, schools?: string[]) {
  const { hasMenPo, hasRuMu, hasJiXing, harmGongs } = collectQimenFourHarms(data);
  const focalGongs = new Set<number>();
  const dayEffective = data.ganzhi.day ? getDunJiaStem(data.ganzhi.day) : '';
  const hourEffective = data.ganzhi.hour ? getDunJiaStem(data.ganzhi.hour) : '';

  for (const p of data.jiuGongGe) {
    if (p.gong === 5 && data.method !== 'feipan') continue;
    if (
      hasTianPanStar(p, data.zhiFu)
      || p.renPan.door === data.zhiShi
      || (dayEffective && hasTianPanStem(p, dayEffective))
      || (hourEffective && hasTianPanStem(p, hourEffective))
      || harmGongs.has(p.gong)
    ) {
      focalGongs.add(p.gong);
    }
  }
  for (const pattern of data.classicPatterns ?? []) {
    for (const g of pattern.palaces ?? []) {
      if (g !== 5) focalGongs.add(g);
    }
  }

  const focalPalaces = data.jiuGongGe.filter((p) => p.gong !== 5 && focalGongs.has(p.gong));
  const corePalaces = data.jiuGongGe.filter(
    (p) =>
      p.gong !== 5
      && (hasTianPanStar(p, data.zhiFu)
        || p.renPan.door === data.zhiShi
        || (dayEffective && hasTianPanStem(p, dayEffective))
        || (hourEffective && hasTianPanStem(p, hourEffective))),
  );
  const deities = [...new Set(corePalaces.map((p) => p.shenPan.god).filter(Boolean))];
  const stemPairs = [...new Set(
    focalPalaces.flatMap((gong) => {
      const di = gong.diPan.stem;
      if (!di) return [];
      return getTianPanStems(gong).map((tian) => `${tian}+${di}`);
    }),
  )];
  const hitPatterns = [
    ...(data.patternTags ?? []),
    ...(data.classicPatterns ?? []).map((p) => p.name),
  ];

  return {
    zhiFu: data.zhiFu,
    zhiShi: data.zhiShi,
    deities,
    stemPairs,
    hitPatterns,
    hasMenPo,
    hasRuMu,
    hasJiXing,
    schools,
  };
}

function avoidRiskScore(item: { reasons: readonly string[] }) {
  let score = item.reasons.length * 2;
  for (const r of item.reasons) {
    if (/(?:门迫|击刑|入墓|空亡)/.test(r)) score += 3;
    if (/(?:死门|惊门|伤门|白虎|玄武|螣蛇)/.test(r)) score += 2;
  }
  return score;
}

/** 根据问题是否涉空间方位门控输出奇门建议/避用方位，非方位商务局默认关闭空间罗盘噪声。 */
export function buildQimenActionableDirectionsText(
  actionableDirections: readonly QimenDirectionFact[],
  question: string,
  compactBoard: boolean,
): string {
  const isSpatialQuery = !compactBoard || QIMEN_SPATIAL_QUERY_RE.test(question);
  const goodDirLines = isSpatialQuery
    ? actionableDirections.filter((item) => item.kind === '建议方位').map((item) => item.promptText)
    : [];
  const avoidDirs = isSpatialQuery
    ? actionableDirections
        .filter((item) => item.kind === '避用方位')
        .sort((a, b) => avoidRiskScore(b) - avoidRiskScore(a))
        .slice(0, compactBoard ? 3 : undefined)
        .map((item) => {
          const dir = compactBoard ? item.direction.replace(/^(?:正|东|西)/u, (m) => (m === '正' ? '' : m)) : item.direction;
          return `${compactBoard ? `${item.palaceName.replace(/宫$/, '')}(${dir})` : `${item.direction}${item.palaceName}`}(${item.reasons.map((r) => r.replace(/^凶格:/, '')).join('·') || '限制'})`;
        })
    : [];
  const otherDirLines = actionableDirections
    .filter((item) => item.kind !== '建议方位' && item.kind !== '避用方位')
    .map((item) => item.promptText);
  return [...goodDirLines, ...(avoidDirs.length ? [`避方：${avoidDirs.join('、')}`] : []), ...otherDirLines].join('；');
}
