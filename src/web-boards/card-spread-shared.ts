import { el } from './dom';
import { openTermModal } from './shared';

export type CardSpreadStripTone =
  | 'major'
  | '木'
  | '火'
  | '土'
  | '金'
  | '水'
  | '风'
  | 'red'
  | 'black'
  | 'neutral';

export interface CardSpreadStripPill {
  text: string;
  toneKey?: CardSpreadStripTone;
}

export interface CardSpreadSlotTag {
  text: string;
  className?: string;
}

export interface CardSpreadSlotSpec {
  indexLabel: string;
  position: string;
  rightTags?: readonly CardSpreadSlotTag[];
  face: HTMLElement;
  title?: string;
  titleTrigger?: HTMLElement;
  badge?: { text: string; tone?: 'accent' | 'neutral' | 'good' | 'warn' };
  subtitle?: string;
  meaning?: string;
  keywords?: readonly string[];
  note?: string;
  extraClassName?: string;
  gridArea?: string;
  styleVars?: Record<string, string>;
}

export interface CardComboEntry {
  badgeText: string;
  badgeTone?: 'accent' | 'neutral' | 'good' | 'warn';
  pairTitle: string;
  description: string;
  extraText?: string;
  highlight?: boolean;
  artworkUrl?: string;
  artworkAlt?: string;
  artworkClassName?: string;
  artworkDataset?: Record<string, string>;
}

export interface CardDetailModalSpec {
  label: string;
  query?: string;
  category: string;
  modalTitle?: string;
  subtitle?: string;
  meaning?: string;
  keywords?: readonly string[];
  detailLines?: readonly string[];
  className?: string;
}

/**
 * 统一创建牌名详析按钮，点击弹出全站统一的 Radix 术语词典弹窗（词典精解 + 当前牌位/状态上下文）。
 */
export function createCardDetailTrigger(spec: CardDetailModalSpec): HTMLElement {
  const trigger = el('button', spec.className ?? 'cb-card-name board-term-trigger', spec.label);
  trigger.type = 'button';
  trigger.setAttribute('aria-label', `查看${spec.modalTitle ?? spec.label}详析`);
  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    openTermModal(spec.query ?? spec.label, {
      category: spec.category,
      title: spec.modalTitle ?? spec.label,
      subtitle: spec.subtitle,
      summary: spec.meaning,
      detail: spec.detailLines?.filter(Boolean).join('；') || undefined,
      keywords: spec.keywords ? [...spec.keywords] : undefined,
    });
  });
  return trigger;
}

/**
 * 统一规范塔罗、雷诺曼、卢恩、紫微牌、牙牌及灵签的抽牌方式文案。
 */
export function formatCardDrawMethodLabel(
  raw?: string,
  context: 'cards' | 'ssgw' = 'cards',
): string | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim();
  if (!normalized) return undefined;
  if (/interactive|逐张|亲抽|亲手/iu.test(normalized)) {
    return context === 'ssgw' ? '摇筒亲抽' : '逐张亲手抽牌';
  }
  if (/manual|手工|录入|直录/iu.test(normalized)) {
    return context === 'ssgw' ? '直录签号' : '手工录牌';
  }
  if (/random|随机|fisher-yates/iu.test(normalized)) {
    return context === 'ssgw' ? '随机摇签' : '随机抽牌';
  }
  return normalized.replace(/^Fisher-Yates\s+/i, '随机');
}

/**
 * 渲染抽牌看板统一的顶部属性彩条与右侧切换槽位。
 */
export function createCardSpreadToolbar(
  pills: readonly CardSpreadStripPill[],
  rightSlot?: HTMLElement,
): HTMLElement | null {
  if (pills.length === 0 && !rightSlot) return null;
  const toolbar = el('div', 'cb-tarot-view-toolbar');
  if (pills.length > 0) {
    const strip = el('div', 'cb-elem-strip');
    for (const pill of pills) {
      const toneClass = pill.toneKey && pill.toneKey !== 'neutral' ? ` is-el-${pill.toneKey}` : '';
      strip.append(el('span', `cb-elem-pill${toneClass}`, pill.text));
    }
    toolbar.append(strip);
  }
  if (rightSlot) toolbar.append(rightSlot);
  return toolbar;
}

/**
 * 生成抽牌结果的响应式卡片网格容器。
 */
export function createCardSpreadGrid(extraClasses: string, count: number): HTMLElement {
  const baseSpreadClass =
    count === 1
      ? 'cb-spread-single'
      : count === 2
        ? 'cb-spread-pair'
        : count === 3
          ? 'cb-spread-three'
          : 'cb-spread-multi';
  const className = `cb-tarot-spread-table cb-card-grid ${baseSpreadClass} ${extraClasses}`
    .replace(/\s+/g, ' ')
    .trim();
  return el('div', className);
}

/**
 * 渲染抽牌结果页的统一单牌位卡片：顶栏序号牌位 -> 居中卡面 -> 底部牌义/关键词。
 */
export function createCardSpreadSlotCard(spec: CardSpreadSlotSpec): HTMLElement {
  const cardClass = spec.extraClassName
    ? `cb-tarot-slot-card cb-card ${spec.extraClassName}`
    : 'cb-tarot-slot-card cb-card';
  const item = el('article', cardClass);

  const inlineStyles: string[] = [];
  if (spec.gridArea) inlineStyles.push(`grid-area: ${spec.gridArea}`);
  if (spec.styleVars) {
    for (const [k, v] of Object.entries(spec.styleVars)) {
      if (v) inlineStyles.push(`${k}: ${v}`);
    }
  }
  if (inlineStyles.length > 0) {
    item.style.cssText = inlineStyles.join('; ');
  }

  const posBadge = el('div', 'cb-slot-pos-badge cb-card-top');
  const posLeft = el('div', 'cb-slot-pos-left');
  posLeft.append(el('span', 'cb-slot-index', spec.indexLabel), el('strong', 'cb-card-pos', spec.position));
  posBadge.append(posLeft);

  const tags = (spec.rightTags ?? []).filter((tag) => Boolean(tag.text));
  if (tags.length === 1) {
    const only = tags[0]!;
    posBadge.append(el('span', only.className ?? 'cb-slot-el', only.text));
  } else if (tags.length > 1) {
    const rightWrap = el('div', 'cb-slot-right-tags');
    for (const tag of tags) {
      rightWrap.append(el('span', tag.className ?? 'cb-slot-el', tag.text));
    }
    posBadge.append(rightWrap);
  }
  item.append(posBadge);

  const faceStage = el('div', 'cb-slot-face-stage');
  faceStage.append(spec.face);
  const trigger = spec.titleTrigger;
  const hasInteractiveChild =
    spec.face instanceof HTMLButtonElement || Boolean(spec.face.querySelector('button'));
  if (trigger && !hasInteractiveChild) {
    faceStage.classList.add('is-interactive');
    faceStage.addEventListener('click', () => trigger.click());
  }
  item.append(faceStage);

  const metaBox = el('div', 'cb-slot-meta');
  if (spec.titleTrigger || spec.title || spec.badge) {
    const titleRow = el('div', 'cb-card-title-row');
    if (spec.titleTrigger) {
      titleRow.append(spec.titleTrigger);
    } else if (spec.title) {
      titleRow.append(el('strong', 'cb-card-name', spec.title));
    }
    if (spec.badge) {
      titleRow.append(el('span', `wb-badge wb-badge-${spec.badge.tone ?? 'neutral'}`, spec.badge.text));
    }
    metaBox.append(titleRow);
  }
  if (spec.subtitle) {
    metaBox.append(el('p', 'cb-card-sub', spec.subtitle));
  }
  if (spec.meaning) {
    metaBox.append(el('p', 'cb-card-meaning', spec.meaning));
  }
  if (spec.keywords && spec.keywords.length > 0) {
    const kwWrap = el('div', 'cb-keywords');
    for (const kw of spec.keywords) {
      kwWrap.append(el('span', 'cb-kw-pill', kw));
    }
    metaBox.append(kwWrap);
  }
  if (spec.note) {
    metaBox.append(el('div', 'cb-card-note', spec.note));
  }
  if (metaBox.childElementCount > 0) {
    item.append(metaBox);
  }

  return item;
}

/**
 * 渲染统一的组合/制衡详析列表（供雷诺曼、紫微牌弹窗共用）。
 */
export function createCardComboList(entries: readonly CardComboEntry[]): HTMLElement {
  const list = el('div', 'cb-combo-list');
  for (const entry of entries) {
    const row = el('div', `cb-combo-item${entry.highlight ? ' is-fixed' : ''}${entry.artworkUrl ? ' has-artwork' : ''}`);
    if (entry.artworkDataset && row.dataset) {
      for (const [key, value] of Object.entries(entry.artworkDataset)) {
        row.dataset[key] = value;
      }
      row.dataset.artworkAlt = entry.artworkAlt ?? entry.pairTitle;
      if (entry.artworkClassName) {
        row.dataset.artworkClassName = entry.artworkClassName;
      }
    }
    const content = entry.artworkUrl || entry.artworkDataset ? el('div', 'cb-combo-copy') : row;
    if (entry.artworkUrl) {
      const thumb = document.createElement('img');
      thumb.className = entry.artworkClassName ? `cb-combo-thumb ${entry.artworkClassName}` : 'cb-combo-thumb';
      thumb.dataset.deckArtworkUrl = entry.artworkUrl;
      if (entry.artworkDataset) {
        for (const [key, value] of Object.entries(entry.artworkDataset)) {
          thumb.dataset[key] = value;
        }
      }
      thumb.src = entry.artworkUrl;
      thumb.alt = entry.artworkAlt ?? entry.pairTitle;
      thumb.loading = 'lazy';
      thumb.draggable = false;
      thumb.addEventListener('error', () => {
        thumb.remove();
        row.classList.remove('has-artwork');
      });
      row.append(thumb);
    }
    content.append(el('span', `wb-badge wb-badge-${entry.badgeTone ?? 'neutral'}`, entry.badgeText));
    content.append(el('strong', 'cb-combo-pair', ` ${entry.pairTitle}：`));
    content.append(document.createTextNode(entry.description));
    if (entry.extraText) {
      content.append(el('small', 'cb-combo-cond', `（${entry.extraText}）`));
    }
    if (content !== row) row.append(content);
    list.append(row);
  }
  return list;
}
