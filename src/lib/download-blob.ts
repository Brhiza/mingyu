/**
 * 触发浏览器 Blob 文件下载并在指定延迟后释放临时对象 URL（兼容 Safari/Firefox DOM 挂载要求）。
 */
export function downloadBlob(blob: Blob, filename: string, revokeDelayMs = 1500): void {
  const url = URL.createObjectURL(blob);
  let link: HTMLAnchorElement | undefined;
  try {
    link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body?.appendChild(link);
    link.click();
  } finally {
    link?.remove?.();
    const schedule = typeof window !== 'undefined' && typeof window.setTimeout === 'function'
      ? window.setTimeout.bind(window)
      : setTimeout;
    schedule(() => URL.revokeObjectURL(url), revokeDelayMs);
  }
}
