import { lazy, type ReactNode, Suspense } from 'react';
import { ChevronLeft, type LucideIcon } from 'lucide-react';
import { IconLabelButton } from '../components/shared/IconLabelButton';
import type { Method } from '../../method-meta';
import type { DivinationFormPanelProps } from '../components/divination/DivinationFormPanel';
import { WorkspaceSkeleton } from '../components/WorkspaceSkeleton';

const DivinationFormPanel = lazy(() => import('../components/divination/DivinationFormPanel'));

export function FormFallback({ children }: { children: ReactNode }) {
  return <Suspense fallback={<WorkspaceSkeleton variant="form" />}>{children}</Suspense>;
}

export function DesktopFormAction({ onClick, icon: Icon = ChevronLeft, decorative = true, children = '返回' }: {
  onClick: () => void;
  icon?: LucideIcon;
  decorative?: boolean;
  children?: ReactNode;
}) {
  return <IconLabelButton variant="secondary" size="sm" onClick={onClick} icon={Icon} decorative={decorative}
    className="ws-desktop-only-action hidden min-[680px]:inline-flex">{children}</IconLabelButton>;
}

export function RoutedDivinationForm({ method, latestPayload, onExecute, ...props }: Pick<
  DivinationFormPanelProps, 'method' | 'initialPayload' | 'almanacPreset' | 'onOpenConnect'
> & {
  latestPayload: { current: Record<string, unknown> };
  onExecute: (method: Method, payload: Record<string, unknown>) => void | Promise<void>;
}) {
  return <DivinationFormPanel {...props} method={method} showSubmitButton
    onChange={(next) => { latestPayload.current = next; }}
    onSubmit={(submitted) => void onExecute(method, submitted ?? latestPayload.current)} />;
}
