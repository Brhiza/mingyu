import { formatCappedList } from '../shared/list-format';
import { pillarPositions, shortPillarLabels as pillarLabels } from '../bazi/pillar-labels';
import { asArr, asRec, asStr, field, labelAt, names, records } from './read-chart';
import tables from './data/evidence-tables.json';
import { formatZiweiFocusPalaceSummary } from '../ziwei-flying';
import type { HecanComputedEntry, HecanSystemId } from './meta';
import {
  compactMajorStars,
  namedBlock,
  qimenPalaceNames,
  splitTopHeadingBlocks,
} from './depth-extractors';
import {
  buildAstrolabeEvidenceCard,
  buildHumanDesignEvidenceCard,
  buildQizhengEvidenceCard,
  buildSuyaoEvidenceCard,
  buildVedicEvidenceCard,
} from './evidence-cards-astro';

type Excerpt = { title: string; pattern: string; maxLines?: number };
type CardId = keyof typeof tables.promptExcerpts;
const excerpts = Object.fromEntries(Object.entries(tables.promptExcerpts).map(([id, specs]) => [id,
  Object.fromEntries(Object.entries(specs).map(([key, spec]: [string, Excerpt]) =>
    [key, { ...spec, heading: new RegExp(spec.pattern, 'u') }])),
])) as Record<CardId, Record<string, Excerpt & { heading: RegExp }>>;

function promptEvidence(id: CardId, text: string) {
  let blocks: ReturnType<typeof splitTopHeadingBlocks> | undefined;
  return (key: string) => {
    const { title, heading, maxLines } = excerpts[id][key];
    const block = namedBlock(blocks ??= splitTopHeadingBlocks(text), heading);
    const body = maxLines === undefined ? block : block.split('\n').slice(0, maxLines).join('\n');
    return block ? `▸ ${title}：\n${body}` : '';
  };
}

const KEY_SHENSHA_RE = new RegExp(tables.KEY_SHENSHA_RE);

function buildBaziEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const prompt = promptEvidence('bazi', entry.result.prompt?.text ?? '');
  const chart = asRec(data?.chart);

  if (!chart) {
    const unknown = asRec(data?.unknown);
    const segments = records(unknown?.segments);
    const segLines = segments.slice(0, 6).map((seg, idx) => {
      const p = asRec(seg?.pillars);
      const gz = pillarPositions
        .map((k) => labelAt(p?.[k], 'ganZhi'))
        .filter(Boolean)
        .join(' ');
      const strength = labelAt(seg?.strength, 'status');
      const pattern = labelAt(seg?.patternOverview, 'pattern');
      const ug = asRec(seg?.usefulGod);
      const fav = asArr(ug?.favorableWuxing).join('、');
      return `候选${idx + 1}：${gz}｜${strength}｜${pattern}｜喜[${fav || '中和'}]`;
    });
    return [
      `未知/区间时辰（共 ${segments.length} 个候选时段）：`,
      ...segLines,
      segments.length > 6 ? `（其余 ${segments.length - 6} 段请先用过往大事定盘核准时辰）` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const pillars = asRec(chart.pillars);
  const pillarStr = pillarPositions.map((k) => {
    const lbl = pillarLabels[k];
    const p = asRec(pillars?.[k]);
    const hidden = asArr(p?.hiddenStems)
      .map((h) => `${labelAt(h, 'stem')}${labelAt(h, 'tenGod')}`)
      .filter(Boolean)
      .join('/');
    return `${lbl}${asStr(p?.ganZhi)}(${asStr(p?.tenGod)}${hidden ? `·藏${hidden}` : ''})`;
  }).join('｜');

  const strength = labelAt(chart.strength, 'status');
  const pattern = labelAt(chart.patternOverview, 'pattern');
  const ordPattern = labelAt(chart.ordinaryPattern, 'candidate');
  const ug = asRec(chart.usefulGod);
  const usefulMain = asStr(ug?.useful);
  const fav = asArr(ug?.favorableWuxing).join('、');
  const unfav = asArr(ug?.unfavorableWuxing).join('、');
  const climateFav = asArr(field(chart.climateDecision, 'favorable')).join('、');
  const clarity = asRec(ug?.clarityProfile);
  const storehouse = asRec(ug?.storehouseProfile);
  const extraPalaces = asRec(chart.extraPalaces);

  const shenshaEntries = records(field(chart.shensha, 'entries'));
  const posCn: Record<string, string> = pillarLabels;
  const keyShenshaEntries: string[] = [];
  const seenSs = new Set<string>();
  for (const s of shenshaEntries) {
    const name = asStr(s?.name);
    if (!name || !KEY_SHENSHA_RE.test(name)) continue;
    const pos = posCn[asStr(s?.position)] ?? asStr(s?.position);
    const key = `${name}(${pos})`;
    if (seenSs.has(key)) continue;
    seenSs.add(key);
    keyShenshaEntries.push(key);
  }
  const keyShenshaText = formatCappedList(keyShenshaEntries, 8);

  const depthParts = [
    clarity ? `用神成色：${asStr(clarity.truthStatus)}·${asStr(clarity.clarityStatus)}·${asStr(clarity.avoidControlStatus)}` : '',
    storehouse && asStr(storehouse.summary) ? `四库：${asStr(storehouse.summary)}` : '',
    extraPalaces ? `三垣：命宫${labelAt(extraPalaces.mingGong, 'ganZhi')}/胎元${labelAt(extraPalaces.taiYuan, 'ganZhi')}` : '',
  ].filter(Boolean);

  return [
    `四柱：${pillarStr}`,
    `格局与用神：${strength} · 主格「${pattern || ordPattern}」；主用${usefulMain || '待定'}，喜[${fav || '中和'}]，忌[${unfav || '偏颇'}]${climateFav ? `（调候参考：${climateFav}）` : ''}`,
    depthParts.length > 0 ? `▸ 根气与墓库：${depthParts.join('｜')}` : '',
    keyShenshaText ? `▸ 核心神煞（精选）：${keyShenshaText}` : '',
    prompt('pattern'),
    prompt('timing'),
  ].filter(Boolean).join('\n');
}

function buildZiweiEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const prompt = promptEvidence('ziwei', entry.result.prompt?.text ?? '');
  if (!data) return '';

  if ('unknown' in data) {
    const candidates = records(field(data.unknown, 'candidates'));
    const candText = formatCappedList(candidates, 6, {
      sep: '\n',
      unit: '盘',
      render: (c) => {
        const idx = candidates.indexOf(c);
        const natal = asRec(field(c?.chart, 'natal'));
        const palaces = records(natal?.palaces);
        const ming = palaces.find((p) => p?.name === '命宫');
        const majors = compactMajorStars(ming);
        return `候选${idx + 1}：命宫${asStr(natal?.soulBranch)}（${majors || '空宫'}）· 身宫${asStr(natal?.bodyBranch)} · ${asStr(natal?.fiveElementsClass)}`;
      },
    });
    return [`未知时辰紫微候选（共 ${candidates.length} 盘）：`, candText].filter(Boolean).join('\n');
  }

  const natal = asRec(data.natal);
  if (!natal) return '';
  const palaces = records(natal.palaces);
  const typedPalaces = palaces.filter((p): p is NonNullable<typeof p> => Boolean(p)) as unknown as Parameters<typeof formatZiweiFocusPalaceSummary>[0];
  const focusSummary = formatZiweiFocusPalaceSummary(typedPalaces, ['命宫', '身宫', '财帛', '官禄', '夫妻', '迁移', '福德']);
  const patterns = names(natal.patterns);

  return [
    `命身局：命宫${asStr(natal.soulBranch)}、身宫${asStr(natal.bodyBranch)}、命主${asStr(natal.soul)}、身主${asStr(natal.body)}、${asStr(natal.fiveElementsClass)}`,
    patterns.length ? `命中格局：${formatCappedList(patterns, 8)}` : '',
    focusSummary ? `▸ 焦点宫三方四正与飞星精要：\n${focusSummary}` : '',
    prompt('pattern'),
    prompt('timing'),
    prompt('mutagens'),
  ].filter(Boolean).join('\n');
}

function buildQimenEvidenceCard(entry: HecanComputedEntry): string {
  const data = asRec(entry.result.data);
  const prompt = promptEvidence('qimen', entry.result.prompt?.text ?? '');
  if (!data) return '';

  const base = asRec(data.baseChart);
  if (!base) return '';
  const policy = asArr(asRec(entry.result.summary)?.lines)
    .filter((line): line is string => typeof line === 'string' && /^(?:排局口径|阶段模型)：/u.test(line));
  const dun = `${base.isYangDun ? '阳遁' : '阴遁'}${String(base.juShu ?? '')}局`;
  const zhiFu = asStr(base.zhiFu);
  const zhiShi = asStr(base.zhiShi);
  const horseRec = asRec(base.horseStar);
  const horse = horseRec
    ? asStr(horseRec.name) || asStr(horseRec.palaceName) || (horseRec.palace !== undefined ? `${String(horseRec.palace)}宫` : '')
    : asStr(base.horseStar);
  const voidPalaces = asArr(base.voidPalaces)
    .map((v) => {
      const rec = asRec(v);
      return rec ? asStr(rec.name) || asStr(rec.palaceName) || `${String(rec.palace)}宫` : String(v);
    })
    .join('、');
  const gongNameByNum = qimenPalaceNames(base);

  const markersText = formatCappedList(
    records(data.personalMarkers),
    6,
    {
      sep: '\n',
      unit: '条',
      render: (m) => `${asStr(m?.palaceName)}（${asStr(m?.value)}）：${asStr(m?.traditionalSignificance)}`,
    },
  );

  const topicsText = formatCappedList(
    records(data.topicCandidates),
    5,
    {
      sep: '｜',
      unit: '项',
      render: (t) => {
        const pNames = asArr(t?.primaryPalaces)
          .map((n) => (typeof n === 'number' ? gongNameByNum.get(n) ?? `${n}宫` : String(n)))
          .join('、');
        return `${asStr(t?.topicName) || asStr(t?.topic)}→主宫[${pNames}]`;
      },
    },
  );

  return [
    `局象：${dun} · 值符${zhiFu} · 值使${zhiShi}${horse ? ` · 马星${horse}` : ''}${voidPalaces ? ` · 空亡${voidPalaces}` : ''}`,
    policy.join(' · '),
    markersText ? `▸ 个人标记：\n${markersText}` : '',
    topicsText ? `▸ 事项用神落宫：${topicsText}` : '',
    prompt('pattern'),
    prompt('timing'),
  ].filter(Boolean).join('\n');
}

const evidenceCards: Record<HecanSystemId, (entry: HecanComputedEntry) => string> = {
  bazi: buildBaziEvidenceCard,
  ziwei: buildZiweiEvidenceCard,
  'qimen-lifetime': buildQimenEvidenceCard,
  astrolabe: (entry) => buildAstrolabeEvidenceCard(entry, promptEvidence('astrolabe', entry.result.prompt?.text ?? '')),
  qizheng: (entry) => buildQizhengEvidenceCard(entry, promptEvidence('qizheng', entry.result.prompt?.text ?? '')),
  vedic: buildVedicEvidenceCard,
  suyao: buildSuyaoEvidenceCard,
  'human-design': buildHumanDesignEvidenceCard,
};

export function buildEvidenceCard(id: HecanSystemId, entry: HecanComputedEntry): string {
  return evidenceCards[id](entry);
}
