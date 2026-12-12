import * as React from 'react';
import { streamChat, type AiConfig, type AiMessage } from '../../../ai';
import { splitPromptIntoSystemAndUser } from '../../../prompt/prompt-profile';
import { requireCurrentWebAiModeForConfig, subscribeWebAiConfig, WebAiModeChangedError } from '../../../web/web-ai';
import { createStreamFrame } from '../../../lib/stream-frame';

type StreamResult = Awaited<ReturnType<typeof streamChat>>;
type StreamText = { content: string; reasoning: string };

export type ChartReadingFrame =
  | { phase: 'started' }
  | ({ phase: 'streaming'; channel: 'content' | 'reasoning'; first: boolean } & StreamText)
  | ({ phase: 'completed' | 'incomplete'; finishReason: string } & StreamText)
  | ({ phase: 'stopped' } & StreamText)
  | ({ phase: 'failed'; error: unknown } & StreamText);

export function formatChartReadingError(error: unknown, surface: 'single' | 'live' = 'single'): string {
  if (error instanceof WebAiModeChangedError) return error.message;
  if (surface === 'single') {
    return error instanceof TypeError
      ? '无法连接模型服务，请检查地址和网络。'
      : '模型请求失败，请检查设置后重试。';
  }
  if (error instanceof TypeError) return '无法连接 AI 服务，请检查接口地址或网络。';
  return error instanceof Error ? error.message : 'AI 解读失败';
}

export const ONLINE_REPORT_FORMAT_RULE =
  '【在线报告排版】首段先用单行引用块「> 一句话核心结论」直给结论；正文按板块独立换行，每节以「## 标题」开头，不要把标题和正文写在同一行。';

export function chartPromptMessages(prompt: string): AiMessage[] {
  const { system, user } = splitPromptIntoSystemAndUser(prompt);
  let fullSystem = ONLINE_REPORT_FORMAT_RULE;
  if (system) {
    if (system.includes('【指定解读框架：')) {
      fullSystem = `${system}\n\n【在线报告排版】首段先用单行引用块「> 一句话核心结论」直给结论，正文各节严格按指定框架的「## 标题」独立换行分段，不要把标题和正文写在同一行。`;
    } else {
      const aligned = system.replace(
        /^(\d+\.\s*)输出格式(?:（[^）]+）)?[：:]\s*([^\n]+)$/mu,
        '$1输出格式：首段先用「> 一句话核心结论」直给结论，随后按以下结构以「## 标题」独立换行分段（不要把标题和正文写在同一行）：$2',
      );
      fullSystem = aligned !== system ? aligned : `${system}\n\n${ONLINE_REPORT_FORMAT_RULE}`;
    }
  }
  return [
    { role: 'system', content: fullSystem },
    { role: 'user', content: user },
  ];
}

export function mergeChartUserMessages(previous: AiMessage, next: AiMessage): AiMessage {
  return {
    ...previous,
    content: `${previous.content}\n\n【用户提问】\n${next.content}`,
    ...(next.submittedAt ? { submittedAt: next.submittedAt } : {}),
  };
}

type FrameListener = (frame: ChartReadingFrame) => void;

export function createStreamingChartReading(
  request: typeof streamChat = streamChat,
  onStreamingChange: (streaming: boolean) => void = () => {},
  validateMode?: (config: AiConfig) => void,
) {
  let active: {
    controller: AbortController;
    text: StreamText;
    emit: FrameListener;
    cancelFrame: () => void;
  } | undefined;
  let buffered: StreamText | null = null;

  const cancel = (notify: boolean) => {
    const current = active;
    if (!current) return;
    active = undefined;
    current.cancelFrame();
    current.controller.abort();
    onStreamingChange(false);
    if (notify) {
      buffered = null;
      current.emit({ phase: 'stopped', ...current.text });
    }
  };

  return {
    isActive: () => active !== undefined,
    peekText: () => (active ? { ...active.text } : buffered ? { ...buffered } : null),
    stop: () => cancel(true),
    reset: () => cancel(false),
    async run(config: AiConfig, messages: AiMessage[], emit: FrameListener) {
      if (active) return;
      const controller = new AbortController();
      const text: StreamText = { content: '', reasoning: '' };
      buffered = text;
      const published = { content: false, reasoning: false };
      let pendingChannel: 'content' | 'reasoning' | undefined;
      const publish = () => {
        const channel = pendingChannel;
        pendingChannel = undefined;
        if (active !== current || !channel) return;
        const first = !published[channel];
        published[channel] = true;
        emit({ phase: 'streaming', channel, first, ...text });
      };
      const frame = createStreamFrame(publish);
      const hasAnimationFrame = typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function';
      const current = { controller, emit, text, cancelFrame: hasAnimationFrame ? frame.cancel : () => {} };
      active = current;
      onStreamingChange(true);

      const update = (channel: 'content' | 'reasoning', chunk: string) => {
        if (active !== current || !chunk) return;
        text[channel] += chunk;
        const needsFrame = pendingChannel === undefined;
        // Prefer content when a frame contains both channels, so consumers can show the answer immediately.
        if (channel === 'content' || needsFrame) pendingChannel = channel;
        if (hasAnimationFrame) frame.schedule();
        else if (needsFrame) queueMicrotask(publish);
      };
      const finish = (frame: ChartReadingFrame) => {
        if (active !== current) return;
        current.cancelFrame();
        active = undefined;
        buffered = null;
        onStreamingChange(false);
        emit(frame);
      };

      let result: StreamResult;
      try {
        emit({ phase: 'started' });
        if (active !== current) return;
        validateMode?.(config);
        result = await request(
          config, messages, (chunk) => update('content', chunk), controller.signal, fetch,
          (chunk) => update('reasoning', chunk),
        );
      } catch (error) {
        finish({ phase: 'failed', error, ...current.text });
        return;
      }
      finish({
        phase: result.finishReason === 'stop' ? 'completed' : 'incomplete',
        finishReason: result.finishReason,
        content: result.content || current.text.content,
        reasoning: result.reasoning ?? current.text.reasoning,
      });
    },
  };
}

// Bind the React and transport imports together so callers can supply the same
// renderer and request adapter as the rest of the panel.
export function bindStreamingChartReading(
  React: Pick<typeof import('react'), 'useState' | 'useRef' | 'useLayoutEffect' | 'useEffect'>,
  request: typeof streamChat,
) {
  return function useStreamingChartReading(onSettingsChange: () => void, syncCrossTab = false) {
    const [isStreaming, setIsStreaming] = React.useState(false);
    const settingsCallback = React.useRef(onSettingsChange);
    React.useLayoutEffect(() => {
      settingsCallback.current = onSettingsChange;
    }, [onSettingsChange]);

    const [reading] = React.useState(() => createStreamingChartReading(request, setIsStreaming, requireCurrentWebAiModeForConfig));
    React.useLayoutEffect(() => () => reading.reset(), [reading]);
    React.useEffect(() => {
      const sync = () => settingsCallback.current();
      return subscribeWebAiConfig(sync, { syncCrossTab });
    }, [syncCrossTab]);
    return { isStreaming, ...reading };
  };
}

export const useStreamingChartReading = bindStreamingChartReading(React, streamChat);

/** Settings still publish through web-ai until its subscribers move to a shared store. */
export function useWebAiSettings<T>(read: () => T): T {
  const [value, setValue] = React.useState(read);
  const reader = React.useRef(read);
  React.useLayoutEffect(() => { reader.current = read; }, [read]);
  React.useEffect(() => {
    const sync = () => setValue(reader.current());
    const unsubscribe = subscribeWebAiConfig(sync);
    sync();
    return unsubscribe;
  }, []);
  return value;
}
