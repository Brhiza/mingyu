import * as React from 'react';
import { Send, Share2 } from 'lucide-react';
import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT,
  getVisibleExternalAiClients,
  launchExternalAiClient,
  loadExternalAiQuickJumpSettings,
  sharePromptViaSystem,
  type ExternalAiClientConfig,
} from '../../../external-ai-share';
import { Button } from '../../../components/ui';

export function ExternalAiShareButtons({
  promptText,
  disabled = false,
  size = 'sm',
  onShare,
}: {
  promptText: string;
  disabled?: boolean;
  size?: 'xs' | 'sm';
  onShare?: () => void;
}) {
  const [status, setStatus] = React.useState('');
  const [webFallback, setWebFallback] = React.useState<string>();
  const [settings, setSettings] = React.useState(() => loadExternalAiQuickJumpSettings());
  const timerRef = React.useRef<number | undefined>(undefined);

  React.useEffect(() => {
    const sync = () => setSettings(loadExternalAiQuickJumpSettings());
    window.addEventListener(EXTERNAL_AI_JUMP_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EXTERNAL_AI_JUMP_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!settings.enabled) return null;

  const visibleClients = getVisibleExternalAiClients(settings);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const totalItems = visibleClients.length + (canShare ? 1 : 0);
  if (totalItems === 0) return null;

  const flash = (msg: string) => {
    setStatus(msg);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setStatus(''), 2400);
  };

  const handleClient = async (client: ExternalAiClientConfig) => {
    setWebFallback(undefined);
    onShare?.();
    const { copied, mode, webUrl } = await launchExternalAiClient(client, promptText);
    if (!copied) {
      flash('复制失败，请手动复制');
      return;
    }
    if (mode === 'none') setWebFallback(webUrl);
    flash(mode === 'web' ? `已复制并打开${client.label}` : '已复制');
  };

  const handleShare = async () => {
    onShare?.();
    const res = await sharePromptViaSystem(promptText);
    if (res === 'copied') flash('已复制提示词');
    else if (res === 'failed') flash('分享失败');
  };

  return (
    <div className="external-ai-share-wrap">
      <div className="external-ai-share-grid" data-count={totalItems}>
        {visibleClients.map((client) => (
          <Button
            key={client.id}
            type="button"
            variant="secondary"
            size={size}
            className="w-full min-w-0 justify-center px-2"
            disabled={disabled || !promptText.trim()}
            onClick={() => void handleClient(client)}
          >
            <Send className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{client.label}</span>
          </Button>
        ))}
        {canShare ? (
          <Button
            type="button"
            variant="secondary"
            size={size}
            className="w-full min-w-0 justify-center px-2"
            disabled={disabled || !promptText.trim()}
            onClick={() => void handleShare()}
          >
            <Share2 className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">分享</span>
          </Button>
        ) : null}
      </div>
      {webFallback && !disabled && promptText.trim() ? (
        <a className="text-center text-xs underline" href={webFallback} target="_blank" rel="noopener noreferrer">
          打开网页版
        </a>
      ) : null}
      {status ? (
        <span className="mt-1.5 block text-center text-[11px] text-[var(--text-muted)]">
          {status}
        </span>
      ) : null}
    </div>
  );
}
