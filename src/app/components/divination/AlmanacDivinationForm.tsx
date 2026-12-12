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
    almanacIncludeBaziMatch: false, almanacIncludeMoonPhase: false,
    almanacPaged: false, almanacPageOffset: 0,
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
      includeBaziMatch={Boolean(state.almanacIncludeBaziMatch)} includeMoonPhase={Boolean(state.almanacIncludeMoonPhase)}
      paged={Boolean(state.almanacPaged)} pageOffset={state.almanacPageOffset ?? 0}
      onChangeTopic={field('almanacTopic')} onChangeCustomKeyword={field('almanacCustomKeyword')}
      onChangeStartDate={(next) => patch({ almanacStartDate: next, almanacPageOffset: 0 })}
      onChangeEndDate={(next) => patch({ almanacEndDate: next, almanacPageOffset: 0 })}
      onChangeWeekendPref={field('almanacWeekendPref')} onChangeTimePrefs={field('almanacTimePrefs')}
      onChangeIncludeBaziMatch={field('almanacIncludeBaziMatch')} onChangeIncludeMoonPhase={field('almanacIncludeMoonPhase')}
      onChangePaged={(next) => patch({ almanacPaged: next, almanacPageOffset: 0 })}
      onChangePageOffset={field('almanacPageOffset')}
      onChangeParticipants={field('almanacParticipants')} />
  </DivinationFormLayout>;
}
