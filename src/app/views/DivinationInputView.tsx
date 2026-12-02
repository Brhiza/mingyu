import * as React from 'react';
import '../../styles/divination-studio.css';
import { ChevronLeft } from 'lucide-react';
import { SubPillBar, Button, PageHeader } from '../../components/ui';
import { methodLabels, type Method } from '../../method-meta';
import type { ShiyueOracleRestorePayload } from '../components/divination/ShiyueOraclePanel';
import type { DivinationFormMethod } from '../../v2-ui/chart-tabs';
import { preloadVisualBoardAssets } from '../../web-boards';
import { preloadCalculateEngine } from '../../workers/calc-runner';
import { WorkspaceSkeleton } from '../components/WorkspaceSkeleton';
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

const LazyDivinationFormPanel = React.lazy(
  () => import('../components/divination/DivinationFormPanel'),
);
const LazyShiyueOraclePanel = React.lazy(() =>
  import('../components/divination/ShiyueOraclePanel').then((m) => ({
    default: m.ShiyueOraclePanel,
  })),
);

export interface DivinationInputViewProps {
  activeDivId: DivinationCenterMethod;
  activeDivMethod: DivinationFormMethod;
  divinationLatestPayloadRef: React.MutableRefObject<Record<string, unknown>>;
  pendingQuestionRef?: React.MutableRefObject<{ method: DivinationFormMethod; text: string } | null>;
  shiyueRestorePayload?: ShiyueOracleRestorePayload | null;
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
  shiyueRestorePayload = null,
  onNavigateHome,
  onOpenConnect,
  onSelectMethod,
  onExecuteDivination,
}: DivinationInputViewProps) {
  const isCardTable =
    activeDivId === 'tarot' ||
    activeDivId === 'lenormand' ||
    activeDivId === 'runes' ||
    activeDivId === 'ziwei-cards' ||
    activeDivId === 'yapai' ||
    activeDivId === 'shiyue-oracle';
  const isSsgwAltar = activeDivId === 'ssgw' || activeDivId === 'sanshan-shengbei';
  const activeTopTab = resolveDivinationTopTab(activeDivId);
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
    if (activeDivId === 'ssgw' || activeDivId === 'sanshan-shengbei') {
      lastSanshanRef.current = activeDivId;
    } else if (
      activeDivId === 'tarot' ||
      activeDivId === 'lenormand' ||
      activeDivId === 'runes' ||
      activeDivId === 'ziwei-cards' ||
      activeDivId === 'yapai' ||
      activeDivId === 'shiyue-oracle'
    ) {
      lastCardsRef.current = activeDivId;
    }
  }, [activeDivId]);

  const handleTopTabChange = React.useCallback(
    (next: DivinationTopTabId) => {
      if (next === 'sanshan') {
        onSelectMethod(lastSanshanRef.current);
        return;
      }
      if (next === 'cards') {
        onSelectMethod(lastCardsRef.current);
        return;
      }
      onSelectMethod(next);
    },
    [onSelectMethod],
  );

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
    if (activeDivId === 'shiyue-oracle') return;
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
    if (seededQuestion && seededQuestion.method !== activeDivMethod) {
      setSeededQuestion(null);
    }
  });

  const panelContent =
    activeDivId === 'shiyue-oracle' ? (
      <LazyShiyueOraclePanel restorePayload={shiyueRestorePayload} />
    ) : (
      <LazyDivinationFormPanel
        key={activeDivMethod}
        method={activeDivMethod}
        initialPayload={
          seededQuestion?.method === activeDivMethod
            ? { question: seededQuestion.text }
            : undefined
        }
        showSubmitButton
        onOpenConnect={onOpenConnect}
        onChange={(next) => {
          divinationLatestPayloadRef.current = next;
        }}
        onSubmit={(submitted) => {
          onExecuteDivination(activeDivMethod, submitted ?? divinationLatestPayloadRef.current);
        }}
      />
    );

  return (
    <div
      className={`workspace-ui-screen workspace-focused-page workspace-divination-page is-wide is-live-chart-page${
        isCardTable ? ' is-card-table-page' : isSsgwAltar ? ' is-ssgw-altar-page' : ''
      }`}
    >
      {isStandaloneHomeMethod(activeDivId) ? (
        <>
          <PageHeader
            title={methodLabels[activeDivMethod] ?? activeDivId}
            rightSlot={
              <Button
                variant="secondary"
                size="sm"
                className="ws-desktop-only-action hidden min-[680px]:inline-flex"
                onClick={onNavigateHome}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>返回</span>
              </Button>
            }
          />
          <React.Suspense fallback={<WorkspaceSkeleton variant="form" />}>
            {panelContent}
          </React.Suspense>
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
                  className="divination-sub-track"
                >
                  {secondaryBarConfig.items.map((item) => {
                    const active = secondaryBarConfig.value === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={`divination-sub-tab${active ? ' is-active' : ''}`}
                        onClick={() => onSelectMethod(item.id)}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </nav>
              <div className="divination-group-stage">
                <React.Suspense fallback={<WorkspaceSkeleton variant="form" />}>
                  {panelContent}
                </React.Suspense>
              </div>
            </div>
          ) : (
            <React.Suspense fallback={<WorkspaceSkeleton variant="form" />}>
              {panelContent}
            </React.Suspense>
          )}
        </>
      )}
    </div>
  );
}

export default DivinationInputView;
