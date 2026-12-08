import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../systems/shared/fixed-offset-time';

/** 将 UTC ISO 时间戳转为东八区（北京时间）可读时间串。 */
export function beijingTimestamp(iso: string): string {
  const local = formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(iso))).replace('T', ' ');
  const fraction = /\.(\d+)Z$/.exec(iso)?.[1];
  return fraction && /[1-9]/.test(fraction) ? `${local}.${fraction}` : local;
}

/** 将同一天或跨日 UTC 区间格式化为东八区紧凑时段窗口（HH:mm–HH:mm）。 */
export function beijingWindowHm(startIso: string, endIso: string): string | null {
  if (!Number.isFinite(Date.parse(startIso)) || !Number.isFinite(Date.parse(endIso))) return null;
  const s = beijingTimestamp(startIso);
  const e = beijingTimestamp(endIso);
  if (s.endsWith(':00') && e.endsWith(':00')) {
    return s.slice(0, 10) === e.slice(0, 10)
      ? `${s.slice(0, 16)}–${e.slice(11, 16)}`
      : `${s.slice(0, 16)}–${e.slice(5, 16)}`;
  }
  return `${s.replace(/\.000$/, '')}–${e.replace(/\.000$/, '')}`;
}

/** 仅当七政范围时区为北京/东八区时，将开头 UTC 窗口改为北京时间显示。 */
export function compactQizhengRangeHeader(body: string): string {
  if (!/^出生时区：(?:Asia\/Shanghai|UTC\+8)。$/m.test(body)) return body;
  return body.replace(/^UTC (\S+Z) 至 (\S+Z)/, (match, start: string, end: string) =>
    Number.isFinite(Date.parse(start)) && Number.isFinite(Date.parse(end))
      ? `${beijingTimestamp(start)} 至 ${beijingTimestamp(end)}（UTC+08:00）` : match);
}

/** 中文东八区或本土起卦【时间】段把独立 Z 时间戳转成北京时间；保留非北京时区与纯天文秒级时刻。 */
export function compactTimeSectionForBeijing(body: string, chinese: boolean): string {
  if (!chinese) return body;
  const isBeijingTimeSection =
    /(?:历法时区|时区偏移[：:]?)\s*UTC\+0?8(?::00)?\b/.test(body)
    || (/^起卦[：:]/.test(body) && /干支[：:]/.test(body)
      && !/(?:America|Europe|Pacific|Australia|Africa|Atlantic)\/|UTC[-+](?!0?8(?::00)?\b)/i.test(body));
  if (!isBeijingTimeSection) return body;
  return body.replace(
    /(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/g,
    (match, iso: string) => Number.isFinite(Date.parse(iso)) ? `北京时间 ${beijingTimestamp(iso).replace(/\.000$/, '')}` : match,
  );
}

const SECTION_COMPACTORS: ReadonlyMap<string, (body: string) => string> = new Map([
  ['【候选时段：神煞仅列与共同项的差异】', (body) => {
    let seenClimate = false;
    return body.split('\n').map((line) => {
      if (!/^\d+｜/.test(line)) return line;
      let compacted = line
        .replace(/；(?:化气未见日干配合|曲直未命中|从儿未命中|从财优先未命中|通关未见候选)(?=；|$)/g, '')
        .replace(/；调候有利[^；\n]+/g, '')
        .replace(/；条件层有利[^；\n]+/g, '');
      const climateMatch = compacted.match(/；节气[^；\n]+(?:；[^；\n]*)*/);
      if (climateMatch) {
        if (seenClimate) compacted = compacted.replace(climateMatch[0], '');
        seenClimate = true;
      }
      return compacted.replace(/[；;]{2,}/g, '；').replace(/[；;]$/, '');
    }).join('\n');
  }],
]);

/** 按标题表压缩用户向精炼正文的冗余描述与东八区时间窗。 */
export function compactDistilledSection(header: string, body: string, chinese: boolean): string {
  let out = body;
  const hasNonBeijingZone = /(?:America|Europe|Pacific|Australia|Africa|Atlantic)\/|UTC[-+](?!0?8(?::00)?\b)/i.test(body);
  if (chinese && !hasNonBeijingZone) {
    out = out.replace(
      /(?:UTC\s+)?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s*至\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)[；;，,\s]*当地\s*UTC\+8/g,
      (match, start: string, end: string) => beijingWindowHm(start, end) ?? match,
    );
    if (header === '【八字出生时段】') {
      out = out.replace(
        /(当地日覆盖的真实瞬时范围\s*)(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s*至\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/g,
        (match, prefix: string, start: string, end: string) => {
          const win = beijingWindowHm(start, end);
          return win ? `${prefix}${win}` : match;
        },
      );
    }
    if (!header.includes('范围')) {
      out = out
        .replace(
          /(?<!出生瞬时[：:\s]|真实瞬时[：:\s])(?:UTC\s+)?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/g,
          (match, iso: string) => Number.isFinite(Date.parse(iso)) ? `北京时间 ${beijingTimestamp(iso).replace(/\.000$/, '')}` : match,
        )
        .replace(/北京时间\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})（北京时间\s*(UTC\+08:00)）/g, '北京时间 $1（$2）');
    }
  }
  const compactor = SECTION_COMPACTORS.get(header);
  return compactor ? compactor(out) : out;
}

const BRIEF_SECTION_TRIMMERS: ReadonlyMap<string, (body: string) => string> = new Map([
  ['【体用与阶段】', (body) =>
    body
      .replace(/\n?(?:《梅花易数·万物属类》本局涉卦类象：|本局涉卦八卦万物属类类象：)[\s\S]*$/, '')
      .replace(/^旁通与反观：[^\n]*\n?/gm, '')
      .replace(/^(?:阶段总势|月令体用衡定)：[^\n]*\n?/gm, ''),
  ],
  ['【卦盘】', (body) =>
    body.replace(/^常用神煞：[^\n]*\n?/gm, ''),
  ],
  ['【指定时刻岁运】', (body) => {
    const kept = body.split('\n').map((line) => line.trim()).filter(Boolean)
      .filter((line) => !line.startsWith('未由所列岁运补全'));
    return (kept.length > 0 ? kept.slice(0, 4) : body.split('\n').slice(0, 4)).join('\n');
  }],
  ['【用神裁定与落位】', (body) => body.replace(/^用神落位（[^\n]*\n?/gm, '')],
  ['【占卜资料】', (body) =>
    body
      .replace(/[；;]\s*洗牌模式：[^。\n]*/g, '')
      .replace(/^牌阵结构统计：[^\n]*\n?/gm, '')
      .replace(/^累积顺数：[^\n]*\n?/gm, ''),
  ],
  ['【牌面组合】', (body) =>
    body.split('\n').filter((line) => line.trim() && !line.trim().endsWith('不视为固定组合。')).join('\n'),
  ],
  ['【起卦方式】', (body) =>
    body.replace(/（\d+:[^）]+）/g, ''),
  ],
  ['【本命十二宫】', (body) =>
    body.split('\n').map((line) => line.replace(/；杂曜[^；\n]*/g, '').replace(/；四圈［[^］]*］/g, '')).join('\n'),
  ],
  ['【年度运气资料】', (body) =>
    body.split('\n')
      .filter((line) => !/^(?:运气年度|年度五行作用)：/.test(line.trim()))
      .map((line) => line
        .replace(/（(?:大寒|春分|芒种|处暑|立冬)[^）]*）/g, '')
        .replace(/，\d{4}-\d{2}-\d{2}[^）]*/g, ''))
      .join('\n'),
  ],
  ['【个人定制盘面事实】', (body) =>
    body.split('\n').filter((line) => !line.startsWith('精度提示：')).join('\n'),
  ],
  ['【多维综合评分与关键因子】', (body) => {
    const lines = body.split('\n');
    const kept: string[] = [];
    let factorCount = 0;
    for (const line of lines) {
      if (line.startsWith('- ')) {
        if (++factorCount <= 4) kept.push(line);
      } else {
        kept.push(line);
      }
    }
    return kept.join('\n');
  }],
  ['【候选姓名】', (body) =>
    body.split('\n').slice(0, 12).join('\n'),
  ],
  ['【符阵结构与抽符明细】', (body) =>
    body.split('\n').filter((line) => !/^\s{2}(?:属性|附注)：/.test(line)).join('\n'),
  ],
  ['【三副牌面】', (body) =>
    body.replace(/（(?:文|武)·[^）]+）/g, ''),
  ],
  ['【八星配对】', (body) =>
    body.replace(/；序列第\d+至\d+位，原字「[^」]*」；/g, '；'),
  ],
  ['【逐日及时辰】', (body) =>
    body
      .replace(/\n?时辰初筛：[^\n]*/g, '')
      .replace(/^值日神煞：[^\n]*\n?/gm, '')
      .split('\n')
      .map((line) => {
        if (!line.startsWith('时辰：')) return line;
        const items = line.slice(3).split('；').filter((item) => item.trim() && !/［宜忌无命中｜无限制］$/.test(item.trim()));
        return items.length ? `时辰：${items.join('；')}` : '';
      })
      .filter(Boolean)
      .join('\n'),
  ],
  ['【九宫】', (body) =>
    body.split('\n').map((line) => {
      const idx = line.indexOf('干克应：');
      if (idx < 0) return line;
      const tailStart = line.indexOf('；', idx);
      const segment = tailStart >= 0 ? line.slice(idx, tailStart) : line.slice(idx);
      const compact = segment.replace(/（([^）：\n]+)：[^）\n]*）/g, '（$1）');
      return line.slice(0, idx) + compact + (tailStart >= 0 ? line.slice(tailStart) : '');
    }).join('\n'),
  ],
  ['【命格枢纽与灵魂星】', (body) => {
    let aspectCount = 0;
    return body.split('\n').filter((line) => {
      if (!line.includes('相位照')) return true;
      return ++aspectCount <= 3;
    }).join('\n');
  }],
  ['【Vimshottari 120年大运时间线】', (body) => {
    const lines = body.split('\n');
    const currentIdx = lines.findIndex((line) => line.includes('〔当前大运〕'));
    if (currentIdx < 0) return lines.slice(0, 6).join('\n');
    const meta = lines.filter((line) => !/^- \d{4}-\d{2}/.test(line));
    const timeline = lines.filter((line) => /^- \d{4}-\d{2}/.test(line));
    const curInTimeline = timeline.findIndex((line) => line.includes('〔当前大运〕'));
    const start = Math.max(0, curInTimeline - 1);
    return [...meta, ...timeline.slice(start, start + 4)].join('\n');
  }],
  ['【土星与木星过境】', (body) =>
    body.split('\n').slice(0, 4).join('\n'),
  ],
]);

/** 按「精简」档位进一步裁剪次要明细段落。 */
export function trimBodyForBrief(header: string, body: string): string {
  const trimmer = BRIEF_SECTION_TRIMMERS.get(header);
  const out = trimmer ? trimmer(body) : body;
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

const BRIEF_GUARDRAIL_RE =
  /高风险现实领域边界|多候选考时|多分支范围|多候选起名|严禁私自选|严禁编造|严禁将“绝命|多体系边界|运势多体系|即时多体系|双盘对照|范围边界|一事一占/;

const BRIEF_BOTTOM_PRIORITY_RE = /高风险现实领域边界|多候选考时|多分支范围|多候选起名|多体系边界|运势多体系|即时多体系|双盘对照/;

function compactBriefOutputLine(line: string): string {
  if (/【(?:用户自定义规则框架|AI 报告输出规范|指定解读框架)】/.test(line)) return line;
  if (line.startsWith('输出格式（精简直白）')) return line;
  if (/^输出格式(?:（专业详尽）)?[：:]\s*(?:① 核心结论（2–3 句）|① 核心定调与现实对照)/.test(line)) {
    return '输出格式（精简直白）：按「### 核心结论」「### 关键依据与变数」「### 眼下建议」三段输出，无客套。';
  }
  if (/^输出格式(?:（专业详尽）)?[：:]\s*① 一句话点题/.test(line)) {
    return '输出格式（精简直白）：按「### 核心结论」「### 关键线索与盲区」「### 眼下建议」三段输出，无客套。';
  }
  return line;
}

/** 精简档升级为“正向事实锁定 → 显式三段标题 → 护栏底线置底”的小模型强骨架。 */
export function compactContractForBrief(body: string): string {
  const lines = body.split('\n').map((line) => line.trim().replace(/^\d+\.\s*/, '')).filter(Boolean);
  const leads: string[] = [];
  const formats: string[] = [];
  const normalGuardrails: string[] = [];
  const bottomGuardrails: string[] = [];

  for (const line of lines) {
    if (/^证据分层与古籍核验[：:]/.test(line) || line.includes('本次没有可核验的古籍原文')) continue;
    if (/^(?:[^\s：:]{2,8}焦点|兼顾焦点)[：:]/.test(line)) continue;
    if (line.startsWith('直接依上方引擎结果作答')) {
      leads.push('事实锁定：仅依已列引擎结果直答，不重算、不编造原文或日期；缺项如实简述。');
      continue;
    }
    if (line.startsWith('紧扣上方「')) {
      const cardGuard = /严禁编造签诗[^。]*。|严禁将“绝命[^。]*。/.exec(line)?.[0] ?? '';
      leads.push(`事实锁定：仅依已列牌签作答，先说人话再简注依据；不重算、不编造、不回显【】标题。${cardGuard}`);
      continue;
    }
    if (line.startsWith('直接依上方盘面')) {
      const timingGap = /；缺时间推演数据时直说需补并只断触发条件，不估具体月份/.exec(line)?.[0] ?? '';
      leads.push(`事实锁定：仅依已列盘面与反证作答，先说人话再简注依据；不重算、不抄原盘、不编造、不回显【】标题${timingGap}。`);
      continue;
    }
    if (line.startsWith('输出格式')) {
      formats.push(compactBriefOutputLine(line));
      continue;
    }
    if (BRIEF_GUARDRAIL_RE.test(line)) {
      (BRIEF_BOTTOM_PRIORITY_RE.test(line) ? bottomGuardrails : normalGuardrails).push(line);
    }
  }
  return [...leads, ...formats, ...normalGuardrails, ...bottomGuardrails]
    .map((line, index) => `${index + 1}. ${line}`)
    .join('\n');
}

/** 典籍档下自动将通用输出格式升级为 5 段专业详尽结构（不覆盖用户自定义框架及专有格式）。 */
export function upgradeContractForDeep(body: string, hasClassics: boolean): string {
  if (/【(?:用户自定义规则框架|指定解读框架|AI 报告输出规范)】/.test(body)) return body;
  const layerDesc = hasClassics
    ? '盘面事实、命中规则与原典/释义（未附原文不补造）'
    : '盘面事实、命中规则与推演逻辑（未附古籍不补造）';
  const deepLine = `输出格式（专业详尽）：① 核心定调与现实对照 → ② 深度拆解（${layerDesc}）→ ③ 阶段走势与触发条件 → ④ 阻力、流派边界与反证 → ⑤ 落地策略。`;
  return body
    .split('\n')
    .map((line) => {
      const match = /^(\d+\.\s*)?输出格式(?:（(?:精简直白|专业详尽)）)?[：:]\s*(?:① 核心结论（2–3 句）|① 结论（1–2 句）→ ② 关键依据|① 核心定调与现实对照)/.exec(line.trim());
      if (!match) return line;
      return `${match[1] ?? ''}${deepLine}`;
    })
    .join('\n');
}

const CLASSIC_META_SPLIT_RE = / (?=(?:出处\/版本|出处说明|释义|适用口径|命中条件|互斥\/反证|异本\/流派|边界说明)[：:])/;
const CLASSIC_DEDUP_KEYS = new Set(['出处/版本', '出处说明', '适用口径', '互斥/反证', '边界说明']);

/** 面向用户典籍档的控量与重复元数据去重：优先保原典、首次保留完整出处 URL。 */
export function compactClassicsForUser(_header: string, body: string, options?: { maxItems?: number }): string {
  const maxItems = options?.maxItems ?? 6;
  const lines = body.split('\n').map((line) => line.trim()).filter(Boolean);
  const items: Array<{ index: number; text: string; verbatim: boolean }> = [];
  const otherLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith('- ') && !line.startsWith('- 说明：')) {
      items.push({ index: items.length, text: line, verbatim: line.includes('原典节录：「') });
    } else {
      otherLines.push(line);
    }
  }
  if (!items.length) return body;

  let kept = items;
  let omittedNote = '';
  if (items.length > maxItems) {
    const selected = [
      ...items.filter((item) => item.verbatim),
      ...items.filter((item) => !item.verbatim),
    ]
      .slice(0, maxItems)
      .sort((a, b) => a.index - b.index);
    kept = selected;
    omittedNote = `（已精选最相关 ${kept.length}/${items.length} 条，其余次要条目已略）`;
  }

  const seenMeta = new Set<string>();
  const dedupedItems = kept.map(({ text }) => {
    const segments = text.split(CLASSIC_META_SPLIT_RE);
    const outSegments = [segments[0]!];
    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i]!;
      const colonIdx = seg.indexOf('：');
      if (colonIdx < 0) {
        outSegments.push(seg);
        continue;
      }
      const key = seg.slice(0, colonIdx);
      const val = seg.slice(colonIdx + 1).trim();
      if (CLASSIC_DEDUP_KEYS.has(key)) {
        const token = `${key}::${val}`;
        if (seenMeta.has(token)) continue;
        seenMeta.add(token);
      }
      outSegments.push(seg);
    }
    return outSegments.join(' ');
  });

  return [...otherLines, ...dedupedItems, omittedNote].filter(Boolean).join('\n');
}

/** 剥离古籍段落后，同步清理【解读与交付契约】中关于古籍原文核验的条文并保留范围边界。 */
export function stripClassicsContractRules(body: string): string {
  let number = 0;
  return body.split('\n').map((line) => line.trim()).filter(Boolean)
    .flatMap((line) => {
      if (/^\d+\.\s*证据分层与古籍核验[：:]/.test(line) || line.includes('本次没有可核验的古籍原文')) {
        const pageNotice = /当前仅提供本页或所选局部范围盘面[^。\n]*。?/.exec(line)?.[0];
        return pageNotice ? [`范围边界：${pageNotice}`] : [];
      }
      return [
        line.replace(
          '与原典/释义（未附原文不补造）',
          '与推演逻辑（未附古籍不补造）',
        ),
      ];
    })
    .map((line) => line.replace(/^(?:\d+\.\s*)?/, () => `${++number}. `)).join('\n');
}
