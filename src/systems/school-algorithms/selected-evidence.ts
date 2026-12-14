import catalog from '../../prompt/schools/c.json';
import { selectedSchools } from '../shared/school-selection';
import { formatSchoolAlgorithmSection } from './format';

type School = { label: string; focus: string };
type Method = { [M in keyof typeof catalog]: (typeof catalog)[M] extends string ? never : M }[keyof typeof catalog];
type Id<M extends Method> = keyof (typeof catalog)[M] & string;

/** 直接复用当前方法目录的标识、标题与取证范围。未勾选的派别不运行，也不改变原盘。 */
export function selectedEvidence<M extends Method>(
  method: M,
  schools: readonly Id<M>[] | undefined,
  compute: Record<Id<M>, () => string[]>,
) {
  if (!schools?.length) return '';
  const entries = catalog[method] as Record<Id<M>, School>;
  return formatSchoolAlgorithmSection(selectedSchools(schools).map((school) => {
    // 取证顺序由公共解读契约逐派列出。正文只保留本盘实际证据。
    const { label } = entries[school];
    return { school, label, ruleFocus: '', findings: compute[school]() };
  }));
}
