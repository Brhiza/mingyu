import { toast } from '../../../components/ui/toast';
import { locateCurrentPlace } from '../../../web/browser-geolocation';

export type ResolvedGeoPlace = Awaited<ReturnType<typeof locateCurrentPlace>>;

export async function runLocateWithFeedback(options: {
  locating: boolean;
  setLocating: (next: boolean) => void;
  isActive?: () => boolean;
  onSuccess: (resolved: ResolvedGeoPlace) => void;
  onError?: (message: string) => void;
  fallbackError?: string;
}) {
  const { locating, setLocating, isActive, onSuccess, onError, fallbackError = '获取定位失败，请手动选择地区。' } = options;
  if (locating) return;
  setLocating(true);
  try {
    const resolved = await locateCurrentPlace();
    if (isActive && !isActive()) return;
    onSuccess(resolved);
    toast.success(`已定位至 ${resolved.displayName}`);
  } catch (error) {
    if (isActive && !isActive()) return;
    const message = error instanceof Error && error.message.trim() ? error.message.trim() : fallbackError;
    if (onError) onError(message);
    else toast.error(message);
  } finally {
    if (!isActive || isActive()) setLocating(false);
  }
}
