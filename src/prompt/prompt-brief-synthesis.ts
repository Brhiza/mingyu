import { formatCappedList } from '../systems/shared/list-format';

export function compactMingluCrossTableForBrief(body: string, hasOverviewDigest: boolean): string {
  return body.split('\n')
    .filter((line) => !(hasOverviewDigest && line.startsWith('- 本命心性与能量分布：')))
    .map((line) => line
      .replace(/（[^（）\n]*藏[^）\n]+）/g, '')
      .replace(/·忌[木火土金水]+/g, '')
      .replace(/、凯龙星|凯龙星、/g, '')
      .replace(/（火\d+\/土\d+\/风\d+\/水\d+）/g, '')
      .replace(/；第\d+宫星体：[^；。\n]+/g, ''))
    .join('\n')
    .trim();
}

export function compactBaziZiweiCorroborationForBrief(body: string): string {
  return body.split('\n')
    .map((line) => line
      .replace(/^((?:煞曜|贵人)同参)（[^）]+）：/, '$1：')
      .replace(/，仅保留[^，。；\n]*线索(?:，[^。\n]*)?/g, '')
      .replace(/［冲突\/分歧制衡·([^｜］]+)］/g, (_m, title: string) =>
        `［冲突·${title.replace(/（[^）]*）/g, '').replace(/\s+/g, '')}］`))
    .join('\n')
    .trim();
}

export const compactSynthesisSections: ReadonlyMap<string, (body: string) => string> = new Map([
  ['【日主旺衰条件模型】', (body) =>
    body.split('\n')
      .filter((line) => !line.startsWith('同党生扶：'))
      .join('\n')
      .trim()],
  ['【制衡引及宫位摘要】', (body) => {
    const lines = body.split('\n');
    const kept: string[] = [];
    let focusStarted = false;
    let focusCount = 0;
    for (const line of lines) {
      if (line.trim() === '紫微焦点宫三方飞星汇总：') {
        focusStarted = true;
        kept.push(line);
        continue;
      }
      if (!focusStarted) {
        kept.push(line);
      } else if (line.trim()) {
        if (++focusCount <= 3) kept.push(line);
      }
    }
    return kept.join('\n');
  }],
  ['【跨体系互证与制衡】', (body) => {
    const lines = body.split('\n').filter((line) =>
      !line.startsWith('运曜流曜重点：')
      && !line.startsWith('同一瞬时对照。')
      && !line.startsWith('成色:'),
    );
    return formatCappedList(lines, 8, { sep: '\n', unit: '条' });
  }],
  ['【八字双盘合盘】', (body) =>
    body.split('\n')
      .filter((line) => !line.startsWith('通根：'))
      .map((line) => line.replace(/（[^（）\n]*藏[^）\n]+）/g, ''))
      .join('\n'),
  ],
  ['【推运参考】', (body) => {
    const lines = body.split('\n');
    const head: string[] = [];
    const transits: string[] = [];
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      if (t.startsWith('当期外行星落座') || t.startsWith('近两年重点过境触发')) {
        head.push(t);
      } else {
        transits.push(...t.replace(/[。.]$/, '').split('；').map((s) => s.trim()).filter(Boolean));
      }
    }
    if (transits.length <= 6) return body;
    const scoreTransit = (t: string) => {
      let s = 0;
      if (/本命(?:太阳|月亮|上升|天顶)/.test(t)) s += 10;
      if (t.includes('精确成相')) s += 5;
      if (/行运(?:土星|木星|冥王星|天王星)/.test(t)) s += 3;
      return s;
    };
    const picked = transits
      .map((text, index) => ({ text, index, score: scoreTransit(text), ym: /^\d{4}-\d{2}/.exec(text)?.[0] ?? '' }))
      .sort((a, b) => b.score - a.score || a.index - b.index);
    const chosen: typeof picked = [];
    const seenYm = new Set<string>();
    for (const item of picked) {
      if (chosen.length >= 6) break;
      if (!item.ym || !seenYm.has(item.ym)) {
        chosen.push(item);
        if (item.ym) seenYm.add(item.ym);
      }
    }
    for (const item of picked) {
      if (chosen.length >= 6) break;
      if (!chosen.includes(item)) chosen.push(item);
    }
    const ordered = chosen.sort((a, b) => a.index - b.index).map((c) => c.text);
    return [...head, `${ordered.join('；')}（已按核心轴优选 6/${transits.length} 条）。`].join('\n');
  }],
]);
