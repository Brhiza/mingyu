import type { z } from 'zod';
import type { zhugeInput } from '../schemas/index';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import { resolvePromptSelection } from '../prompt/prompt-selection';
import type { StaticDatasetLoader } from '../data/loaders/static-data';
import { randomContext } from './random';
import strokeData from './zhuge-strokes.json';
import coinEntries from './kongming-data.json';
import { buildMethodSituationDigest } from './situation-digest';
import { loadStaticDataset } from './static-data-loader';

type Input = z.infer<typeof zhugeInput>;
const strokesByCharacter: Record<string, number> = strokeData;
interface ZhugeSignEntry {
  number: number;
  poem: string;
  summary: string;
  interpretation: {
    quote: string;
    imageMeaning: string;
    interpretation: string;
    condition: string;
    classicalImage?: string;
  };
}
type CoinEntry = (typeof coinEntries)[number];
type CoinData = CoinEntry & {
  mode: 'coins';
  draws: { index: number; symbol: string; polarity: string }[];
  draw: { method: 'random' | 'manual' };
};

function buildSignFromDigits(digits: number[], signs: readonly ZhugeSignEntry[]) {
  const rawNumber = digits[0]! * 100 + digits[1]! * 10 + digits[2]!;
  const number = rawNumber % 384 || 384;
  const sign = signs[number - 1];
  if (!sign || sign.number !== number || !sign.interpretation) {
    throw new Error('签谱资料不完整。');
  }
  return {
    rawNumber,
    number,
    sign: { number, poem: sign.poem, summary: sign.interpretation.interpretation },
    sourceSummary: sign.summary,
    interpretation: structuredClone(sign.interpretation),
  };
}

function makeTextData(text: string, signs: readonly ZhugeSignEntry[]) {
  const chars = [...text.trim()];
  if (chars.length !== 3) throw inputError('诸葛神数汉字取签需输入恰好三个汉字。', 'zhuge.text');
  const strokes = chars.map((character) => {
    if (!Object.hasOwn(strokesByCharacter, character)) {
      throw inputError(`笔画资料未收录“${character}”。`, 'zhuge.text');
    }
    return strokesByCharacter[character];
  });
  const digits = strokes.map((count) => count % 10);
  return {
    mode: 'text' as const,
    text: chars.join(''),
    chars,
    strokes,
    digits,
    ...buildSignFromDigits(digits, signs),
  };
}

function makeNumbersData(numbers: readonly [number, number, number], signs: readonly ZhugeSignEntry[]) {
  if (numbers.length !== 3 || numbers.some((n) => !Number.isInteger(n) || n < 0)) {
    throw inputError('诸葛神数数字取签需提供三个非负整数。', 'zhuge.numbers');
  }
  const normalized = [numbers[0], numbers[1], numbers[2]] as [number, number, number];
  const digits = normalized.map((n) => n % 10);
  return {
    mode: 'numbers' as const,
    numbers: normalized,
    digits,
    ...buildSignFromDigits(digits, signs),
  };
}

function normalizeCoinPattern(pattern: string) {
  const symbol = pattern.trim().replace(/[\s,，、]+/g, '').replace(/[阳正公1]/g, '●').replace(/[阴反字0]/g, '○');
  if (!/^[●○]{5}$/u.test(symbol)) throw inputError('五枚铜钱卦象需由五个阴阳结果组成。', 'zhuge.pattern');
  return symbol;
}

function makeCoinsData(symbol: string, method: 'random' | 'manual'): CoinData {
  const entry = coinEntries.find((item) => item.symbol === symbol);
  if (!entry) throw inputError('未找到对应的诸葛神数铜钱卦象。', 'zhuge.pattern');
  return {
    mode: 'coins',
    ...structuredClone(entry),
    draws: [...symbol].map((value, index) => ({
      index: index + 1,
      symbol: value,
      polarity: value === '●' ? '阳' : '阴',
    })),
    draw: { method },
  };
}

type TextData = ReturnType<typeof makeTextData>;
type NumbersData = ReturnType<typeof makeNumbersData>;
type SignData = TextData | NumbersData;

function buildSignPrompt(data: SignData, question: string, options: Input['prompt'], now: string) {
  const selected = resolvePromptSelection('zhuge', options);
  const detail = data.interpretation;
  const castHeader =
    data.mode === 'numbers'
      ? `【取数】\n报数：${data.numbers.join('、')}；各取个位：${data.digits.join('、')}\n三位数：${String(data.rawNumber).padStart(3, '0')}；按 384 爻象数循环：第${data.number}签。`
      : (() => {
          const parityText = data.strokes
            .map((s, i) => `第${i + 1}字「${data.chars[i]}」${s}画（${s % 2 === 1 ? '阳/奇' : '阴/偶'}）`)
            .join('、');
          return `【取数】\n三字：${data.text}（${parityText}）\n笔画：${data.strokes.join('、')}；各取个位：${data.digits.join('、')}\n三位数：${String(data.rawNumber).padStart(3, '0')}；按 384 爻象数循环：第${data.number}签。`;
        })();
  const digestLines = buildMethodSituationDigest('zhuge', data, question);
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    castHeader,
    `【签诗】\n${data.sign.poem}`,
    `【辅助解说】\n原资料摘要：${data.sourceSummary}\n诗句：${detail.quote}\n取象：${detail.imageMeaning}\n解释：${detail.interpretation}\n条件：${detail.condition}`,
    options?.includeClassics !== false && detail.classicalImage
      ? `【传统取象资料】\n${detail.classicalImage}（项目辅助取象，不等同已核验签谱出处）`
      : '',
    selected ? `【解读选择】\n${selected.section}` : '',
    options?.includeClassics && !detail.classicalImage
      ? '【来源说明】\n当前签谱来源尚待独立核验，不补造经典出处。'
      : '',
    selected?.task ? `【任务】\n${selected.task}` : '',
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { text: user };
}

function buildCoinsPrompt(data: CoinData, question: string, options: Input['prompt'], now: string) {
  const selected = resolvePromptSelection('zhuge', options);
  const interpretation = data.interpretation;
  const classical = interpretation.classicalImage;
  const yangCount = data.draws.filter((d) => d.polarity === '阳').length;
  const yinCount = 5 - yangCount;
  const polarityBalance =
    yangCount === 5
      ? '五阳纯全（阳刚急速，宜防过刚易折）'
      : yinCount === 5
        ? '五阴纯静（阴柔含蓄，宜守正待时）'
        : `五币阴阳比 ${yangCount}阳${yinCount}阴（${yangCount > yinCount ? '阳多阴少，主动外显居多' : '阴多阳少，稳守内蓄居多'}）`;
  const digestLines = buildMethodSituationDigest('zhuge', data, question);
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【卦象】\n五枚铜钱：${data.draws.map((item) => `${item.index}:${item.polarity}`).join('、')}（${polarityBalance}）\n第${data.number}卦 ${data.name}（${data.grade}）\n卦诗：${data.poem}`,
    `【辅助释义】\n诗句：${interpretation.quote}\n取象：${interpretation.imageMeaning}\n解释：${interpretation.interpretation}\n条件：${interpretation.condition}`,
    options?.includeClassics !== false && classical
      ? `【传统取象资料】\n${classical.element}与${classical.title}“${classical.quote}”：${classical.meaning}（辅助取象，不等同已核验卦谱出处）。`
      : '',
    selected ? `【解读选择】\n${selected.section}` : '',
    options?.includeClassics && !classical
      ? '【来源说明】\n当前卦谱来源尚待独立核验，不补造经典出处。'
      : '',
    selected?.task ? `【任务】\n${selected.task}` : '',
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { text: user };
}

export async function calculateZhuge(
  input: Input,
  now: string,
  source?: () => number,
  staticDataset?: StaticDatasetLoader,
) {
  const mode =
    input.zhuge.method ??
    (input.zhuge.pattern !== undefined
      ? 'coins'
      : input.zhuge.numbers !== undefined
        ? 'numbers'
        : 'text');

  if (mode === 'coins') {
    const pattern = input.zhuge.pattern;
    const drawMethod = pattern === undefined ? 'random' : 'manual';
    const random = randomContext(source);
    const symbol =
      pattern === undefined
        ? Array.from({ length: 5 }, () => (random.integer(2) ? '●' : '○')).join('')
        : normalizeCoinPattern(pattern);
    const data = makeCoinsData(symbol, drawMethod);
    return {
      data,
      summary: {
        title: '诸葛神数',
        tags: ['五枚铜钱', `卦象：${data.symbol}`, data.name, data.grade],
        lines: [data.poem],
      },
      prompt: buildCoinsPrompt(data, input.question, input.prompt, now),
    };
  }

  const signs = await loadStaticDataset<ZhugeSignEntry[]>('zhuge-signs', staticDataset);

  if (mode === 'numbers') {
    if (!input.zhuge.numbers) throw inputError('诸葛神数数字取签缺少三个数字参数。', 'zhuge.numbers');
    const data = makeNumbersData(input.zhuge.numbers, signs);
    return {
      data,
      summary: {
        title: '诸葛神数',
        tags: [`数字：${data.numbers.join('·')}`, `第${data.number}签`],
        lines: [data.sign.poem],
      },
      prompt: buildSignPrompt(data, input.question, input.prompt, now),
    };
  }

  if (!input.zhuge.text) throw inputError('诸葛神数汉字取签缺少三个汉字参数。', 'zhuge.text');
  const data = makeTextData(input.zhuge.text, signs);
  return {
    data,
    summary: {
      title: '诸葛神数',
      tags: [`三字：${data.text}`, `第${data.number}签`],
      lines: [data.sign.poem],
    },
    prompt: buildSignPrompt(data, input.question, input.prompt, now),
  };
}

export async function promptForZhuge(
  value: unknown,
  question: string,
  options: Input['prompt'],
  now: string,
  staticDataset?: StaticDatasetLoader,
) {
  const raw = (value && typeof value === 'object' ? value : undefined) as
    | {
        mode?: unknown;
        symbol?: unknown;
        draw?: { method?: unknown };
        numbers?: unknown;
        text?: unknown;
      }
    | undefined;
  if (!raw) throw snapshotTampered('诸葛神数结果缺少有效资料。');

  if (raw.mode === 'coins' || typeof raw.symbol === 'string') {
    if (
      !raw.draw ||
      (raw.draw.method !== 'random' && raw.draw.method !== 'manual') ||
      typeof raw.symbol !== 'string'
    ) {
      throw snapshotTampered('诸葛神数铜钱结果缺少有效卦象或起卦方式。');
    }
    const expected = makeCoinsData(normalizeCoinPattern(raw.symbol), raw.draw.method);
    assertSavedSnapshotMatch(raw, expected, '卦面或五枚铜钱的结果与卦象不一致。');
    return buildCoinsPrompt(expected, question, options, now);
  }

  const signs = await loadStaticDataset<ZhugeSignEntry[]>('zhuge-signs', staticDataset);

  if (raw.mode === 'numbers' || Array.isArray(raw.numbers)) {
    if (!Array.isArray(raw.numbers) || raw.numbers.length !== 3) {
      throw snapshotTampered('诸葛神数数字取签结果缺少三组数字。');
    }
    const expected = makeNumbersData([raw.numbers[0], raw.numbers[1], raw.numbers[2]] as [
      number,
      number,
      number,
    ], signs);
    assertSavedSnapshotMatch(raw, expected, '取数或签面与输入的数字不一致。');
    return buildSignPrompt(expected, question, options, now);
  }

  if (typeof raw.text !== 'string') {
    throw snapshotTampered('诸葛神数结果缺少有效取数或卦象资料。');
  }
  const expected = makeTextData(raw.text, signs);
  assertSavedSnapshotMatch(raw, expected, '笔画、取数或签面与输入的三字不一致。');
  return buildSignPrompt(expected, question, options, now);
}
