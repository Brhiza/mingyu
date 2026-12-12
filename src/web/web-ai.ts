import { clearWebAiValues, commitWebAiValues, WEB_AI_STORAGE_KEYS } from './web-ai-core';
import { clearCachedBuiltinAiModel } from './web-ai-diagnosis';

export * from './web-ai-core';
export {
  diagnoseWebAiConnection,
  fetchBuiltinAiStatus,
  formatWebAiModelLabel,
  getCachedBuiltinAiModel,
  type AiConnectionDiagnosis,
  type BuiltinAiStatus,
} from './web-ai-diagnosis';
export {
  WebAiProfileLimitError,
  activateWebAiProfile,
  deleteWebAiProfile,
  getActiveWebAiProfileId,
  loadWebAiProfiles,
  saveWebAiProfile,
  type AiConfigProfile,
} from './web-ai-profiles';

export function clearWebAiConfig() {
  clearCachedBuiltinAiModel();
  return commitWebAiValues(() => [...clearWebAiValues(), [WEB_AI_STORAGE_KEYS.builtinToken, null]]);
}
