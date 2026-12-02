import type { DigestRecord } from './types';

export function digestTarot(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const cards = Array.isArray(rec.cards)
    ? (rec.cards as Array<{ position?: string; positionName?: string; name?: string; reversed?: boolean; element?: string; id?: number }>)
    : [];
  if (cards.length) {
    const majorCount = cards.filter((c) => typeof c.id === 'number' && c.id <= 22).length;
    const revCount = cards.filter((c) => c.reversed === true).length;
    const elemCounts = new Map<string, number>();
    for (const c of cards) {
      if (c.element) {
        const shortEl = c.element.replace(/（[^）]*）/gu, '').trim() || c.element;
        elemCounts.set(shortEl, (elemCounts.get(shortEl) ?? 0) + 1);
      }
    }
    const elemSummary = [...elemCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([el, cnt]) => `${el}${cnt}`)
      .join('/');
    lines.push(
      `牌阵落象：${cards.slice(0, 4).map((c) => `${(c.position ?? c.positionName) ? `${c.position ?? c.positionName}·` : ''}${c.name ?? ''}${(c.reversed === true) ? '(逆)' : ''}`).join('，')}。`,
    );
    lines.push(
      `能量结构：大阿卡纳 ${majorCount}/${cards.length}、逆位 ${revCount}/${cards.length}${elemSummary ? `；元素分布 ${elemSummary}` : ''}。`,
    );
  }
  return lines;
}

export function digestLenormand(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const cards = Array.isArray(rec.cards)
    ? (rec.cards as Array<{ position?: string; positionName?: string; name?: string }>)
    : [];
  const combos = Array.isArray(rec.combinations)
    ? (rec.combinations as Array<{ source?: string; card1?: string; card2?: string; conditioned?: string }>)
    : [];
  if (cards.length) {
    const position = (card: typeof cards[number]) => card.position ?? card.positionName ?? '';
    const show = (card: typeof cards[number]) => [position(card), card.name].filter(Boolean).join('·');
    if (rec.spreadType === 'grandTableau') {
      const layout = (rec.evidenceAnalysis as { layout?: Array<{ kind?: string; detail?: string }> } | undefined)?.layout ?? [];
      const details = layout.filter((entry) => ['人物牌近身', '四角定调', '宿命行'].includes(entry.kind ?? '')).flatMap((entry) => entry.detail ?? []);
      const people = cards.filter((card) => card.name === '男士' || card.name === '女士');
      lines.push(`大桌牌阵：${cards.length} 张${rec.grandTableauLayout ? `（${rec.grandTableauLayout}）` : ''}。`);
      lines.push(...(details.length ? details : people.map((card) => `${show(card)}。`)));
    } else if (rec.spreadType === 'decision' || cards.some((card) => position(card) === '选择A')) {
      const branch = (choice: string) => cards.filter((card) => position(card).startsWith(`选择${choice}`));
      const endpoints = cards.filter((card) => ['当前处境', '关键建议'].includes(position(card)));
      lines.push(`选择牌阵：${endpoints.map(show).join('；')}。`);
      for (const choice of ['A', 'B']) {
        const path = branch(choice);
        if (path.length) lines.push(`分支 ${choice}：${path.map(show).join(' → ')}。`);
      }
    } else {
      const focusPositions = ['核心', '关系纽带', '隐藏因素', '现状'];
      const focus = focusPositions.map((name) => cards.find((card) => position(card) === name)).find(Boolean);
      lines.push(`牌位：${cards.map(show).join('、')}${focus?.name ? `（中心焦点：${show(focus)}）` : ''}。`);
    }
    const fixed = combos.filter((c) => c.source === '固定组合').slice(0, 2);
    if (fixed.length) {
      lines.push(
        `固定组合：${fixed.map((f) => `${f.card1}+${f.card2}（${f.conditioned ?? ''}）`).join('；')}。`,
      );
    }
  }
  return lines;
}

export function digestRunes(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const spreadNameZh = typeof rec.spreadNameZh === 'string' ? rec.spreadNameZh : '卢恩阵';
  const drawn = Array.isArray(rec.drawn) ? rec.drawn as Array<{ rune?: { symbol?: string; nameOldNorse?: string }; orientationLabel?: string }> : [];
  if (drawn.length) {
    const summary = drawn.map((d) => `${d.rune?.symbol ?? ''}${d.rune?.nameOldNorse ?? ''}(${d.orientationLabel ?? ''})`).join(' · ');
    lines.push(`卢恩主线：${spreadNameZh} — ${summary}。`);
  }
  return lines;
}

export function digestZiweiCards(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const spreadNameZh = typeof rec.spreadNameZh === 'string' ? rec.spreadNameZh : '紫微牌';
  const drawn = Array.isArray(rec.drawn) ? rec.drawn as Array<{ card?: { nameZh?: string }; siHua?: string | null }> : [];
  if (drawn.length) {
    const summary = drawn.map((d) => `${d.card?.nameZh ?? ''}${d.siHua ? `[${d.siHua}]` : ''}`).join(' · ');
    lines.push(`紫微牌主线：${spreadNameZh} — ${summary}。`);
  }
  return lines;
}

export function digestYapai(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const spreadNameZh = typeof rec.spreadNameZh === 'string' ? rec.spreadNameZh : '牙牌神数';
  const groups = Array.isArray(rec.groups) ? rec.groups as Array<{ nameZh?: string; result?: { nameZh?: string; grade?: string; openings?: number } }> : [];
  if (groups.length) {
    const summary = groups.map((g) => `${g.nameZh ?? ''}·${g.result?.nameZh ?? ''}(${g.result?.openings === 0 ? '零开，另行处理' : g.result?.grade ?? ''})`).join(' · ');
    lines.push(`牙牌主线：${spreadNameZh} — ${summary}。`);
  }
  return lines;
}
