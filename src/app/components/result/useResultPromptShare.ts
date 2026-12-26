import * as React from 'react';
import { copyTextToClipboard } from '../../../components/ui/copy-button';
import { toast } from '../../../components/ui/toast';

export function useResultPromptShare(text: string) {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const revision = React.useRef(0);
  React.useLayoutEffect(() => {
    setCopied(false);
    return () => {
      revision.current++;
      clearTimeout(timer.current);
    };
  }, [text]);

  async function copy() {
    if (!text.trim()) return;
    const current = revision.current;
    const ok = await copyTextToClipboard(text);
    if (current !== revision.current) return;
    if (!ok) {
      toast.error('复制失败，请展开预览后手动复制');
      return;
    }
    setCopied(true);
    toast.success('已复制提示词');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  }

  return { text, copied, copy, disabled: !text.trim() };
}
