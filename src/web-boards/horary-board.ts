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

const PLANET_ORDER = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'] as const;

export function renderHoraryBoard(host: HTMLElement, raw: unknown): boolean {
  const data = unwrapBoardData(raw);
  const asc = asRecord(data?.asc);
  const mc = asRecord(data?.mc);
  const planets = asRecord(data?.planets);
  if (!data || !asc || !planets) return false;

  const voc = asRecord(data.voidOfCourse);
  const isVoid = asBoolean(voc?.isVoid) === true;
  const strictures = asArray(data.strictures).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const rad = asRecord(data.radicality);
  const sigAspects = asRecord(data.significatorAspects);
  const moonFlow = asRecord(data.moonFlow);

  const shell = el('section', { className: 'wb-shell horary-board-shell', ariaLabel: '古典卜卦占星盘' });
  shell.append(
    createBoardHeader(
      '古典卜卦占星（William Lilly）',
      `${asString(data.utcIso) ?? ''} ｜ ${asString(data.houseSystem) ?? 'regiomontanus'}`,
      [
        {
          text: strictures.length === 0 ? '盘面有效' : `审盘警示 ${strictures.length} 项`,
          tone: asBoolean(data.isChartFitForJudgment) ? 'good' : 'warn',
        },
        { text: isVoid ? '月亮空亡 VoC' : '月亮有传相', tone: isVoid ? 'warn' : 'accent' },
      ],
    ),
  );

  const metaGrid = createMetaGrid([
    ['上升点', asString(asc.formattedDeg) ?? '—'],
    ['中天', asString(mc?.formattedDeg) ?? '—'],
    ['事体宫位', asString(data.quesitedHouseLabelZh) ?? '—'],
    ['得时区间', asString(data.sect) === 'day' ? '日生盘' : '夜生盘'],
    ['合根性', asString(rad?.reasonZh) ?? '—'],
  ]);
  if (metaGrid) shell.append(metaGrid);

  if (strictures.length > 0) {
    const strCard = el('div', { className: 'wb-card' });
    strCard.style.cssText = 'padding:10px 12px;display:flex;flex-direction:column;gap:4px;border-left:3px solid #d97706;';
    const t = el('div', { text: '审盘警示（Strictures Before Judgment）' });
    t.style.cssText = 'font-size:12px;font-weight:700;';
    strCard.append(t);
    for (const st of strictures) {
      const msg = el('div', { text: `· ${asString(st.messageZh) ?? ''}` });
      msg.style.cssText = 'font-size:12px;';
      strCard.append(msg);
    }
    shell.append(strCard);
  }

  const aspectCard = el('div', { className: 'wb-card' });
  aspectCard.style.cssText = 'padding:12px;display:flex;flex-direction:column;gap:6px;';
  const aspTitle = el('div', { text: '成事征象与月亮动向' });
  aspTitle.style.cssText = 'font-size:13px;font-weight:700;';
  aspectCard.append(aspTitle);

  const sigPairs: Array<[string, unknown]> = [
    ['1宫主 ↔ 事体主', sigAspects?.querentToQuesited],
    ['月亮 ↔ 事体主', sigAspects?.moonToQuesited],
    ['月亮 ↔ 1宫主', sigAspects?.moonToQuerent],
  ];
  for (const [label, rawAsp] of sigPairs) {
    const asp = asRecord(rawAsp);
    const txt = asp
      ? `${label}：${asString(asp.aspect) ?? ''}（${asString(asp.phase) ?? ''}，容许度 ${String(asp.orb ?? '')}°）`
      : `${label}：无容许度内托勒密相位`;
    const row = el('div', { text: txt });
    row.style.cssText = 'font-size:12px;';
    aspectCard.append(row);
  }

  const lastMoon = asRecord(moonFlow?.lastAspect);
  const nextMoon = asRecord(moonFlow?.nextAspectBeforeSignExit);
  const moonLine = el('div', {
    text: `月亮上一出相：${lastMoon ? `${asString(lastMoon.aspect) ?? ''} ${asString(lastMoon.other) ?? ''}` : '无'} ｜ 下一入相：${nextMoon ? `${asString(nextMoon.aspect) ?? ''} ${asString(nextMoon.other) ?? ''}` : '无'}`,
  });
  moonLine.style.cssText = 'font-size:12px;opacity:0.85;';
  aspectCard.append(moonLine);

  const lightTransfers = asArray(data.lightTransfers).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  for (const lt of lightTransfers) {
    const row = el('div', { text: `· 光线传递：${asString(lt.descriptionZh) ?? ''}` });
    row.style.cssText = 'font-size:12px;color:#047857;';
    aspectCard.append(row);
  }

  const mutuals = asArray(data.mutualReceptions).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  for (const mr of mutuals) {
    const row = el('div', { text: `· 互容：${asString(mr.descriptionZh) ?? ''}` });
    row.style.cssText = 'font-size:12px;color:#b45309;';
    aspectCard.append(row);
  }
  shell.append(aspectCard);

  const tableCard = el('div', { className: 'wb-card' });
  tableCard.style.cssText = 'padding:12px;overflow-x:auto;';
  const tableTitle = el('div', { text: '古典七星落位与尊贵表' });
  tableTitle.style.cssText = 'font-size:13px;font-weight:700;margin-bottom:8px;';
  tableCard.append(tableTitle);

  const table = el('table');
  table.style.cssText = 'width:100%;border-collapse:collapse;font-size:12px;';
  const thead = el('thead');
  const headRow = el('tr');
  for (const col of ['星体', '黄道位置', '宫位', '逆行/日态', '尊贵分']) {
    const th = el('th', { text: col });
    th.style.cssText = 'text-align:left;padding:6px 8px;border-bottom:1px solid var(--border,#e5e7eb);';
    headRow.append(th);
  }
  thead.append(headRow);
  const tbody = el('tbody');

  for (const key of PLANET_ORDER) {
    const st = asRecord(planets[key]);
    if (!st) continue;
    const dig = asRecord(st.dignityBreakdown);
    const tr = el('tr');
    const flags: string[] = [];
    if (asBoolean(st.retrograde)) flags.push('逆行℞');
    const solarCond = asString(st.solarCondition);
    if (solarCond) flags.push(solarCond);
    if (asBoolean(st.viaCombusta)) flags.push('燃烧之路');
    flags.push(asBoolean(st.inSect) ? '得时' : '失时');

    const cells = [
      asString(st.nameZh) ?? key,
      asString(st.formattedDeg) ?? '—',
      `第 ${String(asNumber(st.house) ?? '—')} 宫`,
      flags.join(' · '),
      String(asNumber(dig?.total) ?? '—'),
    ];
    for (const c of cells) {
      const td = el('td', { text: c });
      td.style.cssText = 'padding:6px 8px;border-bottom:1px solid var(--border,#f1f5f9);';
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  tableCard.append(table);
  shell.append(tableCard);

  host.append(shell);
  return true;
}
