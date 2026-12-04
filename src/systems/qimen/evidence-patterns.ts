import catalog from './data/evidence-patterns-catalog.json';
import type { QimenData } from './types';
import { patternLimitation } from './evidence-types';
import type { QimenPatternEvidenceFact } from './evidence-types';
import { unique } from './evidence-palaces';

function getBasicPatternTone(tag: string): QimenPatternEvidenceFact['traditionalTone'] {
  if (
    ['星伏吟', '星反吟', '门伏吟', '门反吟', '门迫', '击刑', '入墓'].some((prefix) =>
      tag.startsWith(prefix),
    )
  ) {
    return '风险';
  }
  if (
    ['三奇得吉门（', '三奇得（', '宝鉴三奇得使', '符使同宫', '三奇得使', '三奇游六仪'].some((prefix) =>
      tag.startsWith(prefix),
    )
  ) {
    return '有利';
  }
  return '中性';
}

const sanZhaDetails: Record<string, { god: string; pattern: RegExp }> = {
  真诈: { god: '太阴', pattern: /[乙丙丁]奇、(?:开|休|生)门、太阴同宫/u },
  重诈: { god: '九地', pattern: /[乙丙丁]奇、(?:开|休|生)门、九地同宫/u },
  休诈: { god: '六合', pattern: /[乙丙丁]奇、(?:开|休|生)门、六合同宫/u },
};

export function formatQimenClassicPatternSummary(name: string, summary: string): string {
  let text = summary
    .replaceAll(`，乃${name}之格`, '')
    .replaceAll(`；乃${name}之格`, '')
    .replace(/（([乙丙丁戊己庚辛壬癸])在此宫落于相刑之位）/gu, '');
  const sanZha = Object.hasOwn(sanZhaDetails, name) ? sanZhaDetails[name] : undefined;
  if (sanZha?.pattern.test(text)) text = text.replace(`，三奇、吉门、${sanZha.god}同宫`, '');
  const stemPair = text.match(
    /^天盘([乙丙丁戊己庚辛壬癸])加地盘([乙丙丁戊己庚辛壬癸])于[^，]+，\1加地盘\2为([^，；。]+)/u,
  );
  if (stemPair?.[3] === name) {
    text = text.replace(`，${stemPair[1]}加地盘${stemPair[2]}为${name}`, '');
  }
  if (name.endsWith('升殿')) text = text.replace('，升殿得位', '');
  if (name === '罗网青龙') text = text.replace('，故癸加地盘戊按此格论', '');
  return unique(
    text
      .split(/[；。]/u)
      .map((clause) => clause.trim())
      .filter(Boolean),
  ).join('；');
}

export function formatQimenPatternBasis(item: QimenPatternEvidenceFact): string {
  if (item.kind === '基础格局' && /^三奇得(?:吉门)?（/u.test(item.name)) return item.name;
  const clauses = formatQimenClassicPatternSummary(item.name, item.promptText)
    .split(/[，；。]/u)
    .map((clause) => clause.trim())
    .filter(Boolean);
  const containsOutcomeClaim = (clause: string) =>
    /主(?!客)|宜|不宜|百事|可成|成功|失败|灾|病|损失|受阻|阻滞|停滞|有利|利于|利客|利主|利事|吉利|可借助|上升机会|天助|和合调停|协作成事|助力相辅/u.test(
      clause,
    );
  const firstClause = clauses[0]?.replace(/（([乙丙丁戊己庚辛壬癸])在此宫落于相刑之位）/gu, '');
  const factualClauses = firstClause && !containsOutcomeClaim(firstClause) ? [firstClause] : [];
  const additionalFacts =
    item.kind === '经典格局'
      ? clauses
          .slice(1)
          .filter((clause) => /甲|旬|遁|星奇游/u.test(clause) && !containsOutcomeClaim(clause))
      : [];

  return unique([...factualClauses, ...additionalFacts]).join('；') || item.name;
}

function getPatternPalaces(data: QimenData, tag: string): number[] {
  return data.jiuGongGe
    .filter((palace) => tag.includes(palace.name))
    .map((palace) => palace.gong)
    .sort((left, right) => left - right);
}

const basicAliases = catalog.basicAliases;
const qiNames: Readonly<Record<string, string>> = catalog.qiNames;
const qiAlias = /^三奇得使（([乙丙丁])奇/u;
const punishmentAlias = /^击刑（(?:年干|月干|日干|时干)([戊己庚辛壬癸])/u;
const tombAlias = /^入墓（(?:年干|月干|日干|时干)([乙丙丁戊己庚辛壬癸])/u;

function getClassicPatternAlias(tag: string): string | undefined {
  for (const [prefix, name] of basicAliases) {
    if (tag.startsWith(prefix)) return name;
  }
  const qi = qiAlias.exec(tag);
  if (qi) return `${qiNames[qi[1]]}得使`;
  const punishment = punishmentAlias.exec(tag);
  if (punishment) return `${punishment[1]}击刑`;
  const tomb = tombAlias.exec(tag);
  if (tomb) return `${qiNames[tomb[1]] ?? tomb[1]}入墓`;
  return undefined;
}

function patternTone(tone: string, kind: 'classic' | 'combo'): QimenPatternEvidenceFact['traditionalTone'] {
  const classic = kind === 'classic';
  if (tone === (classic ? 'good' : 'super-good')) return '有利';
  if (tone === (classic ? 'bad' : 'super-bad')) return '风险';
  return classic ? '中性' : '混合';
}

function patternFact(
  key: string,
  name: string,
  kind: QimenPatternEvidenceFact['kind'],
  traditionalTone: QimenPatternEvidenceFact['traditionalTone'],
  originalText: string,
  palaces: number[],
  sources: string[],
): QimenPatternEvidenceFact {
  const fact: QimenPatternEvidenceFact = {
    key,
    status: '已命中',
    name,
    kind,
    traditionalTone,
    originalText,
    promptText: originalText,
    palaces,
    sources,
    limitation: patternLimitation,
  };
  fact.promptText = formatQimenPatternBasis(fact);
  return fact;
}

export function buildPatternFacts(data: QimenData) {
  const basic = (data.patternDetails ?? []).map((item, index) => patternFact(
    `basic:${index}:${item.tag}`, item.tag, '基础格局', getBasicPatternTone(item.tag),
    item.summary, getPatternPalaces(data, item.tag), ['奇门基础格局标签与当前盘面规则命中记录'],
  ));
  const classic = (data.classicPatterns ?? []).map((item, index) => patternFact(
    `classic:${index}:${item.name}:${item.palaces.join('-')}`,
    item.name, '经典格局', patternTone(item.type, 'classic'),
    item.summary, item.palaces, ['奇门经典格局规则与当前盘面命中记录'],
  ));
  const combos = (data.patternCombos ?? []).map((item) => patternFact(
    item.key, item.name, '复合格局', patternTone(item.tone, 'combo'),
    item.summary, item.palace ? [item.palace] : [], item.sources,
  ));
  const classicByName = new Map<string, Set<number>>();
  for (const item of classic) {
    let palaces = classicByName.get(item.name);
    if (!palaces) classicByName.set(item.name, palaces = new Set());
    for (const gong of item.palaces) palaces.add(gong);
  }
  const candidatePatterns = [...basic.filter((item) => {
    if (!item.palaces.length) return true;
    const alias = getClassicPatternAlias(item.name);
    const covered = alias ? classicByName.get(alias) : undefined;
    return !covered || !item.palaces.every((gong) => covered.has(gong));
  }), ...classic, ...combos];
  return { patternFacts: [...basic, ...classic, ...combos], candidatePatterns };
}
