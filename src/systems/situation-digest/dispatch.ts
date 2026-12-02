import type { Method } from '../../schema';
import { parseQuestionContext } from '../question-context';
import { digestBazi } from './bazi';
import { digestZiwei } from './ziwei';
import { digestLiuyao } from './liuyao';
import { digestMeihua } from './meihua';
import { digestQimen, digestQimenLifetime } from './qimen';
import { digestLiuren, digestJinkoujue, digestXiaoliuren } from './liuren';
import { digestBaziSynastry, digestZiweiSynastry, digestAstrolabeSynastry } from './synastry';
import { digestResidential, digestBazhai, digestXuankong } from './fengshui';
import { digestFortune } from './fortune';
import {
  digestTarot,
  digestLenormand,
  digestRunes,
  digestZiweiCards,
  digestYapai,
} from './cards';
import {
  digestAstrolabe,
  digestQizheng,
  digestAstrologyRange,
  digestVedic,
  digestSuyao,
  digestHorary,
  digestHumanDesign,
} from './astrology';
import {
  digestAlmanac,
  digestWuyunLiuqi,
  digestHuangjiJingshi,
  digestTaiyi,
  digestInstant,
  digestMaya,
} from './calendar';
import { digestChineseName, digestChineseNaming, digestNumberEnergy } from './naming';
import { digestMinglu, digestBaziReverse } from './birth-search';
import { digestSsgw, digestSanshanShengbei, digestZhuge } from './oracles';
import type { DigestRecord } from './types';

const divinationRanges = new Set(['qimen', 'liuyao', 'liuren', 'jinkoujue', 'taiyi', 'huangji-jingshi']);

function digestDivinationRange(method: string, rec: DigestRecord, question: string): string[] {
  if (!Array.isArray(rec.branches) || !rec.branches.length) return [];
  const branches = rec.branches.map((branch: {
    startTimestamp: number; endTimestamp: number; chart?: DigestRecord; data?: DigestRecord;
  }) => {
    if (!branch || typeof branch !== 'object') return;
    const chart = branch.data ?? branch.chart;
    const start = new Date(branch.startTimestamp);
    const end = new Date(branch.endTimestamp);
    if (!chart || chart.kind === 'range' || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) return;
    return { interval: `${start.toISOString()} 至 ${end.toISOString()}（起点含、终点不含）`,
      facts: buildMethodSituationDigest(method, chart, question) };
  });
  if (branches.some((branch) => branch === undefined)) return [];
  const valid = branches.filter((branch) => branch !== undefined);
  const common = valid.length > 1 ? valid[0].facts.filter((fact) => valid.every((branch) => branch.facts.includes(fact))) : [];
  return [
    ...(common.length ? [`各分支共同要点：${common.join(' ')}`] : []),
    ...valid.map(({ interval, facts }, index) => {
      const details = facts.filter((fact) => !common.includes(fact)).join(' ');
      return `分支 ${index + 1}｜${interval}${details ? `：${details}` : ''}`;
    }),
  ];
}

type DigestHandler = (data: DigestRecord, question: string) => string[];

const digestHandlers: Partial<Record<Method, DigestHandler>> = {
  bazi: (rec) => digestBazi(rec, 'bazi'),
  'bazi-ziwei': (rec) => digestBazi(rec, 'bazi-ziwei'),
  ziwei: digestZiwei,
  liuyao: (rec, question) => digestLiuyao(rec, parseQuestionContext(question)),
  meihua: digestMeihua,
  qimen: digestQimen,
  'qimen-lifetime': digestQimenLifetime,
  liuren: digestLiuren,
  jinkoujue: digestJinkoujue,
  xiaoliuren: digestXiaoliuren,
  'bazi-synastry': (rec, question) => digestBaziSynastry(rec, parseQuestionContext(question)),
  'ziwei-synastry': (rec, question) => digestZiweiSynastry(rec, parseQuestionContext(question)),
  'astrolabe-synastry': (rec, question) => digestAstrolabeSynastry(rec, parseQuestionContext(question)),
  residential: digestResidential,
  bazhai: digestBazhai,
  xuankong: digestXuankong,
  fortune: digestFortune,
  tarot: digestTarot,
  lenormand: digestLenormand,
  runes: digestRunes,
  'ziwei-cards': digestZiweiCards,
  yapai: digestYapai,
  astrolabe: digestAstrolabe,
  qizheng: digestQizheng,
  'qizheng-range': digestAstrologyRange,
  'astrolabe-range': digestAstrologyRange,
  vedic: digestVedic,
  suyao: digestSuyao,
  horary: digestHorary,
  'human-design': digestHumanDesign,
  almanac: digestAlmanac,
  'wuyun-liuqi': (rec) => digestWuyunLiuqi((rec.chart as DigestRecord | undefined) ?? rec),
  'huangji-jingshi': (rec) => {
    const lines = digestHuangjiJingshi(rec);
    const time = rec.dateTimeForecast as { hexagrams?: { daily?: { name?: string }; hourJing?: { name?: string } } } | undefined;
    const daily = time?.hexagrams?.daily?.name;
    const hour = time?.hexagrams?.hourJing?.name;
    if (daily) lines.push(`日卦「${daily}」。`);
    if (hour) lines.push(`时经卦「${hour}」。`);
    return lines;
  },
  taiyi: (rec) => digestTaiyi((rec.chart as DigestRecord | undefined) ?? rec),
  instant: digestInstant,
  maya: digestMaya,
  'chinese-name': digestChineseName,
  'chinese-naming': digestChineseNaming,
  'number-energy': digestNumberEnergy,
  minglu: digestMinglu,
  'bazi-reverse': digestBaziReverse,
  ssgw: digestSsgw,
  'sanshan-shengbei': digestSanshanShengbei,
  zhuge: digestZhuge,
};

/**
 * 为六爻、梅花、奇门、大六壬、八字、紫微及合盘生成面向上层用户与 AI 的简明「局势要点」。
 */
export function buildMethodSituationDigest(
  method: string,
  data: unknown,
  question = '',
): string[] {
  if (!data || typeof data !== 'object') return [];
  const outer = data as DigestRecord;
  const rec = method === 'huangji-jingshi' ? (outer.chart as DigestRecord | undefined) ?? outer : outer;
  if (rec.kind === 'range' && divinationRanges.has(method)) return digestDivinationRange(method, rec, question);
  const handler = Object.hasOwn(digestHandlers, method) ? digestHandlers[method as Method] : undefined;
  return handler?.(rec, question) ?? [];
}
