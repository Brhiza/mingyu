import { AlmanacForm } from './AlmanacForm';
import * as React from 'react';
import { addDaysToDateStr } from './divination-shared';
import { DivinationFormLayout } from './DivinationFormLayout';
import { useDivinationFormFields, useDivinationSubmission, useMethodFields, type DivinationFormOptions } from './useDivinationFormFields';

export function AlmanacDivinationForm(options: DivinationFormOptions) {
  const fields = useDivinationFormFields(options);
  const { dateStr } = fields.nowParts;
  const { almanacPreset } = options;
  const { state, field, patch } = useMethodFields('almanac', () => ({
    almanacTopic: 'move', almanacCustomKeyword: '', almanacStartDate: dateStr,
    almanacEndDate: addDaysToDateStr(dateStr, 6), almanacWeekendPref: 'any',
    almanacTimePrefs: [], almanacParticipants: [],
  }));
  const appliedPresetNonce = React.useRef(0);
  React.useEffect(() => {
    if (!almanacPreset || almanacPreset.nonce === appliedPresetNonce.current) return;
    appliedPresetNonce.current = almanacPreset.nonce;
    patch({
      almanacTopic: almanacPreset.topic,
      ...(almanacPreset.participants?.length && { almanacParticipants: almanacPreset.participants }),
    });
  }, [almanacPreset, patch]);
  const { handleSubmit, showSubmit } = useDivinationSubmission(fields, options, state);

  return <DivinationFormLayout method={state.method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit}>
    <AlmanacForm topic={state.almanacTopic} customKeyword={state.almanacCustomKeyword}
      startDate={state.almanacStartDate} endDate={state.almanacEndDate} nowDateStr={dateStr}
      weekendPref={state.almanacWeekendPref} timePrefs={state.almanacTimePrefs} participants={state.almanacParticipants}
      onChangeTopic={field('almanacTopic')} onChangeCustomKeyword={field('almanacCustomKeyword')}
      onChangeStartDate={field('almanacStartDate')} onChangeEndDate={field('almanacEndDate')}
      onChangeWeekendPref={field('almanacWeekendPref')} onChangeTimePrefs={field('almanacTimePrefs')}
      onChangeParticipants={field('almanacParticipants')} />
  </DivinationFormLayout>;
}
