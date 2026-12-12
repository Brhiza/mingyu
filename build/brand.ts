import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import type { BrandConfig } from '../src/brand-config';

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlAttribute(value: string): string {
  return escapeHtmlText(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function brandConfigHtmlPlugin(configRoot: string, brand: BrandConfig): Plugin {
  const renderThemeInit = () => {
    const tokens = readFileSync(join(configRoot, 'src/styles/tokens.css'), 'utf8');
    const backgrounds: Record<string, Record<string, string>> = { light: {}, dark: {} };
    for (const [, dark, accent, rule] of tokens.matchAll(
      /(?:^|\n):root(\[data-theme='dark'\])?(?:\[data-accent-theme='([a-z0-9-]+)'\])?\s*\{([^}]+)\}/g,
    )) {
      const page = /--surface-page:\s*(#[a-f0-9]+)\s*;/i.exec(rule)?.[1];
      if (page) backgrounds[dark ? 'dark' : 'light'][accent ?? 'blossom'] = page;
    }
    const config = JSON.stringify({ defaultTheme: brand.defaultTheme, assetOrigin: brand.assetOrigin, backgrounds });
    return readFileSync(join(configRoot, 'public/theme-init.js'), 'utf8')
      .replace("'__MINGYU_THEME_CONFIG__'", () => config);
  };
  const renderManifest = (manifestPath: string) => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
    return JSON.stringify({
      ...manifest,
      name: brand.appFullName,
      short_name: brand.appName,
      description: brand.description,
    }, null, 2) + '\n';
  };
  return {
    name: 'mingyu-brand-config',
    transformIndexHtml(html) {
      return html
        .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtmlText(brand.appName)}</title>`)
        .replace(/<meta name="apple-mobile-web-app-title" content="[^"]*">/,
          () => `<meta name="apple-mobile-web-app-title" content="${escapeHtmlAttribute(brand.appName)}">`)
        .replace(/<meta name="description" content="[^"]*">/,
          () => `<meta name="description" content="${escapeHtmlAttribute(brand.description)}">`);
    },
    configureServer(server) {
      server.middlewares.use('/theme-init.js', (request, response, next) => {
        if (!['GET', 'HEAD'].includes(request.method ?? '')) return next();
        response.setHeader('content-type', 'application/javascript; charset=utf-8');
        response.setHeader('cache-control', 'no-cache');
        response.end(request.method === 'HEAD' ? undefined : renderThemeInit());
      });
      server.middlewares.use('/manifest.webmanifest', (request, response, next) => {
        if (!['GET', 'HEAD'].includes(request.method ?? '')) return next();
        response.setHeader('content-type', 'application/manifest+json; charset=utf-8');
        response.end(request.method === 'HEAD' ? undefined : renderManifest(join(configRoot, 'public/manifest.webmanifest')));
      });
    },
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir ?? join(configRoot, 'dist');
      const manifestPath = join(outDir, 'manifest.webmanifest');
      writeFileSync(manifestPath, renderManifest(join(configRoot, 'public/manifest.webmanifest')), 'utf8');
      writeFileSync(join(outDir, 'theme-init.js'), renderThemeInit(), 'utf8');
    },
  };
}
