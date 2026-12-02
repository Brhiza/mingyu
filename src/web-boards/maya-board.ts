import { PERSONAL_CASTLES, buildKinNode, personalYearKinAtAge, type MayaData } from '../systems/maya';
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  createBoardHeader,
  createMetaGrid,
  type UnknownRecord,
} from './dom';
import { createTermChipsBar, el, unwrapBoardData } from './shared';
import { createBoardDisposer, type BoardFrameScheduler } from './disposer';

const SEAL_COLOR_CLASS: Record<string, 'red' | 'white' | 'blue' | 'yellow'> = {
  red: 'red',
  white: 'white',
  blue: 'blue',
  yellow: 'yellow',
};

const ORACLE_ROLE_DESC: Record<'guide' | 'antipode' | 'destiny' | 'analog' | 'occult', string> = {
  guide: '上方指引 · 协助对焦大方向与高阶觉察力',
  antipode: '左侧挑战 · 带来突破阻力与磨砺平衡点',
  destiny: '中心主印记 · 个人核心共振频率与天赋底色',
  analog: '右侧支持 · 天然相容、容易借力推进的同伴力量',
  occult: '下方隐藏推动 · 关键时刻涌现的直觉与暗中助力',
};

interface OracleSlot {
  key: 'guide' | 'antipode' | 'destiny' | 'analog' | 'occult';
  roleLabel: string;
  node: UnknownRecord | undefined;
  isCenter?: boolean;
}

function renderOracleTile(slot: OracleSlot, onSelect: () => void): HTMLButtonElement {
  const node = slot.node;
  const seal = asRecord(node?.seal);
  const tone = asRecord(node?.tone);
  const colorKey = SEAL_COLOR_CLASS[asString(seal?.color) ?? 'white'] ?? 'white';
  const kinNum = asNumber(node?.kin);
  const fullName = asString(node?.fullName) ?? '—';

  return el(
    'button',
    {
      type: 'button',
      className: `maya-oracle-tile is-${colorKey}${slot.isCenter ? ' is-center' : ''}`,
      onClick: onSelect,
    },
    el('span', { className: 'maya-oracle-role', text: slot.roleLabel }),
    el('strong', { className: 'maya-oracle-kin', text: kinNum !== undefined ? `Kin ${kinNum}` : 'Kin —' }),
    el('span', { className: 'maya-oracle-name', text: fullName }),
    el('span', {
      className: 'maya-oracle-sub',
      text: asString(tone?.actionZh) ?? '',
    }),
  );
}

function renderWavespellCard(wavespell: UnknownRecord): HTMLElement {
  const nameZh = asString(wavespell.nameZh) ?? '波符';
  const dayNum = Math.max(1, Math.min(13, asNumber(wavespell.day) ?? 1));
  const toneLabel = asString(wavespell.toneNameZh) ?? '';

  const card = el('section', { className: 'wb-card maya-wavespell-card', ariaLabel: '波符十三日进程' });
  const head = el(
    'div',
    { className: 'maya-card-head' },
    el('strong', { text: `波符进程 · ${nameZh}` }),
    el('span', { className: 'board-chip is-accent', text: `第 ${dayNum} / 13 天${toneLabel ? ` · ${toneLabel}` : ''}` }),
  );
  const track = el('div', { className: 'maya-wavespell-track', ariaLabel: `第${dayNum}天` });
  for (let d = 1; d <= 13; d += 1) {
    const cell = el('span', {
      className: `maya-wavespell-step${d < dayNum ? ' is-passed' : d === dayNum ? ' is-current' : ''}`,
      text: String(d),
    });
    track.append(cell);
  }
  card.append(head, track);
  return card;
}

function renderMayaCycles(
  natalKin: number,
  annual: MayaData['personalYear'],
  daily: MayaData['dailyTransit'],
  scheduleFrame: BoardFrameScheduler,
): HTMLElement {
  const card = el('section', { className: 'wb-card maya-cycle-card', ariaLabel: '五十二年四城堡周期' });
  if (annual.status === 'before_birth' || (annual.cycle?.age ?? 0) < 0) {
    card.textContent = '目标日期早于出生日期，个人流年尚未开始。';
    return card;
  }
  const head = el('div', { className: 'maya-card-head' });
  const titleEl = el('strong', { text: '52 年四城堡周期' });
  const statusChip = el('span', { className: 'board-chip' });
  head.append(titleEl, statusChip);

  const castles = el('div', { className: 'maya-castle-strip', ariaLabel: '选择城堡' });
  const years = el('div', { className: 'maya-year-strip', ariaLabel: '选择流年印记' });
  const summary = el('div', { className: 'maya-cycle-summary' });
  summary.setAttribute('aria-live', 'polite');

  const currentAge = annual.cycle.age;
  const cycleStart = currentAge - annual.cycle.cycleIndex;
  const birthYear = annual.anchorYear - currentAge;
  let selectedAge = currentAge;
  let yearButtons: HTMLButtonElement[] = [];

  const castleButtons = PERSONAL_CASTLES.map(({ color, label }, index) => {
    const colorCls = SEAL_COLOR_CLASS[color] ?? 'white';
    return el(
      'button',
      {
        type: 'button',
        className: `maya-castle-btn is-${colorCls}`,
        onClick: () => {
          if (Math.floor((selectedAge - cycleStart) / 13) !== index) showCastle(index);
        },
      },
      el('span', { className: `maya-seal-dot is-${colorCls}` }),
      el('span', { text: label }),
    );
  });

  function showYear(age: number) {
    selectedAge = age;
    yearButtons.forEach((button, i) => {
      const selected = i === (age - cycleStart) % 13;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    const yearKin = personalYearKinAtAge(natalKin, age);
    const annualDaily = buildKinNode(yearKin.kin + daily.dayKin);
    const isReturn = age > 0 && (age - cycleStart) % 52 === 0;
    const activeCastle = PERSONAL_CASTLES[Math.floor((age - cycleStart) / 13)];

    statusChip.textContent = `${birthYear + age}年 · ${activeCastle?.label ?? ''}${isReturn ? ' · 银河回归' : ''}`;

    summary.replaceChildren(
      el(
        'div',
        { className: 'maya-cycle-stat' },
        el('span', { className: 'maya-cycle-stat-k', text: `${birthYear + age} 流年印记` }),
        el('strong', { className: 'maya-cycle-stat-v', text: `Kin ${yearKin.kin} · ${yearKin.fullName}` }),
        el('small', {
          className: 'maya-cycle-stat-sub',
          text: `${isReturn ? '满 52 岁银河回归本命能量点' : `${activeCastle?.label ?? ''}第 ${((age - cycleStart) % 13) + 1} 年`}`,
        }),
      ),
      el(
        'div',
        { className: 'maya-cycle-stat' },
        el('span', { className: 'maya-cycle-stat-k', text: `${daily.date} 流日共时` }),
        el('strong', { className: 'maya-cycle-stat-v', text: `流日 Kin ${daily.dayKin} ${daily.dayNode.fullName}` }),
        el('small', {
          className: 'maya-cycle-stat-sub',
          text: `与本命合盘：Kin ${daily.compositeKin} ${daily.compositeNode.fullName}`,
        }),
      ),
      el(
        'div',
        { className: 'maya-cycle-stat' },
        el('span', { className: 'maya-cycle-stat-k', text: '流年与流日共振' }),
        el('strong', { className: 'maya-cycle-stat-v', text: `Kin ${annualDaily.kin} ${annualDaily.fullName}` }),
        el('small', {
          className: 'maya-cycle-stat-sub',
          text: `十三月亮历年主：Kin ${daily.yearBearerKin} ${daily.yearBearerName}`,
        }),
      ),
    );
  }

  function showCastle(index: number, initialAge = cycleStart + index * 13) {
    castleButtons.forEach((button, i) => {
      button.classList.toggle('is-selected', i === index);
      button.setAttribute('aria-pressed', String(i === index));
    });
    yearButtons = Array.from({ length: 13 }, (_, i) => {
      const age = cycleStart + index * 13 + i;
      const node = personalYearKinAtAge(natalKin, age);
      const colorCls = SEAL_COLOR_CLASS[node.seal.color] ?? 'white';
      return el(
        'button',
        {
          type: 'button',
          className: `maya-year-btn is-${colorCls}${age === currentAge ? ' is-today' : ''}`,
          onClick: () => showYear(age),
        },
        el('span', { className: 'maya-year-top', text: `${birthYear + age}年` }),
        el('strong', { className: 'maya-year-kin', text: `Kin ${node.kin}` }),
        el('span', { className: 'maya-year-name', text: node.fullName }),
      );
    });
    years.replaceChildren(...yearButtons);
    years.scrollLeft = 0;
    showYear(initialAge);
  }

  castles.append(...castleButtons);
  card.append(
    head,
    castles,
    years,
    summary,
  );
  showCastle(annual.cycle.castleNumber - 1, annual.cycle.age);
  scheduleFrame(years, () => {
    const active = years.querySelector<HTMLElement>('.is-selected');
    if (!active) return;
    const offset = active.getBoundingClientRect().left - years.getBoundingClientRect().left;
    years.scrollLeft = Math.max(0, years.scrollLeft + offset - (years.clientWidth - active.offsetWidth) / 2);
  });
  return card;
}

export function renderMayaBoard(host: HTMLElement, raw: unknown, disposer?: ReturnType<typeof createBoardDisposer>): boolean {
  const data = unwrapBoardData(raw);
  const kin = asNumber(data?.kin);
  const fullName = asString(data?.fullName);
  if (!data || kin === undefined || !fullName) return false;
  const frameDisposer = disposer ?? createBoardDisposer();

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
  if (data.isGap === true) badges.push({ text: '星系激活门', tone: 'warn' });
  if (data.isLeapDay === true) badges.push({ text: '闰日静心节点', tone: 'warn' });

  shell.append(
    createBoardHeader(
      '玛雅历 · 星系印记',
      `${asString(data.person1Name) ?? '命主'} · ${asString(data.inputDate) ?? ''}`,
      badges,
    ),
  );

  const earthFamily = (asString(data.earthFamilyZh) ?? '—')
    .replace(/（Core：([^）]+)）/g, '（$1）')
    .replace(/\(Core:\s*([^)]+)\)/g, '（$1）');
  const metaGrid = createMetaGrid([
    ['太阳图腾', asString(seal?.nameZh) ?? '—'],
    ['银河音调', `${asString(tone?.nameZh) ?? '—'} · ${asString(tone?.powerZh) ?? ''}`],
    ['所在波符', wavespell ? `${asString(wavespell.nameZh) ?? ''} · 第 ${String(wavespell.day ?? '?')}/13 天` : '—'],
    ['所属城堡', asString(castle?.nameZh) ?? '—'],
    ['13月亮历', asString(thirteenMoon?.labelZh) ?? '—'],
    ['地球家族', earthFamily],
  ]);
  if (metaGrid) shell.append(metaGrid);
  shell.append(
    createTermChipsBar(['太阳图腾', '银河调性', '波符', '玛雅主印记'], '人类图与玛雅'),
  );

  if (wavespell) {
    shell.append(renderWavespellCard(wavespell));
  }

  if (asRecord(data.personalYear) && asRecord(data.dailyTransit)) {
    shell.append(renderMayaCycles(
      kin,
      data.personalYear as MayaData['personalYear'],
      data.dailyTransit as MayaData['dailyTransit'],
      frameDisposer.requestFrame,
    ));
  }

  if (oracle) {
    const crossCard = el('section', { className: 'wb-card maya-oracle-card', ariaLabel: '五方神谕十字阵' });
    const crossHead = el(
      'div',
      { className: 'maya-card-head' },
      el('strong', { text: '五方神谕十字阵' }),
      el('span', { className: 'board-chip', text: '点击各方看指引' }),
    );
    const grid = el('div', { className: 'maya-oracle-grid' });
    const oracleDetail = el('div', { className: 'maya-oracle-detail' });
    oracleDetail.setAttribute('aria-live', 'polite');

    const slots: OracleSlot[] = [
      { key: 'guide', roleLabel: '指引', node: asRecord(oracle.guide) },
      { key: 'antipode', roleLabel: '挑战', node: asRecord(oracle.antipode) },
      { key: 'destiny', roleLabel: '主印记', node: asRecord(oracle.destiny), isCenter: true },
      { key: 'analog', roleLabel: '支持', node: asRecord(oracle.analog) },
      { key: 'occult', roleLabel: '隐藏推动', node: asRecord(oracle.occult) },
    ];
    const slotButtons: HTMLButtonElement[] = [];

    const selectSlot = (idx: number) => {
      const slot = slots[idx];
      if (!slot) return;
      slotButtons.forEach((btn, i) => {
        btn.classList.toggle('is-selected', i === idx);
        btn.setAttribute('aria-pressed', String(i === idx));
      });
      const node = slot.node;
      const sealRec = asRecord(node?.seal);
      const toneRec = asRecord(node?.tone);
      const nodeKin = asNumber(node?.kin);
      oracleDetail.replaceChildren(
        el(
          'div',
          { className: 'maya-oracle-detail-head' },
          el('strong', { text: `${slot.roleLabel} · ${nodeKin !== undefined ? `Kin ${nodeKin} ` : ''}${asString(node?.fullName) ?? '—'}` }),
          sealRec?.mayaName ? el('span', { className: 'board-chip', text: String(sealRec.mayaName) }) : '',
        ),
        el('div', { className: 'maya-oracle-detail-desc', text: ORACLE_ROLE_DESC[slot.key] }),
        el('div', {
          className: 'maya-oracle-detail-power',
          text: `能量特质：${asString(toneRec?.nameZh) ?? ''}（${asString(toneRec?.powerZh) ?? ''} / ${asString(toneRec?.actionZh) ?? ''}）`,
        }),
      );
    };

    slots.forEach((slot, idx) => {
      const btn = renderOracleTile(slot, () => selectSlot(idx));
      slotButtons.push(btn);
    });

    grid.append(
      el('div', { className: 'maya-oracle-spacer' }),
      slotButtons[0]!,
      el('div', { className: 'maya-oracle-spacer' }),
      slotButtons[1]!,
      slotButtons[2]!,
      slotButtons[3]!,
      el('div', { className: 'maya-oracle-spacer' }),
      slotButtons[4]!,
      el('div', { className: 'maya-oracle-spacer' }),
    );
    selectSlot(2);
    crossCard.append(crossHead, grid, oracleDetail);
    shell.append(crossCard);
  }

  const affirm = asString(data.affirmationZh);
  if (affirm) {
    shell.append(
      el(
        'section',
        { className: 'wb-card maya-affirm-card' },
        el('div', { className: 'maya-affirm-title', text: '共时祈祷词' }),
        el('div', { className: 'maya-affirm-body', text: affirm }),
      ),
    );
  }

  if (composite) {
    const compNode = asRecord(composite.compositeNode);
    const compCard = el('section', { className: 'wb-card maya-comp-card' });
    compCard.append(
      el(
        'div',
        { className: 'maya-card-head' },
        el('strong', { text: `双人合盘 · ${asString(composite.partnerName) ?? '乙方'}` }),
        el('span', { className: 'board-chip is-accent', text: `合盘 Kin ${String(composite.compositeKin ?? '')} ${asString(compNode?.fullName) ?? ''}` }),
      ),
      el('div', {
        className: 'maya-comp-partner',
        text: `对方印记：Kin ${String(composite.partnerKin ?? '')} ${asString(composite.partnerFullName) ?? ''}`,
      }),
    );
    for (const hint of asArray(composite.relationshipHints)) {
      const text = asString(hint);
      if (text) {
        compCard.append(el('div', { className: 'maya-comp-hint', text: `· ${text}` }));
      }
    }
    shell.append(compCard);
  }

  host.append(shell);
  if (!disposer) frameDisposer.didMount();
  return true;
}
