import { evaluateSchoolRules } from './shared';

type Position = { branch: string; god?: string };
export function evaluateJinkoujueSchoolAlgorithms(
  data: { positions: { renYuan: { stem?: string }; guiShen: Position; jiangShen: Position; diFen: { branch: string } };
    movements: Array<{ name: string }>; xunKong?: string[] },
  schools: readonly ('siwei' | 'fayong' | 'wudong')[] | undefined,
) {
  const { renYuan, guiShen, jiangShen } = data.positions;
  return evaluateSchoolRules('jinkoujue', schools, 'wudong', {
    siwei: () => ({ data, stem: renYuan.stem ?? '', god: guiShen.god ?? '', god2: jiangShen.god ?? '' }),
    fayong: () => ({ data, god: jiangShen.god ?? '', findings: data.xunKong?.join('、') || '无' }),
    wudong: () => ({ movements: data.movements.map((m) => m.name).join('、') || '四位安静，按常规生克论' }),
  });
}
