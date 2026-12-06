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
        .replace(/；最终用神见用神裁定层(?=；|$)/g, '')
        .replace(/；调候条件层有利[^；\n]+/g, '')
        .replace(/；条件层有利[^；\n]+/g, '');
      const climateMatch = compacted.match(/；普通格调候候选；节气[^；\n]+(?:；[^；\n]*规则（(?:满足|不满足)(?:，参考)?）[^；\n]*)*/);
      if (climateMatch) {
        if (seenClimate) compacted = compacted.replace(climateMatch[0], '');
        seenClimate = true;
      }
      return compacted.replace(/[；;]{2,}/g, '；').replace(/[；;]$/, '');
    }).join('\n');
  }],
  ['【阶段运限】', (body) =>
    body
      .replace(/((?:成吉格|逢凶格)「[^」]+」)[：:][^。\n]+。/g, '$1、')
      .replace(/宫逢旬空，该宫议题须待出空、填实或冲实之期方能兑现/g, '宫逢旬空')
      .replace(/、(?=[；;\n]|$)/g, '')
      .replace(/、制约[：:]/g, '；制约：')
      .replace(/、{2,}/g, '、'),
  ],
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
          /(?<!出生瞬时[：:\s])(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/g,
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
      .replace(/^旁通与反观：[^\n]*\n?/gm, ''),
  ],
  ['【指定时刻岁运】', (body) => {
    const kept = body.split('\n').map((line) => line.trim()).filter(Boolean)
      .filter((line) => !line.startsWith('未由所列岁运补全'));
    return (kept.length > 0 ? kept.slice(0, 8) : body.split('\n').slice(0, 8)).join('\n');
  }],
  ['【用神裁定与落位】', (body) => body.replace(/^用神落位（[^\n]*\n?/gm, '')],
  ['【占卜资料】', (body) =>
    body.replace(/[；;]\s*洗牌模式：[^。\n]*/g, '').replace(/^牌阵结构统计：[^\n]*\n?/gm, ''),
  ],
  ['【牌面组合】', (body) =>
    body.split('\n').filter((line) => line.trim() && !line.trim().endsWith('不视为固定组合。')).join('\n'),
  ],
]);

/** 按「精简」档位进一步裁剪次要明细段落。 */
export function trimBodyForBrief(header: string, body: string): string {
  const trimmer = BRIEF_SECTION_TRIMMERS.get(header);
  const out = trimmer ? trimmer(body) : body;
  return out.replace(/\n{3,}/g, '\n\n').trim();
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
          '与原典/释义（明确标注待核项，未附原文不补造）',
          '与推演逻辑（未附古籍不补造）',
        ),
      ];
    })
    .map((line) => line.replace(/^(?:\d+\.\s*)?/, () => `${++number}. `)).join('\n');
}
