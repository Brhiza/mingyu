/** 原局真、假仅看原建运。换运后，只有已成候选且向星当令者可参，不能升格。 */
export function castleGateStatus(classification: string, waterStar: number | null | undefined, builtYun: number, evaluationYun: number) {
  const candidate = classification === '真城门候选' || classification === '假城门候选';
  const retired = builtYun !== evaluationYun;
  const activeWater = candidate && waterStar === evaluationYun;
  const priority = retired ? activeWater : classification === '真城门候选';
  const label = !candidate || !retired ? classification
    : `原建${builtYun}运${classification}·${activeWater ? '向星当令可参' : '原运已退'}`;
  return { priority, activeWater, label };
}
