import catalog from './data/shensha-catalog.json';
import rules from './data/shensha-rules.json';
import { LIUREN_RI_DE, LU_SHEN, MONTH_TIAN_DE, MONTH_TIAN_MA, SANHE_SHENSHA } from '../shared/shensha-tables';
import type { LiurenShenShaFact } from './types';
import { getYiMa } from './relations';
import { DAY_STEM_RESIDENCE_MAP, DIZHI } from './plate';

export function getLiurenNetRules(dayBranch: string, dayStem: string) {
  const residence = DAY_STEM_RESIDENCE_MAP[dayStem] ?? dayBranch;
  const index = DIZHI.indexOf(residence as (typeof DIZHI)[number]);
  const branchIndex = DIZHI.indexOf(dayBranch as (typeof DIZHI)[number]);
  return {
    residence,
    heavenNet: DIZHI[(index + 1) % 12],
    earthOpposite: { ruleId: 'di-wang-tian-luo-opposite', target: DIZHI[(index + 7) % 12] },
    earthDayAhead: { ruleId: 'di-wang-day-branch-ahead', target: DIZHI[(branchIndex + 1) % 12] },
  };
}

type Fact = LiurenShenShaFact & { ruleId?: string };
const commonLimitations = catalog.commonLimitations;
const branches = new Set<string>(DIZHI);
const poSuiMap: Record<string, string> = Object.fromEntries([
  ...[...'寅申巳亥'].map((branch) => [branch, '酉']),
  ...[...'子卯午酉'].map((branch) => [branch, '巳']),
  ...[...'辰戌丑未'].map((branch) => [branch, '丑']),
]);

/** 月煞按月建定位，日煞按日干或日支定位。罗网保留不同传统起例。 */
export function buildShenShaFacts(monthBranch: string, dayBranch: string, dayStem: string) {
  const facts: Fact[] = [];
  const addFact = ({ source, ...fact }: Omit<Fact, 'sources' | 'limitations'> & { source: string }) => {
    facts.push({ ...fact, sources: [source], limitations: [...commonLimitations] });
  };
  const monthGroup = SANHE_SHENSHA[monthBranch];
  const targets: Record<string, string | undefined> = {
    branchHorse: getYiMa(dayBranch), monthHorse: getYiMa(monthBranch), jieSha: monthGroup?.jiesha,
    wangShen: monthGroup?.wangshen, xianChi: monthGroup?.taohua, poSui: poSuiMap[monthBranch],
    tianDe: MONTH_TIAN_DE[monthBranch], yueDe: monthGroup?.yuede, tianMa: MONTH_TIAN_MA[monthBranch],
    riDe: LIUREN_RI_DE[dayStem], lu: LU_SHEN[dayStem],
  };
  const inputs = { dayStem, dayBranch, monthBranch };
  function addRules(selected: typeof rules) {
    for (const rule of selected) {
      const target = targets[rule.target];
      if (!target) continue;
      addFact({
        name: rule.name, target,
        targetType: rule.targetType === 'auto' ? (branches.has(target) ? '地支' : '天干') : rule.targetType as Fact['targetType'],
        category: rule.category as Fact['category'], basis: rule.basis as Fact['basis'],
        input: inputs[rule.input as keyof typeof inputs], rule: rule.rule, source: rule.source,
      });
    }
  }

  addRules(rules.slice(0, 6));
  const { residence, heavenNet, earthOpposite, earthDayAhead } = getLiurenNetRules(dayBranch, dayStem);
  if (branches.has(residence)) {
    const input = `${dayStem}(寄${residence})`;
    const dayBased = { targetType: '地支', category: '罗网神煞', basis: '日干', input } as const;
    addFact({
      ...dayBased, name: '天罗', target: heavenNet,
      rule: '日前一位（日干寄宫前一支）为天罗',
      source: '《六壬大全》卷七/卷九《罗网课》',
    });
    addFact({
      ...dayBased, name: '地网', ...earthOpposite,
      rule: '天罗对冲之支为地网',
      source: '《六壬大全》卷七/卷九《罗网课》',
    });
  }
  if (branches.has(dayBranch)) {
    addFact({
      name: '地网', ...earthDayAhead, targetType: '地支', category: '罗网神煞',
      basis: '日支', input: dayBranch, rule: '日支前一位为地网',
      source: '《六壬大全》卷九《订讹》罗网、卷十干支天罗地网',
    });
  }

  addRules(rules.slice(6));
  return facts;
}
