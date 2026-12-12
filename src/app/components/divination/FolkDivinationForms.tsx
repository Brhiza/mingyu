import * as React from 'react';
import { randomContext } from '../../../systems/random';
import type { LiveModeDescriptor } from './ChartTimeControls';
import { DivinationFormLayout } from './DivinationFormLayout';
import { useDivinationFormFields, useDivinationSubmission, useMethodFields, type DivinationFormOptions } from './useDivinationFormFields';
import { supportsDivinationRange, type DivinationMethodState } from './divination-form-helpers';
import { useGlobalRules } from '../shared/PageSchoolSettingsButton';
import { LiveStudioForm } from './DivinationStudioForm';
import { MeihuaStudio, MEIHUA_MODES } from './MeihuaStudio';
import { XiaoliurenStudio, XIAOLIUREN_MODES } from './XiaoliurenStudio';
import { JinkoujueStudio, JINKOUJUE_MODES } from './JinkoujueStudio';
import { ZhugeStudio } from './ZhugeStudio';

type Fields = ReturnType<typeof useDivinationFormFields>;
type FolkState = Extract<DivinationMethodState, { method: 'meihua' | 'xiaoliuren' | 'jinkoujue' | 'zhuge' }>;
type StudioFields = { previewPayload: Record<string, unknown> | null; timeControl: React.ReactNode; showSubmitButton: boolean };
type Triple = [string, string, string];


function FolkForm<Value extends string = string>({ fields, options, state, liveMode, preview, render }: {
  fields: Fields; options: DivinationFormOptions; state: FolkState; liveMode?: LiveModeDescriptor<Value>;
  preview?: boolean;
  render: (props: StudioFields) => React.ReactNode;
}) {
  if (liveMode && state.method !== 'zhuge') {
    const verb = state.method === 'meihua' ? '起卦' : '起课';
    return <LiveStudioForm fields={fields} options={options} methodState={state} label={`${verb}时间`} verb={verb}
      mode={liveMode} />;
  }
  return <FolkRitualForm fields={fields} options={options} state={state} preview={preview} render={render} />;
}

function FolkRitualForm({ fields, options, state, preview, render }: {
  fields: Fields; options: DivinationFormOptions; state: FolkState; preview?: boolean; render: (props: StudioFields) => React.ReactNode;
}) {
  const { buildPayload, handleSubmit, showSubmit } = useDivinationSubmission(fields, options, state);
  const label = state.method === 'meihua' ? '起卦' : '起课';
  const supportRange = supportsDivinationRange(state);
  return <DivinationFormLayout method={state.method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit}>
    {render({
      previewPayload: preview ? buildPayload() : null, showSubmitButton: showSubmit,
      timeControl: state.method === 'zhuge' ? null : fields.renderUnifiedTime(`${label}时间`, label, true, undefined, 'inline', supportRange)
    })}
  </DivinationFormLayout>;
}

function clearErrorBefore<Value>(fields: Fields, update: (value: Value) => void) {
  return (value: Value) => { fields.setFormError(null); update(value); };
}

export function MeihuaDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field } = useMethodFields('meihua', () => ({
    meihuaCastMode: fields.globalPrefs.casting.meihuaDefaultMethod,
    meihuaNumber: '', meihuaCharText: '', meihuaCharLeft: '', meihuaCharRight: '',
    meihuaCharStrokes: [], meihuaCharTones: [],
    meihuaSoundCount: '', meihuaDirection: 'south', meihuaObjectType: 'fire',
  }));
  const {
    meihuaCastMode, meihuaNumber, meihuaCharText, meihuaCharLeft = '', meihuaCharRight = '',
    meihuaCharStrokes = [], meihuaCharTones = [], meihuaSoundCount, meihuaDirection, meihuaObjectType,
  } = state;
  const onChangeMode = clearErrorBefore(fields, field('meihuaCastMode'));
  const chars = [...meihuaCharText.trim()];
  const isPos = (raw?: string) => Number.parseInt(raw ?? '', 10) >= 1;
  const charReady = chars.length > 0 && (
    chars.length === 1 ? isPos(meihuaCharLeft) && isPos(meihuaCharRight)
      : chars.length <= 3 ? chars.every((_, i) => isPos(meihuaCharStrokes[i]))
        : chars.length <= 10 ? chars.every((_, i) => {
          const t = meihuaCharTones[i];
          return typeof t === 'number' && t >= 1 && t <= 4;
        })
          : true
  );
  const ready = {
    time: false, direction: true, random: false, number: Number.parseInt(meihuaNumber, 10) > 0,
    sound: Number.parseInt(meihuaSoundCount, 10) > 0, character: charReady,
  };

  return <FolkForm fields={fields} options={options} state={state} preview={ready[meihuaCastMode]}
    liveMode={meihuaCastMode === 'time' ? {
      label: '起卦方式', value: meihuaCastMode, labels: MEIHUA_MODES, onChange: onChangeMode,
    } : undefined}
    render={({ previewPayload, timeControl, showSubmitButton }) => <MeihuaStudio previewPayload={previewPayload} timeControl={timeControl} showSubmitButton={showSubmitButton}
      mode={meihuaCastMode} numberValue={meihuaNumber} charText={meihuaCharText}
      charLeft={meihuaCharLeft} charRight={meihuaCharRight} charStrokes={meihuaCharStrokes} charTones={meihuaCharTones}
      soundCount={meihuaSoundCount} direction={meihuaDirection} objectType={meihuaObjectType}
      onChangeMode={onChangeMode} onChangeNumber={clearErrorBefore(fields, field('meihuaNumber'))}
      onChangeCharText={clearErrorBefore(fields, field('meihuaCharText'))}
      onChangeCharLeft={clearErrorBefore(fields, field('meihuaCharLeft'))}
      onChangeCharRight={clearErrorBefore(fields, field('meihuaCharRight'))}
      onChangeCharStrokes={clearErrorBefore(fields, field('meihuaCharStrokes'))}
      onChangeCharTones={clearErrorBefore(fields, field('meihuaCharTones'))}
      onChangeSoundCount={clearErrorBefore(fields, field('meihuaSoundCount'))}
      onChangeDirection={field('meihuaDirection')} onChangeObjectType={field('meihuaObjectType')} />} />;
}

export function XiaoliurenDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const rules = useGlobalRules();
  const xiaoliurenRule = rules.casting.xiaoliurenDefaultRule;
  const { state: baseState, field } = useMethodFields('xiaoliuren', () => ({
    xiaoliurenRule,
    xiaoliurenMode: 'time', xiaoliurenNumbers: ['', '', ''],
  }));
  const state = React.useMemo(() => ({ ...baseState, xiaoliurenRule }), [baseState, xiaoliurenRule]);
  const { xiaoliurenMode, xiaoliurenNumbers } = state;
  const onChangeMode = clearErrorBefore(fields, field('xiaoliurenMode'));
  return <FolkForm fields={fields} options={options} state={state}
    preview={xiaoliurenNumbers.every((value) => Number.parseInt(value, 10) >= 1)}
    liveMode={xiaoliurenMode === 'time' ? {
      label: '起课方式', value: xiaoliurenMode, labels: XIAOLIUREN_MODES, onChange: onChangeMode,
    } : undefined}
    render={({ previewPayload, timeControl, showSubmitButton }) => <XiaoliurenStudio previewPayload={previewPayload} timeControl={timeControl} showSubmitButton={showSubmitButton}
      mode={xiaoliurenMode} numbers={xiaoliurenNumbers}
      onChangeMode={onChangeMode} onChangeNumbers={clearErrorBefore(fields, field('xiaoliurenNumbers'))} />} />;
}

export function JinkoujueDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { state, field } = useMethodFields('jinkoujue', () => ({
    jinkoujueMode: fields.globalPrefs.casting.jinkoujueDefaultMethod, jinkoujueBranch: '午', jinkoujueNumber: '',
  }));
  const { jinkoujueMode, jinkoujueBranch, jinkoujueNumber } = state;
  const onChangeMode = clearErrorBefore(fields, field('jinkoujueMode'));
  return <FolkForm fields={fields} options={options} state={state}
    preview={jinkoujueMode === 'branch' || (jinkoujueMode === 'number' && Number.parseInt(jinkoujueNumber, 10) >= 1)}
    liveMode={jinkoujueMode === 'time' ? {
      label: '起课方式', value: jinkoujueMode, labels: JINKOUJUE_MODES, onChange: onChangeMode,
    } : undefined}
    render={(props) => <JinkoujueStudio {...props} mode={jinkoujueMode} branch={jinkoujueBranch}
      numberValue={jinkoujueNumber} onChangeMode={onChangeMode} onChangeBranch={field('jinkoujueBranch')}
      onChangeNumber={clearErrorBefore(fields, field('jinkoujueNumber'))} />} />;
}

export function ZhugeDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const [zhugeCastMode, setMode] = React.useState<'text' | 'numbers' | 'coins'>(
    fields.globalPrefs.casting.kongmingDefaultMode === 'random' ? 'coins' : 'text',
  );
  const [zhugeChars, setChars] = React.useState<Triple>(['', '', '']);
  const [rawChars, setRawChars] = React.useState<Triple>(['', '', '']);
  const [zhugeNumbers, setNumbers] = React.useState<Triple>(['', '', '']);
  const [kongmingCoins, setCoins] = React.useState<Array<'●' | '○'>>(() => {
    const random = randomContext();
    return Array.from({ length: 5 }, () => random.integer(2) === 0 ? '●' : '○');
  });
  const state = React.useMemo(() => ({ method: 'zhuge' as const, zhugeCastMode, kongmingCoins, zhugeNumbers, zhugeChars }),
    [zhugeCastMode, kongmingCoins, zhugeNumbers, zhugeChars]);

  const changeChar = (index: number, raw: string) => {
    fields.setFormError(null);
    setRawChars((previous) => replaceChar(previous, index, raw));
    const han = [...raw.trim()].find((char) => /\p{Script=Han}/u.test(char));
    if (han || !raw.trim()) setChars((previous) => replaceChar(previous, index, han ?? ''));
  };
  return <FolkForm fields={fields} options={options} state={state} render={({ showSubmitButton }) =>
    <ZhugeStudio mode={zhugeCastMode} coins={kongmingCoins} charRawInputs={rawChars} numbers={zhugeNumbers}
      showSubmitButton={showSubmitButton} onChangeMode={clearErrorBefore(fields, setMode)} onChangeCoins={setCoins}
      onChangeCharAt={changeChar} onChangeNumbers={clearErrorBefore(fields, setNumbers)}
      onBlurCharAt={(index) => setRawChars((previous) => replaceChar(previous, index, zhugeChars[index] ?? ''))} />
  } />;
}

function replaceChar(previous: Triple, index: number, value: string): Triple {
  const next: Triple = [...previous];
  next[index] = value;
  return next;
}
