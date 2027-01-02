import { formatBeijingTimestamp, formatBeijingWindow } from '../systems/prompt-format';
import type { PromptSection } from './prompt-document';
import { promptSectionId, type PromptSectionId } from './prompt-section-ids';
import { briefSectionCompactors } from './prompt-brief-compactors';

export const beijingTimestamp = formatBeijingTimestamp;
export const beijingWindowHm = formatBeijingWindow;

/** 仅当七政范围时区为北京/东八区时，将开头 UTC 窗口改为北京时间显示。 */
export function compactQizhengRangeHeader(body: string): string {
  if (!/^出生时区：(?:Asia\/Shanghai|UTC\+8)。$/m.test(body)) return body;
  return body.replace(/^UTC (\S+Z) 至 (\S+Z)/, (match, start: string, end: string) =>
    Number.isFinite(Date.parse(start)) && Number.isFinite(Date.parse(end))
      ? `${beijingTimestamp(start)} 至 ${beijingTimestamp(end)}（UTC+08:00）` : match);
}

const BEIJING_UTC_WINDOW_RE = /UTC\s+\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s*至\s*\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z(?=[；;，,\s]*当地\s*UTC\+0?8(?::00)?(?![\d.:]))/gi;

// 地名时区可能包含历史夏令时。显式的非东八区信息（含裸 UTC/GMT）优先于中文默认值。
function hasOtherZone(body: string): boolean {
  const scrubbed = body.replace(BEIJING_UTC_WINDOW_RE, '');
  return /\b(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/(?!Shanghai\b)|\b(?:UTC|GMT)(?!\s*\+0?8(?::00)?(?![\d.:]))/i.test(scrubbed);
}

/** 中文东八区或本土起卦【时间】段把独立 Z 时间戳转成北京时间；保留非北京时区与纯天文秒级时刻。 */
export function compactTimeSectionForBeijing(body: string, chinese: boolean): string {
  if (!chinese || hasOtherZone(body)) return body;
  const isBeijingTimeSection =
    /(?:历法时区|时区偏移)[：:]?\s*UTC\+0?8(?::00)?(?![\d.:])/.test(body)
    || (/^起卦[：:]/.test(body) && /干支[：:]/.test(body));
  if (!isBeijingTimeSection) return body;
  return body.replace(
    /(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/g,
    (match, iso: string) => Number.isFinite(Date.parse(iso)) ? `北京时间 ${beijingTimestamp(iso).replace(/\.000$/, '')}` : match,
  );
}

const SECTION_COMPACTORS: ReadonlyMap<PromptSectionId, (body: string) => string> = new Map([
  ['bazi-candidate-spirits', (body) => {
    const seenTail = new Map<string, string>();
    return body.split('\n').map((line) => {
      const candidate = /^(\d+)｜/u.exec(line);
      if (!candidate) return line;
      const compacted = line
        .replace(/；(?:化气未见日干配合|曲直未命中|从儿未命中|从财优先未命中|通关未见候选)(?=；|$)/g, '')
        .replace(/[；;]{2,}/g, '；').replace(/[；;]$/, '');
      // 节气之后还含本候选的用神裁定、原局关系和调候依据。仅整段相同才可复用。
      const start = compacted.indexOf('；节气');
      if (start >= 0) {
        const tail = compacted.slice(start);
        const previous = seenTail.get(tail);
        if (previous) return `${compacted.slice(0, start)}；节气、调候、取用及原局关系同候选${previous}`;
        seenTail.set(tail, candidate[1]);
      }
      return compacted;
    }).join('\n');
  }],
]);

/** 按标题表压缩用户向精炼正文的冗余描述与东八区时间窗。 */
export function compactDistilledSection({ id, header, body }: PromptSection, chinese: boolean): string {
  let out = body;
  if (chinese && !hasOtherZone(body)) {
    out = out.replace(
      /(?:UTC\s+)?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s*至\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)[；;，,\s]*当地\s*UTC\+0?8(?::00)?(?![\d.:])/g,
      (match, start: string, end: string) => beijingWindowHm(start, end) ?? match,
    );
    if (id === 'bazi-birth-window') {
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
  const compactor = SECTION_COMPACTORS.get(id);
  return compactor ? compactor(out) : out;
}

export function trimBodyForBrief({ id, header, body }: PromptSection): string {
  const key = id === 'qimen-focus-relations' ? promptSectionId('【占事专轴】') : id;
  const trimmer = briefSectionCompactors.get(key);
  return (trimmer ? trimmer(body, header) : body).replace(/\n{3,}/g, '\n\n').trim();
}

export {
  compactContractForBrief,
  upgradeContractForDeep,
  compactClassicsForUser,
  stripClassicsContractRules,
} from './prompt-contract-compactor';

