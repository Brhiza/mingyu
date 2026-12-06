import { evaluateSchoolRules } from './shared';

type Position = { stem?: string; branch: string; god?: string };
export function evaluateJinkoujueSchoolAlgorithms(
  data: {
    positions: { renYuan: { stem?: string }; guiShen: Position; jiangShen: Position; diFen: { branch: string } };
    yinYangUse?: { usePosition: string };
    movements: Array<{ name: string }>;
    xunKong?: string[];
  },
  schools: readonly ('siwei' | 'fayong' | 'wudong')[] | undefined,
) {
  const { renYuan, guiShen, jiangShen } = data.positions;
  const useLabel = data.yinYangUse?.usePosition === '贵神' ? '贵神' : '将神';
  const usePos = useLabel === '贵神' ? guiShen : jiangShen;
  const useDetail = useLabel === '贵神'
    ? (guiShen.god ?? guiShen.stem ?? '')
    : (jiangShen.stem ?? '');
  return evaluateSchoolRules('jinkoujue', schools, 'wudong', {
    siwei: () => ({ data, stem: renYuan.stem ?? '', god: guiShen.god ?? '', jiangStem: jiangShen.stem ?? '' }),
    fayong: () => ({
      data,
      useLabel,
      useBranch: usePos.branch,
      useDetail,
      findings: data.xunKong?.join('、') || '无',
    }),
    wudong: () => ({ movements: data.movements.map((m) => m.name).join('、') || '四位安静，按常规生克论' }),
  });
}
