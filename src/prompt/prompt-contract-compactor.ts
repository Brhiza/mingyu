import { compactReadingContract } from './schools/contract';

const BRIEF_BOTTOM_PRIORITY_RE =
  /高风险现实领域边界|医疗与地域边界|成长与潜质焦点|多候选考时|多分支范围|多候选起名|多体系边界|运势多体系|即时多体系|双盘对照/;

function compactBriefOutputLine(line: string): string {
  if (/【(?:用户自定义规则框架|AI 报告输出规范|指定解读框架)】/.test(line)) return line;
  if (line.startsWith('输出格式（精简直白）')) return line;
  // 只压缩通用格式。查表、范围、日历、分支与命名等专用格式携带不可替换的约束。
  if (line.startsWith('输出格式：') && !/「## (核心结论|核心定调)」/u.test(line)) return line;
  if (line.includes('核心定调') && line.includes('行动与避坑')) {
    return '输出格式（精简直白）：按「## 核心定调」「## 关键节点与依据」「## 行动与避坑」三段输出。';
  }
  if (line.includes('关键线索') && line.includes('盲区')) {
    return '输出格式（精简直白）：按「## 核心结论」「## 关键线索与盲区」「## 眼下建议」三段输出。';
  }
  if (/^输出格式(?:（专业详尽）)?[：:]/.test(line)) {
    return '输出格式（精简直白）：按「## 核心结论」「## 关键依据与变数」「## 眼下建议」三段输出。';
  }
  return line;
}

/** 精简档升级为“正向事实锁定 → 显式三段标题 → 护栏底线置底”的小模型强骨架。 */
export function compactContractForBrief(body: string): string {
  const lines = body.split('\n').map((line) => line.trim().replace(/^\d+\.\s*/, '')).filter(Boolean);
  const leads: string[] = [];
  const selections: string[] = [];
  const formats: string[] = [];
  const normalGuardrails: string[] = [];
  const bottomGuardrails: string[] = [];

  for (const line of lines) {
    if (/^证据分层与古籍核验[：:]/.test(line) || line.includes('本次没有可核验的古籍原文')) continue;
    if (!line.startsWith('成长与潜质焦点：') && /^(?:[^\s：:]{2,8}焦点|兼顾焦点)[：:]/.test(line)) continue;
    if (line.startsWith('选择聚焦：')) {
      selections.push(line);
      continue;
    }
    if (line.startsWith('解读次序：')) {
      selections.push(compactReadingContract(line));
      continue;
    }
    if (line.startsWith('直接依上方引擎结果作答')) {
      leads.push('事实锁定：仅依已列结果直答，不重算、不编造原文/日期；缺项简述。');
      continue;
    }
    if (line.startsWith('紧扣上方「')) {
      const cardGuard = /严禁编造签诗[^。]*。|严禁将“绝命[^。]*。/.exec(line)?.[0] ?? '';
      const focus = /^紧扣上方「([^」]+)」/u.exec(line)?.[1] ?? '已列事实';
      leads.push(`事实锁定：仅依「${focus}」直答，不重算、不编造、不回显【】标题。追问沿用原盘。${cardGuard}`);
      continue;
    }
    if (line.startsWith('前置定盘核验：')) {
      leads.push(line);
      continue;
    }
    if (line.startsWith('直接依上方盘面') || line.startsWith('在声明当前盘前提下依上方盘面')) {
      const timingGap = /；缺时间推演数据时直说需补并只断触发条件，不估具体月份/.exec(line)?.[0] ?? '';
      const ziweiSynMonthlyGap = /；未附流月数据时只断年度与触发条件，不估具体月份/.exec(line)?.[0] ?? '';
      leads.push(`事实锁定：仅依已列盘面与反证作答，先说人话再点依据；不重算、不抄原盘、不编造、不回显【】标题${timingGap}${ziweiSynMonthlyGap}。`);
      continue;
    }
    if (line.startsWith('输出格式')) {
      formats.push(compactBriefOutputLine(line));
      continue;
    }
    // 余下的术数规则默认保留，避免新规则因未进入关键词名单而静默消失。
    (BRIEF_BOTTOM_PRIORITY_RE.test(line) ? bottomGuardrails : normalGuardrails).push(line);
  }
  return [...leads, ...selections, ...formats, ...normalGuardrails, ...bottomGuardrails]
    .map((line, index) => `${index + 1}. ${line}`)
    .join('\n');
}

/** 典籍档下自动将通用输出格式升级为 5 段专业详尽结构（不覆盖用户自定义框架及专有格式）。 */
export function upgradeContractForDeep(body: string, hasClassics: boolean): string {
  if (/【(?:用户自定义规则框架|指定解读框架|AI 报告输出规范)】/.test(body)) return body;
  const layerDesc = hasClassics
    ? '盘面事实、命中规则与原典/释义（未附原文不补造）'
    : '盘面事实、命中规则与推演逻辑（未附古籍不补造）';
  const deepLine = `输出格式（专业详尽）：按「## 核心定调与现实对照」「## 深度拆解（${layerDesc}）」「## 阶段走势与触发条件」「## 阻力、流派边界与反证」「## 落地策略」五段输出。`;
  return body
    .split('\n')
    .map((line) => {
      const match = /^(\d+\.\s*)?输出格式(?:（(?:精简直白|专业详尽)）)?[：:]\s*(?:按?「## 核心结论」|① 核心结论(?:（2–3 句）)?|① 结论(?:（1–2 句）)?\s*→\s*② 关键依据|① 核心定调与现实对照)/.exec(line.trim());
      if (!match) return line;
      return `${match[1] ?? ''}${deepLine}`;
    })
    .join('\n');
}

const CLASSIC_META_SPLIT_RE = / (?=(?:出处\/版本|出处说明|释义|适用口径|命中条件|互斥\/反证|异本\/流派|边界说明)[：:])/;
const CLASSIC_DEDUP_KEYS = new Set(['出处/版本', '出处说明', '适用口径', '互斥/反证', '边界说明']);

const CLASSIC_TOPIC_GROUPS: readonly { queryRe: RegExp; entryRe: RegExp }[] = [
  { queryRe: /财|钱|赚|投资|理财|生意|盈利|营收|工资|薪/, entryRe: /财|禄|富|利|仓|库|商|货/ },
  { queryRe: /工作|事业|职业|升职|晋升|跳槽|创业|面试|考公|官/, entryRe: /官|禄|印|贵|职|仕|名|权|功名/ },
  { queryRe: /婚|恋|感情|桃花|配偶|对象|分手|复合|夫妻/, entryRe: /婚|妻|夫|偶|女|男|桃|合|淫|配偶|夫妻/ },
  { queryRe: /病|健康|身体|医|手术|调养|失眠|灾/, entryRe: /疾|病|灾|寿|夭|药|医|伤|残/ },
  { queryRe: /学|考|研|书|文|证书|成绩/, entryRe: /学|文|印|科|举|试|书|名/ },
  { queryRe: /合作|合伙|签约|谈判|官司|诉讼|纠纷/, entryRe: /合|讼|狱|争|斗|贵人|朱雀|六合/ },
];

const EMPTY_CLASSIC_META_RE = /^(?:无|未见|暂无|—|-|不详|待核)$/u;

function scoreClassicRelevance(text: string, questionText?: string): number {
  let score = text.includes('原典节录：「') ? 8 : 0;
  const counterVal = /互斥\/反证：([^ ]+)/u.exec(text)?.[1]?.trim() ?? '';
  if (counterVal && !EMPTY_CLASSIC_META_RE.test(counterVal)) score += 6;
  const hitMatch = /命中条件：([^ ]+)/u.exec(text)?.[1]?.trim() ?? '';
  if (hitMatch && !EMPTY_CLASSIC_META_RE.test(hitMatch) && /破格|落陷|受克|冲|克|空亡|用神|喜用|忌神/u.test(hitMatch)) score += 6;
  if (!questionText) return score;
  for (const { queryRe, entryRe } of CLASSIC_TOPIC_GROUPS) {
    if (queryRe.test(questionText) && entryRe.test(text)) score += 12;
  }
  return score;
}

/** 面向用户典籍档的控量与重复元数据去重：优先保原典、按问题维度加权精选、首次保留完整出处 URL。 */
export function compactClassicsForUser(
  _header: string,
  body: string,
  options?: { maxItems?: number; questionText?: string },
): string {
  const maxItems = options?.maxItems ?? 6;
  const lines = body.split('\n').map((line) => line.trim()).filter(Boolean);
  const items: Array<{ index: number; text: string; score: number }> = [];
  const otherLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith('- ') && !line.startsWith('- 说明：')) {
      items.push({ index: items.length, text: line, score: scoreClassicRelevance(line, options?.questionText) });
    } else {
      otherLines.push(line);
    }
  }
  if (!items.length) return body;

  let kept = items;
  let omittedNote = '';
  if (items.length > maxItems) {
    const selected = [...items]
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, maxItems)
      .sort((a, b) => a.index - b.index);
    kept = selected;
    omittedNote = `（已精选最相关 ${kept.length}/${items.length} 条，其余次要条目已略）`;
  }

  const seenMeta = new Set<string>();
  const dedupedItems = kept.map(({ text }) => {
    const segments = text.split(CLASSIC_META_SPLIT_RE);
    const titleKey = segments[0]!.split('：')[0]?.trim() ?? '';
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
        // 互斥/反证按条目标题内去重，避免跨条误删各自专属限制。
        const token = key === '互斥/反证' ? `${titleKey}::${key}::${val}` : `${key}::${val}`;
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
