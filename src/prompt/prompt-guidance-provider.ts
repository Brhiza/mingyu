export type PromptReplyStyle = 'standard' | 'concise' | 'deep';

export interface PromptGuidanceOptions {
  enableContract?: boolean;
  replyStyle?: PromptReplyStyle;
  topTaskAnchor?: boolean;
  customFramework?: string;
}

export type PromptGuidanceProvider = () => PromptGuidanceOptions | undefined;

let defaultGuidanceProvider: PromptGuidanceProvider | null = null;

/** 供浏览器设置模块注册全局提示词偏好；Node/Worker 无状态环境默认不注册。 */
export function setDefaultPromptGuidanceProvider(provider: PromptGuidanceProvider | null): void {
  if (typeof window !== 'undefined') defaultGuidanceProvider = provider;
}

export function getDefaultPromptGuidanceProvider(): PromptGuidanceProvider | null {
  return typeof window === 'undefined' ? null : defaultGuidanceProvider;
}
