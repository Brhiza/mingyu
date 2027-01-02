import * as React from 'react';
import { toWholeSecondIso } from '../../../core/whole-second-iso';
import { isMovingYao, isYangYao } from '../../../systems/shared/hexagram-lines';
import { runCalculateInBackground } from '../../../workers/calc-runner';
import { resolveDailyHexagramGuidance } from '../../../systems/daily-hexagram-guidance';
import { distillPromptForUser } from '../../../prompt/prompt-profile';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../../../web/web-settings';
import { Badge, Button, Card } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { ensureDivinationHistoryReady, loadDivinationRecordResultAtRevision, saveDivinationRecord } from '../../../web/workspace/cases-store';
import {
  readTodayDailyHexagram,
  writeTodayDailyHexagram,
  type SavedDailyHexagramRecord,
} from '../../../web/workspace/fortune-storage';

export interface DailyHexagramCardProps {
  todayStr: string;
  todayLabel: string;
  onHexagramChange?: (record: SavedDailyHexagramRecord | null) => void;
}

function HexagramGlyph({ yaoArray, muted = false }: { yaoArray?: readonly number[]; muted?: boolean }) {
  const lines = yaoArray?.length === 6 ? [...yaoArray].reverse() : [7, 8, 7, 8, 7, 8];
  return <div aria-hidden="true" className={cn('grid w-14.5 gap-1.25 py-0.5', muted && 'opacity-35')}>
    {lines.map((value, index) => {
      const yang = isYangYao(value);
      const moving = !muted && isMovingYao(value);
      return <div key={index} className="relative flex h-1.25 items-center gap-2">
        {Array.from({ length: yang ? 1 : 2 }, (_, part) => <span key={part}
          className={cn('h-full flex-1 rounded-xs', moving ? 'bg-primary-strong' : 'bg-foreground')} />)}
        {moving && <span className="absolute -right-2 size-1.25 rounded-full bg-primary-strong" title="动爻" />}
      </div>;
    })}
  </div>;
}

interface DailyCastResult {
  data?: {
    originalName?: string;
    changedName?: string;
    interName?: string;
    palace?: { name?: string };
    yaoArray?: number[];
  };
  prompt?: { text?: string };
}

function buildDailyRecord(date: string, result: DailyCastResult, drawnAt: number): SavedDailyHexagramRecord {
  const { data, prompt } = result;
  const rawName = data?.originalName ?? '';
  const resolved = resolveDailyHexagramGuidance(rawName);
  return {
    date,
    name: resolved?.name || rawName || '今日一卦',
    changedName: data?.changedName,
    interName: data?.interName,
    palaceName: data?.palace?.name,
    yaoArray: Array.isArray(data?.yaoArray) ? data.yaoArray : undefined,
    promptText: distillPromptForUser(prompt?.text ?? '', { includeClassics: false }) || prompt?.text || '',
    drawnAt,
  };
}

export function DailyHexagramCard({ todayStr, todayLabel, onHexagramChange }: DailyHexagramCardProps) {
  const [casting, setCasting] = React.useState(false);
  const [castError, setCastError] = React.useState<string | null>(null);
  const [hexResult, setHexResult] = React.useState<SavedDailyHexagramRecord | null>(
    () => readTodayDailyHexagram(todayStr),
  );
  const mountedRef = React.useRef(true);
  const todayStrRef = React.useRef(todayStr);
  todayStrRef.current = todayStr;
  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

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

  function showRecord(record: SavedDailyHexagramRecord, expectedDay = todayStr) {
    if (!mountedRef.current || todayStrRef.current !== expectedDay) return;
    setHexResult(record);
    onHexagramChange?.(record);
  }

  function publishRecord(record: SavedDailyHexagramRecord, expectedDay = todayStr) {
    if (!writeTodayDailyHexagram(record)) throw new Error('每日一卦历史已保存，但今日记录写入失败，请重试。');
    showRecord(record, expectedDay);
  }

  const handleCast = async () => {
    if (hexResult || casting) return;
    const castDay = todayStr;
    setCasting(true);
    setCastError(null);
    try {
      await runSerializedDailyCast(async () => {
        const alreadySaved = readTodayDailyHexagram(castDay);
        if (alreadySaved) return showRecord(alreadySaved, castDay);
        const historyId = `daily-hexagram:${castDay}`;
        const pending = (await ensureDivinationHistoryReady(true)).find(({ id }) => id === historyId);
        if (pending) {
          const original = await loadDivinationRecordResultAtRevision(historyId, pending.updatedAt) as DailyCastResult | undefined;
          if (!original || pending.method !== 'liuyao') {
            throw new Error('无法读取每日一卦的历史原盘，请检查浏览器存储后重试。');
          }
          const recovered = buildDailyRecord(castDay, original, Date.parse(pending.createdAt) || Date.now());
          return publishRecord(recovered, castDay);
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
        )) as DailyCastResult;
        const latestSaved = readTodayDailyHexagram(castDay);
        if (latestSaved) return showRecord(latestSaved, castDay);
        const nextRecord = buildDailyRecord(castDay, res, Date.now());
        const savedPayload =
          nextRecord.yaoArray && nextRecord.yaoArray.length === 6
            ? {
                ...payload,
                divinationTime: toWholeSecondIso(nextRecord.drawnAt),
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
        const saved = await saveDivinationRecord({
          id: historyId,
          deduplicate: false,
          type: 'divination',
          method: 'liuyao',
          methodLabel: '每日一卦',
          question: `${todayLabel}每日一卦 · ${nextRecord.name}`,
          summaryTitle: hexSummaryTitle,
          caseId: null,
          inputJson: JSON.stringify(savedPayload),
          result: res,
        });
        if (!saved) throw new Error('每日一卦历史未保存，请检查浏览器存储后重试。');
        publishRecord(nextRecord, castDay);
      });
    } catch (err) {
      if (mountedRef.current && todayStrRef.current === castDay) {
        setCastError(err instanceof Error ? err.message : '抽取失败，请稍后重试。');
      }
    } finally {
      if (mountedRef.current) setCasting(false);
    }
  };

  const resolvedOriginal = hexResult ? resolveDailyHexagramGuidance(hexResult.name) : null;
  const resolvedChanged =
    hexResult?.changedName && hexResult.changedName !== hexResult.name
      ? resolveDailyHexagramGuidance(hexResult.changedName)
      : null;

  const guidance = resolvedOriginal?.guidance;
  return <Card data-testid="daily-hexagram-card" className="@container grid gap-3 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">每日一卦</strong>
        <Badge variant="outline">{todayLabel}</Badge>
      </div>
      {hexResult ? <span className="text-xs font-medium text-muted-foreground">今日已抽 · 明日刷新</span>
        : <Button type="button" variant="primary" size="sm" disabled={casting} onClick={() => void handleCast()}>
          <span>{casting ? '起卦中…' : '抽今日一卦'}</span>
        </Button>}
    </div>

    {castError && <div className="rounded-[10px] border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{castError}</div>}
    {hexResult && (!resolvedOriginal || !guidance) && <div className="flex items-center gap-3.5 rounded-xl border border-border bg-muted px-3.5 py-3">
      <HexagramGlyph yaoArray={hexResult.yaoArray} />
      <div className="grid min-w-0 gap-1">
        <strong className="text-[15px] font-semibold text-foreground">{hexResult.name}</strong>
        <span className="text-xs text-muted-foreground">今日卦象已保存，暂未匹配心法卡片</span>
      </div>
    </div>}
    {hexResult && resolvedOriginal && guidance && <div className="ws-view-enter grid [animation:ws-view-enter_var(--motion-base)_var(--ease-enter)_backwards] grid-cols-[auto_minmax(0,1fr)] items-start gap-3.5 sm:gap-4">
      <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-muted px-3.5 py-3 sm:px-4">
        <HexagramGlyph yaoArray={hexResult.yaoArray} />
      </div>
      <div className="grid min-w-0 gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-[15px] font-semibold text-foreground">{resolvedOriginal.name}</strong>
          <Badge variant="accent">{guidance.theme}</Badge>
        </div>
        <p className="m-0 text-xs font-medium text-content-secondary">
          {resolvedChanged ? `眼下「${guidance.theme}」 → 后续「${resolvedChanged.guidance.theme}」` : '基调稳固，今天守住这一条心法即可'}
        </p>
        <div className="grid gap-2 text-xs @[420px]:grid-cols-2">
          {[
            { label: '心态', text: guidance.mindset, color: 'bg-ring-soft text-primary-deep' },
            { label: '分寸', text: guidance.stance, color: 'bg-muted text-content-secondary' },
          ].map(({ label, text, color }) => <div key={label} className="flex items-start gap-2 rounded-[10px] border border-border bg-popover px-3 py-2.5">
            <span className={cn('mt-0.5 shrink-0 rounded-[6px] px-1.5 py-0.5 text-[11px] font-semibold', color)}>{label}</span>
            <span className="leading-[1.5] text-foreground">{text}</span>
          </div>)}
        </div>
      </div>
    </div>}
  </Card>;
}
