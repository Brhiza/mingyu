export type FortuneTimingMode = 'auto' | 'natal' | 'years' | 'months' | 'days';

export type FortuneTimingModeProvider = () => FortuneTimingMode | undefined;

let defaultTimingModeProvider: FortuneTimingModeProvider | null = null;
let transientTimingModeOverride: FortuneTimingMode | undefined;

/** 供浏览器全局配置注册默认岁运时间窗偏好；Node/Worker 无状态环境默认不注册。 */
export function setDefaultFortuneTimingModeProvider(provider: FortuneTimingModeProvider | null): void {
  defaultTimingModeProvider = provider;
}

export function getDefaultFortuneTimingModeProvider(): FortuneTimingModeProvider | null {
  return defaultTimingModeProvider;
}

/** 供结果页单次查看或快捷切换临时指定岁运时间窗（传入 undefined 恢复全局设置）。 */
export function setTransientFortuneTimingMode(mode: FortuneTimingMode | undefined): void {
  transientTimingModeOverride = mode;
}

export function getTransientFortuneTimingMode(): FortuneTimingMode | undefined {
  return transientTimingModeOverride;
}
