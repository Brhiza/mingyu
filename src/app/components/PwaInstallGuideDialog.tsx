import * as React from 'react';
import { MoreHorizontal, PlusSquare, Share } from 'lucide-react';
import {
  Button,
  CopyButton,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/index';
import type { PwaInstallPlatform } from '../../lib/pwa';

export interface PwaInstallGuideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  platform: PwaInstallPlatform;
}

export function PwaInstallGuideDialog({
  open,
  onOpenChange,
  platform,
}: PwaInstallGuideDialogProps) {
  const copyUrlButton = (
    <CopyButton
      text={() => (typeof window !== 'undefined' ? window.location.href : '')}
      label="复制链接"
      copiedLabel="已复制链接"
      toastSuccess="已复制链接"
      toastError="复制失败，请长按地址栏复制"
    />
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[400px]" aria-labelledby="pwa-install-guide-title">
        <DialogHeader>
          <DialogTitle id="pwa-install-guide-title">添加到主屏幕</DialogTitle>
        </DialogHeader>

        <DialogBody className="grid gap-2.5 text-[13px] text-[var(--text-primary)]">
          {platform === 'ios-safari' ? (
            <>
              <div className="flex items-center gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3.5 py-3">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-base)] text-[var(--accent-strong)]">
                  <Share className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <strong className="block text-[13px] text-[var(--text-strong)]">
                    1. 点击底部「分享」按钮
                  </strong>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3.5 py-3">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-base)] text-[var(--accent-strong)]">
                  <PlusSquare className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <strong className="block text-[13px] text-[var(--text-strong)]">
                    2. 选择「添加到主屏幕」并点「添加」
                  </strong>
                </div>
              </div>
            </>
          ) : platform === 'ios-other' ? (
            <div className="grid gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3.5 py-3">
              <strong className="text-[13px] text-[var(--text-strong)]">
                请用 Safari 浏览器打开后添加到主屏幕
              </strong>
              {copyUrlButton}
            </div>
          ) : platform === 'in-app' ? (
            <div className="grid gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3.5 py-3">
              <div className="flex items-center gap-2.5">
                <MoreHorizontal className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
                <strong className="text-[13px] text-[var(--text-strong)]">
                  点右上角「···」→ 在浏览器中打开
                </strong>
              </div>
              {copyUrlButton}
            </div>
          ) : (
            <div className="grid gap-3 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3.5 py-3">
              <strong className="text-[13px] text-[var(--text-strong)]">
                在浏览器菜单中选择「安装应用」或「添加到主屏幕」
              </strong>
              {copyUrlButton}
            </div>
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="primary" size="sm" onClick={() => onOpenChange(false)}>
            知道了
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default PwaInstallGuideDialog;
