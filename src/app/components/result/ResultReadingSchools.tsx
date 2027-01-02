import * as React from 'react';
import { asRecord } from '../../../lib/record-coerce';
import { methodLabels, RANDOM_DIVINATION_METHODS } from '../../../method-meta';
import { hasSchoolGroups, selectedSchoolOptions, toggleSchool } from '../../../prompt/schools/preferences';
import { instantSchoolApplies } from '../../../systems/shared/instant-schools';
import { Button } from '../../../components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../../components/ui/dialog';
import type { ResultSession } from './useResultCalculation';

const ReadingSchoolFields = React.lazy(() =>
  import('../settings/ReadingSchoolFields').then((m) => ({ default: m.ReadingSchoolFields })),
);

/** 占卜结果页只允许沿用原盘换解读，不写全局偏好，不触发再次抽取。 */
export function ResultReadingSchools({ session }: { session: ResultSession }) {
  const [open, setOpen] = React.useState(false);
  const { activeMethod, latestResult, latestPayload, schoolOverride } = session.state;
  const selected = asRecord(latestResult?.data)?.selectedMethod;
  const method = activeMethod === 'random-divination' ? RANDOM_DIVINATION_METHODS.find(id => id === selected) : activeMethod;
  React.useEffect(() => setOpen(false), [method]);
  if (!latestResult?.data || !method || !hasSchoolGroups(method) || method === 'minglu'
    || (method === 'huangji-jingshi' && asRecord(latestPayload.huangji)?.mode === 'reference')) return null;
  const selection = selectedSchoolOptions(method, schoolOverride ?? latestResult.readingOptions ?? latestResult.promptOptions ?? latestPayload.prompt);
  const count = Object.values(selection).reduce((n, ids) => n + ids.length, 0);
  return <>
    <Button size="sm" variant="secondary" type="button" aria-expanded={open} onClick={() => setOpen(true)}>
      解读流派{count ? ` · ${count}` : ''}
    </Button>
    {open && <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined} className="max-w-[560px]">
        <DialogHeader><DialogTitle>{methodLabels[method]} · 原盘换解读</DialogTitle></DialogHeader>
        <DialogBody>
          <React.Suspense fallback={<div className="py-4 text-xs text-muted-foreground">正在加载流派选项…</div>}>
            <ReadingSchoolFields methods={[method]} preferences={{ [method]: selection }}
              available={method === 'instant' ? id => instantSchoolApplies(latestPayload.type, id) : undefined}
              onToggle={(_, field, id) => {
                const next = toggleSchool({ [method]: selection }, method, field, id);
                session.setReadingSchools({ ...selection, [field]: next[method]?.[field] ?? [] });
              }} />
          </React.Suspense>
        </DialogBody>
        <DialogFooter><Button type="button" onClick={() => setOpen(false)}>完成</Button></DialogFooter>
      </DialogContent>
    </Dialog>}
  </>;
}
