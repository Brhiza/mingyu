import { onStorageChange } from '../../web/browser-storage';
import * as React from 'react';
import { createStreamFrame } from '../../lib/stream-frame';
import { type AiChatMessage } from '../components/shared/AiReadingBlocks';
import { streamChat, type AiMessage } from '../../ai';
import { chartPromptMessages, mergeChartUserMessages } from '../components/shared/useStreamingChartReading';
import { isWebAiConfigured, isWebAiEnabled, readWebAiConfig } from '../../web/web-ai';
import { buildFortuneCacheKey, getLegacyFortuneCacheKeys, hashFortuneInput } from '../hooks/fortune-cache';
import { buildFortuneReportKey, readSavedFortuneReports, removeSavedFortuneReport, writeSavedFortuneReport } from '../components/fortune/fortune-storage';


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
    return onStorageChange(true, ['mingyu:web-ai-changed'], sync);
  }, []);

  const [aiMessages, setAiMessages] = React.useState<AiChatMessage[]>([]);
  const [aiStreaming, setAiStreaming] = React.useState(false);
  const [aiStatus, setAiStatus] = React.useState('');
  const [followupDraft, setFollowupDraft] = React.useState('');
  const aiAbortRef = React.useRef<AbortController | null>(null);
  const [archiveReports, setArchiveReports] = React.useState(() => readSavedFortuneReports());
  React.useEffect(() => {
    const refresh = () => setArchiveReports(readSavedFortuneReports());
    return onStorageChange(true, ['mingyu:v2:cases-store'], refresh);
  }, []);

  const archiveKey = buildFortuneReportKey(scope, targetYear, targetMonth, targetDay, selectedCase?.id ?? null);
  const archivedReport = Object.hasOwn(archiveReports, archiveKey) ? archiveReports[archiveKey] : undefined;
  const reportKey = effectivePromptText
    ? buildFortuneReportKey(scope, targetYear, targetMonth, targetDay, selectedCase?.id ?? null,
        hashFortuneInput(JSON.stringify([cacheKey, effectivePromptText])))
    : null;
  const legacyReportKeys = reportKey && selectedCase
    ? getLegacyFortuneCacheKeys(computeParams).map((key) =>
        buildFortuneReportKey(scope, targetYear, targetMonth, targetDay, selectedCase.id,
          hashFortuneInput(JSON.stringify([key, effectivePromptText]))))
    : [];
  const legacyReportKeysRef = React.useRef(legacyReportKeys);
  legacyReportKeysRef.current = legacyReportKeys;
  const reportKeyRef = React.useRef<string | null>(null);

  React.useLayoutEffect(() => {
    reportKeyRef.current = reportKey;
    setAiStreaming(false);
    setFollowupDraft('');
    const reports = readSavedFortuneReports();
    const saved = reportKey ? reports[reportKey] ?? legacyReportKeysRef.current.map((key) => reports[key]).find(Boolean) : undefined;
    setAiMessages(saved?.messages ?? []);
    setAiStatus(saved
      ? saved.status.includes('停止') ? `已恢复上次部分报告（${saved.status}）` : '已恢复上次保存的报告'
      : '');
    return () => {
      // The abort listener saves buffered text while this stream still owns the report.
      aiAbortRef.current?.abort();
      reportKeyRef.current = null;
      aiAbortRef.current = null;
    };
  }, [reportKey]);

  const runAiStream = async (messagesForApi: AiMessage[], visibleHistory: Array<{ role: 'user' | 'assistant'; content: string }>) => {
    if (!reportKey || reportKeyRef.current !== reportKey || aiAbortRef.current) return;
    const cfg = readWebAiConfig();
    if (!isWebAiEnabled() || !isWebAiConfigured(cfg)) {
      onOpenConnect?.();
      return;
    }

    const targetReportKey = reportKey;
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const isOwned = () => aiAbortRef.current === controller && reportKeyRef.current === targetReportKey;
    setAiStreaming(true);
    setAiStatus('正在生成定制运势报告…');

    setAiMessages([...visibleHistory, { role: 'assistant', content: '', status: 'streaming' }]);
    let collected = '';
    const partialMessages = (): AiChatMessage[] => collected ? [...visibleHistory, { role: 'assistant', content: collected }] : visibleHistory;
    const frame = createStreamFrame(() => {
      if (isOwned() && !controller.signal.aborted) {
        setAiMessages([...visibleHistory, { role: 'assistant', content: collected, status: 'streaming' }]);
      }
    });
    const handleAbort = () => {
      frame.cancel();
      if (!isOwned()) return;
      const messages = partialMessages();
      const hasPartial = Boolean(collected.trim());
      const status = hasPartial ? '已停止生成，已收到内容保留在页面中。' : '已停止生成';
      if (hasPartial) void Promise.resolve(writeSavedFortuneReport(targetReportKey, messages, status)).then((saved) => {
        if (!saved && isOwned()) setAiStatus('已停止，部分报告无法保存到浏览器。');
      });
      setAiMessages(messages);
      setAiStatus(status);
    };
    controller.signal.addEventListener('abort', handleAbort, { once: true });

    try {
      const result = await streamChat(
        cfg,
        messagesForApi,
        (chunk) => {
          if (!isOwned() || controller.signal.aborted) return;
          collected += chunk;
          frame.schedule();
        },
        controller.signal,
      );
      if (!isOwned() || controller.signal.aborted) return;
      const finalMessages = [...visibleHistory, { role: 'assistant' as const, content: result.content }];
      const doneStatus = result.finishReason === 'stop' ? '报告生成完成' : '报告未完整生成，可重试。';
      setAiMessages(finalMessages);
      setAiStatus(doneStatus);
      if (!await writeSavedFortuneReport(targetReportKey, finalMessages, doneStatus) && isOwned()) {
        setAiStatus('报告已生成，浏览器存储写入失败。');
      }
    } catch (err) {
      if (!isOwned() || controller.signal.aborted) return;
      setAiMessages(partialMessages());
      setAiStatus(
        err instanceof TypeError
          ? '无法连接 AI 服务，请检查接口地址或网络。'
          : '报告生成失败，请稍后重试。',
      );
    } finally {
      frame.cancel();
      controller.signal.removeEventListener('abort', handleAbort);
      if (isOwned()) {
        aiAbortRef.current = null;
        setAiStreaming(false);
      }
    }
  };

  const handleClearAiReport = async () => {
    const previous = aiAbortRef.current;
    aiAbortRef.current = null;
    previous?.abort();
    setAiStreaming(false);
    if (reportKey && !await removeSavedFortuneReport(reportKey, legacyReportKeys)) {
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

  const handleGenerateAiReport = () => {
    if (effectivePromptText && !aiStreaming) sendReportQuestion('请结合当前运势盘面做一次整体解读');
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
