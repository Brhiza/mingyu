import { HEAVENLY_STEMS } from '../../../systems/shared/ganzhi-constants';
import type { GrandTableauLayout } from '../../../systems/lenormand';
import type { RuneSpreadType, ThreeSpreadMode } from '../../../systems/runes';
import type { ZiweiCardDeckScope, ZiweiCardSpread, ZiweiCardThreeMode } from '../../../systems/ziwei-cards';
import type { ExtraSchoolField } from '../../../web/method-school-rules';

type TarotReversalMode = 'realistic' | 'balanced' | 'upright-only';

export function buildTarotSettings(
  p: {
    tarotDeckScope: 'all' | 'major';
    tarotDrawMode: 'interactive' | 'random' | 'manual';
    tarotReversalMode: TarotReversalMode;
    defaultReversalMode?: TarotReversalMode;
    onChangeTarotDeckScope: (scope: 'all' | 'major') => void;
    onChangeTarotReversalMode: (mode: TarotReversalMode) => void;
  },
  reset: () => void,
): ExtraSchoolField[] {
  const fields: ExtraSchoolField[] = [
    {
      id: 'tarot-deck-scope',
      label: '牌组范围',
      value: p.tarotDeckScope,
      defaultValue: 'all',
      control: 'segmented',
      options: [
        { value: 'all', label: '78张' },
        { value: 'major', label: '大阿22' },
      ],
      onChange: (next) => {
        reset();
        p.onChangeTarotDeckScope(next as 'all' | 'major');
      },
    },
  ];
  if (p.tarotDrawMode !== 'manual') {
    fields.push({
      id: 'tarot-reversal-mode',
      label: '逆位概率',
      value: p.tarotReversalMode,
      defaultValue: p.defaultReversalMode ?? 'realistic',
      control: 'segmented',
      options: [
        { value: 'realistic', label: '30%逆' },
        { value: 'balanced', label: '50%逆' },
        { value: 'upright-only', label: '仅正位' },
      ],
      onChange: (next) => {
        reset();
        p.onChangeTarotReversalMode(next as TarotReversalMode);
      },
    });
  }
  return fields;
}

export function buildLenormandSettings(p: {
  lenormandSpreadId: string;
  lenormandGrandTableauLayout: GrandTableauLayout;
  onChangeLenormandGrandTableauLayout: (layout: GrandTableauLayout) => void;
}): ExtraSchoolField[] {
  if (p.lenormandSpreadId !== 'grandTableau') return [];
  return [
    {
      id: 'lenormand-grand-tableau-layout',
      label: '大桌布局',
      value: p.lenormandGrandTableauLayout,
      defaultValue: '9x4',
      control: 'segmented',
      options: [
        { value: '9x4', label: '9×4' },
        { value: '8x4+4', label: '8×4+4' },
      ],
      onChange: (next) => p.onChangeLenormandGrandTableauLayout(next as GrandTableauLayout),
    },
  ];
}

export function buildRuneSettings(
  p: {
    runesSpread: RuneSpreadType;
    runesThreeMode: ThreeSpreadMode;
    runesAllowReversed: boolean;
    defaultAllowReversed?: boolean;
    runesDrawMode: 'interactive' | 'random' | 'manual';
    onChangeRunesThreeMode: (mode: ThreeSpreadMode) => void;
    onChangeRunesAllowReversed: (allow: boolean) => void;
  },
  reset: () => void,
): ExtraSchoolField[] {
  const fields: ExtraSchoolField[] = [];
  if (p.runesSpread === 'three') {
    fields.push({
      id: 'runes-three-mode',
      label: '三符阵视角',
      value: p.runesThreeMode,
      defaultValue: 'time',
      control: 'segmented',
      options: [
        { value: 'time', label: '过去·现在·未来' },
        { value: 'situation', label: '现状·阻碍·建议' },
      ],
      onChange: (next) => {
        reset();
        p.onChangeRunesThreeMode(next as ThreeSpreadMode);
      },
    });
  }
  if (p.runesDrawMode !== 'manual') {
    fields.push({
      id: 'runes-orientation',
      label: '正逆位',
      value: p.runesAllowReversed ? 'reversed' : 'upright',
      defaultValue: (p.defaultAllowReversed ?? true) ? 'reversed' : 'upright',
      control: 'segmented',
      options: [
        { value: 'reversed', label: '含正逆位' },
        { value: 'upright', label: '仅正位' },
      ],
      onChange: (next) => {
        reset();
        p.onChangeRunesAllowReversed(next === 'reversed');
      },
    });
  }
  return fields;
}

export function buildZiweiSettings(
  p: {
    ziweiCardsSpread: ZiweiCardSpread;
    ziweiCardsThreeMode: ZiweiCardThreeMode;
    ziweiCardsDeckScope: ZiweiCardDeckScope;
    ziweiCardsEnableSihua: boolean;
    ziweiCardsSiHuaStem?: string;
    onChangeZiweiCardsThreeMode: (next: ZiweiCardThreeMode) => void;
    onChangeZiweiCardsDeckScope: (next: ZiweiCardDeckScope) => void;
    onChangeZiweiCardsEnableSihua: (next: boolean) => void;
    onChangeZiweiCardsSiHuaStem?: (next: string) => void;
  },
  reset: () => void,
): ExtraSchoolField[] {
  const fields: ExtraSchoolField[] = [
    {
      id: 'ziwei-cards-deck-scope',
      label: '牌组范围',
      value: p.ziweiCardsDeckScope,
      defaultValue: 'full',
      control: 'segmented',
      options: [
        { value: 'full', label: '28张' },
        { value: 'major', label: '14主星' },
      ],
      onChange: (next) => {
        reset();
        p.onChangeZiweiCardsDeckScope(next as ZiweiCardDeckScope);
      },
    },
    {
      id: 'ziwei-cards-sihua',
      label: '四化飞星',
      value: p.ziweiCardsEnableSihua ? 'enabled' : 'disabled',
      defaultValue: 'enabled',
      control: 'segmented',
      options: [
        { value: 'enabled', label: '含四化' },
        { value: 'disabled', label: '无四化' },
      ],
      onChange: (next) => p.onChangeZiweiCardsEnableSihua(next === 'enabled'),
    },
  ];
  if (p.ziweiCardsEnableSihua && p.onChangeZiweiCardsSiHuaStem) {
    fields.push({
      id: 'ziwei-cards-sihua-stem',
      label: '四化天干',
      value: p.ziweiCardsSiHuaStem ?? 'auto',
      defaultValue: 'auto',
      control: 'select',
      options: [
        { value: 'auto', label: '依占时日干（默认）' },
        ...HEAVENLY_STEMS.map((stem) => ({ value: stem, label: `${stem}干四化` })),
      ],
      onChange: (next) => p.onChangeZiweiCardsSiHuaStem?.(next),
    });
  }
  if (p.ziweiCardsSpread === 'three') {
    fields.push({
      id: 'ziwei-cards-three-mode',
      label: '三牌阵视角',
      value: p.ziweiCardsThreeMode,
      defaultValue: 'time',
      control: 'segmented',
      options: [
        { value: 'time', label: '起因·现状·趋势' },
        { value: 'situation', label: '处境·阻力·建议' },
      ],
      onChange: (next) => {
        reset();
        p.onChangeZiweiCardsThreeMode(next as ZiweiCardThreeMode);
      },
    });
  }
  return fields;
}
