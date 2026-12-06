import bodyNoise from './body-noise.json';
import { ASTRO_HOUSE_SYSTEM_LABELS } from '../systems/prompt-format';

const replacements = Object.fromEntries(Object.entries(bodyNoise.replacements).map(([name, rules]) => [
  name, rules.map(({ source, flags, replacement }) => [new RegExp(source, flags), replacement] as const),
])) as Record<keyof typeof bodyNoise.replacements, Array<readonly [RegExp, string]>>;

function replaceText(text: string, rules: ReadonlyArray<readonly [RegExp, string]>): string {
  for (const [pattern, replacement] of rules) text = text.replace(pattern, replacement);
  return text;
}

export const CLASSICS_HEADERS: readonly string[] = bodyNoise.classicsHeaders;
export const CLASSICS_DROP_HEADERS = new Set(CLASSICS_HEADERS);

export function replaceIsoTimestamps(text: string): string {
  return replaceText(text, replacements.isoTimestamps);
}

function translateAstroHouseSystems(text: string): string {
  return text.replace(
    /\b(placidus|whole_sign|equal|koch|porphyry|regiomontanus|campanus|alcabitius|morinus|meridian|polich_page|vehlow)\s*(宫位制|宫位)/gi,
    (_m, key: string, suffix: string) => {
      const cn = ASTRO_HOUSE_SYSTEM_LABELS[key.toLowerCase()];
      return cn ? `${cn}${suffix}` : `${key}${suffix}`;
    },
  );
}

export function cleanTimeSectionBody(body: string): string {
  let out = replaceText(body, replacements.timeDetails);
  out = replaceIsoTimestamps(out);
  out = replaceText(out, replacements.timePunctuation).trim();
  if (!out || /^[。；;，,\s]*$/.test(out)) return '';
  return out;
}

export function cleanCastMethodBody(body: string): string {
  return replaceText(body, replacements.casting).trim();
}

export function cleanTimezoneNoise(body: string): string {
  return replaceText(body, replacements.timezone);
}

function cleanBirthClockNoise(body: string, heading = false): string {
  let out = body;
  out = out.replace(/[；;，,]?\s*排盘口径[：:][^\n。]+。?/g, '');
  if (heading) out = out.replace(/[；;，,]?\s*安星日\s*\d{4}-\d{2}-\d{2}[、，,]?\s*时辰索引\s*\d+/g, '');
  out = out.replace(/[；;，,]?\s*时辰索引\s*\d+/g, '');
  const localClockLabel = /出生当地(?:公历)?钟表[：:]/g;
  if (!heading) out = out.replace(localClockLabel, '出生时间：');
  // The heading uses a separator before the normalized birth time without leaving trailing commas.
  out = out.replace(
    heading
      ? /[，,；;\s]*出生地钟表\s*(\d{4}-\d{2}-\d{2}\s*\d{2}:\d{2}(?::\d{2})?)[，,]?\s*排盘钟表\s*\1/g
      : /出生地钟表\s*(\d{4}-\d{2}-\d{2}\s*\d{2}:\d{2}(?::\d{2})?)[，,]?\s*排盘钟表\s*\1/g,
    heading ? '；出生时间：$1' : '出生时间：$1',
  );
  if (heading) out = out.replace(localClockLabel, '出生时间：');
  out = out.replace(/日时依据[：:]\s*当地民用时间/g, '');
  out = out.replace(/\bUTC(\d{1,2})\b/g, 'UTC+$1');
  return out;
}

export function cleanBaziOrZiweiHeaderBody(body: string): string {
  const clock = cleanBirthClockNoise(replaceIsoTimestamps(body), true);
  return replaceText(clock, replacements.natalHeader).trim();
}

const redundantLines = new RegExp(`^(?:${bodyNoise.redundantLines.join('|')})$`, 'gm');

export function cleanBodyNoise(header: string, body: string, includeClassics: boolean): string {
  // 清除残留英文参数或格式噪声。
  let out = replaceText(replaceIsoTimestamps(body), replacements.technical);
  out = translateAstroHouseSystems(out);
  out = out.replace(/星历警告[：:]\s*\[([^\]]*)\]/g, (_m, inner: string) => {
    const cleaned = inner.replace(/["'`]/g, '').trim();
    return cleaned ? `星历提醒：${cleaned}` : '';
  });

  // 2. 清理时间与口径噪声
  out = cleanBirthClockNoise(out);
  out = out.replace(/（终点不含）/g, '');

  // 3. 清除维基文库 / CC BY-SA 版权声明与链接，并清理残余空括号；
  //    但开启古籍时，保留典籍依据/典籍片段段落中的出处链接，避免破坏可追溯版本信息。
  const preserveClassicProvenance = includeClassics && CLASSICS_DROP_HEADERS.has(header);
  if (!preserveClassicProvenance) {
    out = out.replace(/\n?经文来源[：:][^\n]*(?:维基文库|CC BY-SA|wikisource|creativecommons)[^\n]*/g, '');
    out = out.replace(/https?:\/\/(?:zh\.wikisource\.org|creativecommons\.org)[^\s)）\n]*/g, '');
  } else {
    out = out.replace(/（?CC BY-SA[^）\n]*）?/gi, '');
    out = out.replace(/https?:\/\/creativecommons\.org[^\s)）\n]*/g, '');
  }
  out = out.replace(/[（(]\s*[)）]/g, '');

  // 4. 剔除 AI 已知的教科书式基础规则解释与引擎免责废话
  out = out.replace(redundantLines, '');

  // 清除长段落尾部附加的免责/科普尾巴
  out = replaceText(out, replacements.explanations);
  // 整句移除“（并非最终用神或喜忌）”等尾部括号说明，避免截断成病句
  out = replaceText(out, replacements.trailingExplanations);

  // 梅花取数繁琐余数算式精简：保留取数依据本身
  if (header === '【取数与卦象】') {
    out = out.replace(/[；;]?\s*(?:上卦|下卦|动爻)=\([^)]+\)除以\d+，余数为\d+，索引为\d+/g, '');
  }

  // 梅花/六爻卦爻辞清理机器分类长标签，保留纯净经文
  if (header === '【卦爻辞辅助资料】') {
    if (!includeClassics) return '';
    out = out.replace(
      /(?:[主互变]卦[^\s：:]+(?:卦辞|第[1-6]爻爻辞))[：:][^\n]*?原文[：:]/g,
      (line) => {
        const prefix = line.split(/[：:]/)[0];
        return `${prefix}：`;
      },
    );
  }

  // 大运时间精简到日期
  if (header === '【大运】') {
    out = out.replace(/(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}(?::\d{2})?/g, '$1');
  } else if (header === '【占卜资料】') {
    out = out.replace(/^历法口径：[^\n]*\n?/gm, '');
  }

  return replaceText(out, replacements.last).trim();
}
