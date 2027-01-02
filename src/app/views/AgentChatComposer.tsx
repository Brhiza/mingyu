import { IconLabelButton } from '../components/shared/IconLabelButton';
import { listenForPopoverDismiss } from '../components/shared/popover-dismiss';
import { ArrowUp, Check, ChevronDown, LayoutGrid, Loader2, Settings2, Square, UserCheck, UserRoundX } from 'lucide-react';
import type { AgentChatPanelProps } from '../components/AgentChatPanel';
import type { PersonalCase } from '../../web/workspace/cases-store';
import { Button } from '../../components/ui/button';
import { Textarea } from '../../components/ui/input';
import * as React from 'react';
import { cn } from '../../lib/utils';

function ComposerCasePicker({
  cases,
  attachedCaseId,
  onSelect,
}: {
  cases: readonly PersonalCase[];
  attachedCaseId: string | null | undefined;
  onSelect: (caseId: string | null) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [openUp, setOpenUp] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  const activeCase = React.useMemo(
    () => (attachedCaseId ? cases.find((c) => c.id === attachedCaseId) ?? null : null),
    [attachedCaseId, cases],
  );

  React.useEffect(() => {
    if (!open) return;
    return listenForPopoverDismiss(
      document,
      (target) => !rootRef.current || rootRef.current.contains(target as Node),
      () => setOpen(false),
      () => triggerRef.current?.focus(),
    );
  }, [open]);

  const handleToggle = () => {
    if (!open && triggerRef.current && typeof window !== 'undefined') {
      const rect = triggerRef.current.getBoundingClientRect();
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      setOpenUp(viewportHeight - rect.bottom < 220 && rect.top > 180);
    }
    setOpen((prev) => !prev);
  };

  return (
    <div ref={rootRef} className="relative inline-flex">
      <Button variant={null} size={null}
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="关联命造档案"
        onClick={handleToggle}
        className={cn(
          'inline-flex h-7 min-[680px]:h-8 items-center justify-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold leading-none transition-colors cursor-pointer active:scale-[0.98]',
          activeCase
            ? 'border-[color-mix(in_srgb,var(--accent)_32%,var(--border-soft))] bg-[var(--state-selected-surface)] text-[var(--state-selected-text)]'
            : 'border-[var(--border-soft)] bg-[var(--surface-soft)] text-[var(--text-strong)] hover:border-[var(--border-contrast)] hover:bg-[var(--state-hover-surface)]',
        )}
      >
        <UserCheck className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
        <span className="max-w-[92px] min-[680px]:max-w-[120px] truncate leading-none">
          {activeCase ? activeCase.name : '不选档案'}
        </span>
        <ChevronDown
          className={cn(
            'h-3 w-3 shrink-0 text-[var(--text-muted)] transition-transform duration-150',
            open && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </Button>

      {open ? (
        <div
          role="listbox"
          aria-label="关联命造档案列表"
          className={cn(
            `ws-popover-in absolute [transform-origin:top_right]
              [animation:ws-popover-in_var(--motion-fast)_var(--ease-enter)_backwards] left-0 z-[1100] w-[220px]
              max-w-[calc(100vw-32px)] overflow-hidden rounded-xl border border-[var(--border-soft)]
              bg-[var(--surface-elevated-strong)] p-1.5 shadow-[0_14px_36px_rgba(28,22,38,0.16)]`,
            openUp
              ? 'bottom-[calc(100%+6px)] origin-bottom-left'
              : 'top-[calc(100%+6px)] origin-top-left',
          )}
        >
          <div className="grid max-h-[220px] gap-0.5 overflow-y-auto">
            {[null, ...cases].map((profile) => {
              const id = profile?.id ?? null;
              const selected = (activeCase?.id ?? null) === id;
              const name = profile ? profile.name?.trim() || '未命名' : '不选档案';
              return <Button key={id ?? 'no-case'} variant={null} size={null}
                role="option" aria-selected={selected} onClick={() => {
                  setOpen(false);
                  onSelect(id);
                }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg border-0 px-2.5 py-2 text-left cursor-pointer transition-colors',
                  selected
                    ? 'bg-[var(--state-selected-surface)] text-[var(--state-selected-text)]'
                    : 'bg-transparent text-[var(--text-primary)] hover:bg-[var(--state-hover-surface)]',
                )}>
                <span aria-hidden="true" className={cn(
                  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md',
                  profile ? 'bg-[var(--accent-soft)] text-[11px] font-extrabold text-[var(--accent-strong)]'
                    : 'bg-[var(--surface-soft)] text-[var(--text-muted)]',
                )}>
                  {profile ? name.slice(0, 1) : <UserRoundX className="h-3.5 w-3.5" aria-hidden="true" />}
                </span>
                <span className="min-w-0 flex-1 grid gap-0.5">
                  <strong className="truncate text-[12px] font-bold">{name}</strong>
                  {profile?.birthText && <small className="truncate text-[10.5px] font-normal text-[var(--text-muted)]">
                    {profile.birthText}
                  </small>}
                </span>
                {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />}
              </Button>;
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AgentChatComposer({
  isHomeHero, isMobileViewport, keyboardOpen, visualBottomY, composerRef, draft, useLocalRouter, isLocalRouting, configured, isBuiltinMode, setComposerFocused, setDraft, handleSubmit, hasMessages, cases, session, onSelectAttachedCase, onOpenMobileTools, onOpenConnect, localRoutingNotice, isRunning, statusText, onStop,
}: Pick<AgentChatPanelProps,
  'cases' | 'session' | 'onSelectAttachedCase' | 'onOpenMobileTools' | 'onOpenConnect' | 'isRunning' | 'statusText' | 'onStop'
> & {
  isHomeHero: boolean;
  isMobileViewport: boolean;
  keyboardOpen: boolean;
  visualBottomY: number;
  composerRef: React.RefObject<HTMLTextAreaElement | null>;
  draft: string;
  useLocalRouter: boolean;
  isLocalRouting: boolean;
  configured: boolean;
  isBuiltinMode: boolean;
  setComposerFocused: React.Dispatch<React.SetStateAction<boolean>>;
  setDraft: React.Dispatch<React.SetStateAction<string>>;
  handleSubmit: (textOverride?: string) => Promise<void>;
  hasMessages: boolean;
  localRoutingNotice: string;
}) {
  const submit = () => {
    void handleSubmit();
  };
  const mobileHome = isMobileViewport && isHomeHero;
  const disabled = useLocalRouter ? isLocalRouting : !configured;
  const placeholder = useLocalRouter ? '输入想问的事，或贴入生辰…'
    : configured ? '输入想问的事…'
    : isBuiltinMode ? '站内内置 AI 仅支持盘面解读；多轮对话请配置自定义接口'
    : '请先在「设置 → AI 模型」配置模型后使用';

  return (
    <div
      data-testid={isHomeHero ? 'home-ai-composer-dock' : 'full-ai-composer-dock'}
      style={
        isMobileViewport && isHomeHero
          ? keyboardOpen
            ? {
                top: `${visualBottomY}px`,
                bottom: 'auto',
                transform: 'translate3d(0, -100%, 0)',
              }
            : {
                bottom: 'calc(52px + env(safe-area-inset-bottom, 0px))',
              }
          : undefined
      }
      className={cn(
        isHomeHero
          ? cn(
              'fixed inset-x-0 z-40 px-3 bg-gradient-to-t from-[var(--surface-base)] via-[var(--surface-base)]/95 to-transparent min-[680px]:static min-[680px]:inset-auto min-[680px]:z-auto min-[680px]:bg-none min-[680px]:p-0',
              isMobileViewport && keyboardOpen ? 'py-1.5' : 'pt-2 pb-2.5',
            )
          : 'min-[680px]:max-lg:pr-[58px]',
      )}
    >
      <div
        className={cn(
          'mx-auto w-full border border-[var(--border-strong)] bg-[var(--surface-elevated-strong)] transition-[border-color,background-color] duration-150 focus-within:border-[var(--border-contrast)]',
          isHomeHero
            ? 'max-w-[1040px] rounded-[20px] px-4 pt-3 pb-2 min-[680px]:rounded-2xl min-[680px]:px-4 min-[680px]:py-3'
            : 'max-w-[780px] rounded-2xl min-[680px]:rounded-3xl p-2.5 min-[680px]:p-4',
        )}
      >
        <Textarea
          ref={composerRef}
          rows={2}
          value={draft}
          disabled={disabled}
          placeholder={placeholder}
          aria-label="输入想问的事"
          onFocus={() => setComposerFocused(true)}
          onBlur={() => setComposerFocused(false)}
          onChange={(e) => {
            setDraft(e.target.value);
            e.currentTarget.style.height = 'auto';
            const maxH = mobileHome ? 144 : 180;
            e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, maxH)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          className={cn(
            'w-full resize-none border-0 bg-transparent px-0 text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:opacity-60',
            isHomeHero
              ? isMobileViewport && keyboardOpen
                ? 'min-h-[44px] max-h-[144px] text-[16px] leading-[1.45] min-[680px]:min-h-[54px] min-[680px]:max-h-[180px] min-[680px]:text-[14.5px] min-[680px]:leading-relaxed'
                : !hasMessages
                  ? 'min-h-[44px] max-h-[144px] text-[16px] leading-[1.5] min-[680px]:min-h-[54px] min-[680px]:max-h-[180px] min-[680px]:text-[14.5px] min-[680px]:leading-relaxed'
                  : 'min-h-[44px] max-h-[144px] text-[16px] leading-[1.5] min-[680px]:min-h-[54px] min-[680px]:max-h-[180px] min-[680px]:text-[14.5px] min-[680px]:leading-relaxed'
              : 'min-h-[60px] max-h-[180px] text-[14.5px] leading-relaxed',
          )}
        />

        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2',
            isHomeHero ? 'mt-1.5 pt-0.5' : 'mt-1 min-[680px]:mt-2 pt-1',
          )}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {cases.length > 0 ? (
              <ComposerCasePicker
                cases={cases}
                attachedCaseId={session.attachedCaseId}
                onSelect={onSelectAttachedCase}
              />
            ) : null}

            {isHomeHero && onOpenMobileTools ? (
              <IconLabelButton icon={LayoutGrid} iconClassName="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" decorative
                variant={null} size={null} onClick={onOpenMobileTools}
                className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-soft)] bg-[var(--surface-elevated)] px-2.5 text-[12px] font-medium leading-none text-[var(--text-secondary)] cursor-pointer transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-strong)]">
                更多工具
              </IconLabelButton>
            ) : null}

            {!configured && !useLocalRouter ? (
              <IconLabelButton icon={Settings2} variant="secondary" size="xs" className="rounded-full"
                onClick={onOpenConnect}>配置 AI</IconLabelButton>
            ) : null}

            {useLocalRouter && localRoutingNotice ? (
              <span role="status" className="ml-1 text-[11.5px] text-[var(--text-muted)]">
                {localRoutingNotice}
              </span>
            ) : null}
            {isRunning && statusText ? (
              <span className="ml-1 truncate text-[11.5px] text-[var(--text-muted)]">
                {statusText}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isRunning ? (
              <Button
                variant="secondary"
                size="sm"
                aria-label="停止"
                className={cn(
                  'rounded-full',
                  isHomeHero && 'size-8 p-0 min-[680px]:h-8 min-[680px]:w-auto min-[680px]:px-3',
                )}
                onClick={onStop}
              >
                <Square className="h-3.5 w-3.5" />
                <span className={cn(isHomeHero && 'hidden min-[680px]:inline')}>停止</span>
              </Button>
            ) : null}
            <Button
              variant="primary"
              size="sm"
              className={cn(
                'rounded-full disabled:opacity-100 disabled:border-[var(--border-strong)] disabled:bg-[var(--surface-muted-solid)] disabled:text-[var(--text-secondary)]',
                isHomeHero
                  ? 'min-h-9 min-w-9 shrink-0 p-0 min-[680px]:h-9 min-[680px]:w-auto min-[680px]:px-4 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11'
                  : 'min-h-9 px-4 [@media(pointer:coarse)]:min-h-11',
              )}
              aria-label="发送"
              disabled={disabled || (!useLocalRouter && isRunning) || !draft.trim()}
              onClick={submit}
            >
              {isLocalRouting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              )}
              <span className={cn(isHomeHero && 'hidden min-[680px]:inline')}>
                {isLocalRouting ? '生成中' : '发送'}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
