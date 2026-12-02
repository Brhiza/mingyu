import type { ZiweiCardDefinition, ZiweiCardSihua } from '../systems/ziwei-cards';
import type { YapaiPip, YapaiTile } from '../systems/yapai';
import type { CardFaceSize } from './card-art-core';
import { el, svgEl } from './dom';
import { openTermModal } from './shared';

export interface DeckFaceOptions {
  size?: CardFaceSize;
  interactive?: boolean;
}

export type ZiweiCardFaceData = Pick<ZiweiCardDefinition, 'nameZh' | 'groupZh' | 'element'>
  & Partial<Pick<ZiweiCardDefinition, 'id' | 'number' | 'keywords' | 'uprightMeaning' | 'cautionMeaning'>>
  & { siHua?: ZiweiCardSihua | null };

const sizes = {
  sm: { width: '124px', title: '1.45rem' },
  md: { width: '156px', title: '1.85rem' },
  lg: { width: '196px', title: '2.5rem' },
} as const;

export const ziweiInkByElement = {
  木: '#2b6252', 火: '#8d3930', 土: '#765529', 金: '#655b46', 水: '#314a64',
};

function createCardFrame(): SVGSVGElement {
  const frame = svgEl('svg', {
    viewBox: '0 0 120 180', fill: 'none', stroke: 'currentColor', 'aria-hidden': 'true',
  });
  Object.assign(frame.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', opacity: '0.55' });
  frame.append(
    svgEl('rect', { x: 5, y: 5, width: 110, height: 170, rx: 4, 'stroke-width': 0.8 }),
    svgEl('circle', { cx: 60, cy: 88, r: 38, 'stroke-width': 0.35 }),
    svgEl('circle', { cx: 60, cy: 88, r: 32, 'stroke-width': 0.4, 'stroke-dasharray': '1 3' }),
    svgEl('path', {
      d: 'M60 41l2 3-2 3-2-3z M60 129l2 3-2 3-2-3z M14 88l3-2 3 2-3 2z M100 88l3-2 3 2-3 2z',
      fill: 'currentColor', stroke: 'none',
    }),
  );
  for (const transform of ['', 'translate(120 0) scale(-1 1)', 'translate(0 180) scale(1 -1)', 'translate(120 180) scale(-1)']) {
    frame.append(svgEl('path', { d: 'M5 20H9V9H20V5 M12 15V12H15', transform, 'stroke-width': 0.9 }));
  }
  return frame;
}

function openZiweiStarTerm(cardData: ZiweiCardFaceData, positionName?: string): void {
  const groupLabel = cardData.groupZh === '煞曜' ? '煞星' : cardData.groupZh;
  openTermModal(cardData.nameZh, {
    category: '紫微',
    title: cardData.siHua ? `${cardData.nameZh}（${cardData.siHua}）` : cardData.nameZh,
    subtitle: [positionName, groupLabel, `五行属${cardData.element}`, cardData.siHua].filter(Boolean).join(' · '),
    summary: cardData.uprightMeaning,
    detail: cardData.cautionMeaning ? `警示 · ${cardData.cautionMeaning}` : undefined,
    keywords: cardData.keywords ? [...cardData.keywords] : undefined,
  });
}

export function createZiweiCardFace(
  cardData: ZiweiCardFaceData,
  opts?: DeckFaceOptions,
): HTMLElement {
  const { width, title } = sizes[opts?.size ?? 'md'];
  const face = opts?.interactive ? el('button', 'ziwei-star-face') : el('div', 'ziwei-star-face');
  Object.assign(face.style, {
    boxSizing: 'border-box',
    display: 'grid',
    placeItems: 'center',
    position: 'relative',
    overflow: 'hidden',
    aspectRatio: '2 / 3',
    width: '100%',
    maxWidth: width,
    padding: '0',
    border: '1px solid #b9a682',
    borderRadius: '12px',
    background: 'linear-gradient(145deg, #fff8e7, #eee1c6)',
    filter: 'drop-shadow(0 10px 16px rgba(41, 33, 52, 0.16))',
    color: ziweiInkByElement[cardData.element],
    fontFamily: '"Songti SC", STSong, "Noto Serif SC", serif',
  });

  if (typeof cardData.number === 'number' && Number.isInteger(cardData.number)) {
    face.dataset.ziweiNumber = String(cardData.number);
  }
  if (cardData.id) face.dataset.ziweiId = cardData.id;
  face.dataset.ziweiName = cardData.nameZh;

  const name = el('strong', 'ziwei-star-name', cardData.nameZh);
  Object.assign(name.style, { position: 'relative', fontSize: title, letterSpacing: '0.08em' });

  const groupLabel = cardData.groupZh === '煞曜' ? '煞星' : cardData.groupZh;
  const group = el('span', 'ziwei-star-group', groupLabel);
  Object.assign(group.style, { position: 'absolute', top: '10%', left: '10%', fontSize: '0.7rem' });

  const element = el('span', 'ziwei-star-element', cardData.element);
  element.setAttribute('aria-label', `五行属${cardData.element}`);
  Object.assign(element.style, {
    position: 'absolute', top: '9%', right: '10%', padding: '0.1em 0.25em',
    border: '1px solid currentColor', borderRadius: '2px', fontSize: '0.75rem',
  });

  face.append(createCardFrame(), group, name, element);

  if (cardData.siHua) {
    const seal = el('span', 'ziwei-star-sihua', cardData.siHua);
    Object.assign(seal.style, {
      position: 'absolute', bottom: '10%', zIndex: '2', padding: '0.13em 0.3em',
      color: '#9b2e22', border: '3px double currentColor', borderRadius: '2px',
      background: 'rgba(255, 248, 231, 0.92)', boxShadow: '0 1px 4px rgba(24, 18, 12, 0.18)',
      fontSize: '0.75rem', fontWeight: '700', transform: 'rotate(-5deg)',
    });
    face.append(seal);
  }

  if (face instanceof HTMLButtonElement) {
    face.type = 'button';
    face.style.cursor = 'pointer';
    const attributes = [groupLabel, `五行属${cardData.element}`, cardData.siHua].filter(Boolean).join('，');
    face.setAttribute('aria-label', `查看${cardData.nameZh}星情，${attributes}`);
    face.addEventListener('click', (event) => {
      event.stopPropagation();
      openZiweiStarTerm(cardData);
    });
  }
  return face;
}

const pipPositions = {
  1: [[28, 0]],
  2: [[17, -11], [39, 11]],
  3: [[17, -11], [28, 0], [39, 11]],
  4: [[17, -11], [39, -11], [17, 11], [39, 11]],
  5: [[17, -11], [39, -11], [28, 0], [17, 11], [39, 11]],
  6: [[17, -13], [17, 0], [17, 13], [39, -13], [39, 0], [39, 13]],
} as const;

export type TileFaceData = Pick<YapaiTile, 'id' | 'nameZh' | 'topPip' | 'bottomPip'>;

interface YapaiTileFaceData extends TileFaceData {
  topRedPips: number;
  bottomRedPips: number;
  details?: Pick<YapaiTile, 'category' | 'totalPips' | 'redPips' | 'blackPips' | 'meaningZh'>;
}

const tileWidths = { sm: 48, md: 58, lg: 72 } as const;

function drawHalf(svg: SVGSVGElement, pip: YapaiPip, redCount: number, y: number) {
  for (const [index, [cx, offset]] of pipPositions[pip].entries()) {
    const red = index < redCount;
    const cy = y + offset;
    svg.append(svgEl('circle', {
      cx, cy, r: pip === 1 ? 8 : 4.6,
      fill: red ? '#a72d25' : '#24201f', stroke: red ? '#7d221d' : '#141211', 'stroke-width': 0.6,
    }));
  }
}

export function createYapaiTileFace(
  tileData: YapaiTileFaceData,
  opts?: DeckFaceOptions,
): HTMLElement {
  const { id, nameZh, topPip, bottomPip } = tileData;
  const label = `${nameZh}，上 ${topPip} 点，下 ${bottomPip} 点`;
  const attrs = { className: 'yapai-tile-face', ariaLabel: label, dataset: { tileId: String(id) } };
  const face = opts?.interactive
    ? el('button', { ...attrs, type: 'button' })
    : el('span', { ...attrs, role: 'img' });
  Object.assign(face.style, {
    display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem',
    inlineSize: `${tileWidths[opts?.size ?? 'md']}px`, minInlineSize: '0', maxInlineSize: '100%',
    padding: '0', border: '0', background: 'transparent', color: 'inherit',
    cursor: opts?.interactive ? 'pointer' : 'inherit',
  });

  const svg = svgEl('svg', { viewBox: '0 0 56 120', width: '100%', 'aria-hidden': 'true', focusable: 'false' });
  svg.append(
    svgEl('rect', { x: 2, y: 4, width: 52, height: 114, rx: 7, fill: '#c0a984' }),
    svgEl('rect', { x: 2, y: 1, width: 52, height: 112, rx: 7, fill: '#f8ecd5', stroke: '#a3825b' }),
    svgEl('rect', { x: 5, y: 4, width: 46, height: 106, rx: 5, fill: 'none', stroke: '#dfc9a5' }),
    svgEl('path', { d: 'M8 57h40', stroke: '#b3956e', 'stroke-width': 1 }),
  );
  drawHalf(svg, topPip, tileData.topRedPips, 30);
  drawHalf(svg, bottomPip, tileData.bottomRedPips, 84);

  const caption = el('span', { className: 'yapai-tile-caption', text: nameZh.split('/')[0] });
  caption.setAttribute('aria-hidden', 'true');
  Object.assign(caption.style, { fontSize: '0.75rem', lineHeight: '1.25', textAlign: 'center' });
  face.append(svg, caption);
  if (opts?.interactive) {
    const fullTile = tileData.details;
    face.addEventListener('click', (event) => {
      event.stopPropagation();
      const kindLabel = fullTile?.category === 'wen' ? '文牌' : fullTile?.category === 'wu' ? '武牌' : '牙牌';
      const pointsSummary = fullTile
        ? `${kindLabel} · 上 ${topPip} 点 / 下 ${bottomPip} 点 · 共 ${fullTile.totalPips} 点（朱 ${fullTile.redPips} · 墨 ${fullTile.blackPips}）`
        : `上 ${topPip} 点 / 下 ${bottomPip} 点`;
      openTermModal(nameZh, {
        category: '牙牌',
        title: nameZh,
        subtitle: pointsSummary,
        summary: fullTile?.meaningZh,
      });
    });
  }
  return face;
}

