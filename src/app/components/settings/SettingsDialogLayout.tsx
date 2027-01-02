import type * as React from 'react';
import { BookOpen, Bot, Clock, Database, FileText, Info, Palette, RotateCcw } from 'lucide-react';
import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../../components/ui/index';
import { MOBILE_TOPBAR_LEFT_CLASS, MobileBackButton } from '../shared/MobileTopBar';
import type { SettingsPageId } from '../SettingsModal';

const SETTINGS_PAGES: ReadonlyArray<{
  id: SettingsPageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', label: '外观与常用', icon: Palette },
  { id: 'ai', label: 'AI 模型', icon: Bot },
  { id: 'prompt', label: '提示词', icon: FileText },
  { id: 'time-casting', label: '时间与起卦', icon: Clock },
  { id: 'calendar-school', label: '历法与流派', icon: BookOpen },
  { id: 'data', label: '应用与数据', icon: Database },
  { id: 'about', label: '关于', icon: Info },
];

export function renderSettingsDialog({ open, activePage, onPageChange, onClose, onReset, saveError, content, contentScrollRef }: {
  open: boolean; activePage: SettingsPageId; onPageChange: (page: SettingsPageId) => void;
  onClose: () => void; onReset: () => void; saveError: string | null;
  content: React.ReactNode; contentScrollRef: React.Ref<HTMLDivElement>;
}) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent showClose={false} aria-labelledby="workspace-settings-title" aria-describedby={undefined}
        className="workspace-settings-modal fixed inset-0 w-screen max-w-none rounded-none border-0 max-[679px]:h-dvh! max-[679px]:max-h-dvh! max-[679px]:rounded-none! max-[679px]:pb-0! min-[680px]:relative min-[680px]:inset-auto min-[680px]:h-[min(680px,86dvh)] min-[680px]:w-[min(820px,calc(100vw-1.5rem))] min-[680px]:rounded-2xl min-[680px]:border">
        <DialogHeader className="workspace-settings-head flex flex-row items-center justify-between gap-2 max-[679px]:ws-glass-chrome max-[679px]:h-[calc(46px+env(safe-area-inset-top,0px))] max-[679px]:py-0 max-[679px]:pt-[env(safe-area-inset-top,0px)] max-[679px]:pl-[max(12px,env(safe-area-inset-left,0px))] max-[679px]:pr-[max(12px,env(safe-area-inset-right,0px))] min-[680px]:px-5 min-[680px]:py-2.5 min-[680px]:pr-5">
          <div className={MOBILE_TOPBAR_LEFT_CLASS}>
            <MobileBackButton ariaLabel="返回" onClick={onClose} className="min-[680px]:hidden" />
            <DialogTitle id="workspace-settings-title" className="truncate text-[14.5px] font-extrabold text-foreground min-[680px]:text-base">设置</DialogTitle>
          </div>
          <div className="flex items-center gap-1 min-[680px]:hidden">
            <Button variant="ghost" size="icon" className="size-9" aria-label="恢复默认设置" title="恢复默认" onClick={onReset}>
              <RotateCcw className="size-4" aria-hidden="true" />
            </Button>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} className="hidden min-[680px]:inline-flex">关闭</Button>
        </DialogHeader>
        {saveError && <p role="alert" className="px-4 pb-2 text-sm text-destructive">{saveError}</p>}
        <div className="flex min-h-0 flex-1 flex-col min-[680px]:flex-row">
          <nav aria-label="设置分页" className="ws-scroll-fade-x ws-scroll-fade-sm flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-muted p-2 scrollbar-none min-[680px]:w-43 min-[680px]:flex-col min-[680px]:items-stretch min-[680px]:overflow-x-visible min-[680px]:overflow-y-auto min-[680px]:border-r min-[680px]:border-b-0 min-[680px]:p-3 min-[680px]:[mask-image:none] min-[680px]:[animation:none]">
            {SETTINGS_PAGES.map(({ id, label, icon: Icon }) => (
              <Button key={id} type="button" variant={id === activePage ? 'pillActive' : 'ghost'} size="sm"
                className="shrink-0 justify-start rounded-xl min-[680px]:h-10"
                aria-current={id === activePage ? 'page' : undefined} onClick={() => onPageChange(id)}>
                <Icon className="hidden size-4 min-[680px]:inline-block" aria-hidden="true" /><span>{label}</span>
              </Button>
            ))}
          </nav>
          <div ref={contentScrollRef} className="ws-scroll-fade-y ws-scroll-fade-sm min-h-0 min-w-0 flex-1 overflow-y-auto px-4 pt-4 pb-[calc(28px+env(safe-area-inset-bottom,0px))] min-[680px]:px-6 min-[680px]:pb-6">
            {content}
          </div>
        </div>
        <DialogFooter className="hidden justify-between min-[680px]:flex">
          <Button variant="ghost" onClick={onReset}>恢复默认</Button>
          <Button variant="primary" onClick={onClose}>完成</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
