import * as React from 'react';
import { ChevronRight, Code2, ExternalLink, Heart, ShieldCheck } from 'lucide-react';
import pkg from '../../../../package.json';
import { APP_NAME, APP_SEAL_CHAR, APP_SLOGAN, MERIT_BOX_URL } from '../../../brand-config';
import { Badge, Button } from '../../../components/ui';

export interface SettingsAboutTabProps {
  onCloseModal: () => void;
  onOpenAiConnect: () => void;
  onOpenDataTab: () => void;
}

const REPO_URL = 'https://github.com/Brhiza/mingyu';

export function SettingsAboutTab({
  onCloseModal,
  onOpenAiConnect,
  onOpenDataTab,
}: SettingsAboutTabProps) {
  return (
    <div className="grid gap-4">
      <section className="flex items-center gap-3.5 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
        <span
          aria-hidden="true"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-strong)] font-serif text-lg font-extrabold text-[var(--accent-contrast)] shadow-xs"
        >
          {APP_SEAL_CHAR}
        </span>
        <div className="min-w-0 flex-1 grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-[15px] font-extrabold text-[var(--text-strong)]">
              {APP_NAME}
            </strong>
            <Badge variant="outline" className="font-mono text-[10.5px]">
              v{pkg.version}
            </Badge>
          </div>
          {APP_SLOGAN ? (
            <p className="m-0 truncate text-xs text-[var(--text-muted)]">{APP_SLOGAN}</p>
          ) : null}
        </div>
      </section>

      <section className="grid gap-2.5 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3.5">
        <div className="flex items-center gap-1.5 text-[13px] font-extrabold text-[var(--text-strong)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
          <h3 className="m-0 text-[13px] font-extrabold">数据与隐私</h3>
        </div>
        <div className="grid gap-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          <div className="rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2">
            <strong className="text-[var(--text-strong)]">本地优先：</strong>
            个人档案、推演历史与 AI 密钥仅保存在当前浏览器本地，不上传至服务器。
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2">
            <span>
              <strong className="text-[var(--text-strong)]">随时备份：</strong>
              支持离线使用，可在「应用与数据」中随时导出或恢复备份。
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="shrink-0 text-[var(--accent-strong)]"
              onClick={onOpenDataTab}
            >
              去管理
            </Button>
          </div>
        </div>
      </section>

      <section className="divide-y divide-[var(--border-soft)] overflow-hidden rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)]">
        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-[44px] items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-[var(--text-strong)] no-underline transition-colors hover:bg-[var(--state-hover-surface)]"
        >
          <span className="flex items-center gap-2.5">
            <Code2 className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
            <span>开源仓库（GitHub · MIT）</span>
          </span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        </a>

        {MERIT_BOX_URL ? (
          <a
            href={MERIT_BOX_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[44px] items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-[var(--text-strong)] no-underline transition-colors hover:bg-[var(--state-hover-surface)]"
          >
            <span className="flex items-center gap-2.5">
              <Heart className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <span>功德箱</span>
            </span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          </a>
        ) : null}

        <button
          type="button"
          onClick={() => {
            onCloseModal();
            onOpenAiConnect();
          }}
          className="flex min-h-[44px] w-full items-center justify-between gap-2 border-0 bg-transparent px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text-strong)] cursor-pointer transition-colors hover:bg-[var(--state-hover-surface)]"
        >
          <span className="flex items-center gap-2.5">
            <Code2 className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <span>开发者接入（MCP / REST / Skill）</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        </button>
      </section>
    </div>
  );
}
