// Engine prompts put the question after a generated heading. Keep the complete
// tail opaque to heading-based transforms, including headings inside the question.
const questionHeading = /^(【(?:问题|所问|用户问题|用户具体问题)】)(?:\r?\n|$)/m;

export function splitPromptQuestion(text: string) {
  const match = questionHeading.exec(text);
  return match
    ? { body: text.slice(0, match.index).trimEnd(), questionSection: text.slice(match.index) }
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
  if (!prompt.text) return prompt;
  const heading = questionHeading.exec(prompt.text);
  if (!heading) return prompt;
  const start = heading.index + heading[0].length;
  if (!question || prompt.text.slice(start, start + question.length) !== question) return prompt;
  const end = start + question.length;
  if (end < prompt.text.length && !/^\r?\n\r?\n/.test(prompt.text.slice(end))) return prompt;
  const body = joinPromptQuestion(prompt.text.slice(0, heading.index), prompt.text.slice(end).trimStart());
  const text = joinPromptQuestion(body, `${heading[1]}\n${question}`);
  return text === prompt.text ? prompt : { ...prompt, text };
}
