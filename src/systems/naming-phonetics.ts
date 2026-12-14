export type PhoneticNameChar = {
  char: string;
  pinyin?: string;
  surnameReading?: string;
  kangxiStrokes: number;
  simplifiedStrokes?: number | null;
};

export function firstNameReading(pinyin?: string): string {
  return pinyin?.split(/[,，、/\s]+/)[0] ?? '';
}

export function allNameReadings(pinyin?: string): string[] {
  if (!pinyin) return [];
  return [...new Set(pinyin.split(/[,，、/\s]+/).map((s) => s.trim()).filter(Boolean))];
}

export function nameReading(item: { pinyin?: string; surnameReading?: string }): string | undefined {
  return 'surnameReading' in item && typeof item.surnameReading === 'string' ? item.surnameReading : item.pinyin;
}

export function nameReadingTones(item: Pick<PhoneticNameChar, 'pinyin' | 'surnameReading'>) {
  return allNameReadings(nameReading(item)).map(reading => `${reading}，${detectToneCategory(reading)}`);
}

export function baseNameReading(pinyin: string): string {
  return pinyin.toLowerCase().replace(/[üǖǘǚǜ]/gu, 'v').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/v/g, 'ü');
}

export function detectToneCategory(pinyin?: string): '平' | '仄' | '待考' {
  const first = firstNameReading(pinyin);
  if (/[āēīōūǖáéíóúǘ]/u.test(first)) return '平';
  if (/[ǎěǐǒǔǚàèìòùǜ]/u.test(first)) return '仄';
  return '待考';
}

function detectToneNumber(pinyin?: string): 1 | 2 | 3 | 4 | 0 {
  const first = firstNameReading(pinyin);
  if (/[āēīōūǖ]/u.test(first)) return 1;
  if (/[áéíóúǘ]/u.test(first)) return 2;
  if (/[ǎěǐǒǔǚ]/u.test(first)) return 3;
  if (/[àèìòùǜ]/u.test(first)) return 4;
  return 0;
}

const INITIAL_FINAL_RE = /^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])(.*)$/;

function splitInitialFinal(baseReading: string): { initial: string; final: string } {
  const m = INITIAL_FINAL_RE.exec(baseReading);
  if (!m) return { initial: '', final: baseReading };
  let initial = m[1]!;
  let final = m[2]!;
  if ((initial === 'j' || initial === 'q' || initial === 'x' || initial === 'y') && final.startsWith('u')) {
    final = `ü${final.slice(1)}`;
  }
  if (initial === 'y') {
    initial = '';
    if (final === 'i' || final === 'in' || final === 'ing' || final === 'ü' || final === 'üe' || final === 'üan' || final === 'ün') {
      // keep standard finals like i / in / ing / ü / üe / üan / ün
    } else if (final === 'ou') {
      final = 'iu';
    } else if (final.startsWith('i')) {
      // yi -> i already handled
    } else {
      final = `i${final}`;
    }
  } else if (initial === 'w') {
    initial = '';
    final = final === 'u' ? 'u' : final === 'ei' ? 'ui' : final === 'en' ? 'un' : `u${final}`;
  }
  return { initial, final };
}

/** 确定性评估姓名简体笔画难度、跨度与声调平仄/双声叠韵/三连上声拗口特征（纯渲染期函数）。 */
export function evaluatePhoneticsAndForm(chars: readonly PhoneticNameChar[]) {
  const parsed = chars.map((c) => {
    const reading = firstNameReading(nameReading(c));
    const base = reading ? baseNameReading(reading) : '';
    const { initial, final } = splitInitialFinal(base);
    return {
      char: c.char,
      reading,
      base,
      initial,
      final,
      toneCat: detectToneCategory(reading),
      toneNum: detectToneNumber(reading),
      simplified: c.simplifiedStrokes ?? null,
    };
  });

  const alliterationPairs: string[] = [];
  const rhymePairs: string[] = [];
  for (let i = 1; i < parsed.length; i += 1) {
    const prev = parsed[i - 1]!;
    const curr = parsed[i]!;
    if (!prev.base || !curr.base) continue;
    if (prev.initial && prev.initial === curr.initial && prev.base !== curr.base) {
      alliterationPairs.push(`${prev.char}${curr.char}(${curr.initial})`);
    }
    if (prev.final && prev.final === curr.final && prev.initial !== curr.initial) {
      rhymePairs.push(`${prev.char}${curr.char}(${curr.final})`);
    }
  }

  const tones = parsed.map((p) => p.toneCat);
  const allFlat = tones.every((t) => t === '平');
  const allOblique = tones.every((t) => t === '仄');
  const threeThirdTones = parsed.length >= 3 && parsed.some((_, i) =>
    i >= 2 && parsed[i]!.toneNum === 3 && parsed[i - 1]!.toneNum === 3 && parsed[i - 2]!.toneNum === 3);

  const bracketed = (s: string) => s.replace(/\(([^)]+)\)/g, '[$1]');
  const soundWarnings = [
    allFlat ? '全平偏直' : allOblique ? '全仄偏急' : '',
    threeThirdTones ? '三连上声变调拗口' : '',
    alliterationPairs.length ? `双声·${alliterationPairs.map(bracketed).join('、')}` : '',
    rhymePairs.length ? `叠韵·${rhymePairs.map(bracketed).join('、')}` : '',
  ].filter(Boolean);

  const simplifiedCounts = parsed.map((p) => p.simplified);
  // 康熙数理笔画与实际简体书写笔画不可互补。
  const knownCounts = simplifiedCounts.filter((value): value is number => value !== null);
  const complete = knownCounts.length === simplifiedCounts.length;
  const simplifiedTotal = complete ? knownCounts.reduce((sum, n) => sum + n, 0) : null;
  const hardChars = parsed.filter((p) => p.simplified !== null && p.simplified >= 16).map((p) => `${p.char}(${p.simplified}画)`);
  const simplifiedSpan = !complete ? null : knownCounts.length ? Math.max(...knownCounts) - Math.min(...knownCounts) : 0;
  const formWarnings = [
    hardChars.length ? `高笔画难写·${hardChars.map(bracketed).join('、')}` : '',
    simplifiedSpan !== null && simplifiedSpan >= 10 ? `简笔跨度${simplifiedSpan}画` : '',
  ].filter(Boolean);

  return {
    simplifiedTotal,
    simplifiedLabel: simplifiedTotal === null ? '简体总笔画待考' : `简体${simplifiedTotal}画`,
    missingReading: parsed.some(item => !item.base),
    toneLabel: tones.includes('平') && tones.includes('仄') ? '平仄错落' : tones.includes('待考') ? '平仄待考' : '平仄单一',
    simplifiedCounts,
    hardChars,
    simplifiedSpan,
    tones,
    tonePattern: tones.join('–'),
    allFlat,
    allOblique,
    threeThirdTones,
    alliterationPairs,
    rhymePairs,
    soundWarnings,
    formWarnings,
  };
}

const NAMING_BAD_GLOSS_RE = /[恐惧恨怒愁悲哀忧怨]|文言助词|助词|语气词|叹词|疑问词|代词|介词|连词|象声词|拟声词|量词|副词|古同|作姓|^姓$|^[ａ-ｚa-z][．.]/i;
const NAMING_LOW_PRIORITY_RE = /引文|说话|指中国.*省|省.*简称|朝代名|存着，怀着|放纵，无拘束|惊惶，慌忙|冷清|凄清/;
const NAMING_POSITIVE_GLOSS_RE = /水气|云|雾|雨|风|光|星|山|河|溪|玉|吉祥|吉详|祥瑞|预兆|吉|美|雅|清|纯净|清澈|高洁|高尚|静|明|高|远|智|涵|包容|涵养|敬慕|早晨|和平|安定|平静|著作|书画|展开|光明|温暖|深明|通达|风度|长廊|气度/;

/** 先配对剥离完整 `（...）` / `(...)` / `〔...〕` 注释块，避免内部 `；` 把括号切裂。 */
function stripBalancedAnnotations(raw: string, stripBrackets: boolean): string {
  let out = '';
  let parenDepth = 0;
  let fullParenDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch === '（') { fullParenDepth++; continue; }
    if (ch === '）') { if (fullParenDepth > 0) fullParenDepth--; continue; }
    if (ch === '(') { parenDepth++; continue; }
    if (ch === ')') { if (parenDepth > 0) parenDepth--; continue; }
    if (stripBrackets) {
      if (ch === '〔') { bracketDepth++; continue; }
      if (ch === '〕') { if (bracketDepth > 0) bracketDepth--; continue; }
    }
    if (fullParenDepth === 0 && parenDepth === 0 && (!stripBrackets || bracketDepth === 0)) {
      out += ch;
    }
  }
  return out;
}

/** 为起名场景智能提取干净完整的词典义项，优先契合人名意象的现代实义，绝不半途截断成语。 */
export function extractNamingDefinition(raw?: string | null, isSurname = false): string {
  if (!raw) return '待考';
  const withoutParens = stripBalancedAnnotations(raw, false);
  const parseSense = (rawTrim: string, order: number, allowCompound: boolean) => {
    if (!rawTrim || /^[ａ-ｚa-z][．.]/i.test(rawTrim)) return null;
    const isCompound = rawTrim.startsWith('〔');
    if (isCompound && !allowCompound) return null;
    const clean = (isCompound ? stripBalancedAnnotations(rawTrim, true) : rawTrim).trim();
    if (!clean || /^见“[^”]+”[。.]?$/u.test(clean)) return null;
    const colonIdx = clean.search(/[:：]/);
    const glossRaw = colonIdx >= 0 ? clean.slice(0, colonIdx) : clean;
    const examplesRaw = colonIdx >= 0 ? clean.slice(colonIdx + 1) : '';
    const gloss = glossRaw.trim().replace(/[。，、\s]+$/g, '');
    if (!gloss || NAMING_BAD_GLOSS_RE.test(gloss)) return null;
    const examples = examplesRaw
      .split(/[。，、\s]+/)
      .map((item) => item.trim())
      .filter((item) => /^[\p{Script=Han}]{2,4}$/u.test(item) && !/[恐惧恨怒愁悲哀忧怨]|冷清|凄清/u.test(item));
    let score = isCompound ? -10 : 0;
    if (!isSurname) {
      if (NAMING_POSITIVE_GLOSS_RE.test(gloss)) score += 30;
      if (NAMING_LOW_PRIORITY_RE.test(gloss)) score -= 25;
      if (gloss.length >= 2 && gloss.length <= 30) score += 10;
    }
    score -= order * 0.1;
    return { gloss, examples, score };
  };

  const parts = withoutParens.split(/[；;]+/).map((part) => part.trim());
  let senses = parts.map((part, order) => parseSense(part, order, false))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  if (!senses.length) {
    senses = parts.map((part, order) => parseSense(part, order, true))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }

  if (!senses.length) return '待考';
  senses.sort((a, b) => b.score - a.score);
  const picked: string[] = [];
  for (const s of senses) {
    if (picked.includes(s.gloss)) continue;
    const ex = s.examples[0] && s.gloss.length <= 8 ? `${s.gloss}（${s.examples[0]}）` : s.gloss;
    picked.push(ex);
    if (picked.length >= 2 || picked.join('；').length >= 22) break;
  }
  return picked.join('；') || '待考';
}
