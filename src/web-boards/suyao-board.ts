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

function renderSingleCard(person: UnknownRecord) {
  const lunar = asRecord(person.lunarMansion);
  const sidereal = asRecord(person.siderealMansion);
  const weekday = asRecord(person.weekday);
  const duty = asRecord(person.dutyMansion);
  const lunarDate = asRecord(person.lunarDate);
  const match = Boolean(person.dualCaliberMatch);
  const clockProvided = person.clockProvided !== false;
  const lunarIdx = asNumber(lunar?.index27);
  const siderealIdx = asNumber(sidereal?.index27);
  const diffRaw =
    lunarIdx !== undefined && siderealIdx !== undefined
      ? (siderealIdx - lunarIdx + 27) % 27
      : undefined;
  const minDiff = diffRaw !== undefined ? Math.min(diffRaw, 27 - diffRaw) : undefined;
  const tags = asArray(person.specialDayTags).map(asString).filter((x): x is string => Boolean(x));

  const card = el('div', { className: 'wb-card' });
  card.style.cssText = 'padding:12px;border:1px solid var(--border-subtle,rgba(128,128,128,.2));border-radius:10px;';
  const title = `${asString(person.name) ?? '命主'} · ${asString(person.solarDate) ?? ''}`;
  const lunarText = lunarDate
    ? `农历${lunarDate.isLeapMonth ? '闰' : ''}${asNumber(lunarDate.effectiveMonth) ?? ''}月${asNumber(lunarDate.day) ?? ''}日`
    : '';
  const badgeText = match
    ? '农历与恒星同宿'
    : !clockProvided
      ? '农历查表为主 · 恒星正午估算'
      : `农历查表为主 · 恒星差 ${minDiff ?? 1} 宿`;
  const head = el(
    'div',
    undefined,
    el('strong', { text: title }),
    el('span', {
      className: `wb-badge ${match ? 'wb-badge-good' : 'wb-badge-neutral'}`,
      text: badgeText,
    }),
  );
  head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;';
  card.append(head);

  const grid = createMetaGrid([
    ['农历查表宿（主流）', lunar ? `${asString(lunar.fullName) ?? ''}（${asString(lunar.quadrant) ?? ''} · ${asString(lunar.category7) ?? ''}）` : undefined],
    ['恒星月亮真宿（对照）', sidereal ? `${asString(sidereal.fullName) ?? ''}（${asString(sidereal.nakshatraSanskrit) ?? ''} Pada ${asNumber(sidereal.pada) ?? ''}）` : undefined],
    ['本命七曜 / 出生值日', `${asString(weekday?.yaoName) ?? ''} · ${asString(duty?.name28) ?? ''}${duty?.isOxMansion ? `（归并${asString(duty.mergedName27) ?? ''}）` : ''}`],
    ['农历换算', lunarText || undefined],
    ['特殊日象', tags.join('、') || undefined],
  ]);
  if (grid) card.append(grid);
  if (!match) {
    const note = el('div', {
      text: '传统宿曜以农历查表宿为准；天文月亮因变速与闰月常差 1 宿，属正常口径差异。',
    });
    note.style.cssText = 'margin-top:8px;font-size:11.5px;opacity:0.78;';
    card.append(note);
  }
  return card;
}

export function renderSuyaoBoard(container: HTMLElement, value: unknown): boolean {
  const data = unwrapBoardData(value);
  if (!data || !data.person1) return false;

  const person1 = asRecord(data.person1);
  if (!person1) return false;
  const person2 = asRecord(data.person2);
  const synastry = asRecord(data.synastry);
  const targetDay = asRecord(data.targetDay);

  const shell = el('div', { className: 'wb-shell suyao-board-shell' });
  const lunarRel = asRecord(synastry?.lunarRelation);
  const siderealRel = asRecord(synastry?.siderealRelation);

  shell.append(
    createBoardHeader(
      '宿曜占星 · 二十七宿',
      person2 ? '三九秘法双人关系' : '单人双口径对照',
      [
        ...(lunarRel
          ? [{ text: `农历：${asString(lunarRel.distance) ?? ''}${asString(lunarRel.relationType) ?? ''}`, tone: 'accent' as const }]
          : []),
        ...(siderealRel
          ? [{ text: `恒星：${asString(siderealRel.distance) ?? ''}${asString(siderealRel.relationType) ?? ''}`, tone: 'good' as const }]
          : []),
      ],
    ),
  );

  if (synastry && lunarRel && siderealRel) {
    const relGrid = createMetaGrid([
      ['农历口径判定', asString(lunarRel.directionSummary)],
      ['恒星口径判定', asString(siderealRel.directionSummary)],
      ['关系基调', asString(lunarRel.classicalNote)],
    ]);
    if (relGrid) shell.append(relGrid);
  }

  const cardsWrap = el('div');
  cardsWrap.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;margin-top:10px;';
  cardsWrap.append(renderSingleCard(person1));
  if (person2) cardsWrap.append(renderSingleCard(person2));
  shell.append(cardsWrap);

  if (targetDay) {
    const tDuty = asRecord(targetDay.dutyMansion);
    const tRelL = asRecord(targetDay.relationToLunarNatal);
    const tRelS = asRecord(targetDay.relationToSiderealNatal);
    const tGrid = createMetaGrid([
      [`目标日（${asString(targetDay.date) ?? ''}）`, `${asString(asRecord(targetDay.weekday)?.yaoName) ?? ''} · ${asString(tDuty?.name28) ?? ''}`],
      ['对农历本命宿', asString(tRelL?.directionSummary)],
      ['对恒星本命宿', asString(tRelS?.directionSummary)],
    ]);
    if (tGrid) shell.append(tGrid);
  }

  container.replaceChildren(shell);
  container.hidden = false;
  return true;
}
