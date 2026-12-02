import { asArray, asNumber, asRecord, asString, type UnknownRecord } from '../lib/record-coerce';
import { formatClockLike } from '../systems/prompt-format';
import { createBoardDetailBar, createBoardHeader, createBoardModalTrigger, createBoardSection, createMetaGrid, createMiniCardGrid, el } from './dom';
import type { createBoardDisposer } from './disposer';
import type { renderAstrolabeBoard as renderAstrolabe } from './astrolabe-board';
import type { renderBaziBoard as renderBazi } from './bazi-board';
import type { renderZiweiBoard as renderZiwei } from './ziwei-board';

type RequestFrame = ReturnType<typeof createBoardDisposer>['requestFrame'];

export function normalizeBaziPayload(raw: unknown): unknown {
  const rec = asRecord(raw);
  if (!rec) return raw;
  if ('chart' in rec && rec.chart) return rec;
  if ('pillars' in rec && rec.pillars) {
    const clockText = formatClockLike(rec.calculationClock);
    return {
      chart: {
        basis: rec.basis ?? (clockText ? { localDateTime: clockText } : undefined),
        pillars: rec.pillars,
        shensha: rec.shensha,
      },
      ...(rec.fortune ? { fortune: rec.fortune } : {}),
      ...(rec.located ? { located: rec.located } : {}),
    };
  }
  return raw;
}

function prefixBoardTitle(host: HTMLElement, personLabel: string | undefined) {
  if (!personLabel) return;
  const titleEl = host.querySelector<HTMLElement>('.board-title, .wb-title');
  if (titleEl && titleEl.textContent && !titleEl.textContent.includes(personLabel)) {
    titleEl.textContent = `${personLabel} · ${titleEl.textContent}`;
  }
}

function extractSummaryInfo(value: unknown): { title?: string; tags: string[]; lines: string[] } {
  const rec = asRecord(value);
  const summary = asRecord(rec?.summary);
  return {
    title: asString(summary?.title),
    tags: asArray(summary?.tags).map(asString).filter((x): x is string => Boolean(x)),
    lines: asArray(summary?.lines).map(asString).filter((x): x is string => Boolean(x)),
  };
}

const CANONICAL_BZ_THEMES: ReadonlyArray<{ label: string; pillars: string[]; palaces: string[] }> = [
  { label: '命局总纲', pillars: ['year', 'month', 'day', 'hour'], palaces: ['命宫', '福德', '迁移'] },
  { label: '性情与能力', pillars: ['month', 'day', 'hour'], palaces: ['命宫', '福德'] },
  { label: '事业与发展', pillars: ['month', 'day', 'hour'], palaces: ['官禄', '命宫', '迁移', '财帛'] },
  { label: '财帛与资源', pillars: ['month', 'day', 'hour'], palaces: ['财帛', '田宅', '官禄'] },
  { label: '感情与关系', pillars: ['day', 'hour'], palaces: ['夫妻', '福德', '命宫'] },
  { label: '家庭与六亲', pillars: ['year', 'month', 'day', 'hour'], palaces: ['父母', '兄弟', '子女', '田宅'] },
  { label: '身心与健康', pillars: ['month', 'day', 'hour'], palaces: ['疾厄', '福德', '命宫'] },
  { label: '迁移与环境', pillars: ['year', 'month', 'day'], palaces: ['迁移', '田宅', '官禄'] },
  { label: '内在状态', pillars: ['month', 'day', 'hour'], palaces: ['福德', '命宫'] },
  { label: '大运与流年', pillars: ['year', 'month', 'day', 'hour'], palaces: ['命宫', '官禄', '财帛'] },
];

function renderBaziZiweiCorroborationCard(dataRec: UnknownRecord): HTMLElement | null {
  const corr = asRecord(dataRec.corroboration);
  const rawThemes = asArray(dataRec.themes).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  if (!corr && rawThemes.length === 0) return null;

  const themes = rawThemes.length > 0 ? rawThemes : CANONICAL_BZ_THEMES;
  const shaYao = asRecord(corr?.shaYao);
  const guiRen = asRecord(corr?.guiRen);
  const crossBal = asRecord(corr?.crossSystemBalance);
  const resonances = asArray(crossBal?.resonances).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
  const tensions = asArray(crossBal?.tensions).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));

  const shell = el('section', 'wb-shell');
  shell.setAttribute('aria-label', '八字与紫微斗数合参互证摘要');

  const badges: Array<{ text: string; tone?: 'accent' | 'neutral' | 'good' | 'warn' }> = [
    { text: '星平合参', tone: 'accent' },
  ];
  if (shaYao) {
    badges.push({
      text: Boolean(shaYao.isHarmonized) ? '煞刃相济' : '刚柔观察',
      tone: Boolean(shaYao.isHarmonized) ? 'good' : 'neutral',
    });
  }
  if (guiRen) {
    badges.push({
      text: Boolean(guiRen.isDoubleBlessed) ? '贵星并见' : '贵人观察',
      tone: Boolean(guiRen.isDoubleBlessed) ? 'good' : 'neutral',
    });
  }

  shell.append(
    createBoardHeader(
      '八字 · 紫微斗数双盘合参互证',
      asString(corr?.summary) || undefined,
      badges,
    ),
  );

  const meta = createMetaGrid([
    ['煞曜与羊刃互证', asString(shaYao?.judgment)],
    ['贵人与吉辅互证', asString(guiRen?.judgment)],
  ]);
  if (meta) shell.append(meta);

  const shownJudgments = new Set(
    [asString(shaYao?.judgment), asString(guiRen?.judgment)].filter((v): v is string => Boolean(v)),
  );
  const points = asArray(corr?.corroborationPoints)
    .map(asString)
    .filter((x): x is string => typeof x === 'string' && x.length > 0 && !shownJudgments.has(x));

  if (themes.length > 0 || points.length > 0 || resonances.length > 0 || tensions.length > 0) {
    const pillarNames: Record<string, string> = { year: '年', month: '月', day: '日', hour: '时' };
    const trigger = createBoardModalTrigger(
      '十维主题对照与互证要点',
      '八字紫微十维生命主题与互证要点',
      () => {
        const frag = document.createDocumentFragment();
        if (points.length > 0) {
          const note = el('div', 'wb-note-box');
          note.append(el('strong', undefined, '跨体系互证要点：'));
          note.append(points.join('；'));
          frag.append(note);
        }
        if (resonances.length > 0 || tensions.length > 0) {
          const rSec = createBoardSection(`同向共振与制衡张力（${resonances.length + tensions.length} 项）`);
          const list = el('div', 'wb-computed-list');
          for (const res of resonances) {
            const card = el('div', 'wb-computed-item is-good');
            card.append(el('strong', 'wb-computed-title', `同向 · ${asString(res.topic) ?? ''}`));
            card.append(el('p', 'wb-computed-desc', `八字：${asString(res.baziSignal) ?? '—'} ｜ 紫微：${asString(res.ziweiSignal) ?? '—'}`));
            if (asString(res.condition)) card.append(el('small', 'wb-computed-quote', asString(res.condition)));
            list.append(card);
          }
          for (const ten of tensions) {
            const card = el('div', 'wb-computed-item is-bad');
            card.append(el('strong', 'wb-computed-title', `张力 · ${asString(ten.topic) ?? ''}`));
            card.append(el('p', 'wb-computed-desc', `八字：${asString(ten.baziSignal) ?? '—'} ｜ 紫微：${asString(ten.ziweiSignal) ?? '—'}`));
            if (asString(ten.condition)) card.append(el('small', 'wb-computed-quote', asString(ten.condition)));
            list.append(card);
          }
          rSec.append(list);
          frag.append(rSec);
        }
        if (themes.length > 0) {
          const tSec = createBoardSection(`十维生命主题对照（${themes.length} 维）`);
          tSec.append(createMiniCardGrid(themes, (theme) => {
            const pillars = ('pillars' in theme ? asArray(theme.pillars) : [])
              .map((p) => pillarNames[asString(p) ?? ''] ?? asString(p))
              .filter(Boolean)
              .join('/');
            const palaces = ('palaces' in theme ? asArray(theme.palaces) : []).map(asString).filter(Boolean).join('·');
            return {
              title: ('label' in theme ? asString(theme.label) : undefined) ?? '主题',
              range: `八字：${pillars || '全盘'} ｜ 紫微：${palaces || '—'}`,
              compact: true,
            };
          }));
          frag.append(tSec);
        }
        return frag;
      },
      `${themes.length}维`,
    );
    const bar = createBoardDetailBar([trigger]);
    if (bar) shell.append(bar);
  }

  return shell;
}

export function renderBaziZiweiBoard(
  tempHost: HTMLElement,
  dataRec: UnknownRecord | undefined,
  result: unknown,
  renderBaziBoard: typeof renderBazi,
  renderZiweiBoard: typeof renderZiwei,
  requestFrame: RequestFrame,
): boolean {
  const charts = asRecord(dataRec?.charts);
  if (dataRec) {
    const corrCard = renderBaziZiweiCorroborationCard(dataRec);
    if (corrCard) tempHost.append(corrCard);
  }
  const baziHost = document.createElement('div');
  const ziweiHost = document.createElement('div');
  const okBazi = renderBaziBoard(baziHost, normalizeBaziPayload(charts?.bazi ?? result), requestFrame);
  const okZiwei = renderZiweiBoard(ziweiHost, charts?.ziwei ?? result);
  if (okBazi) tempHost.append(...Array.from(baziHost.childNodes));
  if (okZiwei) tempHost.append(...Array.from(ziweiHost.childNodes));
  return okBazi || okZiwei;
}

export function renderBaziSynastryBoard(
  tempHost: HTMLElement,
  dataRec: UnknownRecord | undefined,
  result: unknown,
  renderBaziBoard: typeof renderBazi,
  requestFrame: RequestFrame,
): boolean {
  const charts = asRecord(dataRec?.charts);
  const input = asRecord(dataRec?.input);
  const p1Name = asString(asRecord(input?.person1)?.name) ?? '命主一';
  const p2Name = asString(asRecord(input?.person2)?.name) ?? '命主二';
  const compat = asRecord(dataRec?.compatibility);
  const dmRel = asRecord(compat?.dayMasterRelation);
  const finalCov = asRecord(compat?.finalUsefulGodCoverage);
  const p1Cov = asRecord(finalCov?.person1FromPerson2);
  const p2Cov = asRecord(finalCov?.person2FromPerson1);
  const sumInfo = extractSummaryInfo(result);

  const headerShell = el('section', 'wb-shell');
  headerShell.setAttribute('aria-label', '八字合盘关系摘要');
  const badges: Array<{ text: string; tone?: 'accent' | 'neutral' | 'good' | 'warn' }> = [
    { text: `${p1Name} × ${p2Name}`, tone: 'accent' },
  ];
  for (const tag of sumInfo.tags) {
    badges.push({ text: tag, tone: 'neutral' });
  }
  if (dmRel) {
    badges.push({
      text: `日主：${asString(dmRel.person1Stem) ?? ''}${asString(dmRel.person1Element) ?? ''} ↔ ${asString(dmRel.person2Stem) ?? ''}${asString(dmRel.person2Element) ?? ''}`,
      tone: 'good',
    });
  }
  headerShell.append(
    createBoardHeader('八字双人合盘对照', sumInfo.lines.join(' · ') || undefined, badges),
  );

  const formatUsefulCov = (cov: UnknownRecord | undefined): string | undefined => {
    if (!cov) return undefined;
    const favs = asArray(cov.favorable)
      .map(asRecord)
      .filter((x): x is UnknownRecord => Boolean(x))
      .filter((x) => asArray(x.sources).length > 0)
      .map((x) => `${asString(x.element) ?? ''}(${asArray(x.sources).length}处)`)
      .join('、');
    const unfavs = asArray(cov.unfavorable)
      .map(asRecord)
      .filter((x): x is UnknownRecord => Boolean(x))
      .filter((x) => asArray(x.sources).length > 0)
      .map((x) => `${asString(x.element) ?? ''}(${asArray(x.sources).length}处)`)
      .join('、');
    return [
      asString(cov.useful) ? `喜${asString(cov.useful)}` : '',
      favs ? `得对方${favs}` : '无明显喜用补益',
      unfavs ? `忌星见${unfavs}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  };

  const combos = asArray(compat?.combinations)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));
  const activeComps = asArray(compat?.comparisons)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x))
    .filter((x) => asArray(x.relations).length > 0);
  const pillarShort: Record<string, string> = { year: '年', month: '月', day: '日', hour: '时' };

  const meta = createMetaGrid([
    dmRel
      ? [
          `${p1Name}视角`,
          `${p2Name}日主为「${asString(dmRel.person2AsPerson1TenGod) ?? '—'}」（${asString(dmRel.person1ToPerson2) ?? ''}）`,
        ]
      : ['命主一', p1Name],
    dmRel
      ? [
          `${p2Name}视角`,
          `${p1Name}日主为「${asString(dmRel.person1AsPerson2TenGod) ?? '—'}」（${asString(dmRel.person2ToPerson1) ?? ''}）`,
        ]
      : ['命主二', p2Name],
    [`${p1Name}得${p2Name}用神补益`, formatUsefulCov(p1Cov)],
    [`${p2Name}得${p1Name}用神补益`, formatUsefulCov(p2Cov)],
    [
      '跨盘合会成局',
      combos.length > 0
        ? combos.map((c) => `${asString(c.name) ?? ''}${asString(c.element) ?? ''}`).join('、')
        : '无跨盘三合三会成局',
    ],
  ]);
  if (meta) headerShell.append(meta);

  const fc = asRecord(compat?.fortuneComparison);
  if (fc) {
    const fcP1 = asRecord(fc.person1);
    const fcP2 = asRecord(fc.person2);
    const p1Dy = asRecord(fcP1?.dayun);
    const p2Dy = asRecord(fcP2?.dayun);
    const p1Yr = asRecord(fcP1?.yearTendency);
    const p2Yr = asRecord(fcP2?.yearTendency);
    const crossDy = asArray(fc.crossDayunRelations)
      .map((r) => asString(asRecord(r)?.name))
      .filter(Boolean)
      .join('、');
    const fcMeta = createMetaGrid([
      ['参考岁运流年', [asString(fc.sharedYear) ? `${asString(fc.sharedYear)}年` : '', asString(fc.sharedMonth) ? `${asString(fc.sharedMonth)}月` : ''].filter(Boolean).join(' · ') || undefined],
      [
        `${p1Name}大运/流年`,
        `${p1Dy ? `${asString(p1Dy.ganZhi) ?? ''}（${asString(p1Dy.stemTendency) ?? ''}）` : asString(fcP1?.stage) ?? '—'} · 流年${asString(p1Yr?.stemTendency) ?? '—'}`,
      ],
      [
        `${p2Name}大运/流年`,
        `${p2Dy ? `${asString(p2Dy.ganZhi) ?? ''}（${asString(p2Dy.stemTendency) ?? ''}）` : asString(fcP2?.stage) ?? '—'} · 流年${asString(p2Yr?.stemTendency) ?? '—'}`,
      ],
      ['双方大运交互', crossDy || '大运干支无明显刑冲合害'],
    ]);
    if (fcMeta) headerShell.append(fcMeta);
  }

  const annualSync = asRecord(compat?.annualSync);
  const syncYearsList = asArray(annualSync?.years)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));
  if (activeComps.length > 0 || syncYearsList.length > 0) {
    const bzSynTrigger = createBoardModalTrigger(
      '跨盘引动与多年同步',
      '八字双人跨盘干支引动与多年同步',
      () => {
        const frag = document.createDocumentFragment();
        if (activeComps.length > 0) {
          const cSec = createBoardSection(`跨盘干支引动（${activeComps.length} 处）`);
          const wrap = el('div', 'wb-chip-wrap');
          for (const cp of activeComps) {
            const p1p = pillarShort[asString(cp.person1Pillar) ?? ''] ?? asString(cp.person1Pillar) ?? '';
            const p2p = pillarShort[asString(cp.person2Pillar) ?? ''] ?? asString(cp.person2Pillar) ?? '';
            const rels = asArray(cp.relations)
              .map((r) => asString(asRecord(r)?.name))
              .filter(Boolean)
              .join('·');
            wrap.append(
              el(
                'span',
                'wb-badge wb-badge-neutral',
                `${p1Name}${p1p}(${asString(cp.person1GanZhi) ?? ''}) ↔ ${p2Name}${p2p}(${asString(cp.person2GanZhi) ?? ''})：${rels}`,
              ),
            );
          }
          cSec.append(wrap);
          frag.append(cSec);
        }
        if (syncYearsList.length > 0) {
          const syncSec = createBoardSection(
            `多年大运流年同步（${asNumber(annualSync?.startYear) ?? ''}–${asNumber(annualSync?.endYear) ?? ''}）`,
          );
          syncSec.append(createMiniCardGrid(syncYearsList, (yr) => {
            const yP1 = asRecord(yr.person1);
            const yP2 = asRecord(yr.person2);
            const p1Spouse = asArray(yP1?.spousePalaceRelations).map(asString).filter(Boolean).join('、');
            const p2Spouse = asArray(yP2?.spousePalaceRelations).map(asString).filter(Boolean).join('、');
            return {
              title: `${asNumber(yr.year) ?? ''} ${asString(yr.yearGanZhi) ?? ''}年`,
              badge: el('span', 'wb-badge wb-badge-neutral', asString(yr.syncAssessment) ?? ''),
              range: `${p1Name}：运${asString(yP1?.dayun) ?? '—'}(${asString(yP1?.yearTendency) ?? '—'}${p1Spouse ? `·日支${p1Spouse}` : ''}) ｜ ${p2Name}：运${asString(yP2?.dayun) ?? '—'}(${asString(yP2?.yearTendency) ?? '—'}${p2Spouse ? `·日支${p2Spouse}` : ''})`,
            };
          }));
          frag.append(syncSec);
        }
        return frag;
      },
      activeComps.length > 0 ? `${activeComps.length}处` : `${syncYearsList.length}年`,
    );
    const bar = createBoardDetailBar([bzSynTrigger]);
    if (bar) headerShell.append(bar);
  }
  tempHost.append(headerShell);

  const p1Host = document.createElement('div');
  const p2Host = document.createElement('div');
  const ok1 = charts?.person1 ? renderBaziBoard(p1Host, normalizeBaziPayload(charts.person1), requestFrame) : false;
  const ok2 = charts?.person2 ? renderBaziBoard(p2Host, normalizeBaziPayload(charts.person2), requestFrame) : false;
  if (ok1) {
    prefixBoardTitle(p1Host, p1Name);
    tempHost.append(...Array.from(p1Host.childNodes));
  }
  if (ok2) {
    prefixBoardTitle(p2Host, p2Name);
    tempHost.append(...Array.from(p2Host.childNodes));
  }
  return ok1 || ok2 || Boolean(compat);
}

export function renderZiweiSynastryBoard(
  tempHost: HTMLElement,
  dataRec: UnknownRecord | undefined,
  result: unknown,
  renderZiweiBoard: typeof renderZiwei,
): boolean {
  const charts = asRecord(dataRec?.charts);
  const selected = asRecord(dataRec?.selected);
  const selectedNatal = asRecord(selected?.natal);
  const evidence = asRecord(selected?.evidence);
  const input = asRecord(dataRec?.input);
  const p1Name = asString(asRecord(input?.person1)?.name) ?? '命主一';
  const p2Name = asString(asRecord(input?.person2)?.name) ?? '命主二';
  const sumInfo = extractSummaryInfo(result);

  const headerShell = el('section', 'wb-shell');
  headerShell.setAttribute('aria-label', '紫微合盘叠宫与四化摘要');
  const overlays = asArray(evidence?.overlays)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));
  const crossMutagens = asArray(evidence?.crossMutagens)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));

  headerShell.append(
    createBoardHeader(
      '紫微斗数双盘合参',
      sumInfo.lines.join(' · ') || undefined,
      [
        { text: `${p1Name} × ${p2Name}`, tone: 'accent' },
        { text: `同支叠宫 ${overlays.length} 组`, tone: 'good' },
        { text: `跨盘四化 ${crossMutagens.length} 项`, tone: 'neutral' },
      ],
    ),
  );

  if (crossMutagens.length > 0) {
    const wrap = el('div', 'wb-chip-wrap');
    for (const cm of crossMutagens.slice(0, 8)) {
      const fromLabel = asString(cm.sourcePerson) === 'person1' ? p1Name : p2Name;
      const toLabel = asString(cm.targetPerson) === 'person1' ? p1Name : p2Name;
      wrap.append(
        el(
          'span',
          'wb-badge wb-badge-accent',
          `${fromLabel}${asString(cm.star) ?? ''}化${asString(cm.mutagen) ?? ''} → 入${toLabel}${asString(cm.targetPalace) ?? ''}`,
        ),
      );
    }
    headerShell.append(wrap);
  }

  const p1Overlays = overlays.filter((ov) => asString(ov.sourcePerson) === 'person1');
  const hc = asRecord(dataRec?.horoscopeComparison);
  if (hc) {
    const hcP1 = asRecord(hc.person1);
    const hcP2 = asRecord(hc.person2);
    const formatHoroscope = (h: UnknownRecord | undefined): string => {
      const dec = asRecord(h?.decadal);
      const yr = asRecord(h?.yearly);
      const decStr = dec
        ? `大限 ${asString(dec.heavenlyStem) ?? ''}${asString(dec.earthlyBranch) ?? ''}(${asString(dec.natalPalace) ?? ''})`
        : '';
      const yrStr = yr
        ? `流年 ${asString(yr.heavenlyStem) ?? ''}${asString(yr.earthlyBranch) ?? ''}(${asString(yr.natalPalace) ?? ''})`
        : '';
      return [decStr, yrStr].filter(Boolean).join(' · ') || '—';
    };
    const hcMeta = createMetaGrid([
      [`${p1Name}大限流年`, formatHoroscope(hcP1)],
      [`${p2Name}大限流年`, formatHoroscope(hcP2)],
    ]);
    if (hcMeta) headerShell.append(hcMeta);
  }

  const zwAnnualSync = asRecord(dataRec?.annualSync);
  const zwSyncYears = asArray(zwAnnualSync?.years)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));
  if (p1Overlays.length > 0 || zwSyncYears.length > 0) {
    const zwSynTrigger = createBoardModalTrigger(
      '同支叠宫与流年同步',
      '紫微合盘同支叠宫对照与流年同步',
      () => {
        const frag = document.createDocumentFragment();
        if (p1Overlays.length > 0) {
          const ovSec = createBoardSection(`同支叠宫对照（共 ${p1Overlays.length} 宫）`);
          ovSec.append(createMiniCardGrid(p1Overlays, (overlay) => {
            const sStars = asArray(overlay.sourceMajorStars).map(asString).filter(Boolean).join('·') || '无主星';
            const tStars = asArray(overlay.targetMajorStars).map(asString).filter(Boolean).join('·') || '无主星';
            return {
              title: `${asString(overlay.earthlyBranch) ?? ''}宫：${p1Name}${asString(overlay.sourcePalace) ?? ''} ↔ ${p2Name}${asString(overlay.targetPalace) ?? ''}`,
              range: `${p1Name}：${sStars} ｜ ${p2Name}：${tStars}`,
            };
          }));
          frag.append(ovSec);
        }
        if (zwSyncYears.length > 0) {
          const syncSec = createBoardSection(
            `多年大限与流年同步（${asNumber(zwAnnualSync?.startYear) ?? ''}–${asNumber(zwAnnualSync?.endYear) ?? ''}）`,
          );
          syncSec.append(createMiniCardGrid(zwSyncYears, (yr) => {
            const yP1 = asRecord(yr.person1);
            const yP2 = asRecord(yr.person2);
            const overlap = asRecord(yr.yearlyOverlap);
            return {
              title: `${asNumber(yr.year) ?? ''} 年`,
              badge: Boolean(overlap?.sameBranch) && el('span', 'wb-badge wb-badge-accent', '流年同支'),
              range: asString(yr.reason) ?? `${p1Name}：限${asString(yP1?.decadal) ?? '—'} · 年${asString(yP1?.yearly) ?? '—'} ｜ ${p2Name}：限${asString(yP2?.decadal) ?? '—'} · 年${asString(yP2?.yearly) ?? '—'}`,
            };
          }));
          frag.append(syncSec);
        }
        return frag;
      },
      p1Overlays.length > 0 ? `${p1Overlays.length}宫` : undefined,
    );
    const bar = createBoardDetailBar([zwSynTrigger]);
    if (bar) headerShell.append(bar);
  }
  tempHost.append(headerShell);

  const p1Data = charts?.person1 ?? selectedNatal?.person1;
  const p2Data = charts?.person2 ?? selectedNatal?.person2;
  const p1Host = document.createElement('div');
  const p2Host = document.createElement('div');
  const ok1 = p1Data ? renderZiweiBoard(p1Host, p1Data) : false;
  const ok2 = p2Data ? renderZiweiBoard(p2Host, p2Data) : false;
  if (ok1) {
    prefixBoardTitle(p1Host, p1Name);
    tempHost.append(...Array.from(p1Host.childNodes));
  }
  if (ok2) {
    prefixBoardTitle(p2Host, p2Name);
    tempHost.append(...Array.from(p2Host.childNodes));
  }
  return ok1 || ok2 || overlays.length > 0;
}

export function renderAstrolabeSynastryBoard(
  tempHost: HTMLElement,
  dataRec: UnknownRecord | undefined,
  result: unknown,
  renderAstrolabeBoard: typeof renderAstrolabe,
): boolean {
  const charts = asRecord(dataRec?.charts);
  const composite = asRecord(dataRec?.composite);
  const input = asRecord(dataRec?.input);
  const p1Name = asString(asRecord(input?.person1)?.name) ?? '命主一';
  const p2Name = asString(asRecord(input?.person2)?.name) ?? '命主二';
  const counts = asRecord(dataRec?.counts);
  const aspects = asArray(dataRec?.aspects)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));
  const receptions = asArray(dataRec?.receptions)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));
  const overlays = asArray(dataRec?.overlays)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));
  const sumInfo = extractSummaryInfo(result);

  const davison = asRecord(dataRec?.davison);
  const marks = asRecord(dataRec?.marks);
  const headerShell = el('section', 'wb-shell');
  headerShell.setAttribute('aria-label', '星盘合盘跨盘相位摘要');
  headerShell.append(
    createBoardHeader(
      '西洋星盘双人合盘',
      sumInfo.lines.join(' · ') || undefined,
      [
        { text: `${p1Name} × ${p2Name}`, tone: 'accent' },
        { text: `跨盘相位 ${asNumber(counts?.matchedAspects) ?? aspects.length} 条`, tone: 'good' },
        { text: `互溶与接纳 ${receptions.length} 条`, tone: 'neutral' },
        ...(composite ? [{ text: '含中点组合盘', tone: 'accent' as const }] : []),
        ...(davison ? [{ text: '含时空盘', tone: 'good' as const }] : []),
        ...(marks ? [{ text: '含双马盘', tone: 'accent' as const }] : []),
      ],
    ),
  );

  if (aspects.length > 0) {
    const wrap = el('div', 'wb-chip-wrap');
    for (const asp of aspects.slice(0, 6)) {
      const label = asString(asp.label) ?? '';
      const isHarmony = label === '拱相' || label === '六合' || label === '合相';
      wrap.append(
        el(
          'span',
          `wb-badge ${isHarmony ? 'wb-badge-good' : 'wb-badge-warn'}`,
          `${p1Name}${asString(asp.person1Name) ?? ''} ${label} ${p2Name}${asString(asp.person2Name) ?? ''}`,
        ),
      );
    }
    headerShell.append(wrap);
  }

  const recText = receptions
    .slice(0, 5)
    .map((r) =>
      asString(r.type) === 'mutual'
        ? `${asString(r.person1Name) ?? ''}(${asString(r.sign1) ?? ''}) ⇄ ${asString(r.person2Name) ?? ''}(${asString(r.sign2) ?? ''}) 互溶`
        : `${asString(r.person1Name) ?? ''} ${asString(r.aspect) ?? ''} ${asString(r.person2Name) ?? ''}（接纳）`,
    )
    .join('；');
  const keyOverlayPlanets = new Set(['sun', 'moon', 'venus', 'mars']);
  const ovText = overlays
    .filter((o) => keyOverlayPlanets.has(asString(o.point) ?? ''))
    .slice(0, 8)
    .map(
      (o) =>
        `${asString(o.visitor) === 'person1' ? p1Name : p2Name}${asString(o.pointName) ?? ''}→入${asString(o.owner) === 'person1' ? p1Name : p2Name}第${asNumber(o.house) ?? ''}宫`,
    )
    .join(' · ');
  const synMeta = createMetaGrid([
    ['互溶与接纳', recText || undefined],
    ['主要落宫叠入', ovText || undefined],
  ]);
  if (synMeta) headerShell.append(synMeta);

  if (davison || marks) {
    const fmtDerived = (c: UnknownRecord | undefined): string | undefined => {
      if (!c) return undefined;
      const asc = asRecord(c.ascendant);
      const pts = asArray(c.points).map(asRecord).filter((x): x is UnknownRecord => Boolean(x));
      const sun = pts.find((p) => p.id === 'sun');
      const moon = pts.find((p) => p.id === 'moon');
      const venus = pts.find((p) => p.id === 'venus');
      return [
        asc ? `升${asString(asc.sign) ?? ''}` : '',
        sun ? `日${asString(sun.sign) ?? ''}${asNumber(sun.house) ?? ''}宫` : '',
        moon ? `月${asString(moon.sign) ?? ''}${asNumber(moon.house) ?? ''}宫` : '',
        venus ? `金${asString(venus.sign) ?? ''}${asNumber(venus.house) ?? ''}宫` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    };
    const dmMeta = createMetaGrid([
      ['时空盘 (Davison)', fmtDerived(davison)],
      [`${p1Name}对${p2Name}马盘`, fmtDerived(asRecord(marks?.person1ToPerson2))],
      [`${p2Name}对${p1Name}马盘`, fmtDerived(asRecord(marks?.person2ToPerson1))],
    ]);
    if (dmMeta) headerShell.append(dmMeta);
  }

  const transits = asRecord(dataRec?.transits);
  if (transits) {
    const formatTransits = (arr: unknown): string =>
      asArray(arr)
        .map(asRecord)
        .filter((x): x is UnknownRecord => Boolean(x))
        .slice(0, 5)
        .map((t) => `${asString(t.transitName) ?? ''}${asString(t.label) ?? ''}${asString(t.natalName) ?? ''}`)
        .join(' · ') || '暂无显著外行星行运相位';
    const trMeta = createMetaGrid([
      [`${p1Name}行运引动`, formatTransits(transits.toPerson1)],
      [`${p2Name}行运引动`, formatTransits(transits.toPerson2)],
    ]);
    if (trMeta) headerShell.append(trMeta);
  }

  const astroAnnualSync = asRecord(dataRec?.annualSync);
  const astroSyncYears = asArray(astroAnnualSync?.years)
    .map(asRecord)
    .filter((x): x is UnknownRecord => Boolean(x));
  if (aspects.length > 6 || overlays.length > 8 || astroSyncYears.length > 0) {
    const astroSynTrigger = createBoardModalTrigger(
      '完整相位、落宫与多年同步',
      '星盘合盘全量相位、叠宫与多年行运同步',
      () => {
        const frag = document.createDocumentFragment();
        if (aspects.length > 0) {
          const aSec = createBoardSection(`全部跨盘相位（共 ${aspects.length} 条）`);
          const wrap = el('div', 'wb-chip-wrap');
          for (const asp of aspects) {
            const label = asString(asp.label) ?? '';
            const isHarmony = label === '拱相' || label === '六合' || label === '合相';
            wrap.append(
              el(
                'span',
                `wb-badge ${isHarmony ? 'wb-badge-good' : 'wb-badge-warn'}`,
                `${p1Name}${asString(asp.person1Name) ?? ''} ${label} ${p2Name}${asString(asp.person2Name) ?? ''}`,
              ),
            );
          }
          aSec.append(wrap);
          frag.append(aSec);
        }
        if (overlays.length > 0) {
          const oSec = createBoardSection(`全部落宫叠入（共 ${overlays.length} 条）`);
          const wrap = el('div', 'wb-chip-wrap');
          for (const o of overlays) {
            wrap.append(
              el(
                'span',
                'wb-badge wb-badge-neutral',
                `${asString(o.visitor) === 'person1' ? p1Name : p2Name}${asString(o.pointName) ?? ''} → ${asString(o.owner) === 'person1' ? p1Name : p2Name}第${asNumber(o.house) ?? ''}宫`,
              ),
            );
          }
          oSec.append(wrap);
          frag.append(oSec);
        }
        if (astroSyncYears.length > 0) {
          const syncSec = createBoardSection(
            `多年外行星行运同步（${asNumber(astroAnnualSync?.startYear) ?? ''}–${asNumber(astroAnnualSync?.endYear) ?? ''}）`,
          );
          syncSec.append(createMiniCardGrid(astroSyncYears, (yr) => {
            const shared = asArray(yr.sharedBodies).map(asString).filter(Boolean).join('、');
            const t1 = asArray(yr.toPerson1)
              .map(asRecord)
              .filter((x): x is UnknownRecord => Boolean(x))
              .slice(0, 3)
              .map((t) => `${asString(t.transitName) ?? ''}${asString(t.label) ?? ''}${asString(t.natalName) ?? ''}`)
              .join('、');
            const t2 = asArray(yr.toPerson2)
              .map(asRecord)
              .filter((x): x is UnknownRecord => Boolean(x))
              .slice(0, 3)
              .map((t) => `${asString(t.transitName) ?? ''}${asString(t.label) ?? ''}${asString(t.natalName) ?? ''}`)
              .join('、');
            return {
              title: `${asNumber(yr.year) ?? ''} 年`,
              badge: shared ? el('span', 'wb-badge wb-badge-accent', `共引：${shared}`) : undefined,
              range: `${p1Name}：${t1 || '无'} ｜ ${p2Name}：${t2 || '无'}`,
            };
          }));
          frag.append(syncSec);
        }
        return frag;
      },
      `${aspects.length}相`,
    );
    const bar = createBoardDetailBar([astroSynTrigger]);
    if (bar) headerShell.append(bar);
  }
  tempHost.append(headerShell);

  if (composite || davison || marks) {
    const viewTabs: Array<{ id: string; label: string; nodeBuilder: () => HTMLElement | null }> = [];

    const makeCompareHost = (): HTMLElement => {
      const wrap = document.createElement('div');
      const p1Host = document.createElement('div');
      const p2Host = document.createElement('div');
      const ok1 = charts?.person1 ? renderAstrolabeBoard(p1Host, charts.person1) : false;
      const ok2 = charts?.person2 ? renderAstrolabeBoard(p2Host, charts.person2) : false;
      if (ok1) {
        prefixBoardTitle(p1Host, p1Name);
        wrap.append(...Array.from(p1Host.childNodes));
      }
      if (ok2) {
        prefixBoardTitle(p2Host, p2Name);
        wrap.append(...Array.from(p2Host.childNodes));
      }
      return wrap;
    };

    const renderDerivedAstroBoard = (rawDerived: UnknownRecord | undefined, label: string): HTMLElement | null => {
      if (!rawDerived) return null;
      const subHost = document.createElement('div');
      if (renderAstrolabeBoard(subHost, rawDerived)) {
        prefixBoardTitle(subHost, label);
        return subHost;
      }
      return null;
    };

    viewTabs.push({ id: 'compare', label: '比较盘与本命', nodeBuilder: makeCompareHost });
    if (composite && asArray(composite.points).length > 0 &&
        (asArray(composite.houses).length > 0 || composite.axisStatus === 'degenerate')) {
      viewTabs.push({
        id: 'composite',
        label: '组合中点盘',
        nodeBuilder: () => renderDerivedAstroBoard(
          // 旧版中点盘也从上升点起每 30° 划宫，但未单独保存宫制。
          { ...composite, houseSystem: asString(composite.houseSystem) ?? 'equal' },
          '中点组合盘',
        ),
      });
    }
    if (davison) {
      viewTabs.push({
        id: 'davison',
        label: '时空盘 (Davison)',
        nodeBuilder: () => renderDerivedAstroBoard(davison, '时空盘 (Davison)'),
      });
    }
    const m12 = asRecord(marks?.person1ToPerson2);
    if (m12) {
      viewTabs.push({
        id: 'marks12',
        label: `${p1Name}对${p2Name}马盘`,
        nodeBuilder: () => renderDerivedAstroBoard(m12, `${p1Name}对${p2Name}马盘`),
      });
    }
    const m21 = asRecord(marks?.person2ToPerson1);
    if (m21) {
      viewTabs.push({
        id: 'marks21',
        label: `${p2Name}对${p1Name}马盘`,
        nodeBuilder: () => renderDerivedAstroBoard(m21, `${p2Name}对${p1Name}马盘`),
      });
    }

    const switcherShell = el('div', 'wb-shell');
    const subBar = document.createElement('div');
    subBar.setAttribute('style', 'display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 10px;');
    const subViewport = document.createElement('div');
    let activeSubId = 'compare';

    const syncSubView = () => {
      subBar.replaceChildren();
      for (const vt of viewTabs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `workspace-prompt-focus-pill${vt.id === activeSubId ? ' is-active' : ''}`;
        btn.textContent = vt.label;
        btn.addEventListener('click', () => {
          if (activeSubId === vt.id) return;
          activeSubId = vt.id;
          syncSubView();
        });
        subBar.append(btn);
      }
      const activeDef = viewTabs.find((v) => v.id === activeSubId) ?? viewTabs[0]!;
      const built = activeDef.nodeBuilder();
      subViewport.replaceChildren(...(built ? Array.from(built.childNodes) : []));
    };
    syncSubView();
    switcherShell.append(subBar, subViewport);
    tempHost.append(switcherShell);
    return true;
  } else {
    const p1Host = document.createElement('div');
    const p2Host = document.createElement('div');
    const ok1 = charts?.person1 ? renderAstrolabeBoard(p1Host, charts.person1) : false;
    const ok2 = charts?.person2 ? renderAstrolabeBoard(p2Host, charts.person2) : false;
    if (ok1) {
      prefixBoardTitle(p1Host, p1Name);
      tempHost.append(...Array.from(p1Host.childNodes));
    }
    if (ok2) {
      prefixBoardTitle(p2Host, p2Name);
      tempHost.append(...Array.from(p2Host.childNodes));
    }
    return ok1 || ok2 || aspects.length > 0;
  }
}

export function renderInstantBoard(
  host: HTMLElement,
  charts: UnknownRecord | undefined,
  renderers: Record<'bazi' | 'ziwei' | 'astrolabe' | 'qizheng', (host: HTMLElement, chart: unknown) => boolean>,
  qizhengLabel: string,
): boolean {
  let rendered = false;
  for (const [method, render] of Object.entries(renderers)) {
    const chart = charts?.[method];
    if (!chart) continue;
    const isQizheng = method === 'qizheng';
    const shell = isQizheng ? el('section', { className: 'wb-shell', ariaLabel: qizhengLabel }) : el('div');
    if (render(shell, chart)) {
      host.append(...(isQizheng ? [shell] : Array.from(shell.childNodes)));
      rendered = true;
    }
  }
  return rendered;
}
