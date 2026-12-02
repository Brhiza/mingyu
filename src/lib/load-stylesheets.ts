export async function loadStylesheets(hrefs: readonly string[]): Promise<void> {
  // Own the links so a failed request can be retried instead of staying in Vite's preload cache.
  const listeners = new AbortController();
  const nonce = document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce;
  const links = hrefs.map(() => document.createElement('link'));
  try {
    await Promise.all(links.map((link, index) => new Promise<void>((resolve, reject) => {
      link.rel = 'stylesheet';
      if (nonce) link.nonce = nonce;
      const options = { once: true, signal: listeners.signal };
      link.addEventListener('load', () => resolve(), options);
      link.addEventListener('error', () => reject(new Error('加载盘面样式失败，请稍后重试。')), options);
      link.href = hrefs[index]!;
      document.head.append(link);
    })));
  } catch (error) {
    for (const link of links) link.remove();
    throw error;
  } finally {
    listeners.abort();
  }
}
