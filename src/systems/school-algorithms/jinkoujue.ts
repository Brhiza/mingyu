import { evaluateSchoolRules, signals } from './shared';

type Position = { stem?: string; stemElement?: string; branch: string; god?: string; element?: string; seasonState?: string; isVoid?: boolean };
export function evaluateJinkoujueSchoolAlgorithms(
  data: {
    positions: {
      renYuan: { stem?: string; branch?: string; element?: string; seasonState?: string; isVoid?: boolean };
      guiShen: Position;
      jiangShen: Position;
      diFen: { branch: string; element?: string; seasonState?: string; isVoid?: boolean };
    };
    yinYangUse?: { pattern?: string; usePosition: string; rule?: string; isVoid?: boolean };
    movements: Array<{ name: string; category?: '三动' | '五动'; from?: string; to?: string; trigger?: string }>;
    xunKong?: string[];
    relations?: { renToDi?: string; guiToJiang?: string };
    bihePoem?: string;
    calculation?: { methodLabel?: string; diFenNote?: string; guiShenRule?: string; yuanDunRule?: string; noblemanDirection?: string };
    focusEvidence?: Array<{ role?: string; level?: string; evidence?: string[]; limitations?: string[] }>;
    evidenceAnalysis?: { fourGreatVoid?: { voidElement?: string | null; usePositionIsVoid?: boolean } };
  },
  schools: readonly ('siwei' | 'fayong' | 'wudong')[] | undefined,
) {
  const { renYuan, guiShen, jiangShen, diFen } = data.positions;
  const rawUse = data.yinYangUse?.usePosition;
  const useLabel = rawUse === '贵神' || rawUse === '将神' || rawUse === '人元' || rawUse === '地分' ? rawUse : '将神';
  const usePos = useLabel === '贵神' ? guiShen : useLabel === '人元' ? renYuan : useLabel === '地分' ? diFen : jiangShen;
  const useDetail = useLabel === '贵神'
    ? (guiShen.god ?? guiShen.stem ?? '')
    : useLabel === '人元'
      ? (renYuan.stem ?? '')
      : useLabel === '地分'
        ? '地分'
        : (jiangShen.stem ?? '');
  const primaryFocus = data.focusEvidence?.find((f) => f.level === '主证' || f.role?.includes('发用'));
  const sourceChain = primaryFocus?.evidence?.length
    ? primaryFocus.evidence.join('→')
    : useLabel === '人元'
      ? (data.calculation?.yuanDunRule ?? '日干五子元遁至地分')
      : useLabel === '贵神'
        ? (data.calculation?.guiShenRule ?? '昼夜贵人排至地分')
        : useLabel === '地分'
          ? (data.calculation?.diFenNote ?? '按占时/来意立极地分')
          : '月将加占时临地分';
  const fgv = data.evidenceAnalysis?.fourGreatVoid;
  const voidSummary = signals(
    usePos.seasonState && `月令${usePos.seasonState}`,
    usePos.isVoid ? '落日旬空' : undefined,
    fgv?.voidElement ? (fgv.usePositionIsVoid ? `落四大空亡(${fgv.voidElement}空)` : `不涉四大空亡(${fgv.voidElement}空)`) : undefined,
  ).join('·');
  const trueSourceLine = `四位发用真源：${data.yinYangUse?.rule ?? `以${useLabel}为用`}；溯源=${sourceChain}${voidSummary ? `（${voidSummary}）` : ''}`;
  const siweiChain = signals(
    guiShen.god && guiShen.element && guiShen.stem && guiShen.stemElement &&
      `贵神${guiShen.god}本属${guiShen.branch}${guiShen.element}，遁干${guiShen.stem}属${guiShen.stemElement}，四位生克按本属`,
    data.relations?.renToDi && `主客(人元对地分)：${data.relations.renToDi}`,
    data.relations?.guiToJiang && `内外(贵神对将神)：${data.relations.guiToJiang}`,
    data.bihePoem && `比合歌诀：${data.bihePoem}`,
  );
  const wudongDetails = data.movements.length
    ? `动象溯源：${data.movements.map((m) => {
      const involved = m.from === useLabel || m.to === useLabel;
      return `${m.category ? m.category + '·' : ''}${m.name}${m.trigger ? `(${m.trigger})` : ''}${involved ? '［涉用爻］' : ''}`;
    }).join('、')}`
    : '';

  return evaluateSchoolRules('jinkoujue', schools, 'wudong', {
    siwei: () => ({ data, stem: renYuan.stem ?? '', god: guiShen.god ?? '', jiangStem: jiangShen.stem ?? '', extra: siweiChain }),
    fayong: () => ({
      data,
      useLabel,
      useBranch: ('branch' in usePos ? usePos.branch : undefined) ?? diFen.branch,
      useDetail,
      findings: data.xunKong?.join('、') || '无',
      extra: [trueSourceLine],
    }),
    wudong: () => ({
      movements: data.movements.map((m) => m.name).join('、') || '四位安静，按常规生克论',
      extra: signals(wudongDetails, voidSummary && `用爻${useLabel}：${voidSummary}`),
    }),
  });
}
