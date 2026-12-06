import catalog from './data/interactions-catalog.json';
import {
  classifySanheRelation,
  getSanxingPairType,
  getStemHeElement,
  isLiuchong,
  isLiuhai,
  isLiuhe,
  isStemChong,
  SANHE_GROUPS,
} from '../ganzhi-foundation';
type Pillars = { year: string; month: string; day: string; hour: string };
type Interaction = { type: '六合' | '三合' | '半合' | '拱合' | '六冲' | '相刑' | '相害' | '天干五合' | '天干相冲'; pillars: string[]; values: string[]; description: string };
const labels: Record<string, string> = catalog.labels;

export function analyzeGanzhiInteractions(ganzhi: Pillars): Interaction[] {
  const pillars = Object.entries(ganzhi).filter(([, value]) => value && value.length >= 2).map(([key, value]) => ({ key, gan: value[0], zhi: value[1] }));
  const result: Interaction[] = [];
  for (let i = 0; i < pillars.length; i++) for (let j = i + 1; j < pillars.length; j++) {
    const a = pillars[i], b = pillars[j], subject = `${labels[a.key]}${a.zhi}与${labels[b.key]}${b.zhi}`;
    const add = (type: Interaction['type'], values: string[], description: string) => result.push({ type, pillars: [a.key, b.key], values, description });
    if (isLiuhe(a.zhi, b.zhi)) add('六合', [a.zhi, b.zhi], `${subject}六合，主和合顺利。`);
    if (isLiuchong(a.zhi, b.zhi)) add('六冲', [a.zhi, b.zhi], `${subject}六冲，主冲突变动。`);
    if (isLiuhai(a.zhi, b.zhi)) add('相害', [a.zhi, b.zhi], `${subject}相害，主暗伤不利。`);
    const xing = getSanxingPairType(a.zhi, b.zhi);
    if (xing) add('相刑', [a.zhi, b.zhi], `${subject}${xing}，主是非官非。`);
    const stemHeElement = getStemHeElement(a.gan, b.gan);
    if (stemHeElement) add('天干五合', [a.gan, b.gan], `${labels[a.key]}${a.gan}与${labels[b.key]}${b.gan}天干五合（化${stemHeElement}），主合作契机。`);
    if (isStemChong(a.gan, b.gan)) add('天干相冲', [a.gan, b.gan], `${labels[a.key]}${a.gan}与${labels[b.key]}${b.gan}天干相冲，主对立矛盾。`);
  }
  const branchValues = pillars.map((pillar) => pillar.zhi);
  const pillarByBranch = Object.fromEntries(pillars.map((pillar) => [pillar.zhi, pillar.key]));
  const complete = Object.entries(SANHE_GROUPS).map(([group, members]) => ({ group, members: members.filter((branch) => branchValues.includes(branch)) })).filter((item) => item.members.length === 3);
  const used = new Set(complete.flatMap((item) => item.members));
  const half = Object.entries(SANHE_GROUPS).map(([group, members]) => ({ group, members: members.filter((branch) => branchValues.includes(branch) && !used.has(branch)) })).filter((item) => item.members.length === 2);
  for (const item of complete) result.push({ type: '三合', pillars: item.members.map((branch) => pillarByBranch[branch]).filter(Boolean), values: item.members, description: `${item.members.join('、')}合${item.group}，主气运凝聚。` });
  for (const item of half) {
    const type = classifySanheRelation(item.members)?.kind === '拱合' ? '拱合' : '半合';
    const detail = type === '拱合' ? '两端相拱，待中神齐备。' : '合而不全，有合作之意但力未足。';
    result.push({ type, pillars: item.members.map((branch) => pillarByBranch[branch]).filter(Boolean), values: item.members, description: `${item.members.join('、')}${type}${item.group}，${detail}` });
  }
  return result;
}
