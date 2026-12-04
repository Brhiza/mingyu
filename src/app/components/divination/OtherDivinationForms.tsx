import { normalizeYear } from '../../../core/date-coord-normalize';
import * as React from 'react';
import { getActiveCaseId, getPersonalCaseById, onCasesStoreChange, type PersonalCase } from '../../../web/workspace/cases-store';
import { DivinationFormLayout } from './DivinationFormLayout';
import { useDivinationFormFields, useDivinationSubmission, type DivinationFormOptions } from './useDivinationFormFields';

export function RandomDivinationForm(options: DivinationFormOptions) {
  const method = 'random-divination' as const;
  const fields = useDivinationFormFields(options);

  const methodState = React.useMemo(() => ({ method }), [method]);
  const { handleSubmit, showSubmit } = useDivinationSubmission(fields, options, methodState);

  return <DivinationFormLayout method={method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit} />;
}

export function ResidentialDivinationForm(options: DivinationFormOptions & { method: 'residential' | 'bazhai' | 'xuankong' }) {
  const method = options.method;
  const fields = useDivinationFormFields(options);
  const { nowParts } = fields;
  // 八宅 / 玄空 / 住宅风水状态
  const fengshuiOrientationKind = 'mountain' as const;
  const fengshuiSitMountain = '子';
  const fengshuiDegree = 0;
  const fengshuiConstructionYear = 2024;
  const fengshuiFlowYear = nowParts.year;
  const fengshuiMode = '下卦' as const;
  const initialGlobalCase = React.useMemo(() => {
    const id = getActiveCaseId();
    return id ? getPersonalCaseById(id) : null;
  }, []);
  const readCaseYear = (c: PersonalCase | null): string | null => {
    const year = c ? normalizeYear(c.year, 'birth') : undefined;
    return year === undefined ? null : String(year);
  };
  const [fengshuiPersonYear, setFengshuiPersonYear] = React.useState(() => readCaseYear(initialGlobalCase) ?? '1990');
  const [fengshuiPersonGender, setFengshuiPersonGender] = React.useState<'male' | 'female'>(
    () => (initialGlobalCase?.gender === 'male' ? 'male' : 'female'),
  );

  React.useEffect(() => {
    const syncCase = () => {
      const id = getActiveCaseId();
      const c = id ? getPersonalCaseById(id) : null;
      if (!c) return;
      const yr = readCaseYear(c);
      if (yr) setFengshuiPersonYear(yr);
      if (c.gender === 'male' || c.gender === 'female') setFengshuiPersonGender(c.gender);
    };
    return onCasesStoreChange(syncCase);
  }, []);

  const methodState = React.useMemo(() => ({
    method,
    fengshuiPersonYear, fengshuiOrientationKind, fengshuiSitMountain, fengshuiDegree, fengshuiPersonGender, fengshuiConstructionYear, fengshuiMode, fengshuiFlowYear,
  }), [method, fengshuiPersonYear, fengshuiOrientationKind, fengshuiSitMountain, fengshuiDegree, fengshuiPersonGender, fengshuiConstructionYear, fengshuiMode, fengshuiFlowYear]);
  const { handleSubmit, showSubmit } = useDivinationSubmission(fields, options, methodState);

  return <DivinationFormLayout method={method} formError={fields.formError} onSubmit={handleSubmit} showSubmit={showSubmit} />;
}
