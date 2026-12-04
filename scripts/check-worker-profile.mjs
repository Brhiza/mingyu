import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkApiCatalog, checkMcpAndAccess, checkMethodExamples } from './worker-profile/api-contract.mjs';
import { checkAsteroidRequests, checkCalendarAndClassics, checkDictionaryAndNaming } from './worker-profile/asset-requests.mjs';
import { checkAstrolabe, checkQizheng } from './worker-profile/astrology-requests.mjs';
import { checkDivination, checkQimenLifetime } from './worker-profile/divination-requests.mjs';
import { checkFengshui } from './worker-profile/fengshui-requests.mjs';
import { checkBazi, checkBaziTimeline, checkZiwei } from './worker-profile/natal-requests.mjs';
import { checkFortuneClosure, checkWebBundle } from './worker-profile/web-bundle.mjs';
import { prepareWorkerAssets } from './worker-profile/worker-assets.mjs';
import { buildWorker, checkWorkerInputs } from './worker-profile/worker-bundle.mjs';
import { createWorkerRequests } from './worker-profile/worker-requests.mjs';

export { checkResultPageClosure, collectStaticManifestDeps, resolveDynamicManifestEntry } from './worker-profile/web-bundle.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

async function checkWorkerProfile(output, wrangler) {
  // Uses the same Wrangler build as deployment; run pnpm build first.
  const { manifest, homeClosureFiles } = await checkWebBundle(root);
  const metadata = await buildWorker(root, output, wrangler);
  checkFortuneClosure(manifest);
  const workerInputs = checkWorkerInputs(metadata);
  const assets = await prepareWorkerAssets(root, homeClosureFiles, workerInputs);
  const requests = await createWorkerRequests(output, assets.env);
  const { request } = requests;

  await checkAsteroidRequests(root, requests, assets);
  const { expected, catalog } = await checkApiCatalog(root, request);
  await checkMethodExamples(request);
  await checkBaziTimeline(request);
  await checkCalendarAndClassics(request);
  await checkDictionaryAndNaming(requests, assets.env);
  await checkAstrolabe(request);
  await checkFengshui(request);
  await checkQizheng(request, assets);
  await checkZiwei(request);
  await checkBazi(request, catalog);
  await checkQimenLifetime(request);
  await checkDivination(request);
  await checkMcpAndAccess(request, assets.env, expected);
  console.log(`独立术数网页及 Worker：旧核心未打包；${expected.length} 项计算、追问、目录、MCP 与访问控制通过。`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wranglerManifest = fileURLToPath(import.meta.resolve('wrangler/package.json'));
  const { bin } = JSON.parse(await readFile(wranglerManifest, 'utf8'));
  const wrangler = join(dirname(wranglerManifest), bin.wrangler);
  const output = await mkdtemp(join(tmpdir(), 'mingyu-worker-profile-'));
  try {
    await checkWorkerProfile(output, wrangler);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}
