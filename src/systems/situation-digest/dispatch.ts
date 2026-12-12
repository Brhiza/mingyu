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
import { digestZiwei } from './ziwei';
import { digestLiuyao } from './liuyao';
import { digestMeihua } from './meihua';
import { digestQimen, digestQimenLifetime } from './qimen';
import { digestFortune } from './fortune';
import { digestMinglu, digestBaziReverse } from './birth-search';
import type { DigestRecord } from './types';

type DigestHandler = (data: DigestRecord, question: string) => string[];
const withContext = (handler: (data: DigestRecord, context: ReturnType<typeof parseQuestionContext>) => string[]): DigestHandler =>
  (data, question) => handler(data, parseQuestionContext(question));
const withChart = (handler: DigestHandler): DigestHandler =>
  (data, question) => handler((data.chart as DigestRecord | undefined) ?? data, question);

const handlers: Partial<Record<Method, DigestHandler>> = {
  bazi: (data) => digestBazi(data, 'bazi'), 'bazi-ziwei': (data) => digestBazi(data, 'bazi-ziwei'), ziwei: digestZiwei,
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
  'huangji-jingshi': withChart((data) => {
    const time = data.dateTimeForecast as { hexagrams?: { daily?: { name?: string }; hourJing?: { name?: string } } } | undefined;
    const sixDay = data.sixDayCycle as { hexagrams?: { jing?: { name?: string }; daily?: { name?: string }; hourly?: { name?: string } } } | undefined;
    const extra = [
      ['日卦', time?.hexagrams?.daily?.name],
      ['时经卦', time?.hexagrams?.hourJing?.name],
      ['六日经卦', sixDay?.hexagrams?.jing?.name],
      ['当日变卦', sixDay?.hexagrams?.daily?.name],
      ['时变卦', sixDay?.hexagrams?.hourly?.name],
    ];
    return calendar.digestHuangjiJingshi(data).concat(extra.flatMap(([label, name]) => name ? [`${label}「${name}」。`] : []));
  }),
  taiyi: withChart(calendar.digestTaiyi), instant: calendar.digestInstant, maya: calendar.digestMaya,
  'chinese-name': naming.digestChineseName, 'chinese-naming': naming.digestChineseNaming, 'number-energy': naming.digestNumberEnergy,
  minglu: digestMinglu, 'bazi-reverse': digestBaziReverse, ssgw: oracles.digestSsgw,
  'sanshan-shengbei': oracles.digestSanshanShengbei, zhuge: oracles.digestZhuge,
};

const divinationRanges = new Set(['qimen', 'liuyao', 'liuren', 'jinkoujue', 'taiyi', 'huangji-jingshi']);
type Branch = { startTimestamp: number; endTimestamp: number; chart?: DigestRecord; data?: DigestRecord };

function digestRange(method: string, records: Branch[], question: string): string[] {
  const branches: Array<{ interval: string; facts: string[] }> = [];
  for (const branch of records) {
    if (!branch || typeof branch !== 'object') return [];
    const { startTimestamp, endTimestamp } = branch;
    const chart = branch.data ?? branch.chart;
    const start = new Date(startTimestamp), end = new Date(endTimestamp);
    if (!chart || chart.kind === 'range' || !Number.isFinite(+start) || !Number.isFinite(+end) || start >= end) return [];
    branches.push({ interval: `${start.toISOString()} 至 ${end.toISOString()}（起点含、终点不含）`,
      facts: buildMethodSituationDigest(method, chart, question) });
  }
  const sets = branches.slice(1).map(({ facts }) => new Set(facts));
  const common = sets.length ? branches[0].facts.filter((value) => sets.every((set) => set.has(value))) : [];
  const commonFacts = new Set(common);
  return [
    ...(common.length ? [`各分支共同要点：${common.join(' ')}`] : []),
    ...branches.map(({ interval, facts }, index) => {
      const details = facts.filter((fact) => !commonFacts.has(fact)).join(' ');
      return `分支 ${index + 1}｜${interval}${details ? `：${details}` : ''}`;
    }),
  ];
}

export function buildMethodSituationDigest(method: string, data: unknown, question = ''): string[] {
  if (!data || typeof data !== 'object') return [];
  const outer = data as DigestRecord;
  const rec = method === 'huangji-jingshi' ? (outer.chart as DigestRecord | undefined) ?? outer : outer;
  if (rec.kind === 'range' && divinationRanges.has(method)) {
    return Array.isArray(rec.branches) ? digestRange(method, rec.branches, question) : [];
  }
  return Object.hasOwn(handlers, method) ? handlers[method as Method]?.(rec, question) ?? [] : [];
}
