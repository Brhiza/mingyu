import { useCallback, useMemo, useState } from 'react';
import type { GrandTableauLayout } from '../../../systems/lenormand';
import type { RuneSpreadType, ThreeSpreadMode } from '../../../systems/runes-meta';
import type { ZiweiCardDeckScope, ZiweiCardSpread, ZiweiCardThreeMode } from '../../../systems/ziwei-cards-meta';
import type { YapaiSpread } from '../../../systems/yapai-meta';
import type { DrawMode } from './card-draw-types';
import { createRunesDraw, createYapaiDraw, createZiweiCardsDraw } from './divination-form-helpers';
import { lenormandDrawTime, tarotDrawTime } from './divination-form-draws';
import type { DrawnCardItem } from './divination-catalog';
import { CardStudioForm } from './DivinationStudioForm';
import { useDivinationFormFields, type DivinationFormOptions } from './useDivinationFormFields';
import { buildTarotSettings, buildLenormandSettings, buildRuneSettings, buildZiweiSettings } from './card-deck-settings';

type GetDrawTime<Spread> = (spread: Spread, cards: DrawnCardItem[]) => string | undefined;

function useDeckDraw<Spread extends string>(defaultSpread: Spread, defaultMode: DrawMode, timestamp: GetDrawTime<Spread>) {
  const [spreadId, setSpread] = useState(defaultSpread);
  const [mode, changeMode] = useState(defaultMode);
  const [{ drawn, drawnAt }, setDraw] = useState<{ drawn: DrawnCardItem[]; drawnAt?: string }>({ drawn: [] });
  const changeSpread = (id: string) => setSpread(id as Spread);
  const updateDrawnCards = useCallback((cards: DrawnCardItem[]) => {
    setDraw({ drawn: cards, drawnAt: timestamp(spreadId, cards) });
  }, [spreadId, timestamp]);
  return { drawnAt, settings: { spreadId, mode, drawn, changeMode, changeSpread, updateDrawnCards } };
}

type TarotReversals = 'realistic' | 'balanced' | 'upright-only';
const tarotReversals = new Set<TarotReversals>(['realistic', 'balanced', 'upright-only']);

export function TarotDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { casting } = fields.globalPrefs;
  const initial = options.initialPayload?.tarot as { deckScope?: string; reversalMode?: TarotReversals } | undefined;
  const [tarotDeckScope, onChangeTarotDeckScope] = useState<'all' | 'major'>(
    options.tarotMajorOnly || initial?.deckScope === 'major' ? 'major' : 'all',
  );
  const [tarotReversalMode, onChangeTarotReversalMode] = useState(() =>
    initial?.reversalMode && tarotReversals.has(initial.reversalMode) ? initial.reversalMode : casting.tarotReversalMode);
  const { settings, drawnAt: tarotDrawnAt } = useDeckDraw<string>('three', casting.tarotDefaultDrawMode, tarotDrawTime);
  const { spreadId: tarotSpreadId, mode: tarotDrawMode, drawn: tarotDrawnCards } = settings;
  const majorOnly = tarotDeckScope === 'major';
  const methodState = useMemo(() => ({
    method: 'tarot' as const, tarotSpreadId, tarotDeckScope, tarotDrawMode, tarotReversalMode, tarotDrawnCards, tarotDrawnAt,
  }), [tarotSpreadId, tarotDeckScope, tarotDrawMode, tarotReversalMode, tarotDrawnCards, tarotDrawnAt]);

  return <CardStudioForm fields={fields} options={options} methodState={methodState}
    settings={{ ...settings, majorOnly, drawOptions: { majorOnly, reversalMode: tarotReversalMode } }}
    buildExtraFields={(reset) => buildTarotSettings({
      tarotDeckScope, tarotDrawMode, tarotReversalMode, defaultReversalMode: casting.tarotReversalMode,
      onChangeTarotDeckScope, onChangeTarotReversalMode,
    }, reset)} />;
}

export function LenormandDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const [lenormandGrandTableauLayout, onChangeLenormandGrandTableauLayout] = useState<GrandTableauLayout>('9x4');
  const { settings, drawnAt: lenormandDrawnAt } = useDeckDraw<string>('three', fields.globalPrefs.casting.lenormandDefaultDrawMode, lenormandDrawTime);
  const { spreadId: lenormandSpreadId, mode: lenormandDrawMode, drawn: lenormandDrawnCards } = settings;
  const methodState = useMemo(() => ({
    method: 'lenormand' as const, lenormandSpreadId, lenormandGrandTableauLayout, lenormandDrawnCards, lenormandDrawMode,
    lenormandDrawnAt,
  }), [lenormandSpreadId, lenormandGrandTableauLayout, lenormandDrawnCards, lenormandDrawMode, lenormandDrawnAt]);

  return <CardStudioForm fields={fields} options={options} methodState={methodState}
    settings={{
      ...settings, changeSpread: (id) => {
        settings.changeSpread(id);
        if (id !== 'grandTableau') onChangeLenormandGrandTableauLayout('9x4');
      }
    }}
    buildExtraFields={() => buildLenormandSettings({
      lenormandSpreadId, lenormandGrandTableauLayout, onChangeLenormandGrandTableauLayout,
    })} />;
}

export function RunesDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { casting } = fields.globalPrefs;
  const initial = options.initialPayload?.runes as
    | { allowReversed?: boolean; orientationMode?: 'modern-reversal' | 'historical-upright' }
    | undefined;
  const [runesThreeMode, onChangeRunesThreeMode] = useState<ThreeSpreadMode>('time');
  const [runesAllowReversed, onChangeRunesAllowReversed] = useState(() =>
    initial?.orientationMode === 'historical-upright'
      ? false
      : typeof initial?.allowReversed === 'boolean'
        ? initial.allowReversed
        : casting.runesOrientationMode !== 'historical-upright',
  );
  const timestamp = useCallback<GetDrawTime<RuneSpreadType>>(
    (spread, cards) => createRunesDraw(spread, runesThreeMode, cards).runesDrawnAt, [runesThreeMode]);
  const { drawnAt: runesDrawnAt, settings } = useDeckDraw<RuneSpreadType>('three', 'random', timestamp);
  const { spreadId: runesSpread, mode: runesDrawMode, drawn: runesDrawnCards } = settings;
  const methodState = useMemo(() => ({
    method: 'runes' as const, runesThreeMode, runesSpread, runesDrawMode, runesAllowReversed, runesDrawnCards, runesDrawnAt,
  }), [runesThreeMode, runesSpread, runesDrawMode, runesAllowReversed, runesDrawnCards, runesDrawnAt]);

  return <CardStudioForm fields={fields} options={options} methodState={methodState}
    settings={{
      ...settings, threeMode: runesThreeMode,
      drawOptions: { threeMode: runesThreeMode, allowReversed: runesAllowReversed },
    }}
    buildExtraFields={(reset) => buildRuneSettings({
      runesSpread, runesDrawMode, runesThreeMode, runesAllowReversed,
      defaultAllowReversed: casting.runesOrientationMode !== 'historical-upright',
      onChangeRunesThreeMode, onChangeRunesAllowReversed,
    }, reset)} />;
}

const ziweiTimestamp: GetDrawTime<ZiweiCardSpread> = (spread, cards) => createZiweiCardsDraw(spread, cards).ziweiCardsDrawnAt;
const yapaiTimestamp: GetDrawTime<YapaiSpread> = (spread, cards) => createYapaiDraw(spread, cards).yapaiDrawnAt;

export function ZiweiCardsDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const [ziweiCardsThreeMode, onChangeZiweiCardsThreeMode] = useState<ZiweiCardThreeMode>('time');
  const [ziweiCardsDeckScope, onChangeZiweiCardsDeckScope] = useState<ZiweiCardDeckScope>('full');
  const [ziweiCardsEnableSihua, onChangeZiweiCardsEnableSihua] = useState(true);
  const [ziweiCardsSiHuaStem, onChangeZiweiCardsSiHuaStem] = useState('auto');
  const { drawnAt: ziweiCardsDrawnAt, settings } = useDeckDraw<ZiweiCardSpread>('three', 'random', ziweiTimestamp);
  const { spreadId: ziweiCardsSpread, mode: ziweiCardsDrawMode, drawn: ziweiCardsDrawnCards } = settings;
  const methodState = useMemo(() => ({
    method: 'ziwei-cards' as const, ziweiCardsSpread, ziweiCardsDrawnAt, ziweiCardsThreeMode,
    ziweiCardsDeckScope, ziweiCardsEnableSihua, ziweiCardsSiHuaStem, ziweiCardsDrawnCards, ziweiCardsDrawMode,
  }), [ziweiCardsSpread, ziweiCardsDrawnAt, ziweiCardsThreeMode,
    ziweiCardsDeckScope, ziweiCardsEnableSihua, ziweiCardsSiHuaStem, ziweiCardsDrawnCards, ziweiCardsDrawMode]);

  return <CardStudioForm fields={fields} options={options} methodState={methodState}
    settings={{
      ...settings, majorOnly: ziweiCardsDeckScope === 'major', threeMode: ziweiCardsThreeMode,
      drawOptions: { ziweiDeckScope: ziweiCardsDeckScope, ziweiThreeMode: ziweiCardsThreeMode },
    }}
    buildExtraFields={(reset) => buildZiweiSettings({
      ziweiCardsDeckScope, ziweiCardsEnableSihua, ziweiCardsSiHuaStem, ziweiCardsSpread, ziweiCardsThreeMode,
      onChangeZiweiCardsDeckScope, onChangeZiweiCardsEnableSihua, onChangeZiweiCardsSiHuaStem, onChangeZiweiCardsThreeMode,
    }, reset)} />;
}

export function YapaiDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { drawnAt: yapaiDrawnAt, settings } = useDeckDraw<YapaiSpread>('classic-three', 'random', yapaiTimestamp);
  const { spreadId: yapaiSpread, mode: yapaiDrawMode, drawn: yapaiDrawnCards } = settings;
  const methodState = useMemo(() => ({
    method: 'yapai' as const, yapaiSpread, yapaiDrawnCards, yapaiDrawnAt, yapaiDrawMode,
  }), [yapaiSpread, yapaiDrawnCards, yapaiDrawnAt, yapaiDrawMode]);
  return <CardStudioForm fields={fields} options={options} methodState={methodState} settings={settings} />;
}
