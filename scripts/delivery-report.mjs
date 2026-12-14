import { deliveryMatrix } from './delivery-matrix.mjs';

export default async function* strictDelivery(source) {
  const main = process.env.MINGYU_DELIVERY_BATCH === 'main';
  const missing = main ? deliveryMatrix() : new Set();
  const total = missing.size;
  let summary;
  for await (const { type, data } of source) {
    if (type === 'test:pass') missing.delete(data.name);
    if (type === 'test:summary' && !data.file) summary = data.counts;
  }
  if (!summary || !summary.tests || summary.skipped || summary.todo || summary.cancelled || summary.failed) {
    throw Error('全量验收要求测试全部运行并通过，不可漏跑、跳过、待办或取消。' + JSON.stringify(summary));
  }
  if (missing.size) throw Error('全量交付漏验 ' + missing.size + ' 项。' + [...missing].slice(0, 4).join('，'));
  if (main) yield '全量交付清单通过 ' + total + ' 项，包含即时五种入口及 44 项选派方法。\n';
}
