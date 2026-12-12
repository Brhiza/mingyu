import { useEffect } from 'react';
import { ChevronLeft } from 'lucide-react';
import { APP_SEAL_CHAR } from '../brand-config';
import { WorkspaceProvider } from './contexts/WorkspaceContext';
import { useWorkspaceController } from './hooks/useWorkspaceController';
import { cn } from '../lib/utils';
import { PwaStatusBar } from './components/PwaStatusBar';
import { Toaster } from '../components/ui/toast';
import { WorkspaceNavigation } from './views/WorkspaceNavigation';
import { WorkspaceCanvas } from './views/WorkspaceCanvas';
import { WorkspaceCaseDrawer } from './views/WorkspaceCaseDrawer';
import { WorkspaceModalLayer } from './views/WorkspaceModalLayer';
import { schedulePostMountIdlePrefetch } from './preload-scheduler';

export function WorkspaceApp() {
  const workspace = useWorkspaceController();
  const { appearance, route, browser } = workspace;
  const { activeRoute } = route;
  const { showSkinLogo, skinLogoUrl, logoLoaded, setLoadedLogoUrl, setFailedLogoUrl } = appearance;
  const { showMobileBottomBar, edgeSwipe } = browser;

  const renderBrandSeal = (variant: 'nav' | 'hero' = 'nav') => {
    const imgNode = showSkinLogo && skinLogoUrl ? (
      <img
        src={skinLogoUrl}
        alt=""
        className={cn(
          'absolute inset-0 h-full w-full rounded-[inherit] object-cover transition-opacity duration-200',
          logoLoaded ? 'opacity-100' : 'opacity-0',
        )}
        onLoad={() => setLoadedLogoUrl(skinLogoUrl)}
        onError={() => setFailedLogoUrl(skinLogoUrl)}
      />
    ) : null;

    const hero = variant === 'hero';
    const heroClass = logoLoaded
      ? 'size-24 min-[680px]:size-28 rounded-[26px] border border-[var(--border-soft)] bg-[var(--surface-elevated)] text-transparent shadow-[0_12px_30px_var(--accent-soft-strong)]'
      : 'size-[76px] min-[680px]:size-[88px] rounded-[24px] bg-[var(--accent-strong)] text-[32px] min-[680px]:text-[36px] font-extrabold text-[var(--accent-contrast)] shadow-[0_10px_26px_var(--accent-soft-strong)]';
    return <span aria-hidden="true" className={hero
      ? cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden transition-[width,height] duration-150', heroClass)
      : cn('workspace-brand-seal relative overflow-hidden', logoLoaded && 'is-skin-logo p-0 text-transparent')}>
      <span>{APP_SEAL_CHAR}</span>
      {imgNode}
    </span>;
  };

  const resultView = activeRoute === 'result';
  const chatView = activeRoute === 'chat';
  const fullHeight = resultView || chatView;
  const idleHome = activeRoute === 'home';

  useEffect(() => idleHome ? schedulePostMountIdlePrefetch() : undefined, [idleHome]);

  return (
    <WorkspaceProvider value={workspace}>
      <div className={cn(
        'workspace-shell has-topbar-layout min-h-dvh bg-background text-card-foreground',
        '[--workspace-case-tabbar-height:36px] min-[680px]:[--workspace-case-tabbar-height:50px]',
        'min-[680px]:flex min-[680px]:flex-col',
        fullHeight && 'min-[680px]:h-dvh min-[680px]:overflow-hidden',
        idleHome && 'max-[679px]:flex max-[679px]:h-dvh max-[679px]:flex-col max-[679px]:overflow-hidden',
        resultView && 'is-result-view', chatView && 'is-chat-view',
        !showMobileBottomBar && 'is-mobile-bottombar-hidden',
      )}>
        <WorkspaceNavigation renderBrandSeal={renderBrandSeal}>
          <div className={cn(
            'workspace-body-split min-w-0 min-[680px]:flex min-[680px]:min-h-0 min-[680px]:flex-auto',
            fullHeight ? 'min-[680px]:items-stretch min-[680px]:overflow-hidden' : 'min-[680px]:items-start',
            idleHome && 'max-[679px]:flex max-[679px]:min-h-0 max-[679px]:flex-auto max-[679px]:flex-col max-[679px]:overflow-hidden',
          )}>
            <WorkspaceCanvas renderBrandSeal={renderBrandSeal} />
            <WorkspaceCaseDrawer />
          </div>
        </WorkspaceNavigation>
        <WorkspaceModalLayer />
        {edgeSwipe.active ? (
          <div
            aria-hidden="true"
            className={`edge-swipe-back-indicator fixed left-3 [top:50%] z-2400 border border-border-contrast
              bg-[color-mix(in_srgb,_var(--surface-elevated-strong)_92%,_transparent)] [backdrop-filter:blur(12px)]
              shadow-[var(--shadow-md)] size-10 rounded-full text-primary-strong grid place-items-center pointer-events-none`}
            style={{
              opacity: Math.max(0.35, edgeSwipe.progress),
              transform: `translate3d(${Math.round(edgeSwipe.progress * 32)}px, -50%, 0) scale(${
                0.85 + edgeSwipe.progress * 0.2
              })`,
            }}
          >
            <ChevronLeft className="h-5 w-5" />
          </div>
        ) : null}

        <PwaStatusBar />
        <Toaster />
      </div>
    </WorkspaceProvider>
  );
}
