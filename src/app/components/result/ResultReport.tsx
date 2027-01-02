import * as React from 'react';
import { Button } from '../../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody } from '../../../components/ui/dialog';
import { extractReportSections, hasReportContent, loadReportDigest } from '../../../web/web-report';
import { useWorkspaceDetailDismiss } from '../../contexts/WorkspaceModalContext';
import {
  BoardDetailTabsDialogBody,
  useBoardDetailCollectorEntries,
  type CollectedBoardDetail,
} from '../boards/shared/BoardPrimitives';
import type { ResultSession } from './useResultCalculation';

type Board = NonNullable<ResultSession['state']['board']>;

const REPORT_TAB_ID = '__report__';
const AgentMarkdown = React.lazy(() => import('../AgentMarkdown').then(({ AgentMarkdown }) => ({ default: AgentMarkdown })));

export function ResultReport({ board, question, inDialog }: { board: Board; question: string; inDialog: boolean }) {
  const collectedDetails = useBoardDetailCollectorEntries();
  const [digest, setDigest] = React.useState<string[]>([]);
  const [open, setOpen] = React.useState(false);
  const [activeTabId, setActiveTabId] = React.useState(REPORT_TAB_ID);
  useWorkspaceDetailDismiss(open, setOpen);
  React.useEffect(() => {
    if (inDialog && !open && hasReportContent(board.result)) return;
    let active = true;
    void loadReportDigest(board.result, board.method, question).then((lines) => { if (active) setDigest(lines); });
    return () => { active = false; };
  }, [board, inDialog, open, question]);

  const sections = extractReportSections(board.result);
  const summary = board.result.summary as { title?: string; tags?: string[]; lines?: string[] } | undefined;
  const hasReport = hasReportContent(board.result, { digestLines: digest });
  if (!hasReport && (!inDialog || collectedDetails.length === 0)) return null;
  const content = (
    <div className="report-view">
      {digest.length > 0 ? <section className="report-digest-box">
        <h3 className="report-digest-title">局势要点速览</h3>
        <ul className="report-digest-lines">{digest.map((line, index) => <li key={index}>{line}</li>)}</ul>
      </section> : null}
      {summary ? <header className="report-summary">
        {typeof summary.title === 'string' ? <h2>{summary.title}</h2> : null}
        {Array.isArray(summary.tags) ? <div className="report-tags">{summary.tags.filter((tag) => typeof tag === 'string')
          .map((tag, index) => <span key={index} className="report-tag">{tag}</span>)}</div> : null}
        {Array.isArray(summary.lines) ? <ul className="report-summary-lines">{summary.lines.filter((line) => typeof line === 'string')
          .map((line, index) => <li key={index}>{line}</li>)}</ul> : null}
      </header> : null}
      {sections ? <div className="report-sections">{sections.map(({ id, title, markdown }, index) => (
        <article key={id ?? index} className="report-section" data-section-id={id}>
          <h3 className="report-section-title">{title}</h3>
          <React.Suspense fallback={<p className="report-section-body whitespace-pre-wrap">{markdown}</p>}>
            <AgentMarkdown className="report-section-body" content={markdown} />
          </React.Suspense>
        </article>
      ))}</div> : null}
    </div>
  );

  const tabs: CollectedBoardDetail[] = [
    ...(hasReport ? [{
      id: REPORT_TAB_ID,
      label: '推演报告',
      title: '详细报告',
      render: () => content,
    }] : []),
    ...collectedDetails,
  ];

  return inDialog ? (
    <>
      <div className="wb-detail-actions-bar">
        <Button type="button" variant="secondary" size="sm" onClick={() => {
          setActiveTabId(tabs[0]?.id ?? REPORT_TAB_ID);
          setOpen(true);
        }}>
          详细报告与依据
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined} className="max-w-[900px]">
          <DialogHeader><DialogTitle>详细报告与推演依据</DialogTitle></DialogHeader>
          <DialogBody>
            <BoardDetailTabsDialogBody
              tabs={tabs}
              activeId={activeTabId}
              onSelect={setActiveTabId}
              reportTabId={REPORT_TAB_ID}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  ) : (
    <details className="report-details workspace-ui-surface is-collapsible group m-0 w-full min-w-0" open>
      <summary className="v2-report-section-heading flex cursor-pointer list-none items-center justify-between gap-2.5 text-sm font-bold text-foreground group-open:mb-3 group-open:border-b group-open:border-border group-open:pb-2.5">
        详细报告
      </summary>
      <div className="v2-report-section-body">{content}</div>
    </details>
  );
}
