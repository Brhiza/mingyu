import catalog from './data/classic-patterns-catalog.json';
import type { QimenJiuGongGe } from './types';
import { indexQimenPalaces, palaceForStemPair, type QimenPalaceIndex } from './palace-index';
import { isKe, isSheng } from '../calendar';
import { STEM_WUXING, type HeavenlyStem } from '../ganzhi-foundation';
import { getDunJiaStem, resolveCenterPalaceTarget, type QimenCenterPalace, type QimenMethod } from './layout';
import { QIMEN_PUNISHMENTS, doorElements, stemTombs, getTianPanStemForStar, getTianPanStems } from './palace';
import { getNamedStemPairPattern } from './stem-pairs';
import { fillText } from './rule-text';
import rules from './data/classic-rules.json';

export interface ClassicPattern {
  key: string;
  name: string;
  tone: 'good' | 'bad' | 'neutral';
  summary: string;
  palace?: number;
}

export interface PatternContext {
  jiuGongGe: QimenJiuGongGe[];
  zhiFu: string;
  zhiShi: string;
  method?: QimenMethod;
  isYangDun?: boolean;
  centerPalace?: QimenCenterPalace;
  yearGanZhi?: string;
  monthGanZhi?: string;
  dayStem?: string;
  dayGanZhi?: string;
  hourGanZhi?: string;
}

const auspiciousDoors = new Set(catalog.auspiciousDoors);
const xunHeads = new Set(catalog.xunHeads);
const jiaGods = new Set(catalog.jiaGods);
const controlStems = new Set(catalog.controlStems);
const thingStems = new Set(catalog.thingStems);
const punishmentGongs: Record<string, number> = { ...QIMEN_PUNISHMENTS };
const threeQi = new Map(Object.entries(rules.threeQiRules));
const zhaByGod = new Map(Object.entries(rules.sanZhaGodConfig));
const aidByStems = new Map([...threeQi].flatMap(([qi, rule]) => rule.aids.map(([stem, xunShou], index) => {
  const [otherStem, otherXunShou] = rule.aids[1 - index];
  return [qi + stem, { rule, xunShou, otherStem, otherXunShou,
    xunHeads: rule.aids.map(([, head]) => head).join('/') }] as const;
})));

type DunRule = {
  key: string; name: string; summary: string;
  gong?: number; heaven?: string; earth?: string | string[]; god?: string;
};
const dunByDoor: ReadonlyMap<string, readonly DunRule[]> = new Map(Object.entries(rules.dun));
const hourPairs: Record<string, string> = rules.wuHeHourStemByDayStem;
const variantHours: Record<string, string> = rules.tianFuShiMap;
const temporalRules = rules.temporalRules as Array<{
  field: 'yearGanZhi' | 'monthGanZhi' | 'dayGanZhi' | 'hourGanZhi';
  key: string; name: string; label: string; heaven: string; detail: string;
}>;

function pattern(key: string, name: string, tone: ClassicPattern['tone'], summary: string, palace: number): ClassicPattern {
  return { key: `pattern:${key}:${palace}`, name, tone, summary, palace };
}

type RuleName = keyof typeof rules.patterns;
function described(
  id: RuleName, gong: number, values: string[], key: string = id, name?: string,
) {
  const rule = rules.patterns[id];
  const tone = rule.tone === 'good' ? 'good' : 'bad';
  return pattern(key, name ?? rule.name, tone, fillText(rule.summary, values), gong);
}

function addDun(palace: QimenJiuGongGe, stems: string[], out: ClassicPattern[]) {
  const { gong, name, diPan: { stem: earth }, renPan: { door }, shenPan: { god } } = palace;
  let lastMatch: string | undefined;
  for (const rule of dunByDoor.get(door) ?? []) {
    if (rule.key === lastMatch || (rule.gong !== undefined && rule.gong !== gong)) continue;
    if (rule.heaven && !stems.includes(rule.heaven)) continue;
    if (rule.god && rule.god !== god) continue;
    if (rule.earth && (typeof rule.earth === 'string' ? earth !== rule.earth : !rule.earth.includes(earth))) continue;
    out.push(pattern(rule.key, rule.name, 'good', fillText(rule.summary, [name, door, earth]), gong));
    lastMatch = rule.key;
  }
}

// 《奇门遁甲元灵经》诈假各宜其用。这里只取可由当前盘位核验的六种假格。
function addJia(palace: QimenJiuGongGe, stems: string[], firstQi: string | undefined, out: ClassicPattern[]) {
  const { gong, name, diPan: { stem: earth }, renPan: { door }, shenPan: { god } } = palace;
  if (!stems.length || !door || !god) return;
  const add = (id: RuleName, values: string[]) => out.push(described(id, gong, values));
  const duThing = door === '杜门' && stems.includes('丁') && earth === '己' && god === '太阴';
  const controlStem = stems.find((stem) => controlStems.has(stem));
  const thingStem = stems.find((stem) => thingStems.has(stem));
  if (door === '景门' && firstQi && (god === '九天' || god === '九地')) add('tianJia', [firstQi, god, name]);
  if (door === '杜门' && controlStem && jiaGods.has(god) && !duThing) add('diJia', [controlStem, god, name]);
  if (door === '惊门' && stems.includes('壬') && (gong === 2 || god === '九天')) {
    add('renJia', [gong === 2 ? '临坤二宫' : `合${god}`, name]);
  }
  if (duThing || (door === '伤门' && god === '六合' && thingStem)) {
    add('wuJia', [duThing ? `丁奇、太阴、杜门下临地盘己于${name}` : `${thingStem}、伤门、六合同宫于${name}`]);
  }
  if (door === '死门' && controlStem && god === '九地') add('guiJia', [controlStem, name]);
  if (door === '伤门' && stems.includes('庚') && gong === 4) add('shenJia', [name]);
}

/** Retain document order by family and board order within each family. */
function collectPalacePatterns(palaces: QimenJiuGongGe[]) {
  const board: Record<'dun' | 'deShi' | 'zha' | 'jia' | 'qiTombs' | 'qiControl' | 'doorPressure' |
    'doorGenerating' | 'punishments' | 'stemTombs' | 'stemPairs', ClassicPattern[]> = {
    dun: [], deShi: [], zha: [], jia: [], qiTombs: [], qiControl: [],
    doorPressure: [], doorGenerating: [], punishments: [], stemTombs: [], stemPairs: [],
  };
  for (const palace of palaces) {
    const { gong, name, element, diPan: { stem: earth }, renPan: { door }, shenPan: { god } } = palace;
    const doorElement = doorElements[door];
    const stems = getTianPanStems(palace);
    const firstQi = stems.find((stem) => threeQi.has(stem));
    const goodDoor = auspiciousDoors.has(door);
    const zha = zhaByGod.get(god);
    addDun(palace, stems, board.dun);
    if (firstQi && goodDoor && zha) {
      board.zha.push(pattern(zha.key, zha.name, 'good', fillText(rules.text.zha, [firstQi, door, god, name, zha.summary]), gong));
    }
    addJia(palace, stems, firstQi, board.jia);

    if (door && doorElement && element) {
      const doorText = `${door}（${doorElement}）`;
      const palaceText = `${name}（${element}）`;
      if (isKe(doorElement, element)) board.doorPressure.push(pattern('menPo', '门迫', 'bad', fillText(rules.text.menPo, [doorText, palaceText]), gong));
      if (isSheng(element, doorElement)) board.doorGenerating.push(pattern('gongShengMen', '宫生门', 'good', fillText(rules.text.gongShengMen, [palaceText, doorText]), gong));
      if (isSheng(doorElement, element)) board.doorGenerating.push(pattern('menShengGong', '门生宫', 'good', fillText(rules.text.menShengGong, [doorText, palaceText]), gong));
    }

    for (const heaven of stems) {
      const qi = threeQi.get(heaven);
      const aid = aidByStems.get(heaven + earth);
      const named = earth ? getNamedStemPairPattern(heaven, earth) : undefined;
      if (qi && aid && named?.type !== 'bad') {
        const label = `${qi.name}得使`;
        board.deShi.push(pattern(qi.aidKey, label, 'good', fillText(rules.text.deShi, [heaven, earth, aid.xunShou, name, label]), gong));
        if (goodDoor) board.deShi.push({ key: `pattern:deShiPlusGoodDoor:${gong}:${heaven}`, name: `${label}临吉门`, tone: 'good',
          summary: fillText(rules.text.deShiPlusGoodDoor, [label, door]), palace: gong });
      }
      if (qi?.tomb.gong === gong) {
        const label = `${qi.name}入墓`;
        board.qiTombs.push(pattern(qi.tomb.key, label, 'bad', fillText(rules.text.qiTomb, [heaven, name, qi.tomb.branch, label, qi.tomb.result]), gong));
      }
      if (qi?.pressure.palaces.includes(gong)) {
        const { key, reason, result } = qi.pressure;
        board.qiControl.push(pattern(key, `${qi.name}受制`, 'bad', fillText(rules.text.qiControl, [heaven, name, reason, result]), gong));
      }
      if (punishmentGongs[heaven] === gong) {
        board.punishments.push(pattern(`jiXing:${heaven}`, `${heaven}击刑`, 'bad', fillText(rules.text.punishment, [heaven, name]), gong));
      }
      const tomb = stemTombs[heaven];
      if (!qi && tomb?.palace === gong) board.stemTombs.push({ key: `pattern:ruMu:${heaven}:${gong}:tian`, name: `${heaven}入墓`, tone: 'bad',
        summary: fillText(rules.text.stemTomb, [heaven, name, tomb.branch]), palace: gong });
      if (named) board.stemPairs.push(pattern(`stemPair:${heaven}_${earth}`, named.name, named.type, fillText(rules.text.stemPair, [heaven, earth, name, named.summary]), gong));
    }
  }
  return board;
}

function addTiming(ctx: PatternContext, index: QimenPalaceIndex, out: ClassicPattern[]) {
  const { dayStem, dayGanZhi, hourGanZhi } = ctx;
  const stem = dayGanZhi ? getDunJiaStem(dayGanZhi) : dayStem !== '甲' ? dayStem : undefined;
  if (stem) {
    const fu = palaceForStemPair(index, '庚', stem), fei = palaceForStemPair(index, stem, '庚');
    const label = dayStem || stem;
    const dun = dayGanZhi?.startsWith('甲') ? `（${dayGanZhi}遁${stem}）` : '';
    if (fu) out.push(described('dayFuGan', fu.gong, [label, dun, fu.name]));
    if (fei && fei.gong !== fu?.gong) out.push(described('dayFeiGan', fei.gong, [label, dun, fei.name]));
  }
  const stems = new Map<string, string>();
  for (const rule of temporalRules) {
    const pillar = ctx[rule.field];
    if (!pillar) continue;
    let earth = stems.get(pillar);
    if (!earth) { earth = getDunJiaStem(pillar); stems.set(pillar, earth); }
    const palace = palaceForStemPair(index, rule.heaven, earth);
    if (!palace) continue;
    const label = rule.label + pillar.charAt(0) + (pillar.startsWith('甲') ? `（${pillar}遁${earth}）` : '');
    out.push(pattern(rule.key, rule.name, 'bad', fillText(rules.text.temporal, [rule.heaven, label, palace.name, rule.detail]), palace.gong));
  }
  if (!dayStem || !hourGanZhi) return;
  if (xunHeads.has(hourGanZhi)) {
    out.push({ key: 'pattern:tianFuShi', name: '天辅时', tone: 'good',
      summary: fillText(rules.text.tianFuShi, [hourGanZhi]) });
  } else if (variantHours[dayStem] === hourGanZhi) {
    out.push({ key: 'pattern:tianFuShiVariant', name: '天辅时（别传）', tone: 'good',
      summary: fillText(rules.text.tianFuShiVariant, [dayStem, hourGanZhi]) });
  }
  if (hourPairs[dayStem] === hourGanZhi.charAt(0)) {
    out.push({ key: `pattern:wuHeShi:${dayStem}:${hourGanZhi}`, name: '五合时', tone: 'good',
      summary: fillText(rules.text.wuHeShi, [dayStem, hourGanZhi]) });
  }
}

export function getClassicPatterns(
  ctx: PatternContext,
  index = indexQimenPalaces(
    ctx.jiuGongGe,
    ctx.method !== 'feipan' && ctx.isYangDun !== undefined
      ? { hostedCenterPalace: resolveCenterPalaceTarget(ctx.isYangDun, ctx.centerPalace) }
      : undefined,
  ),
): ClassicPattern[] {
  const { zhiFu, zhiShi } = ctx;
  const board = collectPalacePatterns(ctx.jiuGongGe);
  const out = [...board.dun, ...board.deShi];
  const fu = zhiFu ? index.byStar[zhiFu] : undefined;
  const shi = zhiShi ? index.byDoor[zhiShi] : undefined;
  const fuStem = fu && getTianPanStemForStar(fu, zhiFu);
  const goodDoor = auspiciousDoors.has(zhiShi);
  if (shi && goodDoor && threeQi.has(shi.diPan.stem)) out.push(described('baoJianSanQiDeShi', shi.gong, [zhiShi, shi.diPan.stem, shi.name]));
  if (fu) {
    const qi = fu.diPan.stem;
    const aid = aidByStems.get(qi + (fuStem || ''));
    const clashPair = fuStem && qi ? getNamedStemPairPattern(fuStem, qi) : undefined;
    const isInstrumentClashQi = Boolean(
      clashPair?.type === 'bad'
      && fuStem
      && fuStem in STEM_WUXING
      && qi in STEM_WUXING
      && isKe(STEM_WUXING[fuStem as HeavenlyStem], STEM_WUXING[qi as HeavenlyStem]),
    );
    if (aid && !isInstrumentClashQi) {
      const bonus = auspiciousDoors.has(fu.renPan.door) ? `同宫又得${fu.renPan.door}，更利。` : '';
      out.push(described('sanQiYouLiuYi', fu.gong,
        [aid.xunShou, fuStem || '', qi, fu.name, aid.rule.name, aid.xunShou, fuStem || '', bonus], `sanQiYouLiuYi:${qi}`));
    }
  }
  out.push(...board.zha, ...board.jia);
  for (const [qi, { risePalaces, display }] of threeQi) {
    const first = index.byHeavenStem[qi];
    const palace = first && risePalaces.includes(first.gong) ? first
      : index.repeatedHeavenStems[qi]?.find((item) => risePalaces.includes(item.gong));
    if (palace) out.push(described('shengDian', palace.gong,
      [display, palace.name, qi === '丁' ? '火临兑金，' : '得本气之地，'], `${qi}ShengDian`, `${qi}奇升殿`));
  }
  out.push(...board.qiTombs, ...board.qiControl);
  if (fu && shi && fu.gong === shi.gong) out.push(described('fuShiTongGong', fu.gong, [zhiFu, zhiShi, fu.name]));
  if (fu && (fu.diPan.stem === '丙' || fu.diPan.stem === '丁')) out.push(described('xiangZuo', fu.gong, [zhiFu, fu.diPan.stem, fu.name]));
  if (fu && fuStem === '庚') {
    const bo = palaceForStemPair(index, '丙', '庚');
    if (bo) out.push(described('gengZhiFuBoGe', bo.gong, [bo.name, zhiFu]));
    if (fu.diPan.stem === '丙') out.push(described('gengZhiFuGeBo', fu.gong, [zhiFu, fu.name]));
  } else if (fu && fuStem) {
    if (fu.diPan.stem === '庚') out.push(described('tianYiFeiGongGe', fu.gong, [zhiFu, fuStem, fu.name]));
    const geng = index.byHeavenStem.庚;
    if (geng?.diPan.stem === fuStem) out.push(described('tianYiFuGongGe', geng.gong, [zhiFu, fuStem, geng.name]));
  }
  addTiming(ctx, index, out);
  if (shi?.diPan.stem === '丁') {
    const door = shi.renPan.door;
    const detail = auspiciousDoors.has(door) ? fillText(rules.text.yunvGoodDoor, [door])
      : fillText(rules.text.yunvOtherDoor, [door]);
    out.push(described('yunvShoumen', shi.gong, [zhiShi, shi.name, detail]));
  }
  out.push(...board.doorPressure, ...board.doorGenerating, ...board.punishments, ...board.stemTombs, ...board.stemPairs);
  return out;
}
