import { BAZHAI_LUCKY_SET, isGoodStarTime } from '../../../systems/xuankong/rules';
import type { PalaceViewModel } from './fengshui-engine';
import type { FloorMarkerKind } from './fengshui-store';

export type Diagnosis = { status: '宜' | '平' | '慎'; summary: string };

const centerWetRoom: Diagnosis = {
  status: '慎',
  summary: '落在太极中宫，厨卫压中易浊气心腹，建议移位或加强排风整洁。',
};

const centralDiagnosis: Partial<Record<FloorMarkerKind, Diagnosis>> = {
  bath: centerWetRoom,
  kitchen: centerWetRoom,
  living: { status: '宜', summary: '客厅中堂居中聚气，宜保持开阔明亮、动线顺畅。' },
};

export function diagnoseMarkerInPalace(
  kind: FloorMarkerKind,
  palace: PalaceViewModel,
  isCenter: boolean,
): Diagnosis {
  if (isCenter) {
    return (
      centralDiagnosis[kind] ?? {
        status: '平',
        summary: '位于中宫核心，宜保持通透整洁，忌重物遮挡。',
      }
    );
  }

  const { bazhai, xuankong, direction, palaceName } = palace;
  const { mingLabel = '', houseLabel = '' } = bazhai ?? {};
  const mingGood = BAZHAI_LUCKY_SET.has(mingLabel);
  const houseGood = BAZHAI_LUCKY_SET.has(houseLabel);
  const hasSha = xuankong?.hasFiveSha || xuankong?.hasTwoSha || xuankong?.doubleStarKind === 'bad';
  const goodStars = Boolean(
    xuankong && (isGoodStarTime(xuankong.mountainTimeliness) || isGoodStarTime(xuankong.waterTimeliness)),
  );
  const wenchang = xuankong?.doubleStarNote?.includes('文昌');
  const report = (status: Diagnosis['status'], summary: string): Diagnosis => ({ status, summary });

  switch (kind) {
    case 'door':
      if (hasSha) {
        const star = xuankong?.hasFiveSha ? '五黄' : xuankong?.hasTwoSha ? '二黑' : '凶星';
        return report('慎', `大门纳气落${direction}（${houseLabel}），逢玄空${star}，门垫宜用白/灰色或置金属铜器化泄。`);
      }
      if (houseGood || goodStars) {
        const luck = `${houseGood ? `宅卦${houseLabel}吉方` : ''}${goodStars ? '当令旺气纳气' : ''}`;
        return report('宜', `大门落${direction}${palaceName}，${luck}，宜保持玄关明亮通风。`);
      }
      return report('平', `大门落${direction}（宅${bazhai?.houseLabel ?? '—'}），宜设玄关屏风缓冲直冲。`);
    case 'masterBed':
      if (hasSha) return report('慎', `主卧落${direction}逢五黄/二黑或凶星组合，若难以换房，宜少用红黄色饰品并加金属元素静泄。`);
      if (mingGood) return report('宜', `落宅主命卦${mingLabel}吉方，利安神休养与人际感情，床头靠实墙更佳。`);
      return report('慎', `落命卦${bazhai?.mingLabel ?? '—'}凶方，建议调整床头朝向宅主延年/天医吉方，或改作客卧/储物。`);
    case 'kitchen':
      if (houseGood && mingGood) return report('平', `灶位在${direction}吉方，传统八宅讲究“坐凶向吉”，可让灶台操作面朝向生气或天医方。`);
      if (xuankong?.doubleStarKind === 'bad' && [xuankong.mountainStar, xuankong.waterStar].some((star) => star === 7 || star === 9)) {
        return report('慎', '灶位逢火金煞气宫位，注意厨房油烟散热与电器用火安全。');
      }
      return report('宜', `灶位在${direction}（${houseLabel}），符合压凶借火之势，灶口朝吉方更稳妥。`);
    case 'study':
      if (wenchang || mingGood || goodStars) return report('宜', `落${direction}${wenchang ? '文昌位' : mingLabel}，适合伏案办公与学业专注。`);
      return hasSha
        ? report('慎', '受流转煞气干扰，建议书桌避开正冲并保持桌面整洁。')
        : report('平', '常规可用，可将座椅调整至背靠实墙、面向命卦吉方。');
    case 'bath':
      if (!mingGood || !houseGood) return report('宜', `卫生间落${direction}（${mingLabel}/${houseLabel}），合“凶方宜压”原则，重在干燥除味。`);
      return report('慎', `卫生间压在${direction}吉位，务必做好干湿分离、常开排风并随手关门。`);
    case 'living':
      if (hasSha) return report('慎', `客厅落${direction}逢煞星叠临，宜减少强声光电刺激与大修动，多用素雅金属配饰。`);
      return report(
        houseGood || goodStars ? '宜' : '平',
        `客厅在${direction}${palaceName}，${houseGood ? `顺宅${houseLabel}` : '宜维持动线流畅与采光'}。`,
      );
  }
}
