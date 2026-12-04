import * as React from 'react';
import { isChunkLoadError, triggerSafeChunkReload } from './WorkspaceSkeleton';

interface WorkspaceErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

const initialState: WorkspaceErrorBoundaryState = { hasError: false, message: '', isChunkError: false };
const actionStyle: React.CSSProperties = {
  padding: '8px 16px', borderRadius: '10px', fontSize: '13px', fontWeight: 600, cursor: 'pointer',
};
const primaryAction: React.CSSProperties = {
  ...actionStyle, border: 'none', background: 'var(--accent, #8b4a2b)', color: '#fff',
};
const secondaryAction: React.CSSProperties = {
  ...actionStyle, border: '1px solid var(--border-soft, rgba(120, 96, 70, 0.24))', background: 'transparent', color: 'inherit',
};

export class WorkspaceErrorBoundary extends React.Component<
  { children: React.ReactNode },
  WorkspaceErrorBoundaryState
> {
  override state = initialState;

  static getDerivedStateFromError(error: unknown): WorkspaceErrorBoundaryState {
    const message =
      error instanceof Error && error.message.trim()
        ? error.message.trim()
        : '页面渲染时遇到意外问题。';
    return { hasError: true, message, isChunkError: isChunkLoadError(error) };
  }

  override componentDidCatch(error: unknown): void {
    if (isChunkLoadError(error)) {
      triggerSafeChunkReload();
    } else {
      console.error('[Mingyu ErrorBoundary]', error);
    }
  }

  private handleRetry = (): void => {
    if (this.state.isChunkError) {
      this.handleReload();
      return;
    }
    this.setState(initialState);
  };

  private handleGoHome = (): void => {
    try {
      window.history.pushState(null, '', '/');
    } catch {
      // ignore history errors
    }
    this.setState(initialState);
    window.location.href = '/';
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  override render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { message: rawMessage, isChunkError } = this.state;
    const hasChinese = /[\u4e00-\u9fff]/.test(rawMessage);
    const friendlyMessage = isChunkError
      ? '页面模块未能顺利载入，请刷新后重试。'
      : hasChinese
        ? rawMessage
        : '页面运行遇到异常，请点击下方按钮重试或刷新页面。';

    return (
      <div
        role="alert"
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          background: 'var(--surface-base, #f7f4ee)',
          color: 'var(--text-strong, #2c241b)',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '480px',
            borderRadius: '16px',
            border: '1px solid var(--border-soft, rgba(120, 96, 70, 0.18))',
            background: 'var(--surface-elevated-strong, #fffdf9)',
            padding: '28px 24px',
            boxShadow: '0 10px 30px rgba(32, 24, 16, 0.08)',
          }}
        >
          <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 700 }}>
            {isChunkError ? '页面模块加载失败' : '页面运行出错'}
          </h2>
          <p
            style={{
              margin: '0 0 16px',
              fontSize: '13px',
              lineHeight: 1.6,
              color: 'var(--text-secondary, #6b5d4d)',
            }}
          >
            {isChunkError ? '刷新后可重新加载页面模块。' : '请重试或刷新页面。'}
          </p>
          <div
            style={{
              marginBottom: '18px',
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'var(--surface-soft, #f3ede2)',
              fontSize: '12px',
              color: 'var(--text-secondary, #6b5d4d)',
              wordBreak: 'break-word',
            }}
          >
            <div>错误摘要：{friendlyMessage}</div>
            {!hasChinese && rawMessage ? (
              <details style={{ marginTop: '8px' }}>
                <summary style={{ cursor: 'pointer', fontSize: '11px', opacity: 0.8 }}>
                  查看排查详情
                </summary>
                <div style={{ marginTop: '6px', fontFamily: 'monospace', fontSize: '11px' }}>
                  {rawMessage}
                </div>
              </details>
            ) : null}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <button type="button" onClick={this.handleRetry} style={primaryAction}>
              {isChunkError ? '刷新页面重试' : '重试'}
            </button>
            <button type="button" onClick={this.handleGoHome} style={secondaryAction}>返回首页</button>
            {!isChunkError && <button type="button" onClick={this.handleReload} style={secondaryAction}>刷新页面</button>}
          </div>
        </div>
      </div>
    );
  }
}
