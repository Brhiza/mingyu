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
import { digestRangeBranches } from './range-branches';
import type { DigestRecord } from './types';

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
};

const divinationRanges = new Set(['qimen', 'liuyao', 'liuren', 'jinkoujue', 'taiyi', 'huangji-jingshi']);

export function buildMethodSituationDigest(method: string, data: unknown, question = ''): string[] {
  if (!data || typeof data !== 'object') return [];
  const outer = data as DigestRecord;
  const rec = method === 'huangji-jingshi' ? (outer.chart as DigestRecord | undefined) ?? outer : outer;
  if (rec.kind === 'range' && divinationRanges.has(method)) {
    return Array.isArray(rec.branches)
      ? digestRangeBranches(rec.branches, (chart) => buildMethodSituationDigest(method, chart, question))
      : [];
  }
  return Object.hasOwn(handlers, method) ? handlers[method as Method]?.(rec, question) ?? [] : [];
}
