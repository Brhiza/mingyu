import referenceData from './data/change-data.json';
import { getBranchIndex, getElementRelation, isLiuchong, isLiuhe } from '../ganzhi-foundation';

// 观察方向始终是变爻对本爻。变爻被生即本爻化泄，被克即本爻化耗。
const changeByElement = { 生: '回头生', 克: '回头克', 比和: '比和', 被生: '化泄', 被克: '化耗' } as const;
export type LiuyaoFullChangeRelation = (typeof changeByElement)[keyof typeof changeByElement] | '回头冲' | '回头合' | '化空';

/**
 * 返回动变条件的完整并见列表。
 * 《增删卜易》分别论回头生克冲、化空、进退等条件；化空描述变爻旬空，
 * 不会抹掉变爻对本爻原有的生、克、冲或比泄耗关系。卷二《六冲章》又以
 * “酉金化卯冲世而不克世”明确区分冲与克，故相冲和五行关系也分别保存。
 */
export function getLiuyaoChangeRelations(
  originalWuxing: string,
  changedWuxing: string,
  originalBranch: string,
  changedBranch: string,
  changedIsVoid: boolean,
): LiuyaoFullChangeRelation[] {
  if (getBranchIndex(originalBranch) < 0 || getBranchIndex(changedBranch) < 0) {
    throw new Error(`六爻动变地支无效：${originalBranch || '空'}→${changedBranch || '空'}`);
  }
  if (typeof changedIsVoid !== 'boolean') throw new Error('六爻变爻旬空标记必须是布尔值');
  const wuxingRelation = changeByElement[getElementRelation(changedWuxing, originalWuxing)];
  const relations: LiuyaoFullChangeRelation[] = isLiuchong(originalBranch, changedBranch)
    ? ['回头冲', wuxingRelation]
    : [wuxingRelation];
  if (isLiuhe(originalBranch, changedBranch)) relations.push('回头合');
  if (changedIsVoid) relations.push('化空');
  return relations;
}

const LIUYAO_ADVANCING_CHANGE: Record<string, string> = referenceData.LIUYAO_ADVANCING_CHANGE;

/** 按《增删卜易》进神退神章明表判定，不按十二地支循环外推。 */
export function getLiuyaoChangeDirection(
  originalBranch: string,
  changedBranch: string,
): '化进神' | '化退神' | null {
  if (LIUYAO_ADVANCING_CHANGE[originalBranch] === changedBranch) return '化进神';
  if (LIUYAO_ADVANCING_CHANGE[changedBranch] === originalBranch) return '化退神';
  return null;
}
