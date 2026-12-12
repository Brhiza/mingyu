/** 五运六气二维气候偏性向量与体质匹配纯函数。 */

export type ClimateVector = {
  /** 寒热轴：正偏温热，负偏寒凉 */
  heat: number;
  /** 燥湿轴：正偏湿润，负偏燥涩 */
  damp: number;
};

export type WuyunClimateProfile = {
  firstHalfLabel: string;
  secondHalfLabel: string;
  firstHalfVector: ClimateVector;
  secondHalfVector: ClimateVector;
  summary: string;
};

const MOVEMENT_VECTORS: Record<string, Record<string, ClimateVector>> = {
  木: { 太过: { heat: 1, damp: -0.5 }, 不及: { heat: -0.5, damp: -0.5 } },
  火: { 太过: { heat: 2, damp: -1 }, 不及: { heat: -1.5, damp: 0.5 } },
  土: { 太过: { heat: 0, damp: 2 }, 不及: { heat: 0, damp: -0.5 } },
  金: { 太过: { heat: -0.5, damp: -2 }, 不及: { heat: 1, damp: -1 } },
  水: { 太过: { heat: -2, damp: 1 }, 不及: { heat: -0.5, damp: 1.5 } },
};

const QI_VECTORS: Record<string, ClimateVector> = {
  厥阴风木: { heat: 1, damp: -0.5 },
  少阴君火: { heat: 2, damp: -0.5 },
  太阴湿土: { heat: 0, damp: 2 },
  少阳相火: { heat: 2, damp: -1 },
  阳明燥金: { heat: -0.5, damp: -2 },
  太阳寒水: { heat: -2, damp: 1 },
};

function describeClimateVector(v: ClimateVector): string {
  const heatTag = v.heat >= 1.5 ? '偏热' : v.heat >= 0.5 ? '微温' : v.heat <= -1.5 ? '偏寒' : v.heat <= -0.5 ? '微凉' : '寒热中和';
  const dampTag = v.damp >= 1.5 ? '偏湿' : v.damp >= 0.5 ? '微湿' : v.damp <= -1.5 ? '偏燥' : v.damp <= -0.5 ? '微燥' : '燥湿平和';
  if (v.heat <= -1.5 && v.damp <= -1) return '寒燥相兼（防外寒遏表兼津燥）';
  if (v.heat >= 1.5 && v.damp >= 1) return '湿热交蒸（防暑湿困脾、口苦黏滞）';
  if (v.heat <= -1.5 && v.damp >= 1.5) return '寒湿凝滞（重温阳化湿、避生冷）';
  if (v.heat >= 1.5 && v.damp <= -1.5) return '温燥伤津（防阴液耗伤、咽干目涩）';
  if (v.heat <= -0.5 && v.damp <= -1.5) return '凉燥束表（防秋凉燥邪伤肺）';
  return `${heatTag}·${dampTag}`;
}

export function evaluateWuyunClimateProfile(
  annualElement: string,
  annualStrength: string,
  sitianName: string,
  zaiquanName: string,
): WuyunClimateProfile {
  const mv = MOVEMENT_VECTORS[annualElement]?.[annualStrength] ?? { heat: 0, damp: 0 };
  const sit = QI_VECTORS[sitianName] ?? { heat: 0, damp: 0 };
  const zai = QI_VECTORS[zaiquanName] ?? { heat: 0, damp: 0 };
  const firstHalfVector = { heat: mv.heat + sit.heat, damp: mv.damp + sit.damp };
  const secondHalfVector = { heat: mv.heat + zai.heat, damp: mv.damp + zai.damp };
  const firstHalfLabel = annualElement === '水' && annualStrength === '太过' && sitianName.includes('火')
    ? '水火相争·寒包火（外寒内热）'
    : annualElement === '火' && annualStrength === '太过' && sitianName.includes('寒水')
      ? '火热受寒遏（内热外寒郁伏）'
      : describeClimateVector(firstHalfVector);
  const secondHalfLabel = describeClimateVector(secondHalfVector);
  return {
    firstHalfLabel,
    secondHalfLabel,
    firstHalfVector,
    secondHalfVector,
    summary: `上半年(${annualElement}${annualStrength}+${sitianName})呈「${firstHalfLabel}」；下半年(兼${zaiquanName})呈「${secondHalfLabel}」`,
  };
}

export function matchConstitutionWithClimate(constitution: string, profile: WuyunClimateProfile): string {
  const { firstHalfVector: h1, secondHalfVector: h2 } = profile;
  const maxHeat = Math.max(h1.heat, h2.heat);
  const minHeat = Math.min(h1.heat, h2.heat);
  const maxDamp = Math.max(h1.damp, h2.damp);
  const minDamp = Math.min(h1.damp, h2.damp);
  if (constitution === '阳虚') {
    return minHeat <= -1 ? '与岁气寒凉叠加（寒上加寒），重温煦护阳、避生冷风寒' : '虽逢温燥之气仍防寒邪骤束，切忌贪凉饮冷';
  }
  if (constitution === '阴虚') {
    return maxHeat >= 1 || minDamp <= -1 ? '与温燥/热化之气共振（易耗阴伤津），宜清润养阴、忌辛燥熬夜' : '虽逢寒湿之气亦防化热伤阴，慎用过燥温补';
  }
  if (constitution === '痰湿') {
    return maxDamp >= 1 ? '与岁气湿浊同频加重（易困脾生痰），宜健脾化湿、忌甜腻生冷' : '燥气偏胜时注意化痰勿过燥伤津';
  }
  if (constitution === '湿热') {
    return maxHeat >= 1 && maxDamp >= 0.5 ? '与湿热气候叠增，宜清利湿热、戒辛辣肥甘酒酪' : '寒湿步位防寒湿遏伏内热，宜温散兼清里';
  }
  if (constitution === '气虚') {
    return '遇太过/相克急变之气易耗气乏力，宜稳作息、避过劳暴汗';
  }
  if (constitution === '血瘀') {
    return minHeat <= -1 ? '遇寒凉易凝滞气血，重保暖适度舒展流通' : '遇温热防热迫血燥，宜清润行气';
  }
  return `结合上半年（${profile.firstHalfLabel}）与下半年（${profile.secondHalfLabel}）动态调摄`;
}
