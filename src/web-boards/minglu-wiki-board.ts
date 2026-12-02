import { createBoardDisposer } from './disposer';
import type { minglu } from '../systems/minglu';
import { partitionBaziShensha } from '../systems/bazi/shensha';
import { formatAstroHouseSystem } from '../systems/prompt-format';
import { asRecord } from './dom';
import { el, getWuxing, unwrapBoardData, type Wuxing } from './shared';

type MingluData = Awaited<ReturnType<typeof minglu>>['data'];
type BaziExtraPalaces = NonNullable<NonNullable<MingluData['bazi']['chart']>['extraPalaces']>;
type Fact = readonly [label: string, value: string | undefined];

interface SystemCardSpec {
  title: string;
  hero?: string;
  tags?: string[];
  facts: readonly Fact[];
  note?: string;
}

interface MarkdownCard {
  title: string;
  facts?: readonly Fact[];
  tags?: string[];
  note?: string;
}

interface ChapterModel {
  id: string;
  title: string;
  tags?: string[];
  notices?: string[];
  cards: MarkdownCard[];
  renderBody: () => HTMLElement;
}

const PILLAR_NAMES = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' } as const;
const ELEMENTS: readonly Wuxing[] = ['木', '火', '土', '金', '水'];
const AUSPICIOUS = new Set(['生气', '天医', '延年', '伏位']);

const WX_CLASS: Record<Wuxing, string> = {
  木: 'is-wx-mu',
  火: 'is-wx-huo',
  土: 'is-wx-tu',
  金: 'is-wx-jin',
  水: 'is-wx-shui',
};

const FOCUS_LABELS = {
  baziFocus: '八字',
  ziweiFocus: '紫微',
  astrolabeFocus: '西洋星盘',
  qizhengFocus: '七政四余',
  qimenFocus: '奇门终身局',
  vedicFocus: '印度占星',
  suyaoFocus: '宿曜',
  humanDesignFocus: '人类图',
  mayaFocus: '玛雅历',
  bazhaiFocus: '八宅',
} as const;

const PAIR_KIND_META = {
  corroboration: { label: '印证', className: 'is-corroboration' },
  complement: { label: '互补', className: 'is-complement' },
  divergence: { label: '口径差异', className: 'is-divergence' },
} as const;

function readData(value: unknown): MingluData | undefined {
  const data = unwrapBoardData(value);
  const bazi = asRecord(data?.bazi);
  if (!asRecord(bazi?.chart) && !asRecord(bazi?.unknown)) return undefined;
  return data as unknown as MingluData;
}

function resolveBaziChart(bazi: MingluData['bazi']) {
  const unknownTime = bazi.input?.birth?.clock.kind === 'unknown'
    || (!bazi.chart && !!bazi.unknown && !bazi.unknown.source.shichen && !bazi.input?.birthRange);
  const chart = bazi.chart ?? bazi.unknown?.segments[0];
  const keys = (Object.keys(PILLAR_NAMES) as Array<keyof typeof PILLAR_NAMES>)
    .filter((key) => key !== 'hour' || !unknownTime);
  return { chart, keys, unknownTime };
}

function formatAge({ years, months, days }: { years: number; months: number; days: number }) {
  return `${years}岁${months ? `${months}月` : ''}${days ? `${days}天` : ''}`;
}

function renderColoredChars(text: string, className = 'minglu-char') {
  const wrap = el('span', { className: 'minglu-gz-chars' });
  for (const ch of text) {
    const wx = getWuxing(ch);
    wrap.append(el('span', {
      className: wx ? `${className} ${WX_CLASS[wx]}` : className,
      text: ch,
    }));
  }
  return wrap;
}

function renderTags(tags: string[], extraClass = '') {
  return el('div', { className: extraClass ? `minglu-dossier-badges ${extraClass}` : 'minglu-dossier-badges' },
    ...tags.map((tag) => el('span', { className: 'board-chip', text: tag })));
}

function renderKvRows(facts: readonly Fact[], className = 'minglu-kv-list') {
  const dl = el('dl', { className });
  for (const [label, value] of facts) {
    if (!value) continue;
    dl.append(el('div', { className: 'minglu-kv-row' },
      el('dt', { text: label || '提示', className: label ? undefined : 'sr-only' }),
      el('dd', { text: value })));
  }
  return dl;
}

function renderExtraPalacesStrip(extra: BaziExtraPalaces) {
  const items = [
    ['胎元', extra.taiYuan],
    ['命宫', extra.mingGong],
    ['身宫', extra.shenGong],
    ['胎息', extra.taiXi],
  ] as const;
  return el('div', { className: 'minglu-extra-strip' },
    el('div', { className: 'minglu-extra-head' },
      el('h4', { className: 'minglu-subblock-label', text: '三垣与胎息' })),
    el('div', { className: 'minglu-extra-grid' },
      ...items.map(([label, item]) =>
        el('div', { className: 'minglu-extra-tile' },
          el('div', { className: 'minglu-extra-tile-top' },
            el('span', { className: 'minglu-extra-name', text: label }),
            item.tenGod ? el('span', { className: 'minglu-extra-god', text: item.tenGod }) : null),
          el('div', { className: 'minglu-extra-gz' }, renderColoredChars(item.ganZhi)),
          el('div', { className: 'minglu-extra-nayin', text: item.naYin })))));
}

function buildBaziChapters(bazi: MingluData['bazi']): ChapterModel[] {
  const { chart, keys, unknownTime } = resolveBaziChart(bazi);
  if (!chart) return [];
  const unknown = bazi.unknown;
  const stablePillars = keys.every((key) => (unknown?.possible[key]?.length ?? 1) === 1);
  const dayVaries = (unknown?.possible.day.length ?? 1) > 1;
  const notices = unknownTime
    ? ['时柱未知（已按三柱降级，不虚构时柱）']
    : unknown ? [`${bazi.input?.birthRange ? '出生范围' : '指定时辰'} · ${unknown.segments.length} 个候选时段`] : [];

  const pillarMarkdownCards: MarkdownCard[] = keys.map((key) => {
    const candidates = unknown?.possible[key];
    if (candidates && candidates.length > 1) {
      return { title: PILLAR_NAMES[key], facts: [['候选', candidates.join(' / ')]] };
    }
    const p = chart.pillars[key];
    return {
      title: PILLAR_NAMES[key],
      tags: [p.ganZhi, ...(dayVaries ? [] : [p.tenGod])],
      facts: [
        ['藏干', p.hiddenStems.map((h) => dayVaries ? h.stem : `${h.stem}${h.tenGod}`).join('、')],
        ['纳音', p.naYin],
        ['十二长生', dayVaries ? undefined : p.lifeStage],
      ],
    };
  });

  const extra = bazi.chart?.extraPalaces;
  if (extra) {
    pillarMarkdownCards.push({
      title: '三垣与胎息',
      facts: [
        ['胎元', extra.taiYuan.ganZhi],
        ['命宫', extra.mingGong.ganZhi],
        ['身宫', extra.shenGong.ganZhi],
        ['胎息', extra.taiXi.ganZhi],
      ],
    });
  }

  const pillarsChapter: ChapterModel = {
    id: 'minglu-sec-pillars',
    title: unknownTime ? '三柱命盘' : '四柱命盘',
    notices,
    cards: pillarMarkdownCards,
    renderBody: () => {
      const wrap = el('div', { className: 'minglu-pillars-wrap' });
      const grid = el('div', { className: 'minglu-pillars-grid' });
      for (const key of keys) {
        const candidates = unknown?.possible[key];
        const card = el('article', {
          className: key === 'day' ? 'minglu-pillar-card is-day-master' : 'minglu-pillar-card',
        });
        if (candidates && candidates.length > 1) {
          card.append(
            el('div', { className: 'minglu-pillar-top' },
              el('span', { className: 'minglu-pillar-label', text: PILLAR_NAMES[key] }),
              el('span', { className: 'minglu-pillar-god', text: `${candidates.length} 候选` })),
            el('div', { className: 'minglu-pillar-candidates' },
              ...candidates.map((gz) => el('span', { className: 'board-chip', text: gz }))));
        } else {
          const p = chart.pillars[key];
          const hiddenText = p.hiddenStems.map((h) => dayVaries ? h.stem : `${h.stem}${h.tenGod}`).join('、');
          const godLabel = dayVaries ? undefined : p.tenGod;
          card.append(
            el('div', { className: 'minglu-pillar-top' },
              el('span', { className: 'minglu-pillar-label', text: PILLAR_NAMES[key] }),
              godLabel
                ? el('span', {
                    className: key === 'day' ? 'minglu-pillar-god is-day-master' : 'minglu-pillar-god',
                    text: godLabel,
                  })
                : null),
            el('div', { className: 'minglu-pillar-gz' }, renderColoredChars(p.ganZhi)),
            el('dl', { className: 'minglu-pillar-meta' },
              el('div', { className: 'minglu-pillar-meta-row' },
                el('dt', { text: '藏干' }),
                el('dd', { text: hiddenText })),
              el('div', { className: 'minglu-pillar-meta-row' },
                el('dt', { text: '纳音' }),
                el('dd', { text: p.naYin })),
              dayVaries
                ? null
                : el('div', { className: 'minglu-pillar-meta-row' },
                    el('dt', { text: '长生' }),
                    el('dd', { text: p.lifeStage }))));
        }
        grid.append(card);
      }
      if (unknownTime) {
        grid.append(el('div', { className: 'minglu-pillar-unknown' },
          el('span', { className: 'minglu-pillar-label', text: '时柱' }),
          el('strong', { className: 'minglu-pillar-unknown-title', text: '时柱未知' }),
          el('span', { className: 'minglu-pillar-unknown-sub', text: '未虚构推导' })));
      }
      wrap.append(grid);
      if (extra) wrap.append(renderExtraPalacesStrip(extra));
      return wrap;
    },
  };

  // 五行分布、格局与大运
  const wxMarkdownCards: MarkdownCard[] = [];
  const counts = ELEMENTS.map((element) => {
    const visible = keys.flatMap((key) => [chart.pillars[key].gan, chart.pillars[key].zhi]);
    const hidden = keys.flatMap((key) => chart.pillars[key].hiddenStems.map((h) => h.stem));
    const vis = visible.filter((char) => getWuxing(char) === element).length;
    const hid = hidden.filter((char) => getWuxing(char) === element).length;
    return { element, vis, hid, weight: vis * 2 + hid };
  });
  const maxWeight = Math.max(1, ...counts.map((c) => c.weight));

  if (stablePillars) {
    wxMarkdownCards.push({
      title: '五行分布',
      facts: counts.map((c) => [c.element, `明字 ${c.vis} · 藏干 ${c.hid}`]),
    });
  }
  const patternFacts: Fact[] = bazi.chart ? [
    ['日主', `${chart.pillars.day.gan}${chart.pillars.day.stemElement}`],
    ['旺衰', chart.strength.status],
    ['格局', chart.patternOverview.pattern],
    ['用神', chart.usefulGod.useful],
    ['喜忌', [chart.usefulGod.favorableWuxing.join('、'), chart.usefulGod.unfavorableWuxing.join('、')].join(' / ')],
  ] : [
    ['日柱候选', unknown?.possible.day.join(' / ')],
    ['旺衰候选', unknown?.possibleStrengths.join(' / ')],
    ['普通格局候选', unknown?.possibleOrdinaryPatterns.join(' / ')],
  ];
  wxMarkdownCards.push({ title: bazi.chart ? '格局与用神' : '格局候选', facts: patternFacts });
  if (bazi.specialPatterns?.length) {
    wxMarkdownCards.push({
      title: '特殊格局',
      facts: bazi.specialPatterns.map((p) => [p.name, `${p.status} · ${p.basis}`]),
    });
  }
  const approx = unknown?.approximateFortune;
  if (approx) {
    wxMarkdownCards.push({
      title: '区间估算大运',
      facts: [
        ['起运范围', `${formatAge(approx.minStartAge)} ～ ${formatAge(approx.maxStartAge)}`],
        ['顺逆', approx.direction === 'forward' ? '顺行' : '逆行'],
        ['大运', approx.cycles.map((cycle) => cycle.ganZhi).join(' → ')],
      ],
    });
  } else if (bazi.fortune) {
    const { startAge, cycles } = bazi.fortune;
    wxMarkdownCards.push({
      title: '十年大运',
      tags: [`${formatAge(startAge)}起运`],
      facts: cycles.map((cycle) => [cycle.ganZhi, `${new Date(cycle.startTimestamp).getUTCFullYear()}–${new Date(cycle.endTimestamp).getUTCFullYear()} 年`]),
    });
  }

  const favorableSet = new Set<string>(bazi.chart?.usefulGod.favorableWuxing ?? []);
  const wuxingChapter: ChapterModel = {
    id: 'minglu-sec-wuxing',
    title: '五行格局与大运',
    cards: wxMarkdownCards,
    renderBody: () => {
      const container = el('div', { className: 'minglu-wuxing-wrap' });
      const topSplit = el('div', { className: stablePillars ? 'minglu-wuxing-split' : 'minglu-wuxing-single' });

      if (stablePillars) {
        const barsCard = el('article', { className: 'minglu-subpanel minglu-wx-bars-card' },
          el('h4', { className: 'minglu-cross-title', text: '五行分布' }));
        const barsList = el('div', { className: 'minglu-wx-bars' });
        for (const item of counts) {
          const isFav = favorableSet.has(item.element);
          const pct = item.weight === 0 ? 0 : Math.max(10, Math.round((item.weight / maxWeight) * 100));
          const fill = el('span', { className: `minglu-wx-fill ${WX_CLASS[item.element]}` });
          fill.setAttribute('style', `width:${pct}%`);
          const row = el('div', { className: isFav ? 'minglu-wx-row is-favorable' : 'minglu-wx-row' },
            el('div', { className: 'minglu-wx-name-col' },
              el('span', { className: `minglu-wx-dot ${WX_CLASS[item.element]}` }),
              el('span', { className: 'minglu-wx-name', text: item.element }),
              isFav ? el('span', { className: 'minglu-wx-fav-tag', text: '喜用' }) : null),
            el('div', { className: 'minglu-wx-track' }, fill),
            el('span', { className: 'minglu-wx-count', text: `明 ${item.vis} · 藏 ${item.hid}` }));
          barsList.append(row);
        }
        barsCard.append(barsList);
        topSplit.append(barsCard);
      }

      const patternCard = el('article', { className: 'minglu-subpanel minglu-pattern-card' },
        el('h4', { className: 'minglu-cross-title', text: bazi.chart ? '格局与用神' : '格局候选' }),
        renderKvRows(patternFacts, 'minglu-kv-list is-two-col'));

      if (bazi.specialPatterns?.length) {
        const specialBox = el('div', { className: 'minglu-special-patterns' },
          el('h5', { className: 'minglu-subblock-label', text: '特殊格局' }),
          el('div', { className: 'minglu-special-list' },
            ...bazi.specialPatterns.map((sp) =>
              el('div', { className: 'minglu-special-item' },
                el('div', { className: 'minglu-special-head' },
                  el('span', { className: 'minglu-special-name', text: sp.name }),
                  el('span', { className: 'board-chip', text: sp.status })),
                el('p', { className: 'minglu-special-basis', text: sp.basis })))));
        patternCard.append(specialBox);
      }
      topSplit.append(patternCard);
      container.append(topSplit);

      if (approx) {
        const approxCard = el('article', { className: 'minglu-subpanel minglu-dayun-panel' },
          el('div', { className: 'minglu-panel-head' },
            el('h4', { className: 'minglu-cross-title', text: '区间估算大运' }),
            el('div', { className: 'minglu-dossier-badges' },
              el('span', { className: 'board-chip', text: `起运范围 ${formatAge(approx.minStartAge)} ～ ${formatAge(approx.maxStartAge)}` }),
              el('span', { className: 'board-chip', text: approx.direction === 'forward' ? '顺行' : '逆行' }))),
          el('div', { className: 'minglu-dayun-strip' },
            ...approx.cycles.map((cycle, index) =>
              el('div', { className: 'minglu-dayun-chip' },
                el('span', { className: 'minglu-dayun-step', text: `第${index + 1}步` }),
                el('div', { className: 'minglu-dayun-gz' }, renderColoredChars(cycle.ganZhi))))));
        container.append(approxCard);
      } else if (bazi.fortune) {
        const { startAge, cycles } = bazi.fortune;
        const refMs = bazi.input?.referenceTime ? Date.parse(bazi.input.referenceTime) : Date.now();
        const dayunCard = el('article', { className: 'minglu-subpanel minglu-dayun-panel' },
          el('div', { className: 'minglu-panel-head' },
            el('h4', { className: 'minglu-cross-title', text: '十年大运' }),
            el('span', { className: 'board-chip', text: `${formatAge(startAge)}起运` })),
          el('div', { className: 'minglu-dayun-strip' },
            ...cycles.map((cycle) => {
              const startYear = new Date(cycle.startTimestamp).getUTCFullYear();
              const endYear = new Date(cycle.endTimestamp).getUTCFullYear();
              const isCurrent = Number.isFinite(refMs) && cycle.startTimestamp <= refMs && refMs < cycle.endTimestamp;
              return el('div', { className: isCurrent ? 'minglu-dayun-chip is-current' : 'minglu-dayun-chip' },
                el('div', { className: 'minglu-dayun-gz' }, renderColoredChars(cycle.ganZhi)),
                el('span', { className: 'minglu-dayun-years', text: `${startYear}–${endYear}` }),
                isCurrent ? el('span', { className: 'minglu-dayun-now', text: '当前' }) : null);
            })));
        container.append(dayunCard);
      }

      return container;
    },
  };

  // 吉神凶煞
  const shensha = unknown ? partitionBaziShensha(unknown.segments.map((segment) => segment.shensha)).common : chart.shensha;
  const positions = new Map<string, Set<string>>();
  for (const { name } of shensha.global) positions.set(name, new Set(['全局']));
  for (const { name, position } of shensha.entries) {
    if (position === 'hour' && unknownTime) continue;
    const labels = positions.get(name) ?? new Set<string>();
    labels.add(PILLAR_NAMES[position]);
    positions.set(name, labels);
  }
  const chapters: ChapterModel[] = [pillarsChapter, wuxingChapter];
  if (positions.size) {
    const entries = [...positions];
    chapters.push({
      id: 'minglu-sec-shensha',
      title: '吉神凶煞',
      cards: entries.map(([title, labels]) => ({ title, tags: [...labels] })),
      renderBody: () =>
        el('div', { className: 'minglu-shensha-wall' },
          ...entries.map(([name, labels]) =>
            el('div', { className: 'minglu-shensha-pill' },
              el('span', { className: 'minglu-shensha-name', text: name }),
              el('span', { className: 'minglu-shensha-pos', text: [...labels].map((l) => l.replace('柱', '')).join('·') })))),
    });
  }
  return chapters;
}

function buildZiweiChapter(ziwei: NonNullable<MingluData['ziwei']>): ChapterModel {
  const unknown = 'unknown' in ziwei ? ziwei.unknown : undefined;
  const exact = 'natal' in ziwei ? ziwei : unknown?.candidates.length === 1 ? unknown.candidates[0].chart : undefined;

  if (!exact && unknown) {
    const facts: Fact[] = [
      ['命宫候选', unknown.possible.soulBranch.join(' / ')],
      ['身宫候选', unknown.possible.bodyBranch.join(' / ')],
      ['五行局候选', unknown.possible.fiveElementsClass.join(' / ')],
    ];
    return {
      id: 'minglu-sec-ziwei',
      title: '紫微十二宫',
      cards: [{
        title: `${unknown.candidates.length} 个候选盘`,
        facts,
        note: '补充出生时辰可缩小候选范围。',
      }],
      renderBody: () =>
        el('div', { className: 'minglu-subpanel minglu-ziwei-unknown' },
          el('h4', { className: 'minglu-cross-title', text: `${unknown.candidates.length} 个候选盘` }),
          renderKvRows(facts, 'minglu-kv-list is-two-col'),
          el('p', { className: 'minglu-card-note', text: '补充出生时辰可缩小候选范围。' })),
    };
  }
  if (!exact) {
    return { id: 'minglu-sec-ziwei', title: '紫微十二宫', cards: [], renderBody: () => el('div') };
  }

  const { natal, basis: { rules } } = exact;
  const origin = natal.palaces.find((p) => p.isOriginalPalace);
  const algorithm = { default: '通行全书版', zhongzhou: '中州派', beipai: '北派飞星' }[rules.algorithm];
  const mutagenSchool = { default: '通行四化', zhongzhou: '中州四化', zhanyan: '占验四化', quanshu: '全书四化', tianfu: '天府科四化' }[rules.mutagenSchool];
  const tags = [
    ...(unknown ? ['单一时段候选'] : []),
    algorithm,
    mutagenSchool,
    natal.fiveElementsClass,
    ...(origin ? [`来因宫 ${origin.name}（${origin.heavenlyStem}${origin.earthlyBranch}）`] : []),
    ...(natal.patterns ?? []).map((pattern) => pattern.name),
  ];

  const markdownCards: MarkdownCard[] = natal.palaces.map((p) => ({
    title: p.name.endsWith('宫') ? p.name : `${p.name}宫`,
    tags: [`${p.heavenlyStem}${p.earthlyBranch}`, ...(p.isBodyPalace ? ['身宫'] : [])],
    facts: [
      ['主星', p.majorStars.map((s) => [s.name, s.brightness, s.mutagen && `化${s.mutagen}`].filter(Boolean).join('·')).join('、') || '无主星'],
      ['辅曜', p.minorStars.map((s) => s.name).join('、')],
    ],
  }));

  return {
    id: 'minglu-sec-ziwei',
    title: '紫微十二宫',
    tags,
    cards: markdownCards,
    renderBody: () =>
      el('div', { className: 'minglu-ziwei-grid' },
        ...natal.palaces.map((p) => {
          const title = p.name.endsWith('宫') ? p.name : `${p.name}宫`;
          const isMing = title === '命宫';
          const classes = ['minglu-ziwei-card'];
          if (isMing) classes.push('is-ming');
          if (p.isBodyPalace) classes.push('is-body');
          if (p.isOriginalPalace) classes.push('is-origin');

          const majorRow = el('div', { className: 'minglu-ziwei-majors' });
          if (p.majorStars.length) {
            for (const s of p.majorStars) {
              const starPill = el('span', { className: 'minglu-ziwei-star' },
                el('span', { className: 'minglu-ziwei-star-name', text: s.name }),
                s.brightness ? el('span', { className: 'minglu-ziwei-star-bright', text: s.brightness }) : null,
                s.mutagen
                  ? (() => {
                      const tag = el('span', { className: 'minglu-ziwei-mutagen', text: `化${s.mutagen}` });
                      tag.setAttribute('data-mutagen', s.mutagen);
                      return tag;
                    })()
                  : null);
              majorRow.append(starPill);
            }
          } else {
            majorRow.append(el('span', { className: 'minglu-ziwei-empty', text: '无主星' }));
          }

          const minorsText = p.minorStars.map((s) => s.name).join('、');
          return el('article', { className: classes.join(' ') },
            el('div', { className: 'minglu-ziwei-top' },
              el('div', { className: 'minglu-ziwei-name-group' },
                el('h4', { className: 'minglu-ziwei-title', text: title }),
                p.isBodyPalace ? el('span', { className: 'minglu-ziwei-role', text: '身宫' }) : null,
                p.isOriginalPalace ? el('span', { className: 'minglu-ziwei-role is-origin', text: '来因' }) : null),
              el('span', { className: 'minglu-ziwei-gz', text: `${p.heavenlyStem}${p.earthlyBranch}` })),
            majorRow,
            minorsText ? el('p', { className: 'minglu-ziwei-minors', text: minorsText }) : null);
        })),
  };
}

function renderSystemCardsGrid(cards: SystemCardSpec[]) {
  const colsClass = cards.length >= 3 ? 'is-cols-3' : cards.length === 2 ? 'is-cols-2' : 'is-cols-1';
  return el('div', { className: `minglu-systems-grid ${colsClass}` },
    ...cards.map((card) =>
      el('article', { className: 'minglu-subpanel minglu-system-card' },
        el('div', { className: 'minglu-system-head' },
          el('h4', { className: 'minglu-cross-title', text: card.title }),
          card.tags?.length ? renderTags(card.tags) : null),
        card.hero ? el('div', { className: 'minglu-system-hero', text: card.hero }) : null,
        renderKvRows(card.facts, 'minglu-kv-list'),
        card.note ? el('p', { className: 'minglu-card-note', text: card.note }) : null)));
}

function buildSystemChapters(data: MingluData): ChapterModel[] {
  const { astrolabe, qizheng, qimenLifetime, vedic, suyao, humanDesign, maya } = data;
  const east: SystemCardSpec[] = [];
  if (qizheng) {
    const { mingDu, mingZhu, enNan, timeLords } = qizheng;
    const limit = timeLords?.currentMajorLimit;
    east.push({
      title: '七政四余',
      tags: [mingDu.method],
      hero: `${mingDu.signBranch}宫 · ${mingDu.xiu}${mingDu.xiuDegree.toFixed(2)}°（命主${mingZhu}）`,
      facts: [
        ['命宫与命度', `${mingDu.signBranch}宫 · ${mingDu.xiu}${mingDu.xiuDegree.toFixed(2)}°`],
        ['命主与度主', `${mingZhu} / ${mingDu.duZhu}`],
        ['恩用仇难', `恩 ${enNan.enStars.join('、')} · 用 ${enNan.yongStars.join('、')} · 仇 ${enNan.chouStars.join('、')} · 难 ${enNan.nanStars.join('、')}`],
        ['实测洞微大限', limit ? `${limit.signBranch}宫${limit.palace} · ${timeLords!.nominalAge}虚岁` : undefined],
      ],
    });
  }
  if (qimenLifetime) {
    const { baseChart, personalMarkers, stages } = qimenLifetime;
    const juLabel = `${baseChart.isYangDun ? '阳遁' : '阴遁'}${baseChart.juShu}局`;
    east.push({
      title: '奇门终身局',
      tags: [juLabel],
      hero: `${juLabel} · 值符${baseChart.zhiFu} · 值使${baseChart.zhiShi}`,
      facts: [
        ['值符 / 值使', `${baseChart.zhiFu} / ${baseChart.zhiShi}`],
        ['奇门空亡', baseChart.voidPalaces?.map((p) => `${p.palace}宫`).join('、')],
        ['年命落宫', personalMarkers.filter((m) => m.markerType === 'yearStem')
          .map((m) => `${m.layer === 'tianPan' ? '天盘' : '地盘'}${m.value} · ${m.palaceName}`).join(' / ')],
        ['阶段运限', `${stages.length} 个阶段`],
      ],
    });
  }

  const astro: SystemCardSpec[] = [];
  if (astrolabe) {
    const points = ['sun', 'moon'].map((id) => astrolabe.points.find((p) => p.id === id));
    const angles = ['asc', 'mc'].map((id) => astrolabe.angles.find((p) => p.id === id));
    const sun = points[0];
    const moon = points[1];
    const asc = angles[0];
    astro.push({
      title: '西洋星盘',
      tags: [`${formatAstroHouseSystem(astrolabe.basis.houseSystem)}宫位制`],
      hero: [sun ? `太阳${sun.sign}` : '', moon ? `月亮${moon.sign}` : '', asc ? `上升${asc.sign}` : ''].filter(Boolean).join(' · '),
      facts: [...points, ...angles].flatMap((p) => p ? [[p.name, `${p.sign} ${p.degreeInSign.toFixed(2)}°`] as const] : []),
    });
  }
  if (vedic) {
    const moon = vedic.dashas.birthMoonNakshatra;
    const active = vedic.dashas.active?.vimshottari;
    astro.push({
      title: '印度占星',
      tags: [vedic.basis.ayanamsaLabel],
      hero: `上升${vedic.lagna.signZh} · 月宿${moon.suyaoZh}（Pada ${moon.pada}）`,
      facts: [
        ['上升', vedic.lagna.signZh],
        ['月宿', `${moon.suyaoZh}（${moon.sanskrit}）第 ${moon.pada} 足`],
        ['D9 九分盘上升', vedic.lagna.d9SignZh],
        ['灵魂星', vedic.atmakaraka.zhName],
        ['达莎大运', active ? `${active.maha} / ${active.antar}`
          : vedic.dashas.vimshottariTimeline.map((period) => period.lordZh).join(' → ')],
      ],
    });
  }
  if (suyao) {
    const p = suyao.person1;
    astro.push({
      title: '宿曜二十七宿',
      tags: [p.clockProvided ? '实测精算' : '日期推算'],
      hero: `${p.lunarMansion.fullName}${p.lunarMansion.fullName === p.siderealMansion.fullName ? '' : ` / ${p.siderealMansion.fullName}`}`,
      facts: [
        ['农历宿', p.lunarMansion.fullName],
        ['天文真宿', `${p.siderealMansion.fullName}${p.clockProvided ? '' : '（日期估算）'}`],
      ],
    });
  }

  const modern: SystemCardSpec[] = [];
  if (humanDesign) {
    modern.push({
      title: '人类图',
      tags: [humanDesign.profile.code, humanDesign.definition.nameZh],
      hero: `${humanDesign.type.nameZh} · ${humanDesign.authority.nameZh}`,
      facts: [
        ['能量类型', humanDesign.type.nameZh],
        ['策略', humanDesign.type.strategyZh],
        ['内在权威', humanDesign.authority.nameZh],
        ['人生角色', humanDesign.profile.code],
        ['定义', humanDesign.definition.nameZh],
        ['通道', `${humanDesign.definedChannels.length} 条`],
      ],
    });
  }
  if (maya) {
    modern.push({
      title: '玛雅历',
      tags: [maya.tone.nameZh],
      hero: `Kin ${maya.kin} · ${maya.fullName}`,
      facts: [
        ['卓尔金 Kin', `Kin ${maya.kin} · ${maya.fullName}`],
        ['银河音调', maya.tone.nameZh],
        ['波符', `${maya.wavespell.nameZh} · 第 ${maya.wavespell.day} 天`],
      ],
    });
  }

  const defs = [
    { id: 'minglu-east-deep', title: '东方深层体系', specs: east },
    { id: 'minglu-astro-sidereal', title: '星历与宿曜', specs: astro },
    { id: 'minglu-modern', title: '现代能量体系', specs: modern },
  ] as const;

  return defs
    .filter((d) => d.specs.length > 0)
    .map((d) => ({
      id: d.id,
      title: d.title,
      cards: d.specs.map(({ title, tags, facts, note }) => ({ title, tags, facts, note })),
      renderBody: () => renderSystemCardsGrid(d.specs),
    }));
}

function buildCorroborationChapter(data: MingluData): ChapterModel {
  const cross = data.crossSynthesis;
  const markdownCards: MarkdownCard[] = (cross?.dimensions ?? []).map((dimension) => ({
    title: dimension.label,
    facts: (Object.keys(FOCUS_LABELS) as Array<keyof typeof FOCUS_LABELS>)
      .map((key) => [FOCUS_LABELS[key], dimension[key] ?? undefined]),
  }));
  const baziZiwei = cross?.baziZiweiCorroboration;
  if (baziZiwei) {
    const balance = baziZiwei.crossSystemBalance;
    markdownCards.push({
      title: '八字×紫微互证',
      facts: [...balance.resonances, ...balance.complements, ...balance.tensions]
        .map((item) => [item.topic, `${item.baziSignal} ｜ ${item.ziweiSignal} ｜ ${item.condition}`]),
      note: baziZiwei.summary,
    });
  }
  for (const pair of cross?.pairedCorroborations ?? []) {
    markdownCards.push({
      title: pair.title,
      facts: pair.items.map((item) => [
        `${PAIR_KIND_META[item.kind].label} · ${item.topic}`,
        `${item.signals.join(' ｜ ')} ｜ ${item.condition}`,
      ]),
      note: pair.boundary,
    });
  }
  for (const palace of data.bazhai?.mingPalaces ?? []) {
    markdownCards.push({
      title: `八宅 · ${palace.gua}卦四吉方`,
      facts: palace.palaces.filter((p) => AUSPICIOUS.has(p.label)).map((p) => [p.label, p.direction]),
    });
  }
  if (cross?.directionConflicts.length) {
    markdownCards.push({ title: '方位权衡', facts: cross.directionConflicts.map((conflict) => ['', conflict]) });
  }
  const omittedItems = data.omitted ?? [];
  const omittedLines = omittedItems.map(({ system, reason }) => `${system} · ${reason}`);

  return {
    id: 'minglu-corroboration',
    title: '跨体系互证与方位',
    cards: markdownCards,
    notices: omittedLines.length ? [`未计算项目与原因\n${omittedLines.join('\n')}`] : [],
    renderBody: () => {
      const stack = el('div', { className: 'minglu-corr-root' });

      // 1. 三大维度横切对照
      if (cross?.dimensions.length) {
        const dimGrid = el('div', { className: 'minglu-dim-grid' });
        for (const dim of cross.dimensions) {
          const card = el('article', { className: 'minglu-subpanel minglu-dim-card' },
            el('h4', { className: 'minglu-cross-title', text: dim.label }));
          const list = el('div', { className: 'minglu-dim-list' });
          for (const key of Object.keys(FOCUS_LABELS) as Array<keyof typeof FOCUS_LABELS>) {
            const val = dim[key];
            if (!val) continue;
            list.append(el('div', { className: 'minglu-dim-row' },
              el('span', { className: 'minglu-dim-sys', text: FOCUS_LABELS[key] }),
              el('span', { className: 'minglu-dim-val', text: val })));
          }
          card.append(list);
          dimGrid.append(card);
        }
        stack.append(dimGrid);
      }

      // 2. 同源结构化互证
      const hasCorrCards = Boolean(baziZiwei || (cross?.pairedCorroborations?.length ?? 0) > 0);
      if (hasCorrCards) {
        const corrStack = el('div', { className: 'minglu-corr-stack' });
        if (baziZiwei) {
          const bal = baziZiwei.crossSystemBalance;
          const card = el('article', { className: 'minglu-subpanel minglu-corr-card' },
            el('div', { className: 'minglu-corr-head' },
              el('h4', { className: 'minglu-cross-title', text: '八字×紫微互证' }),
              renderTags(['八字', '紫微'])),
            el('div', { className: 'minglu-corr-items' },
              ...[
                ...bal.resonances.map((r) => ({ ...r, badge: PAIR_KIND_META.corroboration })),
                ...bal.complements.map((c) => ({ ...c, badge: PAIR_KIND_META.complement })),
                ...bal.tensions.map((t) => ({ ...t, badge: PAIR_KIND_META.divergence })),
              ].map((item) =>
                el('div', { className: 'minglu-corr-item' },
                  el('div', { className: 'minglu-corr-item-top' },
                    el('span', { className: `minglu-corr-badge ${item.badge.className}`, text: item.badge.label }),
                    el('strong', { className: 'minglu-corr-topic', text: item.topic })),
                  el('ul', { className: 'minglu-corr-signals' },
                    el('li', { text: item.baziSignal }),
                    el('li', { text: item.ziweiSignal })),
                  el('p', { className: 'minglu-corr-cond', text: item.condition })))),
            baziZiwei.summary ? el('p', { className: 'minglu-card-note', text: baziZiwei.summary }) : null);
          corrStack.append(card);
        }
        for (const pair of cross?.pairedCorroborations ?? []) {
          const card = el('article', { className: 'minglu-subpanel minglu-corr-card' },
            el('div', { className: 'minglu-corr-head' },
              el('h4', { className: 'minglu-cross-title', text: pair.title })),
            el('div', { className: 'minglu-corr-items' },
              ...pair.items.map((item) => {
                const badge = PAIR_KIND_META[item.kind];
                return el('div', { className: 'minglu-corr-item' },
                  el('div', { className: 'minglu-corr-item-top' },
                    el('span', { className: `minglu-corr-badge ${badge.className}`, text: badge.label }),
                    el('strong', { className: 'minglu-corr-topic', text: item.topic })),
                  el('ul', { className: 'minglu-corr-signals' },
                    ...item.signals.map((sig) => el('li', { text: sig }))),
                  el('p', { className: 'minglu-corr-cond', text: item.condition }));
              })),
            el('p', { className: 'minglu-card-note', text: pair.boundary }));
          corrStack.append(card);
        }
        stack.append(corrStack);
      }

      // 3. 八宅四吉方与方位权衡
      const palaces = data.bazhai?.mingPalaces ?? [];
      if (palaces.length || cross?.directionConflicts.length) {
        const bazhaiWrap = el('div', { className: 'minglu-bazhai-block' });
        for (const palace of palaces) {
          const dirs = palace.palaces.filter((p) => AUSPICIOUS.has(p.label));
          bazhaiWrap.append(el('article', { className: 'minglu-subpanel minglu-bazhai-panel' },
            el('h4', { className: 'minglu-cross-title', text: `八宅 · ${palace.gua}卦四吉方` }),
            el('div', { className: 'minglu-bazhai-dirs' },
              ...dirs.map((d) =>
                el('div', { className: 'minglu-bazhai-dir-tile' },
                  el('span', { className: 'minglu-bazhai-dir-label', text: d.label }),
                  el('strong', { className: 'minglu-bazhai-dir-val', text: d.direction }))))));
        }
        if (cross?.directionConflicts.length) {
          bazhaiWrap.append(el('div', { className: 'minglu-notice minglu-conflict-box' },
            el('strong', { className: 'minglu-subblock-label', text: '方位权衡' }),
            el('ul', { className: 'minglu-omitted-list' },
              ...cross.directionConflicts.map((c) => el('li', { text: c })))));
        }
        stack.append(bazhaiWrap);
      }

      // 4. 未计算项目与原因
      if (omittedItems.length) {
        stack.append(el('div', { className: 'minglu-omitted-box' },
          el('h4', { className: 'minglu-subblock-label', text: '未计算项目与原因' }),
          el('ul', { className: 'minglu-omitted-list' },
            ...omittedItems.map((item) =>
              el('li', {},
                el('strong', { text: item.system }),
                el('span', { text: `：${item.reason}` }))))));
      }

      return stack;
    },
  };
}

function buildGlossaryChapter(data: MingluData): ChapterModel | null {
  const glossary = data.matchedGlossary ?? [];
  if (!glossary.length) return null;

  const grouped = new Map<string, typeof glossary>();
  for (const item of glossary) {
    const list = grouped.get(item.category) ?? [];
    list.push(item);
    grouped.set(item.category, list);
  }

  return {
    id: 'minglu-sec-glossary',
    title: '术语释义',
    cards: glossary.map(({ term, shortDesc, category }) => ({ title: term, tags: [category], note: shortDesc })),
    renderBody: () =>
      el('div', { className: 'minglu-glossary-groups' },
        ...[...grouped.entries()].map(([category, items], index) => {
          const details = el('details', { className: 'minglu-glossary-group' },
            el('summary', { className: 'minglu-glossary-summary' },
              el('span', { className: 'minglu-glossary-cat', text: category }),
              el('span', { className: 'board-chip', text: `${items.length} 条` })),
            el('div', { className: 'minglu-glossary-list' },
              ...items.map((entry) =>
                el('article', { className: 'minglu-glossary-item' },
                  el('h4', { className: 'minglu-glossary-term', text: entry.term }),
                  el('p', { className: 'minglu-glossary-desc', text: entry.shortDesc })))));
          if (index === 0) details.setAttribute('open', '');
          return details;
        })),
  };
}

function buildChapters(data: MingluData): ChapterModel[] {
  const glossaryChapter = buildGlossaryChapter(data);
  const chapters: ChapterModel[] = [
    ...buildBaziChapters(data.bazi),
    ...(data.ziwei ? [buildZiweiChapter(data.ziwei)] : []),
    ...buildSystemChapters(data),
    buildCorroborationChapter(data),
    ...(glossaryChapter ? [glossaryChapter] : []),
  ];
  return chapters.filter((chapter) => chapter.cards.length || chapter.notices?.length);
}

function buildHeaderBadges(data: MingluData, totalChapters: number): string[] {
  const badges: string[] = [];
  const { chart, unknownTime } = resolveBaziChart(data.bazi);
  if (unknownTime) {
    badges.push('三柱降级');
  } else if (data.bazi.chart && chart) {
    const dm = `${chart.pillars.day.gan}${chart.pillars.day.stemElement}`;
    badges.push(`日主 ${dm}`);
    badges.push(chart.strength.status);
    badges.push(chart.patternOverview.pattern);
    badges.push(`用神${chart.usefulGod.useful}`);
  }
  const ziwei = data.ziwei;
  if (ziwei && 'natal' in ziwei) {
    badges.push(ziwei.natal.fiveElementsClass);
  }
  const systemCount = data.sections?.length ?? totalChapters;
  if (systemCount > 0) badges.push(`${systemCount} 项体系`);
  return badges;
}

export function buildCopyMarkdown(value: unknown): string {
  const data = readData(value);
  if (!data) return '';
  const parts = ['# 命录'];
  for (const chapter of buildChapters(data)) {
    parts.push(`## ${chapter.title}`);
    if (chapter.tags?.length) parts.push(chapter.tags.join(' · '));
    if (chapter.notices) {
      parts.push(...chapter.notices.map((notice) => notice.split('\n').map((line) => `> ${line}`).join('\n')));
    }
    for (const card of chapter.cards) {
      const facts = (card.facts ?? []).flatMap(([label, value]) => value ? [`- ${label ? `**${label}**：` : ''}${value}`] : []);
      parts.push([`### ${card.title}`, card.tags?.join(' · '), ...facts, card.note].filter(Boolean).join('\n'));
    }
  }
  return parts.join('\n\n');
}

const disposers = new WeakMap<HTMLElement, ReturnType<typeof createBoardDisposer>>();

export function disposeMingluWikiBoard(container: HTMLElement): void {
  const disposer = disposers.get(container);
  disposers.delete(container);
  disposer?.dispose();
}

export function renderMingluWikiBoard(container: HTMLElement, value: unknown): boolean {
  disposeMingluWikiBoard(container);
  container.replaceChildren();
  const data = readData(value);
  if (!data) return false;
  const chapters = buildChapters(data);
  if (!chapters.length) return false;

  const disposer = createBoardDisposer();
  disposers.set(container, disposer);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  disposer.add(() => clearTimeout(copyTimer));
  const copy = el('button', {
    type: 'button',
    className: 'minglu-copy-report-btn',
    text: '复制命录',
    onClick: async () => {
      try {
        await navigator.clipboard.writeText(buildCopyMarkdown(data));
        if (disposer.signal.aborted) return;
        copy.textContent = '已复制';
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => { copy.textContent = '复制命录'; }, 2000);
      } catch {
        if (!disposer.signal.aborted) copy.textContent = '复制失败';
      }
    },
  });

  const headerBadges = buildHeaderBadges(data, chapters.length);
  const header = el('header', { className: 'board-card minglu-dossier-header' },
    el('div', { className: 'minglu-dossier-header-top' },
      el('div', { className: 'minglu-dossier-title-group' },
        el('h2', { className: 'minglu-dossier-title board-title', text: '命录' }),
        headerBadges.length ? renderTags(headerBadges, 'minglu-header-summary') : null),
      copy));

  const toc = el('nav', { className: 'minglu-toc-bar', ariaLabel: '命录目录' });
  const main = el('div', { className: 'minglu-dossier-main v2-result-board-stack' });
  const tocLinks = new Map<string, HTMLAnchorElement>();
  const sectionNodes: HTMLElement[] = [];

  chapters.forEach((chapter, index) => {
    const link = el('a', { className: index === 0 ? 'minglu-toc-pill is-active' : 'minglu-toc-pill' },
      el('span', { className: 'minglu-toc-index', text: String(index + 1).padStart(2, '0') }),
      el('span', { className: 'minglu-toc-label', text: chapter.title }));
    link.href = `#${chapter.id}`;
    link.addEventListener('click', () => {
      for (const item of tocLinks.values()) item.className = item === link ? 'minglu-toc-pill is-active' : 'minglu-toc-pill';
    });
    tocLinks.set(chapter.id, link);
    toc.append(link);

    const sectionHead = el('div', { className: 'board-head minglu-section-head' },
      el('h3', { className: 'board-title', text: chapter.title }),
      el('span', { className: 'minglu-section-num', text: String(index + 1).padStart(2, '0') }));
    const section = el('section', { className: 'board-card minglu-section-card' }, sectionHead);
    section.id = chapter.id;

    if (chapter.tags?.length) section.append(renderTags(chapter.tags));
    if (chapter.notices?.length && chapter.id !== 'minglu-corroboration') {
      for (const notice of chapter.notices) {
        section.append(el('p', { className: 'minglu-notice', text: notice }));
      }
    }
    section.append(chapter.renderBody());
    sectionNodes.push(section);
    main.append(section);
  });

  if (typeof IntersectionObserver !== 'undefined' && sectionNodes.length > 1) {
    const observer = new IntersectionObserver((entries) => {
      if (disposer.signal.aborted) return;
      const visible = entries.find((entry) => entry.isIntersecting);
      const id = visible?.target?.id;
      if (!id || !tocLinks.has(id)) return;
      for (const [key, link] of tocLinks.entries()) {
        link.className = key === id ? 'minglu-toc-pill is-active' : 'minglu-toc-pill';
      }
    }, { rootMargin: '-12% 0px -70% 0px', threshold: 0.01 });
    disposer.add(() => observer.disconnect());
    for (const node of sectionNodes) observer.observe(node);
  }

  const body = el('div', { className: 'minglu-dossier-body' }, toc, main);
  container.append(el('div', { className: 'minglu-dossier-root v2-result-board-stack' }, header, body));
  return true;
}
