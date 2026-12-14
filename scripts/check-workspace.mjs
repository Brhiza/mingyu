import { cp, readdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = ['patches', 'tests', '.github', 'build', 'src', 'public', 'scripts', 'docs', 'skills', 'examples', 'README.md', 'LICENSE', 'index.html', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'tsconfig.json', 'vite.config.ts', 'vite.mcp.config.ts', 'vite.cli.config.ts', 'wrangler.jsonc'];

// Copy inputs only. An unrelated Vite build can empty any shared dist directory.
export async function copyCheckWorkspace(destination, { useLocalDependencies = false } = {}) {
  for (const file of files) await cp(join(root, file), join(destination, file), { recursive: true });
  if (!useLocalDependencies) return;
  await symlink(join(root, 'node_modules'), join(destination, 'node_modules'), 'junction');
  // Preserve Vite's local brand configuration without copying secrets into the snapshot.
  for (const file of await readdir(root)) {
    if (/^\.env(?:\.(?:local|production|production\.local))?$/.test(file)) {
      await symlink(join(root, file), join(destination, file), 'file');
    }
  }
}
