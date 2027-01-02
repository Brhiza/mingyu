import type { Method } from '../../schemas/index';
import { parseQuestionContext } from '../question-context';
import * as astrology from './astrology';
import * as calendar from './calendar';
import * as cards from './cards';
import * as fengshui from './fengshui';
import * as liuren from './liuren';
import * as naming from './naming';
import * as oracles from './oracles';
import * as synastry from './synastry';
import { digestBazi } from './bazi';
import { digestBaziZiwei } from './bazi-ziwei';
import { digestZiwei } from './ziwei';
import { digestLiuyao } from './liuyao';
import { digestMeihua } from './meihua';
import { digestQimen, digestQimenLifetime } from './qimen';
import { digestFortune } from './fortune';
import { digestMinglu, digestBaziReverse } from './birth-search';
import { digestFields, textField } from './fields';
import { digestRangeBranches } from './range-branches';
import type { DigestRecord } from './types';

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

function digestZhouyi(rec: DigestRecord): string[] {
  const mode = textField(rec.mode);
  const res = rec.result as DigestRecord | undefined;
  if (!res) return [];
  if (mode === 'hexagram') {
    const name = textField(str(res.fullName), str(res.name));
    const changed = textField((res.changed as DigestRecord | undefined)?.name);
    return digestFields([['卦辞速览', name && `${name}${changed ? ` 之 ${changed}` : ''}。`]]);
  }
  const total = typeof res.total === 'number' ? res.total : undefined;
  return digestFields([['经文检索', total !== undefined && `命中 ${total} 条${mode === 'wings' ? '十翼' : '经文'}记录。`]]);
}

function digestCalendarTool(rec: DigestRecord): string[] {
  const res = rec.result as DigestRecord | undefined;
  const kind = textField(res?.kind);
  if (!kind) return [];
  const labelMap: Record<string, string> = {
    'lunar-conversion': '公农历互查',
    'solar-term': '二十四节气',
    'moon-phase': '月相状态',
    'true-solar': '真太阳时换算',
    'time-scales': '天文时间尺度',
    'solar-illumination': '太阳光照与正午',
  };
  return digestFields([['历法速览', `${labelMap[kind] ?? kind}已完成精密核算。`]]);
}

function digestCharacterQuery(rec: DigestRecord): string[] {
  const res = rec.result as DigestRecord | undefined;
  if (!res) return [];
  const ch = textField(str(res.char), str(res.character));
  if (ch) {
    const strokes = typeof res.kangxiStrokes === 'number' ? `康熙${res.kangxiStrokes}画` : '';
    const element = textField(str(res.wuxing), str(res.element));
    return digestFields([['汉字速览', `${ch}${strokes || element ? `（${[strokes, element].filter(Boolean).join('·')}）` : ''}。`]]);
  }
  const total = typeof res.total === 'number' ? res.total : undefined;
  return digestFields([['字典检索', total !== undefined && `命中 ${total} 条汉字记录。`]]);
}

type DigestHandler = (data: DigestRecord, question: string) => string[];
const withContext = (handler: (data: DigestRecord, context: ReturnType<typeof parseQuestionContext>) => string[]): DigestHandler =>
  (data, question) => handler(data, parseQuestionContext(question));
const withChart = (handler: DigestHandler): DigestHandler =>
  (data, question) => handler((data.chart as DigestRecord | undefined) ?? data, question);

const handlers: Partial<Record<Method, DigestHandler>> = {
  bazi: (data) => digestBazi(data, 'bazi'), 'bazi-ziwei': digestBaziZiwei, ziwei: digestZiwei,
  liuyao: withContext(digestLiuyao), meihua: digestMeihua, qimen: digestQimen, 'qimen-lifetime': digestQimenLifetime,
  liuren: liuren.digestLiuren, jinkoujue: liuren.digestJinkoujue, xiaoliuren: liuren.digestXiaoliuren,
  'bazi-synastry': withContext(synastry.digestBaziSynastry), 'ziwei-synastry': withContext(synastry.digestZiweiSynastry),
  'astrolabe-synastry': withContext(synastry.digestAstrolabeSynastry),
  residential: fengshui.digestResidential, bazhai: fengshui.digestBazhai, xuankong: fengshui.digestXuankong,
  fortune: digestFortune, tarot: cards.digestTarot, lenormand: cards.digestLenormand, runes: cards.digestRunes,
  'ziwei-cards': cards.digestZiweiCards, yapai: cards.digestYapai,
  astrolabe: astrology.digestAstrolabe, qizheng: astrology.digestQizheng,
  'qizheng-range': astrology.digestAstrologyRange, 'astrolabe-range': astrology.digestAstrologyRange,
  vedic: withContext(astrology.digestVedic), suyao: astrology.digestSuyao, horary: astrology.digestHorary, 'human-design': astrology.digestHumanDesign,
  almanac: calendar.digestAlmanac, 'wuyun-liuqi': calendar.digestWuyunLiuqi,
  'huangji-jingshi': calendar.digestHuangjiJingshiChart,
  taiyi: withChart(calendar.digestTaiyi), instant: calendar.digestInstant, maya: calendar.digestMaya,
  'chinese-name': naming.digestChineseName, 'chinese-naming': naming.digestChineseNaming, 'number-energy': naming.digestNumberEnergy,
  minglu: digestMinglu, 'bazi-reverse': digestBaziReverse, ssgw: oracles.digestSsgw,
  'sanshan-shengbei': oracles.digestSanshanShengbei, zhuge: oracles.digestZhuge,
  zhouyi: digestZhouyi, calendar: digestCalendarTool, 'character-query': digestCharacterQuery,
};

const divinationRanges = new Set(['qimen', 'liuyao', 'liuren', 'jinkoujue', 'taiyi', 'huangji-jingshi']);

export function buildMethodSituationDigest(method: string, data: unknown, question = ''): string[] {
  if (!data || typeof data !== 'object') return [];
  const outer = data as DigestRecord;
  if (method === 'random-divination') {
    const selectedMethod = textField(outer.selectedMethod);
    if (!selectedMethod || selectedMethod === 'random-divination') return [];
    const inner = (outer.result && typeof outer.result === 'object') ? outer.result : outer;
    return buildMethodSituationDigest(selectedMethod, inner, question);
  }
  const rec = method === 'huangji-jingshi' ? (outer.chart as DigestRecord | undefined) ?? outer : outer;
  if (rec.kind === 'range' && divinationRanges.has(method)) {
    return Array.isArray(rec.branches)
      ? digestRangeBranches(rec.branches, (chart) => buildMethodSituationDigest(method, chart, question))
      : [];
  }
  return Object.hasOwn(handlers, method) ? handlers[method as Method]?.(rec, question) ?? [] : [];
}
