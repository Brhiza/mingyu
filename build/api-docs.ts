import type { Plugin, ViteDevServer } from 'vite';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../scripts/generate-api-docs';
import { generateOpenApiDocument } from '../scripts/generate-openapi';
import { buildSkillZipBuffer } from '../scripts/build-skill-package.mjs';
import { resolveApiOrigin, type BrandConfig } from '../src/brand-config';

export function aiConnectArtifactsPlugin(rootDir: string, brand: BrandConfig): Plugin {
  const apiOrigin = resolveApiOrigin(undefined, brand);
  const skillZip = () => buildSkillZipBuffer(rootDir, undefined, brand.explicitAppOrigin);

  return {
    name: 'mingyu-ai-connect-artifacts',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
        const method = request.method ?? 'GET';
        if (!['GET', 'HEAD'].includes(method)) {
          next();
          return;
        }
        if (pathname === '/api-docs' || pathname === '/api-docs/' || pathname === '/api-docs/index.html') {
          const html = generateApiDocsHtml(apiOrigin);
          response.setHeader('content-type', 'text/html; charset=utf-8');
          response.setHeader('cache-control', 'no-store');
          response.end(method === 'HEAD' ? undefined : html);
          return;
        }
        if (pathname === '/api-docs.md') {
          const md = generateApiDocsMarkdown(apiOrigin);
          response.setHeader('content-type', 'text/markdown; charset=utf-8');
          response.setHeader('cache-control', 'no-store');
          response.end(method === 'HEAD' ? undefined : md);
          return;
        }
        if (pathname === '/openapi.json') {
          const spec = JSON.stringify(generateOpenApiDocument(apiOrigin), null, 2);
          response.setHeader('content-type', 'application/json; charset=utf-8');
          response.setHeader('access-control-allow-origin', '*');
          response.setHeader('cache-control', 'no-store');
          response.end(method === 'HEAD' ? undefined : spec);
          return;
        }
        if (pathname === '/downloads/mingyu-skill.zip') {
          response.setHeader('cache-control', 'no-store');
          try {
            const zip = skillZip();
            response.setHeader('content-type', 'application/zip');
            response.setHeader('content-disposition', 'attachment; filename="mingyu-skill.zip"');
            response.setHeader('content-length', String(zip.length));
            response.end(method === 'HEAD' ? undefined : zip);
          } catch (error) {
            server.config.logger.error(String(error));
            response.statusCode = 503;
            response.setHeader('content-type', 'text/plain; charset=utf-8');
            response.end(method === 'HEAD' ? undefined : '请先运行 pnpm build:cli，再下载离线 Skill。');
          }
          return;
        }
        next();
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'api-docs/index.html', source: generateApiDocsHtml(apiOrigin) });
      this.emitFile({ type: 'asset', fileName: 'api-docs.md', source: generateApiDocsMarkdown(apiOrigin) });
      this.emitFile({ type: 'asset', fileName: 'openapi.json', source: JSON.stringify(generateOpenApiDocument(apiOrigin), null, 2) });
      this.emitFile({ type: 'asset', fileName: 'downloads/mingyu-skill.zip', source: skillZip() });
    },
  };
}
