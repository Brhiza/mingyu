import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function createWorkerRequests(output, env) {
  const workerPath = join(output, 'worker.js');
  const workerUrl = pathToFileURL(workerPath).href;
  const worker = (await import(workerUrl)).default;
  let freshIndex = 0;

  async function loadFreshWorker(tag) {
    const safeTag = String(tag).replace(/[^a-zA-Z0-9_-]/g, '_');
    const freshPath = join(output, `worker-${++freshIndex}-${safeTag}.mjs`);
    await copyFile(workerPath, freshPath);
    return (await import(pathToFileURL(freshPath).href)).default;
  }

  async function request(path, body, settings = env, target = worker) {
    const headers = { accept: 'application/json, text/event-stream' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await target.fetch(new Request(`http://local${path}`, {
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }), headers,
    }), settings);
    return { status: response.status, json: await response.json() };
  }

  return { request, loadFreshWorker };
}
