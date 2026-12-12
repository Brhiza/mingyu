import { asRec, asStr, field, records } from './read-chart';
import tables from './data/evidence-tables.json';
import { locateBaziFortune } from '../bazi/fortune';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { type HecanComputedEntry, type HecanSystemId } from './meta';
import { compileHeaders, extractHumanDesignDepth, extractQizhengDepth, extractSuyaoDepth, extractVedicDepth, joinHecanAnchors, namedBlock, splitTopHeadingBlocks } from './depth-extractors';

const WRAPPER_HEADER_RE = new RegExp(tables.WRAPPER_HEADER_RE, 'u');
const SYSTEM_ROOT_REMAP: Record<HecanSystemId, RegExp> = compileHeaders(tables.SYSTEM_ROOT_REMAP);
const SYSTEM_ROOT_LABEL: Record<HecanSystemId, string> = tables.SYSTEM_ROOT_LABEL;
const timingHeadings: Readonly<Partial<Record<HecanSystemId, RegExp>>> = compileHeaders(tables.timingHeadings);

export function extractCleanSystemPromptBody(
  systemId: HecanSystemId,
  rawPromptText: string,
): string {
  if (!rawPromptText.trim()) return '';
  const blocks = splitTopHeadingBlocks(rawPromptText);
  const rootRe = SYSTEM_ROOT_REMAP[systemId];
  const rootLabel = SYSTEM_ROOT_LABEL[systemId];
  const outParts: string[] = [];

  for (const block of blocks) {
    const header = block.header;
    const body = block.body;

    if (!header) {
      if (body) outParts.push(body);
      continue;
    }
    if (WRAPPER_HEADER_RE.test(header)) continue;

    if (rootRe.test(header)) {
      if (body) outParts.push(`${rootLabel}${body}`);
      continue;
    }

    if (!body) continue;
    const innerTitle = header.startsWith('【') && header.endsWith('】') ? header.slice(1, -1).trim() : header.trim();
    outParts.push(`▸ ${innerTitle}：\n${body}`);
  }

  return outParts.join('\n\n').trim();
}

export function extractNamedPromptBlock(rawPromptText: string, headerRe: RegExp): string {
  return rawPromptText ? namedBlock(splitTopHeadingBlocks(rawPromptText), headerRe) : '';
}

function compactTimingFromPrompt(systemId: HecanSystemId, text: string) {
  const heading = timingHeadings[systemId];
  const block = heading && extractNamedPromptBlock(text, heading);
  return block ? block.split('\n').slice(0, 2).join('｜') : null;
}

export function extractCompactTimingLine(
  systemId: HecanSystemId,
  entry: HecanComputedEntry,
): string | null {
  const data = asRec(entry.result.data);
  const promptTiming = () => compactTimingFromPrompt(systemId, entry.result.prompt?.text ?? '');

  if (systemId === 'bazi') {
    let located = asRec(data?.located) as ReturnType<typeof locateBaziFortune> | undefined;
    if (!located && data?.chart && data?.fortune) {
      const rawRef = asStr(entry.payload?.referenceTime) || asStr(entry.result.currentTime);
      const parsed = rawRef ? parseIsoTimestamp(rawRef) : NaN;
      const aligned = Number.isFinite(parsed) ? Math.floor(parsed / 1000) * 1000 : NaN;
      const fortune = data.fortune as Parameters<typeof locateBaziFortune>[1];
      if (Number.isFinite(aligned) && aligned >= fortune.birthTimestamp) {
        try {
          located = locateBaziFortune(
            data.chart as Parameters<typeof locateBaziFortune>[0],
            fortune,
            aligned,
          ) as unknown as Record<string, unknown> & ReturnType<typeof locateBaziFortune>;
        } catch {
          located = undefined;
        }
      }
    }
    if (located) {
      const { cycle, year } = located;
      const cycleLabel = cycle ? `大运${cycle.ganZhi}（${cycle.pillar.tenGod}）` : '童限';
      return `${cycleLabel} · 流年${year.ganZhi}（${year.tenGod}）`;
    }
    const baziBlock = extractNamedPromptBlock(
      entry.result.prompt?.text ?? '',
      /^【(?:指定时刻岁运|岁运动态与格局引动（压平精要）)】$/u,
    );
    return baziBlock ? baziBlock.split('\n').slice(0, 2).join('｜') : null;
  }

  if (systemId === 'ziwei') {
    const ref = asRec(data?.reference);
    const layers = asRec(ref?.layers);
    if (!layers) return null;
    return ([['大限', layers.decadal], ['流年', layers.yearly]] as const).flatMap(([label, value]) => {
      const layer = asRec(value);
      if (!layer) return [];
      const mutations = records(layer.mutagenPlacements)
        .map((m) => `${asStr(m?.star)}化${asStr(m?.mutagen)}→${asStr(m?.natalPalace)}`).join('、');
      return [`${label}${asStr(layer.heavenlyStem)}${asStr(layer.earthlyBranch)}（${mutations || '四化见下'}）`];
    }).join('；') || null;
  }

  if (systemId === 'qizheng') return extractQizhengDepth(data).limit || promptTiming();

  if (systemId === 'vedic') {
    const active = asRec(field(data?.dashas, 'active'));
    const vim = asRec(active?.vimshottari);
    const dasha = [vim?.maha, vim?.antar, vim?.pratyantar, vim?.sookshma].map(asStr).filter(Boolean).join(' / ');
    const { transit } = extractVedicDepth(data);
    if (dasha || transit) return joinHecanAnchors(dasha && `Vimshottari ${dasha}`, transit);
    return promptTiming();
  }

  if (systemId === 'suyao') return extractSuyaoDepth(data).timing || null;
  if (systemId === 'human-design') {
    const { returns, transit } = extractHumanDesignDepth(data);
    return (transit || returns) || null;
  }

  return promptTiming();
}
