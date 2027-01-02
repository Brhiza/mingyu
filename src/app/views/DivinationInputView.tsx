import * as React from 'react';
import '../../styles/divination-studio.css';
import { SubPillBar, PageHeader } from '../../components/ui/index';
import { methodLabels, type Method } from '../../method-meta';
import type { CustomOracleRestorePayload } from '../components/divination/CustomOraclePanel';
import type { DivinationFormMethod } from '../../web/workspace/chart-tabs';
import { preloadVisualBoardAssets } from '../components/boards/shared/board-registry';
import { preloadCalculateEngine } from '../../workers/calc-runner';
import { DesktopFormAction, FormFallback, RoutedDivinationForm } from './workspace-form-controls';
import {
  DIVINATION_CARDS_SUB_ITEMS,
  DIVINATION_SANSHAN_SUB_ITEMS,
  DIVINATION_TOP_TABS,
  resolveDivinationTopTab,
  type DivinationCardsSubId,
  type DivinationCenterMethod,
  type DivinationSanshanSubId,
  type DivinationTopTabId,
} from '../workspace-catalog';
import { isStandaloneHomeMethod } from '../workspace-router';

const LazyCustomOraclePanel = React.lazy(() =>
  import('../components/divination/CustomOraclePanel').then((m) => ({
    default: m.CustomOraclePanel,
  })),
);

export interface DivinationInputViewProps {
  activeDivId: DivinationCenterMethod;
  activeDivMethod: DivinationFormMethod;
  divinationLatestPayloadRef: React.MutableRefObject<Record<string, unknown>>;
  pendingQuestionRef?: React.MutableRefObject<{ method: DivinationFormMethod; text: string } | null>;
  customOracleRestorePayload?: CustomOracleRestorePayload | null;
  onNavigateHome: () => void;
  onOpenConnect?: () => void;
  onSelectMethod: (id: DivinationCenterMethod) => void;
  onExecuteDivination: (method: Method, payload: Record<string, unknown>) => void;
}

export function consumePendingDivinationQuestion(
  pendingQuestionRef: React.MutableRefObject<{ method: DivinationFormMethod; text: string } | null> | undefined,
  activeDivMethod: DivinationFormMethod,
): string | null {
  const pending = pendingQuestionRef?.current;
  if (!pending || !pendingQuestionRef) return null;
  pendingQuestionRef.current = null;
  const trimmed = pending.text.trim();
  return pending.method === activeDivMethod && trimmed ? trimmed : null;
}

export function DivinationInputView({
  activeDivId,
  activeDivMethod,
  divinationLatestPayloadRef,
  pendingQuestionRef,
  customOracleRestorePayload = null,
  onNavigateHome,
  onOpenConnect,
  onSelectMethod,
  onExecuteDivination,
}: DivinationInputViewProps) {
  const activeTopTab = resolveDivinationTopTab(activeDivId);
  const isCardTable = activeTopTab === 'cards';
  const isSsgwAltar = activeTopTab === 'sanshan';
  const lastSanshanRef = React.useRef<DivinationSanshanSubId>('ssgw');
  const lastCardsRef = React.useRef<DivinationCardsSubId>('tarot');
  const subTrackRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const track = subTrackRef.current;
    if (!track || track.scrollWidth <= track.clientWidth) return;
    const activeBtn = track.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!activeBtn) return;
    track.scrollLeft = Math.max(
      0,
      activeBtn.offsetLeft - track.clientWidth / 2 + activeBtn.clientWidth / 2,
    );
  }, [activeDivId]);

  React.useEffect(() => {
    if (isSsgwAltar) lastSanshanRef.current = activeDivId as DivinationSanshanSubId;
    if (isCardTable) lastCardsRef.current = activeDivId as DivinationCardsSubId;
  }, [activeDivId, isCardTable, isSsgwAltar]);

  const handleTopTabChange = (next: DivinationTopTabId) => {
    onSelectMethod(next === 'sanshan' ? lastSanshanRef.current : next === 'cards' ? lastCardsRef.current : next);
  };

  const secondaryBarConfig =
    activeTopTab === 'sanshan'
      ? {
          ariaLabel: '三山签筶方式',
          items: DIVINATION_SANSHAN_SUB_ITEMS,
          value: activeDivId as DivinationSanshanSubId,
        }
      : activeTopTab === 'cards'
        ? {
            ariaLabel: '抽牌占卜体系',
            items: DIVINATION_CARDS_SUB_ITEMS,
            value: activeDivId as DivinationCardsSubId,
          }
        : null;

  React.useEffect(() => {
    if (activeDivId === 'custom-oracle') return;
    preloadCalculateEngine(activeDivMethod);
    preloadVisualBoardAssets(activeDivMethod);
  }, [activeDivId, activeDivMethod]);
  const [seededQuestion, setSeededQuestion] = React.useState<{
    method: DivinationFormMethod;
    text: string;
  } | null>(null);

  React.useEffect(() => {
    if (pendingQuestionRef?.current) {
      const matched = consumePendingDivinationQuestion(pendingQuestionRef, activeDivMethod);
      setSeededQuestion(matched ? { method: activeDivMethod, text: matched } : null);
      return;
    }
    setSeededQuestion((prev) => (prev && prev.method !== activeDivMethod ? null : prev));
  }, [activeDivMethod, pendingQuestionRef]);

  const panel = <FormFallback>
    {activeDivId === 'custom-oracle' ? <LazyCustomOraclePanel restorePayload={customOracleRestorePayload} onOpenConnect={onOpenConnect} />
      : <RoutedDivinationForm key={activeDivMethod} method={activeDivMethod} onOpenConnect={onOpenConnect}
        initialPayload={seededQuestion?.method === activeDivMethod ? { question: seededQuestion.text } : undefined}
        latestPayload={divinationLatestPayloadRef} onExecute={onExecuteDivination} />}
  </FormFallback>;

  return (
    <div
      className={`workspace-ui-screen w-full grid grid-cols-[minmax(0,_1fr)] min-w-0 max-w-(--ws-canvas) gap-3 my-0 mx-auto max-[679.01px]:gap-1.5 workspace-focused-page workspace-divination-page is-wide is-live-chart-page${
        isCardTable ? ' is-card-table-page' : isSsgwAltar ? ' is-ssgw-altar-page' : ''
      }`}
    >
      {isStandaloneHomeMethod(activeDivId) ? (
        <>
          <PageHeader
            title={methodLabels[activeDivMethod] ?? activeDivId}
            rightSlot={<DesktopFormAction onClick={onNavigateHome} />}
          />
          {panel}
        </>
      ) : (
        <>
          <SubPillBar
            ariaLabel="占卜术数选择"
            value={activeTopTab}
            items={DIVINATION_TOP_TABS}
            onValueChange={handleTopTabChange}
          />
          {secondaryBarConfig ? (
            <div
              className={`divination-group-shell ${
                activeTopTab === 'cards' ? 'is-card-group' : 'is-sanshan-group'
              }`}
            >
              <nav
                aria-label={secondaryBarConfig.ariaLabel}
                className="divination-sub-nav"
                data-testid="divination-sub-nav"
                data-count={secondaryBarConfig.items.length}
              >
                <div
                  ref={subTrackRef}
                  role="tablist"
                  aria-label={secondaryBarConfig.ariaLabel}
                  className="divination-sub-track ws-scroll-fade-x ws-scroll-fade-sm"
                >
                  {secondaryBarConfig.items.map((item) => {
                    const active = secondaryBarConfig.value === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={`divination-sub-tab border-0 bg-transparent transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary${active ? ' is-active' : ''}`}
                        onClick={() => onSelectMethod(item.id)}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </nav>
              <div className="divination-group-stage">
                {panel}
              </div>
            </div>
          ) : panel}
        </>
      )}
    </div>
  );
}

export default DivinationInputView;
