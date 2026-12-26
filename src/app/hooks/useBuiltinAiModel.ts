import * as React from 'react';
import { BUILTIN_AI_BASE_URL, type AiConfig } from '../../lib/ai-config';
import { fetchBuiltinAiStatus, getCachedBuiltinAiModel } from '../../web/web-ai';

/**
 * 在内置 AI 模式下自动拉取并缓存服务端实际模型展示名；切出内置模式时自动清空。
 */
export function useBuiltinAiModel(
  config: Pick<AiConfig, 'baseUrl' | 'model' | 'builtinToken'>,
): string | undefined {
  const isBuiltinConfig = config.baseUrl.trim() === BUILTIN_AI_BASE_URL || config.model.trim() === 'builtin';
  const [builtinModel, setBuiltinModel] = React.useState<string | undefined>(() => getCachedBuiltinAiModel());

  React.useEffect(() => {
    if (!isBuiltinConfig) {
      setBuiltinModel(undefined);
      return;
    }
    const controller = new AbortController();
    void fetchBuiltinAiStatus(fetch, config.builtinToken ?? '', controller.signal).then((next) => {
      if (!controller.signal.aborted) setBuiltinModel(next.model);
    });
    return () => controller.abort();
  }, [isBuiltinConfig, config.builtinToken]);

  return builtinModel;
}
