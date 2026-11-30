    (function () {
      try {
        var root = document.documentElement;
        var savedMode = localStorage.getItem('mingyu-theme-mode');
        var isDark = savedMode === 'dark' || (savedMode !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
        if (savedMode === 'dark' || savedMode === 'light') root.setAttribute('data-theme', savedMode);
        var prefsRaw = localStorage.getItem('mingyu_workspace_preferences_v5');
        var accent = '';
        if (prefsRaw) {
          var parsed = JSON.parse(prefsRaw);
          if (parsed && typeof parsed.theme === 'string' && /^[a-z0-9-]+$/.test(parsed.theme) && parsed.theme !== 'blossom') {
            accent = parsed.theme;
            root.setAttribute('data-accent-theme', accent);
          }
        }
        var lightBg = { jade: '#f1f6f3', indigo: '#f1f5f9', amber: '#f8f4ec', violet: '#f6f2f8' };
        var bg = isDark ? '#111110' : (lightBg[accent] || '#f7f4ee');
        root.style.backgroundColor = bg;
        var themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) themeMeta.setAttribute('content', bg);
        var appleMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
        if (appleMeta) appleMeta.setAttribute('content', isDark ? 'black-translucent' : 'default');
      } catch (e) {}
    })();
