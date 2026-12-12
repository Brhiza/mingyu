/** 生成标准扑克/占卜牌面本地静态图片路径（零数据集依赖，确保牌桌组件按需懒加载）。 */
export function numberedCardArtworkUrl(deck: string, number: number): string {
  return `/cards/${deck}/${String(number).padStart(3, '0')}.webp`;
}
