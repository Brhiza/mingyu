import { buildAstrolabeCompactProfection } from '../astrolabe/compact-fortune';
import { buildLightweightOuterTransitSection } from '../astrolabe/compact-transit';
import { extractNamedPromptBlock } from '../hecan/evidence';
import { extractCompactTimingLine } from '../hecan/timing-evidence';
import type { HecanComputedEntry, HecanSystemId } from '../hecan/meta';
import { mingluBaziTiming, type MingluComputed } from './chart-cache';

function appendToBalancedYearTokens(
  text: string,
  buildExtra: (yearBranch: string, segment: string) => string[],
): string {
  const headRe = /\b20\d{2}[甲乙丙丁戊己庚辛壬癸]([子丑寅卯辰巳午未申酉戌亥])\(/g;
  let out = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = headRe.exec(text)) !== null) {
    const start = match.index;
    const openIdx = headRe.lastIndex - 1;
    let depth = 0;
    let closeIdx = -1;
    for (let i = openIdx; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx < 0) continue;
    const seg = text.slice(start, closeIdx + 1);
    const extra = buildExtra(match[1]!, seg);
    out += text.slice(lastIndex, start);
    out += extra.length ? `${seg.slice(0, -1)}·${extra.join('/')})` : seg;
    lastIndex = closeIdx + 1;
    headRe.lastIndex = closeIdx + 1;
  }
  return out + text.slice(lastIndex);
}

function readLabeledSection(block: string, prefix: string): string {
  const lines = block.split('\n');
  const idx = lines.findIndex((line) => line.startsWith(prefix));
  if (idx < 0) return '';
  const first = lines[idx]!.slice(prefix.length).trim();
  if (first) return `${prefix}${first}`;
  const bullets: string[] = [];
  for (let i = idx + 1; i < lines.length; i += 1) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) break;
    if (/^- /u.test(trimmed)) {
      bullets.push(trimmed.slice(2).trim());
      continue;
    }
    break;
  }
  return bullets.length ? `${prefix}${bullets.join('｜')}` : '';
}

function pickCurrentStep(labeledLine: string): string {
  return labeledLine
    .replace(/^[^：]+：/, '')
    .split('｜')
    .find((item) => item.includes('·当前')) ?? '';
}

function trimCompactYears(labeledLine: string, question: string, maxDefault = 3): string {
  if (!labeledLine.startsWith('流年：') && !labeledLine.startsWith('小限年运：')) return labeledLine;
  const colonIdx = labeledLine.indexOf('：');
  const prefix = labeledLine.slice(0, colonIdx + 1);
  const items = labeledLine.slice(colonIdx + 1).split('｜').filter(Boolean);
  if (items.length <= maxDefault || /(?:五年|十年|长期)/u.test(question)) {
    return labeledLine;
  }
  const firstYearMatch = /((?:19|20)\d{2})/u.exec(items[0] ?? '');
  const firstItemYear = firstYearMatch ? Number(firstYearMatch[1]) : NaN;
  const tailItems = items.slice(maxDefault);
  const mentionedBeyondWindow = Array.from(question.matchAll(/(?<!\d)((?:19|20)\d{2})(?!\d)/gu), (m) => m[1]!)
    .some((yearText) =>
      tailItems.some((item) => item.includes(yearText))
      || (Number.isFinite(firstItemYear) && Number(yearText) >= firstItemYear + maxDefault));
  if (mentionedBeyondWindow) {
    return labeledLine;
  }
  return `${prefix}${items.slice(0, maxDefault).join('｜')}`;
}

function formatBaziDigest(computed: MingluComputed, question: string, isMinor: boolean): string {
  const baziBlock = mingluBaziTiming(computed, question)
    || extractNamedPromptBlock(computed.baziResult.prompt.text, /^【(?:岁运动态与格局引动（压平精要）|指定时刻岁运)】$/u);
  if (!baziBlock) return '';

  const bzExactChart = computed.baziResult.data.chart;
  const dayBranchLabel = isMinor ? '人际位' : '夫妻宫';
  const annotateBaziTiming = (text: string) => {
    if (!text || !bzExactChart) return text;
    let out = text.replace(/冲日支/g, `冲日支(${dayBranchLabel}${bzExactChart.pillars.day.zhi})`);
    out = out.replace(/干合月(?![^\n·)]*合(?:正|偏|比|劫|食|伤|七))/g,
      `干合月${bzExactChart.pillars.month.gan}(合${bzExactChart.pillars.month.tenGod})`);
    return out;
  };

  const baziCur = annotateBaziTiming(pickCurrentStep(readLabeledSection(baziBlock, '大运：')));
  const baziYears = annotateBaziTiming(trimCompactYears(readLabeledSection(baziBlock, '流年：'), question));
  if (baziCur || baziYears) {
    const joined = [baziCur && `当前大运${baziCur}`, baziYears].filter(Boolean).join('｜');
    if (joined.length > 260 && baziCur && baziYears) {
      if (baziYears.length > 360 && baziYears.startsWith('流年：')) {
        const items = baziYears.slice(3).split('｜').filter(Boolean);
        if (items.length > 1) {
          return `当前大运${baziCur}\n  - 流年：${items[0]}\n${items.slice(1).map((item) => `  - ${item}`).join('\n')}`;
        }
      }
      return `当前大运${baziCur}\n  - ${baziYears}`;
    }
    return joined;
  }

  // Fallback for no-gender BaZi where fortune cycles are omitted.
  const firstLines = baziBlock
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^【/.test(line))
    .slice(0, 2);
  return annotateBaziTiming(firstLines.join('｜'));
}

function formatZiweiDigest(computed: MingluComputed, question: string, isMinor: boolean): string {
  const ziweiRaw = computed.ziweiResult?.prompt.text ?? '';
  if (!ziweiRaw) return '';
  const ziweiBlock = extractNamedPromptBlock(ziweiRaw, /^【运限动态与流年四化（压平精要）】$/u);
  if (!ziweiBlock) return '';
  const ziweiCur = pickCurrentStep(readLabeledSection(ziweiBlock, '大限：'));
  const rawZiweiYears = trimCompactYears(readLabeledSection(ziweiBlock, '流年：'), question);
  const zwPalaces = computed.ziweiResult && !('unknown' in computed.ziweiResult.data)
    ? computed.ziweiResult.data.natal.palaces
    : undefined;
  const wantMarriageOverlay = !isMinor && /(?:婚|感情|伴侣|配偶)/u.test(question);
  const wantTravelOverlay = /(?:出海|海外|跨国|迁移)/u.test(question);
  const ziweiYears = rawZiweiYears && zwPalaces && (wantMarriageOverlay || wantTravelOverlay)
    ? appendToBalancedYearTokens(rawZiweiYears, (br, seg) => {
        const yPal = zwPalaces.find((p) => p.earthlyBranch === br);
        if (!yPal) return [];
        const spousePal = zwPalaces[(yPal.index + 10) % 12];
        const qianPal = zwPalaces[(yPal.index + 6) % 12];
        const extra: string[] = [];
        if (wantMarriageOverlay && spousePal && !seg.includes('流夫本')) {
          const sStars = spousePal.majorStars.map((s) => `${s.name}${s.mutagen ? `·${s.mutagen}` : ''}`).join('·') || '空宫';
          extra.push(`流夫本${spousePal.name}[${sStars}]`);
        }
        if (wantTravelOverlay && qianPal && !seg.includes('流迁本')) {
          const qStars = qianPal.majorStars.map((s) => `${s.name}${s.mutagen ? `·${s.mutagen}` : ''}`).join('·') || '空宫';
          extra.push(`流迁本${qianPal.name}[${qStars}]`);
        }
        return extra;
      })
    : rawZiweiYears;
  const joined = [ziweiCur && `当前大限${ziweiCur}`, ziweiYears].filter(Boolean).join('｜');
  if (joined.length > 260 && ziweiYears.startsWith('流年：')) {
    const items = ziweiYears.slice(3).split('｜').filter(Boolean);
    if (items.length > 1) {
      const head = [ziweiCur && `当前大限${ziweiCur}`, `流年：${items[0]}`].filter(Boolean).join('｜');
      return `${head}\n${items.slice(1).map((item) => `  - ${item}`).join('\n')}`;
    }
  }
  return joined;
}

function formatAstrolabeDigest(computed: MingluComputed, question: string): string {
  const result = computed.astrolabeResult;
  if (!result) return '';
  const { currentTime: referenceTime } = computed.subsystemSources;
  let astroBlock: string;
  let transitBlock: string;
  if ((question !== computed.baziQuestion || !result.data.flow) && referenceTime) {
    const autoTransitSection = buildLightweightOuterTransitSection(
      result.data, question, referenceTime, computed.timingMode, Boolean(result.data.flow),
    );
    astroBlock = buildAstrolabeCompactProfection(
      result.data,
      question,
      referenceTime,
      computed.timingMode,
      Boolean(autoTransitSection),
    );
    transitBlock = autoTransitSection.replace(/^【(?:推运参考|多年度外行星过境扫描)】\n?/u, '');
  } else {
    astroBlock = extractNamedPromptBlock(result.prompt.text, /^【小限与年运窗口（压平精要）】$/u);
    // 显式推运的「推运参考」只含时间，不是过境事件。
    transitBlock = extractNamedPromptBlock(result.prompt.text, result.data.flow
      ? /^【多年度外行星过境扫描】$/u : /^【推运参考】$/u);
  }

  const astroYears = trimCompactYears(readLabeledSection(astroBlock, '小限年运：'), question);
  const astroCur = readLabeledSection(astroBlock, '当前年主：')
    .replace(/；轻量外行星行运见【推运参考】/gu, '')
    .replace(/\(对应四分仪[^)]+\)/gu, '')
    .replace(/（整宫制第\d+宫\(([^)]+)\)，([^）]+)）/gu, '($1·$2)')
    .replace(/（每年\d{2}-\d{2}换限）/gu, '')
    .replace(/，勿混四分仪本命宫·自我·上升/gu, '');
  const explicitTargets = astroBlock.split('\n').filter(line =>
    /^(?:推运目标：.*小限（出生地当地时间）|\d+岁年主：|指定\d+个有效时段)/u.test(line.trim()));
  const astroTargetYearLine = astroBlock
    .split('\n')
    .filter((line) => /^(?:生日切换|推运目标(?:：|年主：)|\d{4}年(?:目标|生日后)年主|生日前年主)/u.test(line.trim()))
    .slice(0, 3)
    .map((line) => line.replace(/；轻量外行星行运见【推运参考】/gu, ''))
    .join('；');
  const transitItems: string[] = [];
  for (const rawLine of transitBlock.split('\n')) {
    const line = rawLine.trim();
    if (!line || /^【/.test(line)) continue;
    for (const part of line.split('；')) {
      const item = part.trim();
      if (!item || item.startsWith('当期外行星落座')) continue;
      const cleaned = item.replace(/^近\S*重点过境触发：/u, '');
      if (cleaned) transitItems.push(cleaned);
    }
  }
  const cappedTransits = transitItems.slice(0, 3);
  const solarReturnUtc = result.data.flow?.solarReturn?.status === 'calculated'
    ? result.data.flow.solarReturn.previousUtcDateTime
    : null;
  const solarReturn = solarReturnUtc ? `太阳返照：${solarReturnUtc.slice(0, 10)}（UTC）` : '';
  const firdaria = result.data.input.flow?.firdariaSchool ? '' : result.data.flow?.firdaria?.summaryText;
  const head = explicitTargets.length ? explicitTargets.join('\n  - ')
    : [astroYears, astroCur, astroTargetYearLine].filter(Boolean).join('｜');
  const wrappedHead = head.length > 240 && astroYears && astroCur
    ? `${astroYears}\n  - ${[astroCur, astroTargetYearLine].filter(Boolean).join('｜')}`
    : head;
  if (!wrappedHead && !solarReturn && !cappedTransits.length && !firdaria) return '';
  return [
    wrappedHead,
    firdaria ? `  - ${firdaria}` : '',
    solarReturn ? `  - ${solarReturn}` : '',
    ...cappedTransits.map((item) => `  - 过境：${item}`),
  ].filter(Boolean).join('\n');
}

export function buildCompactTimingText(
  computed: MingluComputed,
  question: string,
  detailMode: 'compact' | 'full',
  topic: string,
  isMinor: boolean,
): string {
  const wantCompactTiming = computed.timingMode !== 'natal' && detailMode !== 'full' && (
    topic === 'timing'
    || /\b20\d{2}\b|(?:未来|几年|今年|明年|近期|流年|运势|节奏|时机|规划|窗口|何时|几时|什么时候|大运|大限|小限)/u.test(question)
  );
  if (!wantCompactTiming) return '';

  const baziTimingLine = formatBaziDigest(computed, question, isMinor);
  const ziweiTimingLine = formatZiweiDigest(computed, question, isMinor);
  const astroTimingLine = formatAstrolabeDigest(computed, question);
  const hecanTiming = (id: HecanSystemId, result: { data: unknown; prompt: { text: string } } | null | undefined) => {
    if (!result) return '';
    const entry: HecanComputedEntry = {
      systemId: id,
      payload: result.data && typeof result.data === 'object' && 'input' in result.data && typeof (result.data as { input?: unknown }).input === 'object'
        ? { ...((result.data as { input?: Record<string, unknown> }).input ?? {}) }
        : {},
      result,
    };
    return extractCompactTimingLine(id, entry) ?? '';
  };
  const qizhengTimingLine = hecanTiming('qizheng', computed.qizhengResult);
  const vedicTimingLine = hecanTiming('vedic', computed.vedicResult);
  const suyaoTimingLine = hecanTiming('suyao', computed.suyaoResult);
  const hdTimingLine = hecanTiming('human-design', computed.humanDesignResult);
  const qimenTimingLine = computed.qimenLifetimeResult
    ? (() => {
        const qd = computed.qimenLifetimeResult.data as { stages?: Array<{ title?: string; startTimestamp?: number; endTimestamp?: number }> };
        const refMs = Date.parse(computed.subsystemSources.timingReference ?? computed.subsystemSources.currentTime ?? '');
        const stage = Number.isFinite(refMs)
          ? qd.stages?.find((s) => (s.startTimestamp ?? -Infinity) <= refMs && refMs < (s.endTimestamp ?? Infinity))
          : qd.stages?.[0];
        return stage?.title ? `${stage.title}` : (qd.stages?.length ? `终身局分${qd.stages.length}阶段` : '');
      })()
    : '';
  const mayaTimingLine = computed.mayaResult
    ? (() => {
        const md = computed.mayaResult.data as {
          personalYear?: { fullName?: string; kin?: number };
          castle?: { nameZh?: string; themeZh?: string };
        };
        const py = md.personalYear?.fullName ? `个人流年${md.personalYear.fullName}` : '';
        const cs = md.castle?.nameZh ? `${md.castle.nameZh}` : '';
        return [py, cs].filter(Boolean).join('｜');
      })()
    : '';

  const lines = [
    baziTimingLine ? `- 八字（独立）：${baziTimingLine}` : '',
    ziweiTimingLine ? `- 紫微（独立）：${ziweiTimingLine}` : '',
    astroTimingLine ? `- 西洋星盘（独立）：${astroTimingLine}` : '',
    qizhengTimingLine ? `- 七政四余（独立）：${qizhengTimingLine}` : '',
    qimenTimingLine ? `- 奇门终身局（独立）：${qimenTimingLine}` : '',
    vedicTimingLine ? `- 印度占星（独立）：${vedicTimingLine}` : '',
    suyaoTimingLine ? `- 宿曜占星（独立）：${suyaoTimingLine}` : '',
    hdTimingLine ? `- 人类图（独立）：${hdTimingLine}` : '',
    mayaTimingLine ? `- 玛雅历（独立）：${mayaTimingLine}` : '',
  ].filter(Boolean);
  if (!lines.length) return '';
  return `【近期动态窗口（各体系独立，不跨盘合分）】\n${lines.join('\n')}`;
}
