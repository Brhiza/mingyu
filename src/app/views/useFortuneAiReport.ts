import { onStorageChange } from '../../web/browser-storage';
import * as React from 'react';
import { type AiChatMessage } from '../components/shared/AiReadingBlocks';
import { streamChat, type AiMessage } from '../../ai';
import {
  chartPromptMessages, createStreamingChartReading, mergeChartUserMessages,
} from '../components/shared/useStreamingChartReading';
import {
  isWebAiConfigured, isWebAiEnabled, readWebAiConfig, requireCurrentWebAiModeForConfig,
  subscribeWebAiConfig, WebAiModeChangedError,
} from '../../web/web-ai';
import { CASES_STORE_EVENT } from '../../web/workspace/cases-store';
import { buildFortuneCacheKey, hashFortuneInput } from '../hooks/fortune-cache';
import {
  buildFortuneReportKey, FORTUNE_REPORT_STORAGE_KEY, readSavedFortuneReports,
  removeSavedFortuneReport, writeSavedFortuneReport,
} from '../../web/workspace/fortune-storage';


export function useFortuneAiReport({
  computeParams, cacheKey, effectivePromptText, onOpenConnect,
}: {
  computeParams: Parameters<typeof buildFortuneCacheKey>[0];
  cacheKey: string;
  effectivePromptText: string;
  onOpenConnect?: () => void;
}) {
  const { scope, year: targetYear, month: targetMonth, day: targetDay, selectedCase } = computeParams;
  const [aiReady, setAiReady] = React.useState(() => isWebAiEnabled() && isWebAiConfigured());
  React.useEffect(() => {
    const sync = () => setAiReady(isWebAiEnabled() && isWebAiConfigured());
    return subscribeWebAiConfig(sync);
  }, []);

  const [aiMessages, setAiMessages] = React.useState<AiChatMessage[]>([]);
  const [aiStreaming, setAiStreaming] = React.useState(false);
  const [aiStatus, setAiStatus] = React.useState('');
  const [followupDraft, setFollowupDraft] = React.useState('');
  const aiAbortRef = React.useRef<AbortController | null>(null);
  const [archiveReports, setArchiveReports] = React.useState(() => readSavedFortuneReports());
  React.useEffect(() => {
    const refresh = () => setArchiveReports(readSavedFortuneReports());
    return onStorageChange([FORTUNE_REPORT_STORAGE_KEY], [CASES_STORE_EVENT], refresh);
  }, []);

  const archiveKey = buildFortuneReportKey(scope, targetYear, targetMonth, targetDay, selectedCase?.id ?? null);
  const archivedReport = Object.hasOwn(archiveReports, archiveKey) ? archiveReports[archiveKey] : undefined;
  const reportKey = effectivePromptText
    ? buildFortuneReportKey(scope, targetYear, targetMonth, targetDay, selectedCase?.id ?? null,
        hashFortuneInput(JSON.stringify([cacheKey, effectivePromptText])))
    : null;
  const reportKeyRef = React.useRef<string | null>(null);
  const [reading] = React.useState(() => createStreamingChartReading(streamChat, setAiStreaming, requireCurrentWebAiModeForConfig));

  React.useLayoutEffect(() => {
    reportKeyRef.current = reportKey;
    setAiStreaming(false);
    setFollowupDraft('');
    const reports = readSavedFortuneReports();
    const saved = reportKey ? reports[reportKey] : undefined;
    setAiMessages(saved?.messages ?? []);
    setAiStatus(saved
      ? saved.status.includes('停止') ? `已恢复上次部分报告（${saved.status}）` : '已恢复上次保存的报告'
      : '');
    return () => {
      // Stop runs while reportKeyRef still points at this stream so buffered text persists.
      aiAbortRef.current?.abort();
      reportKeyRef.current = null;
      aiAbortRef.current = null;
    };
  }, [reportKey]);

  const runAiStream = async (messagesForApi: AiMessage[], visibleHistory: Array<{ role: 'user' | 'assistant'; content: string }>) => {
    if (!reportKey || reportKeyRef.current !== reportKey || reading.isActive()) return;
    const cfg = readWebAiConfig();
    if (!isWebAiEnabled() || !isWebAiConfigured(cfg)) {
      onOpenConnect?.();
      return;
    }

    const targetReportKey = reportKey;
    const isOwned = () => reportKeyRef.current === targetReportKey;
    const partialMessages = (content: string): AiChatMessage[] =>
      content ? [...visibleHistory, { role: 'assistant', content }] : visibleHistory;
    aiAbortRef.current = { abort: () => reading.stop() } as AbortController;
    setAiStatus('正在生成定制运势报告…');

    await reading.run(cfg, messagesForApi, (frame) => {
      if (frame.phase === 'started') {
        if (isOwned()) setAiMessages([...visibleHistory, { role: 'assistant', content: '', status: 'streaming' }]);
        return;
      }
      if (frame.phase === 'streaming') {
        if (isOwned()) setAiMessages([...visibleHistory, { role: 'assistant', content: frame.content, status: 'streaming' }]);
        return;
      }
      aiAbortRef.current = null;
      if (!isOwned()) return;
      if (frame.phase === 'stopped') {
        const messages = partialMessages(frame.content);
        const hasPartial = Boolean(frame.content.trim());
        const status = hasPartial ? '已停止生成，已收到内容保留在页面中。' : '已停止生成';
        if (hasPartial) void Promise.resolve(writeSavedFortuneReport(targetReportKey, messages, status)).then((saved) => {
          if (!saved && isOwned()) setAiStatus('已停止，部分报告无法保存到浏览器。');
        });
        setAiMessages(messages);
        setAiStatus(status);
        return;
      }
      if (frame.phase === 'failed') {
        setAiMessages(partialMessages(frame.content));
        setAiStatus(
          frame.error instanceof WebAiModeChangedError
            ? frame.error.message
            : frame.error instanceof TypeError
              ? '无法连接 AI 服务，请检查接口地址或网络。'
              : '报告生成失败，请稍后重试。',
        );
        return;
      }
      const finalMessages = [...visibleHistory, { role: 'assistant' as const, content: frame.content }];
      const doneStatus = frame.phase === 'completed' ? '报告生成完成' : '报告未完整生成，可重试。';
      setAiMessages(finalMessages);
      setAiStatus(doneStatus);
      void Promise.resolve(writeSavedFortuneReport(targetReportKey, finalMessages, doneStatus)).then((saved) => {
        if (!saved && isOwned()) setAiStatus('报告已生成，浏览器存储写入失败。');
      });
    });
  };

  const handleClearAiReport = async () => {
    aiAbortRef.current = null;
    reading.reset();
    setAiStreaming(false);
    if (reportKey && !await removeSavedFortuneReport(reportKey)) {
      if (reportKeyRef.current === reportKey) setAiStatus('报告移除失败，请检查浏览器存储。');
      return;
    }
    if (reportKeyRef.current !== reportKey) return;
    setAiMessages([]);
    setAiStatus('');
  };

  function sendReportQuestion(question: string) {
    const visible: AiChatMessage[] = [...aiMessages, { role: 'user', content: question }];
    const messages = chartPromptMessages(effectivePromptText);
    for (const [index, { role, content }] of visible.entries()) {
      const message: AiMessage = { role, content };
      if (index === visible.length - 1 && role === 'user') message.submittedAt = new Date().toISOString();
      if (index === 0 && role === 'user') {
        messages[messages.length - 1] = mergeChartUserMessages(messages[messages.length - 1], message);
      } else {
        messages.push(message);
      }
    }
    void runAiStream(messages, visible);
  }

  const handleGenerateAiReport = (customQuestion?: string) => {
    const trimmed = typeof customQuestion === 'string' ? customQuestion.trim() : '';
    if (effectivePromptText && !aiStreaming) {
      sendReportQuestion(trimmed || '请结合当前运势盘面做一次整体解读');
    }
  };
  const handleSendFollowup = () => {
    const question = followupDraft.trim();
    if (!question || !effectivePromptText || aiStreaming) return;
    setFollowupDraft('');
    sendReportQuestion(question);
  };
  return {
    aiReady, aiMessages, aiStreaming, aiStatus, followupDraft, setFollowupDraft, aiAbortRef, archiveKey, archivedReport, handleGenerateAiReport, handleClearAiReport, handleSendFollowup,
  };
}
