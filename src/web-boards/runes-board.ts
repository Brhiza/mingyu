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
      { text: allowReversed === false ? '仅正位' : '启用正逆位' },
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
    ['埃特分布', Object.entries(aettCounter).map(([k, v]) => `${k}×${v}`).join(' · ') || '—'],
    ['元素分布', Object.entries(elemCounter).map(([k, v]) => `${k}×${v}`).join(' · ') || '—'],
  ]);
  if (metaGrid) shell.append(metaGrid);

  const grid = el('div');
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;';

  for (const item of drawn) {
    const rune = asRecord(item.rune);
    const reversed = asBoolean(item.reversed) === true;
    const symText = asString(rune?.symbol) ?? '᛭';
    const card = el('div', { className: 'wb-card' });
    card.style.cssText = 'padding:12px;display:flex;flex-direction:column;gap:6px;';

    const top = el('div');
    top.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';
    const pos = el('span', {
      text: `[${String(asNumber(item.positionIndex) ?? '')}] ${asString(item.positionName) ?? ''}`,
    });
    pos.style.cssText = 'font-size:12px;font-weight:700;';
    const ori = el('span', { text: asString(item.orientationLabel) ?? (reversed ? '逆位' : '正位') });
    ori.style.cssText = `font-size:11px;padding:2px 6px;border-radius:4px;background:${reversed ? '#fee2e2' : '#ecfdf5'};color:${reversed ? '#991b1b' : '#065f46'};`;
    top.append(pos, ori);

    const hero = el('div');
    hero.style.cssText = 'display:flex;align-items:center;gap:10px;';
    const glyph = el('div', { text: symText });
    glyph.style.cssText = [
      'font-size:32px',
      'line-height:1',
      'width:44px',
      'height:44px',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'border-radius:8px',
      'background:var(--surface-muted,#f3f4f6)',
      reversed ? 'transform:rotate(180deg);' : '',
    ].join(';');

    const titleWrap = el('div');
    const nameLine = el('div', {
      text: `${asString(rune?.nameOldNorse) ?? ''} · ${asString(rune?.nameZh) ?? ''}`,
    });
    nameLine.style.cssText = 'font-size:13px;font-weight:700;';
    const subLine = el('div', {
      text: `${asString(item.positionRole) ?? ''} ｜ ${asString(rune?.elementZh) ?? ''}元素`,
    });
    subLine.style.cssText = 'font-size:11px;opacity:0.75;';
    titleWrap.append(nameLine, subLine);
    hero.append(glyph, titleWrap);

    const meaning = el('div', { text: asString(item.activeMeaning) ?? '' });
    meaning.style.cssText = 'font-size:12px;line-height:1.55;';

    card.append(top, hero, meaning);

    const note = asString(item.orientationNote);
    if (note) {
      const noteEl = el('div', { text: note });
      noteEl.style.cssText = 'font-size:11px;opacity:0.78;border-top:1px dashed var(--border,#e5e7eb);padding-top:4px;';
      card.append(noteEl);
    }

    grid.append(card);
  }

  shell.append(grid);
  host.append(shell);
  return true;
}
