import { ritualPrimaryButton } from './studio-classes';
import { StudioButton } from './StudioButton';
import { Input } from '../../../components/ui/index';
import * as React from 'react';
import { randomContext } from '../../../systems/random';
import { SegmentedControl } from '../../../components/ui/segmented-control';
import { coinFaceSrc } from './CoinTrayVisual';
import { useRitualTimeout } from './useRitualTimeout';
import { RitualStageShell } from './RitualStageShell';
import { RitualNumberFields, tripleNumberFields } from './RitualNumberFields';

export function ZhugeStudio({ mode, coins, charRawInputs, numbers, showSubmitButton = false,
  onChangeMode, onChangeCoins, onChangeCharAt, onBlurCharAt, onChangeNumbers,
}: {
  mode: 'coins' | 'text' | 'numbers'; coins: ReadonlyArray<'●' | '○'>;
  charRawInputs: readonly [string, string, string]; numbers: readonly [string, string, string];
  showSubmitButton?: boolean;
  onChangeMode: (next: 'coins' | 'text' | 'numbers') => void;
  onChangeCoins: (next: Array<'●' | '○'>) => void;
  onChangeCharAt: (idx: number, raw: string) => void;
  onBlurCharAt: (idx: number) => void;
  onChangeNumbers: (next: [string, string, string]) => void;
}) {
  const [isTossing, setIsTossing] = React.useState(false);
  const [failedCoins, setFailedCoins] = React.useState<Record<number, boolean>>({});
  const { schedule } = useRitualTimeout();
  const triggerTossFiveCoins = () => {
    if (isTossing) return;
    setIsTossing(true);
    schedule(() => {
      setIsTossing(false);
      const random = randomContext();
      onChangeCoins(Array.from({ length: 5 }, () => (random.integer(2) === 0 ? '●' : '○')));
    }, 420);
  };

  const zhugeActions =
    mode === 'coins' ? <>
      {showSubmitButton ? <StudioButton type="submit" className={ritualPrimaryButton}>启签解卦</StudioButton> : null}
      <StudioButton disabled={isTossing} className="workspace-ui-button is-secondary" onClick={triggerTossFiveCoins}>
        {isTossing ? '掷钱中…' : '手掷五钱'}
      </StudioButton>
    </> : undefined;

  return <RitualStageShell showSubmitButton={showSubmitButton} submitLabel="启签解卦" actions={zhugeActions}
    isComplete={
      mode === 'coins' ||
      (mode === 'text' && charRawInputs.every((c) => Boolean(c.trim()))) ||
      (mode === 'numbers' && numbers.every((n) => Boolean(n.trim())))
    }
    headerRight={
      <SegmentedControl<'coins' | 'text' | 'numbers'>
        size="sm"
        ariaLabel="诸葛神数起卦方式"
        value={mode}
        options={[
          { value: 'coins', label: '摇钱' },
          { value: 'text', label: '三字' },
          { value: 'numbers', label: '报数' },
        ]} onChange={onChangeMode} />
    }>
    {mode === 'coins' ? <div className="ritual-center-block is-wide flex flex-col items-center gap-3 w-[min(100%,_480px)]">
      <div className={`zg-coin-tray flex flex-wrap items-center justify-center gap-3.5 max-[680px]:grid max-[680px]:w-full max-[680px]:grid-cols-5 max-[680px]:gap-1${isTossing ? ' is-tossing' : ''}`} aria-label="五枚铜钱">
        {coins.map((symbol, idx) => {
          const isYang = symbol === '●';
          return <StudioButton key={idx}
            className={`zg-coin-btn flex flex-col items-center gap-1.5 p-0 border-0 bg-transparent text-content-secondary cursor-pointer${isYang ? ' is-yang' : ' is-yin'}`}
            aria-label={`第${idx + 1}枚铜钱：${isYang ? '正面阳' : '反面阴'}，点击切换`}
            onClick={() => {
              const next = [...coins];
              next[idx] = isYang ? '○' : '●';
              onChangeCoins(next);
            }}>
            <span className={`zg-coin-disc justify-center`}>
              {!failedCoins[idx] ? <img src={coinFaceSrc(isYang)} alt={isYang ? '阳（正面）' : '阴（反面）'} loading="lazy"
                onError={() => setFailedCoins((prev) => ({ ...prev, [idx]: true }))} /> : <em className="zg-coin-fallback place-items-center h-14 grid w-14 rounded-[50%] border-[2px] border-[var(--secondary-strong)] bg-muted not-italic font-serif font-bold text-primary-strong">{isYang ? '阳' : '阴'}</em>}
            </span>
            <small>{`第${idx + 1}枚 · ${isYang ? '阳' : '阴'}`}</small>
          </StudioButton>;
        })}
      </div>
      <div className="zg-pattern-pill tracking-[0.24em] px-4 py-1 rounded-full border border-border bg-muted text-[15px] text-primary-strong">{coins.join('  ')}</div>
    </div> : null}
    {mode === 'text' ? <div className="ritual-center-block flex flex-col items-center gap-3 w-[min(100%,_480px)]">
      <div className="zg-hanzi-grid flex items-center justify-center gap-4">
        {[0, 1, 2].map((i) => <label key={i} className="zg-hanzi-cell flex flex-col items-center gap-1.5">
          <span>{`第${i + 1}字`}</span>
          <div className="zg-tianzige size-16 sm:size-18">
            <Input className="size-full text-center font-serif text-2xl font-bold" maxLength={8} placeholder="字" value={charRawInputs[i]}
              onChange={(e) => onChangeCharAt(i, e.target.value)} onBlur={() => onBlurCharAt(i)} />
          </div>
        </label>)}
      </div>
    </div> : null}
    {mode === 'numbers' && <RitualNumberFields maxLength={4} fields={tripleNumberFields(numbers,
      ['第1数', '第2数', '第3数'], ['0–9', '0–9', '0–9'], onChangeNumbers)}
      onRandom={() => {
        const random = () => String(randomContext().integer(9) + 1);
        onChangeNumbers([random(), random(), random()]);
      }} />}
  </RitualStageShell>;
}
