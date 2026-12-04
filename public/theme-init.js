(function () {
  const injected = '__MINGYU_THEME_CONFIG__';
  const config = typeof injected === 'object' ? injected : {
    defaultTheme: 'blossom',
    backgrounds: { light: { blossom: '#f7f4ee' }, dark: { blossom: '#111110' } },
  };
  const root = document.documentElement;
  const { assetOrigin, backgrounds } = config;
  const isTheme = (value) => typeof value === 'string' &&
    (Object.hasOwn(backgrounds.light, value) || (assetOrigin && /^[a-z0-9-]+$/.test(value)));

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
        remoteTokens = JSON.parse(raw)?.skins?.find((skin) => skin?.id === accent)?.tokens;
      }
    }
  } catch {
    // Storage may be blocked or contain preferences from a previous build.
  }

  if (savedMode === 'light' || savedMode === 'dark') root.dataset.theme = savedMode;
  const dark = savedMode === 'dark' ||
    (savedMode !== 'light' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const mode = dark ? 'dark' : 'light';
  const palette = backgrounds[mode];
  const remotePage = remoteTokens?.[mode]?.['--surface-page'] ?? remoteTokens?.light?.['--surface-page'];
  const bg = typeof remotePage === 'string' && remotePage.length <= 160 &&
    /^(?:#[a-f0-9]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,% +\/-]+\))$/i.test(remotePage.trim())
    ? remotePage.trim() : (Object.hasOwn(palette, accent) ? palette[accent] : palette.blossom);

  root.dataset.accentTheme = accent;
  root.style.backgroundColor = bg;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    ?.setAttribute('content', dark ? 'black-translucent' : 'default');
})();
