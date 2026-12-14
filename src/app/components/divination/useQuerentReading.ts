import { useEffect, useMemo, useState } from 'react';
import { asRecord } from '../../../lib/record-coerce';
import { runRepromptInBackground } from '../../../workers/calc-runner';
import { loadGlobalRules } from '../../../web/web-settings';

const dynamicBackground = new Set(['liuyao','liuren','jinkoujue']);

/** 在本地核验原盘并按附入的资料重写问事证据，不改变卦爻或重新抽取。 */
export function useQuerentReading(method: string, saved: unknown, question: string, appendix: string) {
  const input = useMemo(() => {
    if (!appendix || !dynamicBackground.has(method)) return;
    const previous = asRecord(saved);
    if (!previous?.data) return;
    const { data, currentTime, timeBasis, pointTimeInput, outputLanguage, promptOptions, readingOptions } = previous;
    return {
      method, question: [question.trim(), appendix].filter(Boolean).join('\n\n'), currentTime,
      result: { method, data, currentTime, timeBasis, pointTimeInput, outputLanguage, promptOptions },
      ...(readingOptions !== undefined && { prompt: readingOptions }),
    };
  }, [method, saved, question, appendix]);
  const [resolved, setResolved] = useState<{ input: typeof input; text: string; error?: string }>();
  useEffect(() => {
    if (!input) {
      setResolved(undefined);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void runRepromptInBackground<{ prompt: { text: string } }>(input, { signal, promptGuidance:loadGlobalRules().prompt })
      .then(result => { if (!signal.aborted) setResolved({ input, text:result.prompt.text }); })
      .catch(() => {
        if (!signal.aborted) setResolved({ input, text:'', error:'附入资料后无法核验原盘，请检查资料或取消附入。' });
      });
    return () => controller.abort();
  }, [input]);
  if (!input) return;
  return resolved?.input === input ? resolved : { text: '', error: undefined };
}
