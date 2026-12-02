import * as React from 'react';
import { runCalculateInBackground } from '../../../workers/calc-runner';
import { resolveDailyHexagramGuidance } from '../../../systems/daily-hexagram-guidance';
import { distillPromptForUser } from '../../../prompt-profile';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../../../web-settings';
import { Badge, Button, Card } from '../../../components/ui';
import { cn } from '../../../lib/utils';
import { saveDivinationRecord } from '../../../v2-ui/cases-store';
import {
  readTodayDailyHexagram,
  writeTodayDailyHexagram,
  type SavedDailyHexagramRecord,
} from './fortune-storage';

export interface DailyHexagramCardProps {
  todayStr: string;
  todayLabel: string;
  onHexagramChange?: (record: SavedDailyHexagramRecord | null) => void;
}

function HexagramGlyph({
  yaoArray,
  muted = false,
}: {
  yaoArray?: readonly number[];
  muted?: boolean;
}) {
  // 自下而上为初爻到上爻，渲染时从上往下排列（上爻在最顶）
  const lines =
    yaoArray && yaoArray.length === 6
      ? [...yaoArray].reverse()
      : [7, 8, 7, 8, 7, 8];

  return (
    <div
      aria-hidden="true"
      className={cn(
        'grid w-[58px] gap-[5px] py-0.5',
        muted && 'opacity-35',
      )}
    >
      {lines.map((val, idx) => {
        const isYang = val === 7 || val === 9;
        const isMoving = !muted && (val === 6 || val === 9);
        const barColor = isMoving
          ? 'bg-[var(--accent-strong)]'
          : 'bg-[var(--text-strong)]';
        return (
          <div key={idx} className="relative flex h-[5px] items-center">
            {isYang ? (
              <span className={cn('h-full w-full rounded-[2px]', barColor)} />
            ) : (
              <div className="grid h-full w-full grid-cols-2 gap-[8px]">
                <span className={cn('h-full rounded-[2px]', barColor)} />
                <span className={cn('h-full rounded-[2px]', barColor)} />
              </div>
            )}
            {isMoving ? (
              <span
                className="absolute -right-2 size-[4.5px] rounded-full bg-[var(--accent-strong)]"
                title="动爻"
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function DailyHexagramCard({ todayStr, todayLabel, onHexagramChange }: DailyHexagramCardProps) {
  const [casting, setCasting] = React.useState(false);
  const [castError, setCastError] = React.useState<string | null>(null);
  const [hexResult, setHexResult] = React.useState<SavedDailyHexagramRecord | null>(
    () => readTodayDailyHexagram(todayStr),
  );

  React.useEffect(() => {
    const saved = readTodayDailyHexagram(todayStr);
    setHexResult(saved);
    setCastError(null);
    onHexagramChange?.(saved);
  }, [todayStr, onHexagramChange]);

  const runSerializedDailyCast = async (task: () => Promise<void>) => {
    const locks = typeof globalThis !== 'undefined' ? globalThis.navigator?.locks : undefined;
    if (typeof locks?.request === 'function') {
      await locks.request('mingyu.dailyHexagram.cast', task);
    } else {
      await task();
    }
  };

  const handleCast = async () => {
    if (hexResult || casting) return;
    setCasting(true);
    setCastError(null);
    try {
      await runSerializedDailyCast(async () => {
        const alreadySaved = readTodayDailyHexagram(todayStr);
        if (alreadySaved) {
          setHexResult(alreadySaved);
          onHexagramChange?.(alreadySaved);
          return;
        }
        const payload = applyGlobalRulesToPayload(
          'liuyao',
          {
            question: '今日心法指引与处世分寸？',
            liuyao: { method: 'coins' },
            prompt: { includeClassics: false },
          },
          true,
        ) as Record<string, unknown>;
        const res = (await runCalculateInBackground(
          'liuyao',
          payload,
          { promptGuidance: loadGlobalRules().prompt },
        )) as {
          data?: {
            originalName?: string;
            changedName?: string;
            interName?: string;
            palace?: { name?: string };
            yaoArray?: number[];
          };
          prompt?: { text?: string };
        };
        const latestSaved = readTodayDailyHexagram(todayStr);
        if (latestSaved) {
          setHexResult(latestSaved);
          onHexagramChange?.(latestSaved);
          return;
        }
        const rawName = res.data?.originalName ?? '';
        const resolved = resolveDailyHexagramGuidance(rawName);
        const cleanPrompt =
          distillPromptForUser(res.prompt?.text ?? '', { includeClassics: false }) ||
          res.prompt?.text ||
          '';
        const nextRecord: SavedDailyHexagramRecord = {
          date: todayStr,
          name: resolved?.name || rawName || '今日一卦',
          changedName: res.data?.changedName,
          interName: res.data?.interName,
          palaceName: res.data?.palace?.name,
          yaoArray: Array.isArray(res.data?.yaoArray) ? res.data.yaoArray : undefined,
          promptText: cleanPrompt,
          drawnAt: Date.now(),
        };
        writeTodayDailyHexagram(nextRecord);
        const savedPayload =
          nextRecord.yaoArray && nextRecord.yaoArray.length === 6
            ? {
                ...payload,
                divinationTime: new Date(nextRecord.drawnAt).toISOString(),
                liuyao: {
                  ...((payload.liuyao as Record<string, unknown> | undefined) ?? {}),
                  method: 'manual',
                  yaos: [...nextRecord.yaoArray],
                },
              }
            : payload;
        const hexSummaryTitle =
          nextRecord.changedName && nextRecord.changedName !== nextRecord.name
            ? `${nextRecord.name} → ${nextRecord.changedName}`
            : nextRecord.name;
        await saveDivinationRecord({
          type: 'divination',
          method: 'liuyao',
          methodLabel: '每日一卦',
          question: `${todayLabel}每日一卦 · ${nextRecord.name}`,
          summaryTitle: hexSummaryTitle,
          caseId: null,
          inputJson: JSON.stringify(savedPayload),
          result: res,
        });
        setHexResult(nextRecord);
        onHexagramChange?.(nextRecord);
      });
    } catch (err) {
      setCastError(err instanceof Error ? err.message : '抽取失败，请稍后重试。');
    } finally {
      setCasting(false);
    }
  };

  const resolvedOriginal = hexResult ? resolveDailyHexagramGuidance(hexResult.name) : null;
  const resolvedChanged =
    hexResult?.changedName && hexResult.changedName !== hexResult.name
      ? resolveDailyHexagramGuidance(hexResult.changedName)
      : null;

  return (
    <Card
      data-testid="daily-hexagram-card"
      className="grid gap-3 bg-[var(--surface-base)] p-3 sm:px-5 sm:py-4"
    >
      {/* 头部：标题 + 今日状态 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-[14.5px] font-black text-[var(--text-strong)]">每日一卦</strong>
          <Badge variant="outline">{todayLabel}</Badge>
          {!hexResult ? (
            <span className="text-[11px] text-[var(--text-muted)]">今日定心签 · 每日仅一卦</span>
          ) : null}
        </div>

        {hexResult ? (
          <span className="text-[11px] font-medium text-[var(--text-muted)]">
            今日已抽 · 明日刷新
          </span>
        ) : (
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={casting}
            onClick={() => void handleCast()}
          >
            <span>{casting ? '起卦中…' : '抽今日一卦'}</span>
          </Button>
        )}
      </div>

      {castError ? (
        <div className="rounded-lg border border-[color-mix(in_srgb,var(--danger-text)_28%,transparent)] bg-[color-mix(in_srgb,var(--danger-text)_8%,var(--surface-base))] px-3 py-2 text-xs text-[var(--danger-text)]">
          {castError}
        </div>
      ) : null}

      {/* 未抽签时的轻量仪式预览占位 */}
      {!hexResult ? (
        <div className="flex items-center gap-3.5 rounded-xl border border-dashed border-[var(--border-soft)] bg-[var(--surface-soft)] px-3.5 py-2.5">
          <HexagramGlyph muted />
          <div className="grid gap-0.5 text-[12px]">
            <strong className="font-bold text-[var(--text-strong)]">今天心态怎么摆，顺手抽一支定心签</strong>
            <span className="text-[11px] text-[var(--text-muted)]">
              运势看外在顺逆，一卦定内在分寸；今天抽完即固定保存，不可重起
            </span>
          </div>
        </div>
      ) : null}

      {/* 已抽签：左卦画 + 右大白话心法定心卡 */}
      {hexResult && resolvedOriginal ? (
        <div className="ws-view-enter grid gap-3">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3.5 sm:gap-4">
            <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] px-3.5 py-3 sm:px-4">
              <HexagramGlyph yaoArray={hexResult.yaoArray} />
            </div>

            <div className="grid min-w-0 gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-[16px] font-black text-[var(--text-strong)]">
                  {resolvedOriginal.name}
                </strong>
                <Badge variant="accent">{resolvedOriginal.guidance.theme}</Badge>
              </div>

              <p className="m-0 text-[12px] font-medium text-[var(--text-secondary)]">
                {resolvedChanged
                  ? `眼下「${resolvedOriginal.guidance.theme}」 → 后续「${resolvedChanged.guidance.theme}」`
                  : '基调稳固，今天守住这一条心法即可'}
              </p>

              <div className="grid gap-1.5 text-[12px] sm:grid-cols-2">
                <div className="flex items-start gap-2 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-3 py-2">
                  <span className="mt-0.5 inline-flex shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--accent-deep)]">
                    心态
                  </span>
                  <span className="leading-snug text-[var(--text-strong)]">
                    {resolvedOriginal.guidance.mindset}
                  </span>
                </div>
                <div className="flex items-start gap-2 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-elevated-strong)] px-3 py-2">
                  <span className="mt-0.5 inline-flex shrink-0 rounded bg-[var(--surface-soft)] px-1.5 py-0.5 text-[10px] font-extrabold text-[var(--text-secondary)]">
                    分寸
                  </span>
                  <span className="leading-snug text-[var(--text-strong)]">
                    {resolvedOriginal.guidance.stance}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
