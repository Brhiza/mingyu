(function () {
  const injected = '__MINGYU_THEME_CONFIG__';
  const config = typeof injected === 'object' ? injected : {
    defaultTheme: 'blossom',
    backgrounds: { light: { blossom: '#f6f3ec' }, dark: { blossom: '#111110' } },
  };
  const root = document.documentElement;
  const { assetOrigin, backgrounds } = config;
  const REMOTE_SKIN_STYLE_ID = 'mingyu-remote-skin-tokens';
  const COLOR_LITERAL_RE = /^(?:#(?:[a-f0-9]{3}|[a-f0-9]{4}|[a-f0-9]{6}|[a-f0-9]{8})|transparent|currentcolor)$/i;
  const COLOR_FUNC_RE = /^(?:rgb|rgba|hsl|hsla)\([0-9.,% +\/-]+\)$/i;
  const BG_COLOR_RE = /^(?:#(?:[a-f0-9]{3}|[a-f0-9]{4}|[a-f0-9]{6}|[a-f0-9]{8})|(?:rgb|rgba|hsl|hsla)\([0-9.,% +\/-]+\))$/i;
  const RGB_TUPLE_RE = /^\d{1,3}(?:[, ]+\d{1,3}){2}$/;
  const CORE_TOKENS = new Set([
    '--accent', '--accent-strong', '--accent-deep', '--accent-hover', '--accent-soft', '--accent-soft-strong',
    '--accent-surface', '--accent-surface-solid', '--accent-contrast', '--highlight-soft',
    '--secondary', '--secondary-strong', '--secondary-soft', '--secondary-soft-strong',
    '--surface-base', '--surface-base-rgb', '--surface-panel', '--surface-page', '--surface-page-end',
    '--surface-soft', '--surface-soft-solid', '--surface-muted', '--surface-muted-solid',
    '--surface-elevated', '--surface-elevated-strong', '--surface-overlay',
    '--border', '--border-soft', '--border-strong', '--border-contrast', '--backdrop-scrim',
    '--text-primary', '--text-secondary', '--text-strong', '--text-soft', '--text-muted',
    '--state-idle-surface', '--state-hover-surface', '--state-selected-surface',
    '--state-selected-surface-strong', '--state-selected-text', '--danger-text', '--success-text',
  ]);
  const isTheme = (value) => typeof value === 'string' &&
    (Object.hasOwn(backgrounds.light, value) || (assetOrigin && /^[a-z0-9-]+$/.test(value)));
  const isValidColor = (value) => {
    if (typeof value !== 'string' || value.length > 160) return false;
    const trimmed = value.trim();
    return COLOR_LITERAL_RE.test(trimmed) || COLOR_FUNC_RE.test(trimmed);
  };
  const formatVars = (tokens) => {
    if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) return '';
    const pairs = [];
    for (const [key, value] of Object.entries(tokens)) {
      if (!CORE_TOKENS.has(key) || typeof value !== 'string' || value.length > 160) continue;
      const trimmed = value.trim();
      if (key === '--surface-base-rgb' ? RGB_TUPLE_RE.test(trimmed) : isValidColor(trimmed)) {
        pairs.push(key + ':' + trimmed);
      }
    }
    return pairs.join(';');
  };

  let savedMode;
  let accent = isTheme(config.defaultTheme) ? config.defaultTheme : 'blossom';
  let remoteTokens;
  try {
    savedMode = localStorage.getItem('mingyu-theme-mode');
    const preferences = JSON.parse(localStorage.getItem('mingyu_workspace_preferences_v5'));
    if (isTheme(preferences?.theme)) accent = preferences.theme;
    if (assetOrigin && !Object.hasOwn(backgrounds.light, accent)) {
      const raw = localStorage.getItem('mingyu.remote.manifest.v1:' + assetOrigin);
      if (raw && raw.length <= 1024 * 1024) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.skins)) {
          const tokens = parsed.skins.find((skin) => skin?.id === accent)?.tokens;
          if (tokens && typeof tokens === 'object' && !Array.isArray(tokens)) remoteTokens = tokens;
        }
      }
    }
  } catch {
    // Storage may be blocked or contain preferences from a previous build.
  }

  if (remoteTokens && document.head) {
    const lightCss = formatVars(remoteTokens.light);
    const darkCss = formatVars(remoteTokens.dark);
    const chunks = [];
    if (lightCss) chunks.push(':root[data-accent-theme="' + accent + '"]{' + lightCss + '}');
    if (darkCss) {
      chunks.push(':root[data-theme="dark"][data-accent-theme="' + accent + '"]{' + darkCss + '}');
      chunks.push('@media (prefers-color-scheme:dark){:root:not([data-theme="light"])[data-accent-theme="' + accent + '"]{' + darkCss + '}}');
    }
    if (chunks.length) {
      let styleEl = document.getElementById(REMOTE_SKIN_STYLE_ID);
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = REMOTE_SKIN_STYLE_ID;
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = chunks.join('\n');
    }
  }

  if (savedMode === 'light' || savedMode === 'dark') root.dataset.theme = savedMode;
  const dark = savedMode === 'dark' ||
    (savedMode !== 'light' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const mode = dark ? 'dark' : 'light';
  const palette = backgrounds[mode];
  const modeTokens = mode === 'dark' ? remoteTokens?.dark : remoteTokens?.light;
  const remotePage = (modeTokens && Object.hasOwn(modeTokens, '--surface-page') ? modeTokens['--surface-page'] : undefined) ??
    (remoteTokens?.light && Object.hasOwn(remoteTokens.light, '--surface-page') ? remoteTokens.light['--surface-page'] : undefined);
  const trimmedPage = typeof remotePage === 'string' && remotePage.length <= 160 ? remotePage.trim() : '';
  const bg = trimmedPage && BG_COLOR_RE.test(trimmedPage)
    ? trimmedPage : (Object.hasOwn(palette, accent) ? palette[accent] : palette.blossom);

  root.dataset.accentTheme = accent;
  root.style.backgroundColor = bg;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    ?.setAttribute('content', dark ? 'black-translucent' : 'default');
})();
