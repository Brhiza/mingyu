import { createClientId } from '../../../lib/client-id';
import { MAX_FLOOR_PLAN_IMAGE_BYTES, validateFloorPlanImage } from '../../../web/workspace/floor-plan-backup';
import { deleteFloorPlanImageBlob, saveFloorPlanImageBlob, type HouseProfile } from './fengshui-store';

export type UpdateHouseProfile = (update: (previous: HouseProfile) => HouseProfile) => Promise<boolean>;

export function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = url;
  });
}

export async function showFloorPlanImage(
  blob: Blob,
  imageId: string | undefined,
  isCurrent: () => boolean,
  showImage: (url: string) => void,
  updateProfile: UpdateHouseProfile,
) {
  const url = URL.createObjectURL(blob);
  let shown = false;
  try {
    const { naturalWidth: imageWidth, naturalHeight: imageHeight } = await loadHtmlImage(url);
    if (!isCurrent()) return;
    showImage(url);
    shown = true;
    void updateProfile((previous) => {
      const floorPlan = previous.floorPlan;
      if (floorPlan.imageId !== imageId) return previous;
      if (floorPlan.imageWidth === imageWidth && floorPlan.imageHeight === imageHeight && floorPlan.imageName) return previous;
      return {
        ...previous, floorPlan: {
          ...floorPlan, imageWidth, imageHeight, imageName: floorPlan.imageName || '已保存户型图',
        }
      };
    });
  } catch {
    // A saved blob can fail to decode. A replacement can still be uploaded.
  } finally {
    if (!shown) URL.revokeObjectURL(url);
  }
}

export async function saveFloorPlanImage(
  file: File,
  signal: AbortSignal,
  isCurrent: () => boolean,
  updateProfile: UpdateHouseProfile,
): Promise<string> {
  if (!file.size || file.size > MAX_FLOOR_PLAN_IMAGE_BYTES) return '图片为空或超过 50MB。';
  const imageId = createClientId('floor-plan');
  let blobSaved = false;
  let metadataSaved = false;
  try {
    const image = await validateFloorPlanImage(file);
    if (!isCurrent()) return '';
    if (!image) return '请选择可解码的 PNG、JPEG 或 WebP 图片。';
    await saveFloorPlanImageBlob(imageId, file, signal);
    blobSaved = true;
    let applied = false;
    const saved = await updateProfile((previous) => {
      if (!isCurrent()) return previous;
      applied = true;
      const floorPlan = previous.floorPlan;
      return {
        ...previous, floorPlan: {
          ...floorPlan, imageId, imageName: file.name.slice(0, 180), imageWidth: image.width, imageHeight: image.height,
          compassCenterX: 50, compassCenterY: 50, fineAngle: 0,
          topDirection: floorPlan.topDirection === 'unknown' ? 'north' : floorPlan.topDirection,
        }
      };
    });
    metadataSaved = applied && saved;
    return metadataSaved ? '户型图已载入。' : '户型图资料未保存，请检查浏览器存储后重试。';
  } catch {
    return '无法载入户型图，请重试。';
  } finally {
    if (blobSaved && !metadataSaved) void deleteFloorPlanImageBlob(imageId).catch(() => { });
  }
}
