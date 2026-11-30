import {
  asArray,
  asNumber,
  asRecord,
  asString,
  createBoardHeader,
  createMetaGrid,
  type UnknownRecord,
} from './dom';
import { el, unwrapBoardData } from './shared';

const asBoolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

export function renderRunesBoard(host: HTMLElement, raw: unknown): boolean {
  const data = unwrapBoardData(raw);
  const drawn = asArray(data?.drawn).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (!data || drawn.length === 0) return false;

  const spreadNameZh = asString(data.spreadNameZh) ?? '卢恩符阵';
  const allowReversed = asBoolean(data.allowReversed);

  const shell = el('section', { className: 'wb-shell runes-board-shell', ariaLabel: '古弗萨克卢恩符文盘' });
  shell.append(
    createBoardHeader(`卢恩符文 · ${spreadNameZh}`, asString(data.drawMethod), [
      { text: `${drawn.length} 枚`, tone: 'accent' },
      { text: allowReversed === false ? '仅正位' : '含正逆位' },
    ]),
  );

  const aettCounter: Record<string, number> = {};
  const elemCounter: Record<string, number> = {};
  for (const item of drawn) {
    const rune = asRecord(item.rune);
    const aettZh = asString(rune?.aettZh)?.split('（')[0] ?? '';
    const elemZh = asString(rune?.elementZh) ?? '';
    if (aettZh) aettCounter[aettZh] = (aettCounter[aettZh] ?? 0) + 1;
    if (elemZh) elemCounter[elemZh] = (elemCounter[elemZh] ?? 0) + 1;
  }

  const metaGrid = createMetaGrid([
    ['埃特分布', Object.entries(aettCounter).map(([k, v]) => `${k} ×${v}`).join(' · ') || '—'],
    ['元素分布', Object.entries(elemCounter).map(([k, v]) => `${k} ×${v}`).join(' · ') || '—'],
  ]);
  if (metaGrid) shell.append(metaGrid);

  const spreadModeClass =
    drawn.length === 1
      ? 'is-spread-single'
      : drawn.length === 3
        ? 'is-spread-three'
        : 'is-spread-multi';

  const grid = el('div', { className: `runes-spread-grid ${spreadModeClass}` });

  for (const [idx, item] of drawn.entries()) {
    const rune = asRecord(item.rune);
    const reversed = asBoolean(item.reversed) === true;
    const symText = asString(rune?.symbol) ?? '᛭';
    const posIndex = asNumber(item.positionIndex) ?? idx + 1;
    const posName = asString(item.positionName) ?? `第 ${posIndex} 位`;

    const card = el('article', { className: `wb-card runes-stone-card${reversed ? ' is-reversed' : ''}` });

    const top = el(
      'div',
      { className: 'runes-stone-head' },
      el(
        'div',
        { className: 'runes-stone-pos-wrap' },
        el('span', { className: 'runes-pos-num', text: String(posIndex) }),
        el('strong', { className: 'runes-pos-name', text: posName }),
      ),
      el('span', {
        className: `runes-ori-badge ${reversed ? 'is-reversed' : 'is-upright'}`,
        text: asString(item.orientationLabel) ?? (reversed ? '逆位' : '正位'),
      }),
    );

    const glyphTile = el(
      'div',
      { className: `runes-glyph-tile${reversed ? ' is-reversed' : ''}` },
      el('span', { className: 'runes-glyph-char', text: symText }),
    );

    const titleWrap = el(
      'div',
      { className: 'runes-stone-titles' },
      el('strong', {
        className: 'runes-stone-name',
        text: `${asString(rune?.nameZh) ?? ''}${rune?.nameOldNorse ? ` · ${asString(rune.nameOldNorse)}` : ''}`,
      }),
      el('div', {
        className: 'runes-stone-sub',
        text: `${asString(item.positionRole) ? `${asString(item.positionRole)} ｜ ` : ''}${asString(rune?.elementZh) ?? ''}元素`,
      }),
    );

    const hero = el('div', { className: 'runes-stone-hero' }, glyphTile, titleWrap);
    const meaning = el('div', { className: 'runes-stone-meaning', text: asString(item.activeMeaning) ?? '' });

    card.append(top, hero, meaning);

    const note = asString(item.orientationNote);
    if (note) {
      card.append(el('div', { className: 'runes-stone-note', text: note }));
    }

    grid.append(card);
  }

  shell.append(grid);
  host.append(shell);
  return true;
}
