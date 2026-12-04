import type { Method } from '../../../method-meta';
import { loadStylesheets } from '../../../lib/load-stylesheets';
import { preloadCalculateEngine } from '../../../workers/calc-runner';
import { preloadBoardCommonCss, preloadVisualBoardAssets } from '../boards/shared/board-registry';


let resultCssPromise: Promise<void> | null = null;
function ensureResultCssLoaded(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (!resultCssPromise) {
    resultCssPromise = Promise.all([
      import('../../../styles/result-workbench.css?url'),
      import('../../../styles/bazi-classics.css?url'),
    ])
      .then((styles) => loadStylesheets(styles.map((style) => style.default)))
      .catch((error) => {
        resultCssPromise = null;
        throw error;
      });
  }
  return resultCssPromise;
}

export function preloadResultPageStyles(): void {
  void ensureResultCssLoaded().catch(() => {});
}

export function preloadResultWorkspace(
  method?: Method,
  opts?: { skipCalculator?: boolean },
): void {
  preloadResultPageStyles();
  if (method) {
    if (!opts?.skipCalculator) {
      preloadCalculateEngine(method);
    }
    preloadVisualBoardAssets(method);
  } else {
    preloadBoardCommonCss();
  }
}

