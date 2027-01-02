import { readingEvidence } from './school-algorithms/format';
import type { z } from 'zod';
import type { zhugeInput } from '../schemas/index';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import { resolvePromptSelection } from '../prompt/prompt-selection';
import type { StaticDatasetLoader } from '../data/loaders/static-data';
import { randomContext } from './random';
import type coinEntries from './kongming-data.json';
import { digestZhuge } from './situation-digest/oracles';
import { buildZhugeTopicFocus, HETU_WUXING_BY_DIGIT, XIANTIAN_BAGUA } from './oracle-topic-focus';
export { HETU_WUXING_BY_DIGIT };
import { loadStaticDataset } from './static-data-loader';
import { flipHexagramLine, fromBottomUpLines, getHexagramByBinary } from './huangji/hexagram';
import { trigrams } from './trigrams';
import { summarizeMultiCharNumerology } from './naming-foundation';

type Input = z.infer<typeof zhugeInput>;
type StrokesByCharacter = Record<string, number>;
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

function makeTextData(text: string, signs: readonly ZhugeSignEntry[], strokesByCharacter: StrokesByCharacter) {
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

function makeNumbersData(numbers: readonly number[], signs: readonly ZhugeSignEntry[]) {
  if (numbers.length !== 3 || numbers.some((n) => !Number.isSafeInteger(n) || n < 0)) {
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

function makeCoinsData(symbol: string, method: 'random' | 'manual', entries: readonly CoinEntry[]): CoinData {
  const entry = entries.find((item) => item.symbol === symbol);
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

const trigramLinesByName = new Map(Object.values(trigrams).map(({ name, lines }) => [name, lines]));

function describeZhugeNumerology(digits: readonly number[]) {
  const [d1 = 0, d2 = 0, d3 = 0] = digits;
  const elements = digits.map((d) => `${d}→${HETU_WUXING_BY_DIGIT[d % 10]}`).join('、');
  const upper = XIANTIAN_BAGUA[d1 % 8]!;
  const lower = XIANTIAN_BAGUA[d2 % 8]!;
  const movingLine = (d3 % 6) || 6;
  const lowerBits = trigramLinesByName.get(lower);
  const upperBits = trigramLinesByName.get(upper);
  const hexInfo = lowerBits && upperBits
    ? (() => {
        const base = getHexagramByBinary(fromBottomUpLines([...lowerBits, ...upperBits]));
        const changed = base ? flipHexagramLine(base, movingLine) : undefined;
        return base && changed ? `（对应《${base.name}》之《${changed.name}》）` : '';
      })()
    : '';
  return `数理参看（河图数五行与先天八卦取象参考，非原书签序）：尾数五行 ${elements}；先天数取象上${upper}下${lower}、第${movingLine}爻动${hexInfo}。`;
}

function buildSignPrompt(data: SignData, question: string, options: Input['prompt']) {
  const selected = resolvePromptSelection('zhuge', options);
  const detail = data.interpretation;
  const castTag = data.mode === 'numbers'
    ? `报数：${data.numbers.join('、')}`
    : `三字：${data.text}`;
  const rawStr = String(data.rawNumber).padStart(3, '0');
  const modNote = data.rawNumber % 384 === 0 ? `${rawStr} mod 384 余 0 取第 384 签` : `${rawStr} mod 384 = ${data.number}`;
  const derivationLine = data.mode === 'text'
    ? `拆字取数：${data.chars.map((c, i) => `${c}(康熙${data.strokes[i]}画→${data.digits[i]})`).join(' · ')} → ${modNote}`
    : `报数取数：${data.numbers.map((n, i) => `${n}→${data.digits[i]}`).join(' · ')} → ${modNote}`;
  const numerologyNote = describeZhugeNumerology(data.digits);
  const digestLines = digestZhuge(data);
  const textStrokeNote = data.mode === 'text'
    ? summarizeMultiCharNumerology(data.chars.map((char, i) => ({
        char, kangxiStrokes: data.strokes[i]!, wuxing: HETU_WUXING_BY_DIGIT[data.digits[i]! % 10],
      })))
    : '';
  const auxLines = [
    detail.quote && !data.sign.poem.includes(detail.quote) ? `诗句：${detail.quote}` : '',
    `取象：${detail.imageMeaning}`,
    `解释：${detail.interpretation}`,
    `条件：${detail.condition}`,
    textStrokeNote ? `三字康熙总笔与尾数五行流转：${textStrokeNote}。` : '',
    numerologyNote,
  ].filter(Boolean).join('\n');
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【签诗】\n第${data.number}签（${castTag}）\n${derivationLine}\n${data.sign.poem}`,
    `【辅助解说】\n${auxLines}`,
    buildZhugeTopicFocus(data, question, selected?.focusTopic),
    readingEvidence('zhuge', options, {
      qushu: () => `${data.mode === 'text' ? '字画' : '报数'}成数${data.digits.join('')}，${modNote}。不套五钱卦号。`,
      shiyi: () => `第${data.number}签「${data.sign.poem}」；释义所附条件：${detail.condition.replace(/[。；]+$/u, "")}。条件不属于签诗原句。`,
    }),
    options?.includeClassics !== false && detail.classicalImage
      ? `【传统取象资料】\n${detail.classicalImage}`
      : '',
    selected ? `【解读选择】\n${selected.section}` : '',
    options?.includeClassics && !detail.classicalImage
      ? '【来源说明】\n当前签谱来源尚待独立核验，不补造经典出处。'
      : '',
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { text: user };
}

function buildCoinsPrompt(data: CoinData, question: string, options: Input['prompt']) {
  const selected = resolvePromptSelection('zhuge', options);
  const interpretation = data.interpretation;
  const classical = interpretation.classicalImage;
  const yangCount = data.draws.filter((d) => d.polarity === '阳').length;
  const yinCount = 5 - yangCount;
  let polarityFlips = 0;
  for (let i = 1; i < data.draws.length; i++) {
    if (data.draws[i]!.polarity !== data.draws[i - 1]!.polarity) polarityFlips++;
  }
  const balanceTag = yangCount === 5 ? '五阳纯健' : yinCount === 5 ? '五阴纯静' : yangCount > yinCount ? '阳多阴少（主进动显发）' : '阴多阳少（主守成蓄势）';
  const digestLines = digestZhuge(data);
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【卦象】\n五枚铜钱：${data.draws.map((item) => `${item.index}:${item.polarity}`).join('、')}（${yangCount}阳${yinCount}阴·${balanceTag}·阴阳跳变${polarityFlips}次）\n第${data.number}卦 ${data.name}（${data.grade}）\n卦诗：${data.poem}`,
    `【辅助释义】\n诗句：${interpretation.quote}\n取象：${interpretation.imageMeaning}\n解释：${interpretation.interpretation}\n条件：${interpretation.condition}`,
    buildZhugeTopicFocus(data, question, selected?.focusTopic),
    readingEvidence('zhuge', options, {
      qushu: () => `五钱按原序${data.draws.map(item => item.polarity).join('')}，${yangCount}阳${yinCount}阴，得第${data.number}卦。不得转算三数签。`,
      shiyi: () => `${data.name}卦诗「${data.poem}」；释义所附条件：${interpretation.condition.replace(/[。；]+$/u, "")}。条件不属于卦诗原句。`,
    }),
    options?.includeClassics !== false && classical
      ? `【传统取象资料】\n${classical.element}与${classical.title}“${classical.quote}”：${classical.meaning}`
      : '',
    selected ? `【解读选择】\n${selected.section}` : '',
    options?.includeClassics && !classical
      ? '【来源说明】\n当前卦谱来源尚待独立核验，不补造经典出处。'
      : '',
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { text: user };
}

export async function calculateZhuge(
  input: Input,
  _now: string,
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
    const data = makeCoinsData(symbol, drawMethod, await loadStaticDataset<CoinEntry[]>('zhuge-coins', staticDataset));
    return {
      data,
      summary: {
        title: '诸葛神数',
        tags: ['五枚铜钱', `卦象：${data.symbol}`, data.name, data.grade],
        lines: [data.poem],
      },
      prompt: buildCoinsPrompt(data, input.question, input.prompt),
    };
  }

  if (mode === 'numbers') {
    if (!input.zhuge.numbers) throw inputError('诸葛神数数字取签缺少三个数字参数。', 'zhuge.numbers');
    const signs = await loadStaticDataset<ZhugeSignEntry[]>('zhuge-signs', staticDataset);
    const data = makeNumbersData(input.zhuge.numbers, signs);
    return {
      data,
      summary: {
        title: '诸葛神数',
        tags: [`数字：${data.numbers.join('·')}`, `第${data.number}签`],
        lines: [data.sign.poem],
      },
      prompt: buildSignPrompt(data, input.question, input.prompt),
    };
  }

  if (!input.zhuge.text) throw inputError('诸葛神数汉字取签缺少三个汉字参数。', 'zhuge.text');
  const [signs, strokes] = await loadTextTables(staticDataset);
  const data = makeTextData(input.zhuge.text, signs, strokes);
  return {
    data,
    summary: {
      title: '诸葛神数',
      tags: [`三字：${data.text}`, `第${data.number}签`],
      lines: [data.sign.poem],
    },
    prompt: buildSignPrompt(data, input.question, input.prompt),
  };
}

function loadTextTables(load?: StaticDatasetLoader) {
  return Promise.all([
    loadStaticDataset<ZhugeSignEntry[]>('zhuge-signs', load),
    loadStaticDataset<StrokesByCharacter>('zhuge-strokes', load),
  ]);
}

export async function promptForZhuge(
  value: unknown,
  question: string,
  options: Input['prompt'],
  _now: string,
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

  if (raw.mode === 'coins') {
    if (
      !raw.draw ||
      (raw.draw.method !== 'random' && raw.draw.method !== 'manual') ||
      typeof raw.symbol !== 'string'
    ) {
      throw snapshotTampered('诸葛神数铜钱结果缺少有效卦象或起卦方式。');
    }
    const entries = await loadStaticDataset<CoinEntry[]>('zhuge-coins', staticDataset);
    let expected;
    try {
      expected = makeCoinsData(normalizeCoinPattern(raw.symbol), raw.draw.method, entries);
    } catch {
      throw snapshotTampered('诸葛神数铜钱卦象资料无效或已被篡改。');
    }
    assertSavedSnapshotMatch(raw, expected, '卦面或五枚铜钱的结果与卦象不一致。');
    return buildCoinsPrompt(expected, question, options);
  }

  if (raw.mode === 'numbers') {
    if (!Array.isArray(raw.numbers) || raw.numbers.length !== 3) {
      throw snapshotTampered('诸葛神数数字取签结果缺少三组数字。');
    }
    const signs = await loadStaticDataset<ZhugeSignEntry[]>('zhuge-signs', staticDataset);
    let expected;
    try {
      expected = makeNumbersData([raw.numbers[0], raw.numbers[1], raw.numbers[2]] as [
        number,
        number,
        number,
      ], signs);
    } catch {
      throw snapshotTampered('诸葛神数数字取签资料无效或已被篡改。');
    }
    assertSavedSnapshotMatch(raw, expected, '取数或签面与输入的数字不一致。');
    return buildSignPrompt(expected, question, options);
  }

  if (raw.mode !== 'text' || typeof raw.text !== 'string') {
    throw snapshotTampered('诸葛神数结果缺少有效取数或卦象资料。');
  }
  const [signs, strokes] = await loadTextTables(staticDataset);
  let expected;
  try {
    expected = makeTextData(raw.text, signs, strokes);
  } catch {
    throw snapshotTampered('诸葛神数测字资料无效或已被篡改。');
  }
  assertSavedSnapshotMatch(raw, expected, '笔画、取数或签面与输入的三字不一致。');
  return buildSignPrompt(expected, question, options);
}
