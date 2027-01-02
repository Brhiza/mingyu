import type { HecanPairedCorroboration } from './meta';

export function formatPairedCorroborationSection(
  pair: HecanPairedCorroboration,
  options?: { compact?: boolean },
): string {
  const isCompact = Boolean(options && typeof options === 'object' && options.compact);
  const compactTitle = pair.title.replace(/（[^）]+）/gu, '');
  const items = isCompact
    ? pair.items.filter((item) => !(
    (pair.id === 'human-design-astrolabe' && (item.topic.includes('回归与过境') || item.topic.includes('行动决策机制')))
    || (pair.id === 'vedic-suyao' && item.topic.includes('演禽值日对照'))
    || (pair.id === 'bazi-qimen' && item.topic === '太岁流年与宫格动态')
      ))
    : pair.items;
  const skippedCount = pair.items.length - items.length;
  const lines = [
    isCompact ? `▸ ${compactTitle}：` : `▸ ${pair.title}（${pair.basis}）：`,
    ...items.map((item) => {
      const tag = isCompact
        ? (item.kind === 'corroboration' ? '印证' : item.kind === 'divergence' ? '差异' : '互补')
        : (item.kind === 'corroboration' ? '同源印证' : item.kind === 'divergence' ? '口径/制约差异' : '同源互补');
      const compactSignal = (raw: string) => raw
        .replace(/(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}:\d{2}/gu, '$1')
        .replace(/（Wait for the Invitation）/gu, '')
        .replace(/（(?:心中心|脾中心|阿贾那|太阳神经丛)）/gu, '')
        .replace(/，合“[^”]+”[^。]*。?/gu, '')
        .replace(/，庚加地盘辛为干格白虎[^。]*。?/gu, '')
        .replace(/（[阴阳]遁\d+局 · [^）]+）/gu, (m) => m.slice(0, m.indexOf(' · ')) + '）')
        .replace(/，该宫议题须待出空、填实或冲实之期方能兑现/gu, '（须出空/填实）')
        .replace(/^(?:｜)?八分盘强度：[^｜\n]+/u, '')
        .replace(/·(?:真神得用|假神待助|浊象待清|清纯得用|忌神受制|忌神未制)/gu, '')
        .replace(/·D9 [^｜）\n]+/gu, '')
        .replace(/·(?:太阳同度立命|立命同度[^｜）\n]*)/gu, '')
        .replace(/（[^）]*主导宫[^）]*）/gu, '')
        .replace(/ Pada (\d)（宿主 [^）]+）/gu, '$1足')
        .replace(/（黄经 [\d.]+°）/gu, '');
      const compactParts = isCompact ? item.signals.map(compactSignal).filter(Boolean) : [];
      const sigText = isCompact ? compactParts.join('｜') : item.signals.join('｜');
      const shortTopic = isCompact
        ? item.topic
            .replace(/星历同域实星聚焦：/u, '')
            .replace(/（回归黄道 vs 恒星黄道）/u, '')
            .replace(/（[^）]+）/gu, '')
            .replace(/同一本命星历的/u, '')
            .replace(/恒星月亮本命宿/u, '月宿')
            .replace(/东亚农历查表宿 vs 天文恒星真宿口径/u, '农历vs真宿')
            .replace(/同源干支落宫与日主根基对照/u, '干支落宫')
            .replace(/日干与年干天盘宫格制约/u, '宫格制约')
        : item.topic;
      if (!isCompact) {
        return `- [${tag}·${item.topic}] ${sigText}｜边界与条件：${item.condition}`;
      }
      const headPrefix = `- [${tag}·${shortTopic}] `;
      if (headPrefix.length + sigText.length <= 340 || compactParts.length <= 1) {
        return `${headPrefix}${sigText}`;
      }
      const linesOut: string[] = [];
      let cur: string[] = [];
      for (const part of compactParts) {
        const prefixLen = linesOut.length === 0 ? headPrefix.length : 4;
        const nextLen = [...cur, part].join('｜').length;
        if (cur.length > 0 && prefixLen + nextLen > 340) {
          linesOut.push(linesOut.length === 0 ? `${headPrefix}${cur.join('｜')}` : `  - ${cur.join('｜')}`);
          cur = [part];
        } else {
          cur.push(part);
        }
      }
      if (cur.length) {
        linesOut.push(linesOut.length === 0 ? `${headPrefix}${cur.join('｜')}` : `  - ${cur.join('｜')}`);
      }
      return linesOut.join('\n');
    }),
    ...(isCompact ? (skippedCount > 0 ? [`- （精简档省略${skippedCount}项次级互证细节）`] : []) : [`- 适用限制：${pair.boundary}`]),
  ];
  return lines.join('\n');
}
