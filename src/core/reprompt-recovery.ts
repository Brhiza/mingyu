/** 令牌中的出生资料尚未通过摘要校验，不用于自动重排或填充表单。 */
const retryInstructions = '可用保存的完整盘面追问。若只有令牌，请核对原始出生资料、地点与时区、排盘选项和参考时刻后重新排盘。';

export const staticDataMismatch = '追问令牌与当前典籍版本不一致。' + retryInstructions;
export const digestMismatch = '重建盘面与原盘摘要不一致。' + retryInstructions;

export function repromptRecoveryMessage(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && error.code === 'REPROMPT_TOKEN_INVALID'
    && (error.message === staticDataMismatch || error.message === digestMismatch) ? error.message : undefined;
}
