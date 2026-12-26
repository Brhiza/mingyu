export const NO_RESULT_QUESTION = '未指定具体问题';

// Engine prompts put the question after a generated heading. Keep the complete
// tail opaque to heading-based transforms, including headings inside the question.
const questionHeading = /^[^\S\r\n]*(【(?:问题|所问|用户问题|用户具体问题|任务与提问)】)[^\S\r\n]*(?:\r?\n|$)/m;
const allQuestionHeadings = new RegExp(questionHeading.source, 'gm');

function quoteInlineValue(value: string): string {
  return JSON.stringify(value).replace(/[\u0085\u2028\u2029<>【】]/gu, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** 单行资料按原值排盘。仅在插入提示词时把换行和结构分隔符写成可还原的字符串。 */
export function promptInlineValue(value = ''): string {
  return /[\r\n\v\f\u0085\u2028\u2029<>]|^\s*【/u.test(value) ? quoteInlineValue(value) : value;
}

export function promptSynastryNames(input?: { person1?: { name?: string }; person2?: { name?: string } }) {
  // 双方姓名也会出现在派生盘标题中，不能提前闭合题头。
  const name = (value: string) => /[【】]/u.test(value) ? quoteInlineValue(value) : promptInlineValue(value);
  return {
    person1: name(input?.person1?.name?.trim() || '第一人'),
    person2: name(input?.person2?.name?.trim() || '第二人'),
  };
}

/** 问题已独立成段时，正文中的同名标题只作引文，避免后续分档和角色拆分再次误切。 */
export function quoteBodyQuestionHeadings(body: string): string {
  return body.replace(allQuestionHeadings, '> $&');
}

/** 自定义框架允许多行，内部题头只作补充说明，不参与系统分段。 */
export function quotePromptSubheadings(body: string): string {
  return body.replace(/^([^\S\r\n\u2028\u2029]*)(?=【)/gmu, '> $1');
}

export function splitPromptQuestion(text: string) {
  const match = questionHeading.exec(text);
  return match
    ? {
        body: text.slice(0, match.index).trimEnd(),
        questionSection: text.slice(match.index).replace(/^[^\S\r\n]+/, ''),
      }
    : { body: text, questionSection: '' };
}

export function joinPromptQuestion(body: string, questionSection: string): string {
  return [body.trimEnd(), questionSection].filter(Boolean).join('\n\n');
}

export function formatPromptQuestion(question: string): string {
  return `【问题】\n${question}`;
}

/** Engine renderers may put generated sections after the question. Move only the
 * known verbatim question to the end before processing those sections. */
export function movePromptQuestionToEnd<T extends { text?: string }>(prompt: T, question: string): T {
  const raw = prompt.text;
  if (!raw || !question) return prompt;
  // 优先认完整原问题恰好落在末尾的标题。问题本身可含任意标题，不能倒数第一个标题截取。
  let candidate: { index: number; heading: string; end: number } | undefined;
  for (const match of raw.matchAll(allQuestionHeadings)) {
    const start = match.index + match[0].length;
    if (!raw.startsWith(question, start)) continue;
    const end = start + question.length;
    if (end === raw.length || (!candidate && /^\r?\n\r?\n/.test(raw.slice(end)))) {
      candidate = { index: match.index, heading: match[1], end };
      if (end === raw.length) break;
    }
  }
  if (!candidate) return prompt;
  const body = joinPromptQuestion(raw.slice(0, candidate.index), raw.slice(candidate.end).trimStart());
  const text = joinPromptQuestion(quoteBodyQuestionHeadings(body), `${candidate.heading}\n${question}`);
  return text === raw ? prompt : { ...prompt, text };
}
