import type { GrandTableauLayout } from '../../../systems/lenormand';
import type { RuneSpreadType, ThreeSpreadMode } from '../../../systems/runes';
import type { ZiweiCardDeckScope, ZiweiCardSpread, ZiweiCardThreeMode } from '../../../systems/ziwei-cards';
import { SegmentedControl } from '../../../components/ui/segmented-control';

const resetBefore = <T,>(reset: () => void, change: (next: T) => void) => (value: T) => {
  reset();
  change(value);
};

export function renderTarotControls(
  p: {
    tarotDeckScope: 'all' | 'major'; tarotDrawMode: 'interactive' | 'random' | 'manual';
    tarotReversalMode: 'realistic' | 'balanced' | 'upright-only';
    onChangeTarotDeckScope: (scope: 'all' | 'major') => void;
    onChangeTarotReversalMode: (mode: 'realistic' | 'balanced' | 'upright-only') => void;
  }, reset: () => void, className: string,
) {
  const { tarotDeckScope, tarotDrawMode, tarotReversalMode, onChangeTarotDeckScope, onChangeTarotReversalMode } = p;
  return <div className={`card-studio-config-pills ${className}`}>
    <SegmentedControl<'all' | 'major'> size="sm"
      value={tarotDeckScope} options={[{ value: 'all', label: '78张' }, { value: 'major', label: '大阿22' }]}
      onChange={resetBefore(reset, onChangeTarotDeckScope)} />
    {tarotDrawMode !== 'manual' ? <SegmentedControl<'realistic' | 'balanced' | 'upright-only'> size="sm"
      value={tarotReversalMode}
      options={[
        { value: 'realistic', label: '30%逆' },
        { value: 'balanced', label: '50%逆' },
        { value: 'upright-only', label: '仅正位' },
      ]} onChange={resetBefore(reset, onChangeTarotReversalMode)} /> : null}
  </div>;
}

export function renderLenormandControls(p: {
  lenormandSpreadId: string; lenormandGrandTableauLayout: GrandTableauLayout;
  onChangeLenormandGrandTableauLayout: (layout: GrandTableauLayout) => void;
}, className = '') {
  const { lenormandSpreadId, lenormandGrandTableauLayout, onChangeLenormandGrandTableauLayout } = p;
  if (lenormandSpreadId !== 'grandTableau') return null;
  return <div className={`card-studio-config-pills${className}`} role="group" aria-label="大桌布局">
    <SegmentedControl<GrandTableauLayout> size="sm"
      value={lenormandGrandTableauLayout}
      options={[{ value: '9x4', label: '9×4' }, { value: '8x4+4', label: '8×4+4' }]}
      onChange={onChangeLenormandGrandTableauLayout} />
  </div>;
}

export function renderZiweiControls(
  p: {
    ziweiCardsSpread: ZiweiCardSpread; ziweiCardsThreeMode: ZiweiCardThreeMode;
    ziweiCardsDeckScope: ZiweiCardDeckScope; ziweiCardsEnableSihua: boolean;
    onChangeZiweiCardsThreeMode: (next: ZiweiCardThreeMode) => void;
    onChangeZiweiCardsDeckScope: (next: ZiweiCardDeckScope) => void;
    onChangeZiweiCardsEnableSihua: (next: boolean) => void;
  }, reset: () => void, className: string,
) {
  const { ziweiCardsDeckScope, ziweiCardsEnableSihua, ziweiCardsSpread, ziweiCardsThreeMode, onChangeZiweiCardsDeckScope, onChangeZiweiCardsEnableSihua, onChangeZiweiCardsThreeMode } = p;
  return <div className={`card-studio-config-pills ${className}`}>
    <SegmentedControl<ZiweiCardDeckScope> size="sm"
      value={ziweiCardsDeckScope} options={[{ value: 'full', label: '28张' }, { value: 'major', label: '14主星' }]}
      onChange={resetBefore(reset, onChangeZiweiCardsDeckScope)} />
    <SegmentedControl<boolean> size="sm"
      value={ziweiCardsEnableSihua} options={[{ value: true, label: '含四化' }, { value: false, label: '无四化' }]} onChange={onChangeZiweiCardsEnableSihua} />
    {ziweiCardsSpread === 'three' ? <SegmentedControl<ZiweiCardThreeMode> size="sm"
      value={ziweiCardsThreeMode}
      options={[{ value: 'time', label: '起因·现状·趋势' }, { value: 'situation', label: '处境·阻力·建议' }]}
      onChange={resetBefore(reset, onChangeZiweiCardsThreeMode)} /> : null}
  </div>;
}

export function renderRuneControls(
  p: {
    runesSpread: RuneSpreadType; runesThreeMode: ThreeSpreadMode; runesAllowReversed: boolean;
    runesDrawMode: 'interactive' | 'random' | 'manual';
    onChangeRunesThreeMode: (mode: ThreeSpreadMode) => void;
    onChangeRunesAllowReversed: (allow: boolean) => void;
  }, reset: () => void, className: string,
) {
  const { runesSpread, runesDrawMode, runesThreeMode, runesAllowReversed, onChangeRunesThreeMode, onChangeRunesAllowReversed } = p;
  if (runesSpread !== 'three' && runesDrawMode === 'manual') return null;
  return <div className={`card-studio-config-pills ${className}`}>
    {runesSpread === 'three' ? <SegmentedControl<'time' | 'situation'> size="sm"
      value={runesThreeMode} options={[{ value: 'time', label: '过去·现在·未来' }, { value: 'situation', label: '现状·阻碍·建议' }]}
      onChange={resetBefore(reset, onChangeRunesThreeMode)} /> : null}
    {runesDrawMode !== 'manual' ? <SegmentedControl<'reversed' | 'upright'> size="sm"
      value={runesAllowReversed ? 'reversed' : 'upright'}
      options={[{ value: 'reversed', label: '含正逆位' }, { value: 'upright', label: '仅正位' }]}
      onChange={(nextOri) => {
        reset();
        onChangeRunesAllowReversed(nextOri === 'reversed');
      }} /> : null}
  </div>;
}
