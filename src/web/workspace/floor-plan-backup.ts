import {
  floorPlanImageId, readFloorPlanImageForBackup, saveFloorPlanImageBlob, type HouseProfile,
} from './fengshui-store';
import { warnDev } from '../../lib/dev-log';
import { createClientId } from '../../lib/client-id';
import type { FloorPlanBackupImage } from './workspace-migrations';

export const MAX_FLOOR_PLAN_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 64 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ENCODE_CHUNK_BYTES = 24 * 1024;

export function expectsFloorPlanImage({ floorPlan }: HouseProfile): boolean {
  return Boolean(floorPlan.imageId || floorPlan.imageName || floorPlan.imageWidth || floorPlan.imageHeight);
}

function matchesFloorPlanImage(profile: HouseProfile, local: HouseProfile): boolean {
  const saved = local.floorPlan;
  const incoming = profile.floorPlan;
  return Boolean(floorPlanImageId(profile)) && saved.imageName === incoming.imageName &&
    saved.imageWidth === incoming.imageWidth && saved.imageHeight === incoming.imageHeight;
}

export async function validateFloorPlanImage(blob: Blob): Promise<{ mime: string; width: number; height: number } | undefined> {
  if (!(blob instanceof Blob) || blob.size <= 12 || blob.size > MAX_FLOOR_PLAN_IMAGE_BYTES ||
      (blob.type && !IMAGE_TYPES.has(blob.type))) return undefined;
  try {
    const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const matches = (signature: number[], offset = 0) => signature.every((byte, index) => byte === bytes[offset + index]);
    const mime = matches([137, 80, 78, 71, 13, 10, 26, 10]) ? 'image/png'
      : matches([255, 216, 255]) ? 'image/jpeg'
      : matches([82, 73, 70, 70]) && matches([87, 69, 66, 80], 8) ? 'image/webp' : undefined;
    if (!mime || (blob.type && blob.type !== mime)) return undefined;

    let width: number, height: number;
    if (typeof createImageBitmap === 'function') {
      const image = await createImageBitmap(blob);
      try {
        ({ width, height } = image);
      } finally {
        image.close();
      }
    } else if (typeof Image === 'function') {
      const url = URL.createObjectURL(blob);
      const image = new Image();
      try {
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = reject;
          image.src = url;
        });
        width = image.naturalWidth;
        height = image.naturalHeight;
      } finally {
        image.onload = null;
        image.onerror = null;
        image.src = '';
        URL.revokeObjectURL(url);
      }
    } else return undefined;
    if (width > 0 && height > 0 && width <= 100000 && height <= 100000) return { mime, width, height };
  } catch (error) {
    warnDev('floor-plan-backup', '读取或解码户型图失败', error);
  }
  return undefined;
}

function imageReferenceCounts(profiles: readonly HouseProfile[]) {
  const references = new Map<string, number>();
  for (const profile of profiles) {
    const id = floorPlanImageId(profile);
    if (id) references.set(id, (references.get(id) ?? 0) + 1);
  }
  return references;
}

export async function collectFloorPlanImages(profiles: readonly HouseProfile[]) {
  const images: FloorPlanBackupImage[] = [];
  const references = imageReferenceCounts(profiles);
  let missing = 0;
  let remaining = MAX_TOTAL_IMAGE_BYTES;
  for (const profile of profiles) {
    const imageId = floorPlanImageId(profile);
    if (!imageId || references.get(imageId) !== 1) {
      if (expectsFloorPlanImage(profile)) missing++;
      continue;
    }
    try {
      const blob = await readFloorPlanImageForBackup(profile);
      if (blob && blob.size <= remaining) {
        const image = await validateFloorPlanImage(blob);
        if (image) {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const chunks: string[] = [];
          for (let index = 0; index < bytes.length; index += ENCODE_CHUNK_BYTES) {
            chunks.push(btoa(String.fromCharCode(...bytes.subarray(index, index + ENCODE_CHUNK_BYTES))));
          }
          images.push({ profileId: profile.id, imageId, mime: image.mime, base64: chunks.join('') });
          remaining -= blob.size;
          continue;
        }
      }
      if (blob || expectsFloorPlanImage(profile)) missing++;
    } catch (error) {
      warnDev('floor-plan-backup', '导出户型图失败，附件已计为缺失', error);
      if (expectsFloorPlanImage(profile)) missing++;
    }
  }
  return { floorPlanImages: images, floorPlanImagesMissing: missing };
}

function attachmentSize(input: string, limit: number): number {
  if (!input.length || input.length % 4 !== 0 || input.length > Math.ceil(limit / 3) * 4) return 0;
  const padding = input.endsWith('==') ? 2 : input.endsWith('=') ? 1 : 0;
  const size = input.length / 4 * 3 - padding;
  if (size > limit || /[^A-Za-z0-9+/]/.test(input.slice(0, input.length - padding))) return 0;
  return size;
}

export async function stageFloorPlanImages(
  profiles: readonly HouseProfile[], local: ReadonlyMap<string, HouseProfile>, rawImages: unknown,
) {
  const references = imageReferenceCounts(profiles);
  const localReferences = imageReferenceCounts([...local.values()]);
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  const legacyOwners = new Map(profiles.filter((profile) => references.get(floorPlanImageId(profile)) === 1)
    .map((profile) => [floorPlanImageId(profile), profile]));
  const attachments = new Map<string, Partial<FloorPlanBackupImage>>();
  for (const value of Array.isArray(rawImages) ? rawImages : []) {
    const row = value as Partial<FloorPlanBackupImage> | null;
    if (!row || typeof row.imageId !== 'string' || !row.imageId) continue;
    const owner = row.profileId === undefined ? legacyOwners.get(row.imageId)
      : typeof row.profileId === 'string' ? byId.get(row.profileId) : undefined;
    if (owner && floorPlanImageId(owner) === row.imageId && !attachments.has(owner.id)) attachments.set(owner.id, row);
  }

  const restored = new Map<string, string | null>();
  const written = new Set<string>();
  let remaining = MAX_TOTAL_IMAGE_BYTES;
  for (const profile of profiles) {
    const existing = local.get(profile.id);
    const row = attachments.get(profile.id);
    if (existing && localReferences.get(floorPlanImageId(existing)) === 1) {
      try {
        const blob = await readFloorPlanImageForBackup(existing);
        if (blob && await validateFloorPlanImage(blob)) continue;
      } catch (error) {
        warnDev('floor-plan-backup', '读取已有户型图失败，已保留当前图档引用', error);
        restored.set(profile.id, null);
        continue;
      }
    }
    if (!row && !expectsFloorPlanImage(existing ?? profile) && !expectsFloorPlanImage(profile)) continue;
    restored.set(profile.id, null);
    if (existing && (!expectsFloorPlanImage(existing) || !matchesFloorPlanImage(profile, existing))) continue;
    const { mime, base64 } = row ?? {};
    if (typeof mime !== 'string' || !IMAGE_TYPES.has(mime) || typeof base64 !== 'string') continue;
    const size = attachmentSize(base64, Math.min(remaining, MAX_FLOOR_PLAN_IMAGE_BYTES));
    if (!size) continue;
    try {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      if (!await validateFloorPlanImage(blob)) continue;
      const restoredId = createClientId('floor-plan');
      await saveFloorPlanImageBlob(restoredId, blob);
      remaining -= size;
      restored.set(profile.id, restoredId);
      written.add(restoredId);
    } catch (error) {
      warnDev('floor-plan-backup', '恢复户型图附件失败，附件已计为缺失', error);
    }
  }
  return { restored, written };
}
