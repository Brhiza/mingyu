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

const SEAL_STYLE_MAP: Record<string, { bg: string; fg: string; border: string }> = {
  red: { bg: '#fee2e2', fg: '#991b1b', border: '#fca5a5' },
  white: { bg: '#f8fafc', fg: '#334155', border: '#cbd5e1' },
  blue: { bg: '#dbeafe', fg: '#1e40af', border: '#93c5fd' },
  yellow: { bg: '#fef3c7', fg: '#92400e', border: '#fcd34d' },
};

function renderOracleTile(roleLabel: string, rawNode: unknown, isCenter = false): HTMLElement {
  const node = asRecord(rawNode);
  const seal = asRecord(node?.seal);
  const tone = asRecord(node?.tone);
  const colorKey = asString(seal?.color) ?? 'white';
  const palette = SEAL_STYLE_MAP[colorKey] ?? SEAL_STYLE_MAP.white!;

  const box = el('div', { className: 'wb-card' });
  box.style.cssText = [
    'padding:10px',
    'display:flex',
    'flex-direction:column',
    'gap:4px',
    'text-align:center',
    `background:${palette.bg}`,
    `color:${palette.fg}`,
    `border:1.5px solid ${palette.border}`,
    isCenter ? 'box-shadow:0 0 0 2px rgba(201,169,110,0.35);font-weight:600;' : '',
  ].join(';');

  const kinNum = asNumber(node?.kin);
  const fullName = asString(node?.fullName) ?? '—';
  const roleEl = el('div', { text: roleLabel });
  roleEl.style.cssText = 'font-size:11px;opacity:0.75;';
  const kinEl = el('div', { text: kinNum !== undefined ? `Kin ${kinNum}` : 'Kin —' });
  kinEl.style.cssText = 'font-size:14px;font-weight:700;';
  const nameEl = el('div', { text: fullName });
  nameEl.style.cssText = 'font-size:12px;';
  const extraEl = el('div', {
    text: `${asString(seal?.mayaName) ?? ''} · ${asString(tone?.actionZh) ?? ''}`,
  });
  extraEl.style.cssText = 'font-size:11px;opacity:0.75;';

  box.append(roleEl, kinEl, nameEl, extraEl);
  return box;
}

export function renderMayaBoard(host: HTMLElement, raw: unknown): boolean {
  const data = unwrapBoardData(raw);
  const kin = asNumber(data?.kin);
  const fullName = asString(data?.fullName);
  if (!data || kin === undefined || !fullName) return false;

  const oracle = asRecord(data.oracle);
  const wavespell = asRecord(data.wavespell);
  const thirteenMoon = asRecord(data.thirteenMoon);
  const castle = asRecord(data.castle);
  const seal = asRecord(data.seal);
  const tone = asRecord(data.tone);
  const composite = asRecord(data.composite);

  const shell = el('section', { className: 'wb-shell maya-board-shell', ariaLabel: '玛雅历星系印记盘' });

  const badges: Array<{ text: string; tone?: 'accent' | 'good' | 'warn' }> = [
    { text: `Kin ${kin}`, tone: 'accent' },
    { text: fullName, tone: 'good' },
  ];
  if (data.isGap === true) badges.push({ text: 'GAP 星系激活门', tone: 'warn' });
  if (data.isLeapDay === true) badges.push({ text: '0.0 Hunab Ku 闰日', tone: 'warn' });

  shell.append(
    createBoardHeader(
      '玛雅历 · Dreamspell 星系印记',
      `${asString(data.person1Name) ?? '命主'} · ${asString(data.inputDate) ?? ''}`,
      badges,
    ),
  );

  const metaGrid = createMetaGrid([
    ['太阳图腾', `${asString(seal?.nameZh) ?? ''} (${asString(seal?.mayaName) ?? ''})`],
    ['银河音调', `${asString(tone?.nameZh) ?? ''} · ${asString(tone?.powerZh) ?? ''}`],
    ['所在波符', wavespell ? `${asString(wavespell.nameZh) ?? ''} 第 ${String(wavespell.day ?? '?')}/13 天` : '—'],
    ['所属城堡', asString(castle?.nameZh) ?? '—'],
    ['13月亮历', asString(thirteenMoon?.labelZh) ?? '—'],
    ['地球家族', asString(data.earthFamilyZh) ?? '—'],
  ]);
  if (metaGrid) shell.append(metaGrid);

  if (oracle) {
    const crossCard = el('div', { className: 'wb-card' });
    crossCard.style.cssText = 'padding:12px;';
    const title = el('div', { text: '五方神谕十字阵（Oracle）' });
    title.style.cssText = 'font-size:13px;font-weight:700;margin-bottom:10px;';
    crossCard.append(title);

    const grid = el('div');
    grid.style.cssText =
      'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;max-width:560px;margin:0 auto;';

    const spacer1 = el('div');
    const guideTile = renderOracleTile('上方 · 指引 (Guide)', oracle.guide);
    const spacer2 = el('div');
    const antipodeTile = renderOracleTile('左侧 · 挑战 (Antipode)', oracle.antipode);
    const destinyTile = renderOracleTile('中心 · 主印记 (Destiny)', oracle.destiny, true);
    const analogTile = renderOracleTile('右侧 · 支持 (Analog)', oracle.analog);
    const spacer3 = el('div');
    const occultTile = renderOracleTile('下方 · 隐藏推动 (Occult)', oracle.occult);
    const spacer4 = el('div');

    grid.append(
      spacer1,
      guideTile,
      spacer2,
      antipodeTile,
      destinyTile,
      analogTile,
      spacer3,
      occultTile,
      spacer4,
    );
    crossCard.append(grid);
    shell.append(crossCard);
  }

  const affirm = asString(data.affirmationZh);
  if (affirm) {
    const affCard = el('div', { className: 'wb-card' });
    affCard.style.cssText = 'padding:12px;font-size:13px;line-height:1.6;';
    const affTitle = el('div', { text: '共时祈祷词' });
    affTitle.style.cssText = 'font-size:12px;font-weight:700;opacity:0.75;margin-bottom:4px;';
    affCard.append(affTitle, el('div', { text: affirm }));
    shell.append(affCard);
  }

  if (composite) {
    const compNode = asRecord(composite.compositeNode);
    const compCard = el('div', { className: 'wb-card' });
    compCard.style.cssText = 'padding:12px;display:flex;flex-direction:column;gap:6px;';
    const compTitle = el('div', {
      text: `双人合盘 · ${asString(composite.partnerName) ?? '乙方'}（Kin ${String(composite.partnerKin ?? '')} ${asString(composite.partnerFullName) ?? ''}）`,
    });
    compTitle.style.cssText = 'font-size:13px;font-weight:700;';
    const compSummary = el('div', {
      text: `合盘印记：Kin ${String(composite.compositeKin ?? '')} ${asString(compNode?.fullName) ?? ''}`,
    });
    compSummary.style.cssText = 'font-size:13px;font-weight:600;color:var(--accent,#9a6700);';
    compCard.append(compTitle, compSummary);

    for (const hint of asArray(composite.relationshipHints)) {
      const text = asString(hint);
      if (text) {
        const line = el('div', { text: `· ${text}` });
        line.style.cssText = 'font-size:12px;opacity:0.9;';
        compCard.append(line);
      }
    }
    shell.append(compCard);
  }

  host.append(shell);
  return true;
}
