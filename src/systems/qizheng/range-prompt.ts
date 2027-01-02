import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { sameJsonValue } from '../../core/json-value';
import { createPromptDocument, documentPrompt, parsePromptSections, promptSection, type PromptSection } from '../../prompt/prompt-document';
import { promptSectionHeader } from '../../prompt/prompt-section-ids';
import { selectQizhengClassics } from '../classics/qizheng';
import { formatClassicExcerpts } from '../classics/types';
import { addedBranchLines, absentBranchHeaders, branchReplacements, formatRangeWindow, formatRangePage } from '../shared/range/branch-prompt';
import { formatSkyInstant } from '../shared/sky-clock';
import { dedupeRangeBlockHeader } from '../shared/range-scanner';
import { digestAstrologyRange } from '../situation-digest/astrology-range';
import type { DigestRecord } from '../situation-digest/types';
import type { calculateQizhengData } from '../qizheng';
import { buildQizhengPromptDocument } from './prompt';
import type { QizhengRangeData } from '../qizheng-range';
import { renderQizhengStarMeanings } from './star-meanings';

type Chart = Awaited<ReturnType<typeof calculateQizhengData>>;
type PeriodEvent = NonNullable<NonNullable<Chart['flowing']>['period']>['events'][number];

/** 同类事件可能在一个周期内多次出现，按发生顺序编号。 */
export function qizhengPeriodEventOccurrences(events: readonly PeriodEvent[]) {
  const counts = new Map<string, number>();
  return [...events].sort((a, b) => a.utcTimestamp - b.utcTimestamp).map((event) => {
    const base = JSON.stringify([event.kind, event.movingStar, event.targetStar ?? null, event.aspectType ?? null, event.aspectDirection ?? null, event.stationDirection ?? null, event.palace ?? null, event.previousSignBranch ?? null, event.signBranch ?? null, event.timezone]);
    const sequence = counts.get(base) ?? 0;
    counts.set(base, sequence + 1);
    return { identity: `${base}#${sequence}`, event };
  });
}

export function discreteStars(stars: Chart['stars']) {
  return stars.map((star) => ({ name: star.name, kind: star.kind, xiu: star.xiu, nearMansionEdge: star.nearMansionEdge, sevenStar: star.sevenStar, signIndex: star.signIndex, signBranch: star.signBranch, palace: star.palace, retrograde: star.retrograde, motionState: 'motionState' in star ? star.motionState : undefined, solarState: star.solarState, dignity: star.dignity, source: star.source, precision: star.precision }));
}

export function discreteAspects(aspects: Chart['aspects']) {
  return aspects.map(({ star1, star2, type, closeness, precisionClass, orb }) => ({ star1, star2, type, closeness, precisionClass, withinThreeDegrees: orb <= 3 })).sort((a, b) => {
    const left = `${a.star1}:${a.star2}:${a.type}`, right = `${b.star1}:${b.star2}:${b.type}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

export function buildQizhengRangePromptDocument(
  data: QizhengRangeData,
  question: string,
  options?: Parameters<typeof buildQizhengPromptDocument>[2],
  referenceTime?: string,
  timingMode?: FortuneTimingMode,
) {
  const { timeZoneId, timezone } = data.input.birth;
  const tzOpts = { timezone, timeZoneId };
  const zone = timeZoneId ?? `UTC${timezone! >= 0 ? '+' : ''}${timezone}`;
  const { span, beijing: isBeijing } = formatRangeWindow(data.range.startUtc, data.range.endUtc, tzOpts, true);
  const promptLimitation = data.limitation
    .replace(/^逐秒采样仅覆盖本页；[^\n]*?可能超出 0–360。/u, '')
    .trim();
  const rangeBody = `${span}（不含终点），共 ${data.range.totalSeconds} 秒；${formatRangePage(data.range)}${!isBeijing ? `\n出生时区：${zone}。` : ''}${promptLimitation ? `\n${promptLimitation}` : ''}`;
  const chosen = options ?? data.input.prompt;
  const meanings = chosen?.includeStarMeanings ? renderQizhengStarMeanings(data.branches[0].first.stars) : '';
  const pageFocalStars = [
    ...data.branches.flatMap((branch) => [
      branch.first.mingZhu,
      branch.first.mingDu.duZhu,
      '太阳',
      '太阴',
      ...branch.first.stars
        .filter((s) => s.palace === '命宫' || /庙|旺/.test(s.dignity))
        .map((s) => s.name),
    ]),
  ];
  const classics = chosen?.includeClassics
    ? formatClassicExcerpts(
        selectQizhengClassics(pageFocalStars, {
          schools: chosen?.schools,
          scopeNote: data.range.complete
            ? '完整范围分支'
            : `本页范围（第${data.range.startIndex}–${data.range.endIndex - 1}秒）`,
        }).slice(0, 6),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const branchOptions = chosen && (chosen.includeStarMeanings || chosen.includeClassics)
    ? { ...chosen, includeStarMeanings: false, includeClassics: false }
    : chosen;
  let sharedTheme: readonly PromptSection[] = [];
  let baseSections: ReadonlyMap<string, PromptSection> = new Map();
  const baseChart = data.branches[0].first;
  const baseDiscreteStars = discreteStars(baseChart.stars);
  const baseDiscreteAspects = discreteAspects(baseChart.aspects);
  const seenBranchHeaders = new Set<string>();

  const labelBranchSection = (section: PromptSection, index: number): PromptSection => ({
    ...section, ...dedupeRangeBlockHeader(section, seenBranchHeaders, index),
  });

  const branchSections = data.branches.flatMap((branch, index) => {
    const period = chosen?.scope === 'natal' ? undefined : branch.first.flowing?.period;
    const events = qizhengPeriodEventOccurrences(period?.events ?? []);
    const selected = chosen?.eventDetail === 'full' ? events : events.slice(0, 20);
    const rangeBlock = period
      ? labelBranchSection({
          id: 'qizheng-range-events',
          header: '【周期事件出生范围】',
          body: `${period.limitation}\n共 ${events.length} 项，列出 ${selected.length} 项；事件时刻为分支内出生秒采样的最早至最晚时刻。\n${selected.map(({ identity, event }) => {
            const metric = branch.metrics[`period.events.${identity}.utcTimestamp`], occurrence = Number(identity.slice(identity.lastIndexOf('#') + 1)) + 1;
            const previous = event.previousSignBranch ? event.previousSignBranch + '→' : '';
            return `${event.kind} ${event.movingStar}${event.targetStar ? ` → ${event.targetStar}` : ''}${event.aspectType ? ` ${event.aspectType}` : ''}${event.aspectDirection ? ` ${event.aspectDirection}` : ''}${event.stationDirection ? ` ${event.stationDirection}` : ''}${event.signBranch ? ` ${previous}${event.signBranch}宫${event.palace ?? ''}` : ''}（同类第${occurrence}次）：${formatSkyInstant(new Date(metric.min).toISOString(), tzOpts)} 至 ${formatSkyInstant(new Date(metric.max).toISOString(), tzOpts)}`;
          }).join('\n')}`,
        }, index)
      : null;

    const { sections } = buildQizhengPromptDocument(branch.first, question, branchOptions, referenceTime, timingMode, false, 'standalone', { isRange: true });
    const expandAllRangeDetails = Boolean(chosen?.includeStarMeanings || chosen?.eventDetail === 'full');
    const compactRangePart = (p: PromptSection): PromptSection => {
      if (expandAllRangeDetails || !p.header) return p;
      const sourceLines = p.body.split('\n');
      const sourceSuffix = p === sections.at(-1) ? undefined : '\n';
      if (p.id === 'qizheng-balance') {
        const lines = sourceLines.map((l) =>
          l.replace(/^顶度伤克核验：命度及度主 3° 内无星曜紧贴顶度。$/u, '顶度：命度及度主3°内无星。')
            .replace(/^命宫夹辅朝拱：/u, '夹辅：'));
        return { ...p, body: lines.join('\n'), sourceSuffix };
      }
      if (p.id === 'qizheng-aspects') {
        const lines = sourceLines.map((l) =>
          l.replace(/（夹角[^、]*、偏差([^、]+)、([^）]+)）/gu, '($1·$2)'));
        return { ...p, body: lines.join('\n'), sourceSuffix };
      }
      if (p.id === 'qizheng-natal') {
        const focusSet = new Set(['命宫', '财帛', '官禄', '夫妻', '妻妾', '福德', '迁移']);
        const lines = sourceLines.map((l) => {
          if (l.startsWith('十二宫主飞宫：')) {
            const kept = l.replace(/^十二宫主飞宫：|。$/g, '').split('；')
              .filter((item) => [...focusSet].some((k) => item.startsWith(k)));
            return `宫主：${kept.join('；')}。`;
          }
          if (l.startsWith('生年（')) return '';
          return l;
        }).filter(Boolean);
        return { ...p, body: lines.join('\n') };
      }
      if (p.id === 'spirits') {
        const lines = sourceLines.filter((l) => !l.startsWith('扩展神煞：'));
        return { ...p, body: lines.join('\n'), sourceSuffix };
      }
      if (p.id === 'qizheng-stem-transforms') {
        const lines = sourceLines
          .filter((l) => l !== `节气年干${branch.first.tenStemTransforms.yearStem}。` && !l.startsWith('节气年干'))
          .map((l) => l.replace(/；对命主为[^；。]*/gu, ''));
        return { ...p, body: lines.join('\n'), sourceSuffix };
      }
      return p;
    };
    const bodyParts = sections.filter(({ id }) => id !== 'theme').map(compactRangePart);
    const branchHeader = `【${data.range.complete ? '区间' : '本页'}分支 ${index + 1}】`;
    const spanSeconds = branch.endIndex - branch.startIndex === 1
      ? `+${branch.startIndex}秒` : `+${branch.startIndex}–${branch.endIndex - 1}秒`;
    if (index === 0) {
      sharedTheme = sections.filter(({ id }) => id === 'theme');
      baseSections = new Map(bodyParts.map((section) => [section.header, section]));
      return [
        promptSection({ id: 'qizheng-range-branch', header: branchHeader, body: `${spanSeconds}。` }),
        ...bodyParts.map((section) => labelBranchSection(section, index)),
        ...(rangeBlock ? [rangeBlock] : []),
      ];
    }

    let hasReplacements = false;
    const sameHeaders: string[] = [];
    const diffBlocks: PromptSection[] = [];
    for (const part of bodyParts) {
      const baseBlock = part.header ? baseSections.get(part.header) : undefined;
      const lines = part.body.split('\n');
      if (part.header && baseBlock) {
        if (baseBlock.body === part.body) {
          sameHeaders.push(part.header.slice(1, -1).replace(/（压平精要）/g, ''));
          continue;
        }
        if (part.id === 'qizheng-aspects' && sameJsonValue(baseDiscreteAspects, discreteAspects(branch.first.aspects))) {
          sameHeaders.push('吊照类同，度数另计');
          continue;
        }
        if (part.id === 'qizheng-stars') {
          const curDiscreteStars = discreteStars(branch.first.stars);
          const curLines = lines;
          const changed = curLines.flatMap((line, i) => {
            if (sameJsonValue(curDiscreteStars[i], baseDiscreteStars[i])) return [];
            const baseBranch = baseChart.stars[i]?.signBranch;
            const curBranch = branch.first.stars[i]?.signBranch;
            const cusp = baseBranch && curBranch && baseBranch !== curBranch ? `（跨${baseBranch}${curBranch}宫界）` : '';
            return [`${line}${cusp}`];
          });
          if (changed.length === 0) {
            sameHeaders.push('十一星落点类别同，度数另计');
          } else {
            diffBlocks.push(labelBranchSection({
              id: part.id,
              header: '【十一星（仅列变化项）】',
              body: `${changed.join('\n')}\n余${Math.max(0, branch.first.stars.length - changed.length)}星同分支1`,
            }, index));
          }
          continue;
        }
        if (
          part.id === 'qizheng-natal'
          || part.id === 'qizheng-stem-transforms'
          || part.id === 'qizheng-patterns'
          || part.id === 'qizheng-balance'
          || part.header === '【流派算法口径核验】'
          || part.header.startsWith('【七政占事专轴·')
        ) {
          const baseLines = baseBlock.body.split('\n');
          const key = (line: string) => part.id === 'qizheng-natal'
            ? line.replace(/出生 [^；。\n]+/u, '出生 _') : line;
          const additions = addedBranchLines(baseLines, lines, key);
          if (additions?.length === 0) {
            sameHeaders.push(part.header.slice(1, -1).replace(/（压平精要）/g, ''));
            continue;
          }
          const patch = additions
            ? '分支1外新增：\n' + additions.join('\n')
            : branchReplacements(baseLines, lines, key);
          if (patch && patch.length < part.body.length) {
            if (!additions) hasReplacements = true;
            diffBlocks.push(labelBranchSection({
              id: part.id,
              header: `【${part.header.slice(1, -1)}（${additions ? '新增' : '替换'}）】`,
              body: patch,
            }, index));
            continue;
          }
        }
      }
      diffBlocks.push(labelBranchSection(part, index));
    }
    const moonPhase = bodyParts.find(part => part.id === 'qizheng-natal')?.body.split('\n').find(line => line.startsWith('月相：'));
    const moonNote = moonPhase && !diffBlocks.some(part => part.body.includes(moonPhase)) ? moonPhase + '。' : '';
    const replacementNote = hasReplacements ? '替换分支1对应行句，余同。' : '';
    const missingNote = absentBranchHeaders(baseSections.keys(), bodyParts);
    const sameNote = sameHeaders.length
      ? `已折同分支1（${sameHeaders.join('、')}）:`
      : '';
    // 正文去重时忽略出生行的时刻，因此必须在各分支另列自己的首秒。
    // 秒数从原区间起点算，不能以页首或前一分支为原点。
    const { localDateTime, timezone: offset } = branch.first.basis;
    const sameDay = localDateTime.slice(0, 10) === baseChart.basis.localDateTime.slice(0, 10);
    const time = sameDay ? localDateTime.slice(11) : localDateTime.replace('T', ' ');
    const zoneChange = offset === baseChart.basis.timezone ? '' : ` UTC${offset >= 0 ? '+' : ''}${offset}`;
    return [
      promptSection({ id: 'qizheng-range-branch', header: branchHeader, body: `${spanSeconds}，首秒${time}${zoneChange}。${moonNote}${missingNote}${replacementNote}${sameNote}` }),
      ...diffBlocks,
      ...(rangeBlock ? [rangeBlock] : []),
    ];
  });
  const diffSummary = data.branches.length > 1
    ? (() => {
        const branchLines = data.branches.map((branch, idx) => {
          const f = branch.first;
          const mingBranch = f.twelvePalaces[0]?.signBranch ?? String(f.mingGong);
          const shenBranch = f.twelvePalaces.find((palace) => palace.signIndex === f.shenGong)?.signBranch ?? String(f.shenGong);
          const moon = f.stars.find((s) => s.name === '太阴');
          return `分支${idx + 1}(${branch.startIndex}–${branch.endIndex - 1}秒):命宫${mingBranch}、身宫${shenBranch}、命主${f.mingZhu}、度主${f.mingDu.duZhu}${moon ? `、太阴在${moon.signBranch}宫${moon.palace}` : ''}`;
        });
        const sameMing = new Set(data.branches.map((b) => b.first.mingGong)).size === 1;
        const limitConclusion = sameMing
          ? '命宫相同，百岁定式大限同起宫；实测洞微大限仍看命度，小限仍按各分支出生时点换岁。'
          : '命宫切宫，大小限起宫不同。';
        return `【分支差异速览】\n${branchLines.join('\n')}\n${limitConclusion}`;
      })()
    : '';
  const digestLines = digestAstrologyRange(data as unknown as DigestRecord);
  const digest = digestLines.length ? [promptSection({ id: 'situation', header: promptSectionHeader('situation'), body: digestLines.join('\n') })] : [];
  const effectiveTopic = chosen?.topicId ?? 'general';
  const effectiveScope = chosen?.scope ?? (data.branches[0]?.first.flowing ? 'full' : 'natal');
  const includeTailTheme = effectiveTopic !== 'general' || Boolean(chosen?.subtopicId) || effectiveScope !== 'natal';
  return createPromptDocument([
    promptSection({ id: 'qizheng-range', header: promptSectionHeader('qizheng-range'), body: rangeBody }),
    ...digest,
    ...parsePromptSections(diffSummary),
    ...parsePromptSections(meanings),
    ...parsePromptSections(classics),
    ...branchSections,
    ...(includeTailTheme ? sharedTheme : []),
  ], question);
}

export function renderQizhengRange(...args: Parameters<typeof buildQizhengRangePromptDocument>) {
  return documentPrompt(buildQizhengRangePromptDocument(...args));
}
