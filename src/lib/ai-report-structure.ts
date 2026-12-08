export interface AiReportSection {
  index: number;
  number: string;
  title: string;
  body: string;
  isLead?: boolean;
}

export interface ParsedAiReport {
  reportTitle?: string;
  summary: string;
  sections: AiReportSection[];
  fallbackBody: string;
  charCount: number;
}

interface HeadingCandidate {
  lineIndex: number;
  level: 1 | 2 | 3;
  rawLine: string;
  title: string;
  inlineBody: string;
}

const MAX_RENDERED_SECTIONS = 12;
const FENCE_RE = /^(\s*)(`{3,}|~{3,})(.*)$/;
const MD_HEADING_RE = /^\s*(#{1,3})\s+(.+?)\s*#*\s*$/;
const BRACKET_HEADING_RE = /^\s*【([^】\n]{1,28})】\s*(?:[：:]\s*)?(.*)$/;
const CIRCLED_HEADING_RE =
  /^\s*(?:\*\*|__)?([①②③④⑤⑥⑦⑧⑨⑩]\s*[^：:\n。！？?!；;*]{1,24}?)(?:\s*[：:]\s*(?:\*\*|__)?\s*(.*)|(?:\*\*|__)\s*[：:]\s*(.*)|(?:\*\*|__)?\s*)$/;
const NUM_BOLD_HEADING_RE =
  /^\s*\d+[、.．]\s*(?:\*\*|__)([^：:\n。！？?!；;*]{2,22}?)(?:[：:]?(?:\*\*|__))\s*(?:[：:]\s*(.*))?$/;
const BOLD_COLON_HEADING_RE =
  /^\s*(?:\*\*|__)(?:[一二三四五六七八九十]+[、.．]|第[一二三四五六七八九十\d]+[部分节章点]|\d+[、.．])?\s*([^：:\n。！？?!；;*]{2,22}?)(?:[：:]\s*(?:\*\*|__)\s*(.+)|(?:\*\*|__)\s*[：:]\s*(.+))$/;
const BOLD_INDEXED_STANDALONE_RE =
  /^\s*(?:\*\*|__)(?:[一二三四五六七八九十]+[、.．]|第[一二三四五六七八九十\d]+[部分节章点]|\d+[、.．])\s*([^：:\n。！？?!；;*]{1,24}?)[：:]?(?:\*\*|__)\s*$/;
const CN_INDEXED_HEADING_RE =
  /^\s*[一二三四五六七八九十]+[、.．]\s*([^：:\n。！？?!；;]{2,20}?)(?:\s*[：:]\s*(.*))?$/;
const LEAD_TITLE_RE = /^(?:核心结论|总体结论|总论|结论|一句话结论|总体判断|核心判断|摘要|总评)/;
const BLOCKQUOTE_LINE_RE = /^\s*>\s?(.*)$/;

export function cleanSectionTitle(raw: string): string {
  const trimmed = raw.trim();
  const cleaned = trimmed
    .replace(/^(?:\*\*|__)+|(?:\*\*|__)+$/g, '')
    .replace(/^【+|】+$/g, '')
    .replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, '')
    .replace(/^(?:第[一二三四五六七八九十\d]+[部分节章点]|[一二三四五六七八九十]+[、.．]|\d+[、.．])\s*/, '')
    .replace(/[：:]\s*$/, '')
    .replace(/^(?:\*\*|__)+|(?:\*\*|__)+$/g, '')
    .trim();
  return cleaned || trimmed;
}

function cleanInlineBody(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/^(?:\*\*|__)\s*(?=\S)/, '').trim();
}

function computeTopLevelLines(lines: readonly string[]): boolean[] {
  const topLevel = new Array<boolean>(lines.length).fill(false);
  let activeFence: { char: string; length: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(FENCE_RE);
    if (fence) {
      const marker = fence[2];
      const info = fence[3].trim();
      if (!activeFence) {
        activeFence = { char: marker[0], length: marker.length };
      } else if (marker[0] === activeFence.char && marker.length >= activeFence.length && !info) {
        activeFence = null;
      }
      continue;
    }
    if (!activeFence) topLevel[i] = true;
  }
  return topLevel;
}

function extractTier1Candidates(lines: readonly string[], topLevel: readonly boolean[]): {
  reportTitle?: string;
  candidates: HeadingCandidate[];
} {
  const rawMd: HeadingCandidate[] = [];
  const other: HeadingCandidate[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (!topLevel[i]) continue;
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    const md = line.match(MD_HEADING_RE);
    if (md) {
      rawMd.push({
        lineIndex: i,
        level: Math.min(md[1].length, 3) as 1 | 2 | 3,
        rawLine: line,
        title: cleanSectionTitle(md[2]),
        inlineBody: '',
      });
      continue;
    }

    const bracket = line.match(BRACKET_HEADING_RE);
    if (bracket) {
      other.push({
        lineIndex: i,
        level: 2,
        rawLine: line,
        title: cleanSectionTitle(bracket[1]),
        inlineBody: cleanInlineBody(bracket[2]),
      });
      continue;
    }

    const circled = line.match(CIRCLED_HEADING_RE);
    if (circled) {
      const inlineBody = cleanInlineBody(circled[2] ?? circled[3]);
      if (inlineBody || (trimmed.length <= 30 && !/[。！？?!；;]/.test(trimmed))) {
        other.push({
          lineIndex: i,
          level: 2,
          rawLine: line,
          title: cleanSectionTitle(circled[1]),
          inlineBody,
        });
      }
    }
  }

  let reportTitle: string | undefined;
  let mdFiltered = rawMd;
  const h1List = rawMd.filter((item) => item.level === 1);
  const firstNonEmptyIdx = lines.findIndex((line) => line.trim().length > 0);
  if (h1List.length === 1 && h1List[0].lineIndex === firstNonEmptyIdx) {
    const hasTrailingContent = lines.slice(firstNonEmptyIdx + 1).some((line) => line.trim().length > 0);
    if (hasTrailingContent) {
      reportTitle = h1List[0].title;
      mdFiltered = rawMd.filter((item) => item !== h1List[0]);
    }
  }

  const h2Count = mdFiltered.filter((item) => item.level === 2).length;
  const effectiveMd = h2Count >= 2 ? mdFiltered.filter((item) => item.level !== 3) : mdFiltered;

  const candidates = [...effectiveMd, ...other]
    .filter((item) => item.title.length > 0)
    .sort((a, b) => a.lineIndex - b.lineIndex);

  return { reportTitle, candidates };
}

function extractTier2Candidates(lines: readonly string[], topLevel: readonly boolean[]): HeadingCandidate[] {
  const candidates: HeadingCandidate[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!topLevel[i]) continue;
    const line = lines[i];
    if (!line.trim()) continue;

    const numBold = line.match(NUM_BOLD_HEADING_RE);
    if (numBold) {
      candidates.push({
        lineIndex: i,
        level: 2,
        rawLine: line,
        title: cleanSectionTitle(numBold[1]),
        inlineBody: cleanInlineBody(numBold[2]),
      });
      continue;
    }

    const boldColon = line.match(BOLD_COLON_HEADING_RE);
    if (boldColon) {
      candidates.push({
        lineIndex: i,
        level: 2,
        rawLine: line,
        title: cleanSectionTitle(boldColon[1]),
        inlineBody: cleanInlineBody(boldColon[2] ?? boldColon[3]),
      });
      continue;
    }

    const boldStandalone = line.match(BOLD_INDEXED_STANDALONE_RE);
    if (boldStandalone) {
      candidates.push({
        lineIndex: i,
        level: 2,
        rawLine: line,
        title: cleanSectionTitle(boldStandalone[1]),
        inlineBody: '',
      });
      continue;
    }

    const cnIndexed = line.match(CN_INDEXED_HEADING_RE);
    if (cnIndexed) {
      const inlineBody = cleanInlineBody(cnIndexed[2]);
      if (inlineBody || !/[。！？?!；;]/.test(line)) {
        candidates.push({
          lineIndex: i,
          level: 2,
          rawLine: line,
          title: cleanSectionTitle(cnIndexed[1]),
          inlineBody,
        });
      }
    }
  }
  return candidates.filter((item) => item.title.length > 0);
}

function splitLeadingBlockquote(text: string): { quote: string; rest: string } {
  const lines = text.split('\n');
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start++;
  if (start >= lines.length || !BLOCKQUOTE_LINE_RE.test(lines[start])) {
    return { quote: '', rest: text.trim() };
  }
  const quoteLines: string[] = [];
  let cursor = start;
  while (cursor < lines.length) {
    const match = lines[cursor].match(BLOCKQUOTE_LINE_RE);
    if (!match) break;
    quoteLines.push(match[1]);
    cursor++;
  }
  return {
    quote: quoteLines.join('\n').trim(),
    rest: lines.slice(cursor).join('\n').trim(),
  };
}

function capSections(sections: AiReportSection[], rawLinesMap: readonly string[]): AiReportSection[] {
  if (sections.length <= MAX_RENDERED_SECTIONS) return sections;
  const head = sections.slice(0, MAX_RENDERED_SECTIONS - 1);
  const tail = sections.slice(MAX_RENDERED_SECTIONS - 1);
  const mergedBody = tail
    .map((sec, idx) => (idx === 0 ? sec.body : `### ${sec.title}\n\n${sec.body}`.trim()))
    .filter(Boolean)
    .join('\n\n');
  const last = {
    ...tail[0],
    index: head.length,
    number: String(head.length + 1).padStart(2, '0'),
    body: mergedBody || rawLinesMap.join('\n'),
  };
  return [...head, last];
}

export function parseAiReport(content: string): ParsedAiReport {
  const normalized = content.replace(/\r\n?/g, '\n');
  const charCount = normalized.replace(/\s+/g, '').length;
  if (!normalized.trim()) {
    return { summary: '', sections: [], fallbackBody: '', charCount: 0 };
  }

  const lines = normalized.split('\n');
  const topLevel = computeTopLevelLines(lines);
  const tier1 = extractTier1Candidates(lines, topLevel);

  let chosen = tier1.candidates;
  if (tier1.candidates.length < 2) {
    const tier2 = extractTier2Candidates(lines, topLevel);
    if (tier2.length >= 2) chosen = tier2;
  }

  const bodyStartLine = tier1.reportTitle !== undefined
    ? (lines.findIndex((line) => line.trim().length > 0) + 1)
    : 0;

  if (chosen.length === 0) {
    const remaining = lines.slice(bodyStartLine).join('\n').trim();
    const { quote, rest } = splitLeadingBlockquote(remaining);
    if (quote) {
      return {
        ...(tier1.reportTitle ? { reportTitle: tier1.reportTitle } : {}),
        summary: quote,
        sections: [],
        fallbackBody: rest,
        charCount,
      };
    }
    const paragraphs = remaining.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    if (paragraphs.length >= 2 && paragraphs[0].length <= 240 && charCount >= 80) {
      return {
        ...(tier1.reportTitle ? { reportTitle: tier1.reportTitle } : {}),
        summary: paragraphs[0],
        sections: [],
        fallbackBody: paragraphs.slice(1).join('\n\n'),
        charCount,
      };
    }
    return {
      ...(tier1.reportTitle ? { reportTitle: tier1.reportTitle } : {}),
      summary: '',
      sections: [],
      fallbackBody: remaining,
      charCount,
    };
  }

  const preamble = lines.slice(bodyStartLine, chosen[0].lineIndex).join('\n').trim();
  let summary = '';
  const extraLeadSections: Array<{ title: string; body: string }> = [];

  if (preamble) {
    const { quote, rest } = splitLeadingBlockquote(preamble);
    if (quote) {
      summary = quote;
      if (rest) {
        if (rest.length <= 180) summary = `${summary}\n\n${rest}`;
        else extraLeadSections.push({ title: '概览', body: rest });
      }
    } else if (preamble.length <= 260) {
      summary = preamble;
    } else {
      const paragraphs = preamble.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
      if (paragraphs.length >= 2 && paragraphs[0].length <= 220) {
        summary = paragraphs[0];
        extraLeadSections.push({ title: '概览', body: paragraphs.slice(1).join('\n\n') });
      } else {
        extraLeadSections.push({ title: '概览', body: preamble });
      }
    }
  }

  const rawSections: AiReportSection[] = [];
  for (const extra of extraLeadSections) {
    rawSections.push({
      index: rawSections.length,
      number: String(rawSections.length + 1).padStart(2, '0'),
      title: extra.title,
      body: extra.body,
    });
  }

  for (let i = 0; i < chosen.length; i++) {
    const current = chosen[i];
    const nextLine = i + 1 < chosen.length ? chosen[i + 1].lineIndex : lines.length;
    const chunk = lines.slice(current.lineIndex + 1, nextLine).join('\n').trim();
    const combinedBody = [current.inlineBody, chunk].filter(Boolean).join('\n\n').trim();
    rawSections.push({
      index: rawSections.length,
      number: String(rawSections.length + 1).padStart(2, '0'),
      title: current.title,
      body: combinedBody,
    });
  }

  const capped = capSections(rawSections, lines);
  if (!summary && capped.length > 0 && LEAD_TITLE_RE.test(capped[0].title)) {
    capped[0] = { ...capped[0], isLead: true };
  }

  return {
    ...(tier1.reportTitle ? { reportTitle: tier1.reportTitle } : {}),
    summary,
    sections: capped,
    fallbackBody: '',
    charCount,
  };
}
