import type { SchoolAlgorithmEvaluation } from './shared';

export function evaluateJinkoujueSchoolAlgorithms(
  data: {
    positions: {
      renYuan: { stem?: string };
      guiShen: { branch: string; god?: string };
      jiangShen: { branch: string; god?: string };
      diFen: { branch: string };
    };
    movements: Array<{ name: string }>;
    xunKong?: string[];
  },
  schools: readonly ('siwei' | 'fayong' | 'wudong')[] | undefined,
): SchoolAlgorithmEvaluation[] {
  const unique = [...new Set(schools ?? [])];
  return unique.map((school) => {
    if (school === 'siwei') {
      return {
        school,
        label: '四位生克派口径',
        ruleFocus: '重人元、贵神、将神、地分四位上下生克与旺相休囚',
        findings: [
          `四位：人元${data.positions.renYuan.stem ?? ''}、贵神${data.positions.guiShen.branch}(${data.positions.guiShen.god ?? ''})、将神${data.positions.jiangShen.branch}(${data.positions.jiangShen.god ?? ''})、地分${data.positions.diFen.branch}`,
        ],
      };
    }
    if (school === 'fayong') {
      return {
        school,
        label: '发用神煞派口径',
        ruleFocus: '重用爻（将神/贵神）立极取象、入式歌诀及旬空落位',
        findings: [
          `主用将神${data.positions.jiangShen.branch}(${data.positions.jiangShen.god ?? ''})，旬空${data.xunKong?.join('、') || '无'}`,
        ],
      };
    }
    return {
      school,
      label: '五动三动派口径',
      ruleFocus: '重四位间妻动/财动/官动/贼动/鬼动及干支三动定事体发端',
      findings: [
        `命中动象：${data.movements.map((m) => m.name).join('、') || '四位安静，按常规生克论'}`,
      ],
    };
  });
}
