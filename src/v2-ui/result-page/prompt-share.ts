import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT, getVisibleExternalAiClients, launchExternalAiClient,
  loadExternalAiQuickJumpSettings, sharePromptViaSystem,
} from '../../external-ai-share';
import type { ResultState } from './state';

function createCopyIconSvg(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML =
    '<rect x="8" y="8" width="11" height="11" rx="2"></rect><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"></path>';
  return svg;
}

function createShareActionIcon(kind: 'send' | 'share'): SVGSVGElement {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (kind === 'send') {
    const p1 = document.createElementNS(svgNS, 'path');
    p1.setAttribute('d', 'm22 2-7 20-4-9-9-4Z');
    const p2 = document.createElementNS(svgNS, 'path');
    p2.setAttribute('d', 'M22 2 11 13');
    svg.append(p1, p2);
  } else {
    const c1 = document.createElementNS(svgNS, 'circle');
    c1.setAttribute('cx', '18');
    c1.setAttribute('cy', '5');
    c1.setAttribute('r', '3');
    const c2 = document.createElementNS(svgNS, 'circle');
    c2.setAttribute('cx', '6');
    c2.setAttribute('cy', '12');
    c2.setAttribute('r', '3');
    const c3 = document.createElementNS(svgNS, 'circle');
    c3.setAttribute('cx', '18');
    c3.setAttribute('cy', '19');
    c3.setAttribute('r', '3');
    const l1 = document.createElementNS(svgNS, 'line');
    l1.setAttribute('x1', '8.59');
    l1.setAttribute('y1', '13.51');
    l1.setAttribute('x2', '15.42');
    l1.setAttribute('y2', '17.49');
    const l2 = document.createElementNS(svgNS, 'line');
    l2.setAttribute('x1', '15.41');
    l2.setAttribute('y1', '6.51');
    l2.setAttribute('x2', '8.59');
    l2.setAttribute('y2', '10.49');
    svg.append(c1, c2, c3, l1, l2);
  }
  return svg;
}

export function createPromptShare(state: Pick<ResultState, 'latestResult' | 'disposed' | 'listenerOptions'>) {
  const resolveShareText = () => (state.latestResult?.prompt?.text ?? '').trim();
  const feedbackTimers = new Map<HTMLElement, () => void>();
  let feedbackGeneration = 0;

  function scheduleFeedbackReset(element: HTMLElement, reset: () => void, delay: number) {
    const finish = () => {
      clearTimeout(timer);
      feedbackTimers.delete(element);
      reset();
    };
    const timer = setTimeout(finish, delay);
    feedbackTimers.set(element, finish);
  }

  function cancelFeedback() {
    feedbackGeneration++;
    for (const reset of feedbackTimers.values()) reset();
    for (const link of externalShareBar.querySelectorAll('[data-share-web-fallback]')) link.remove();
  }

  function showCopyFeedback(button: HTMLButtonElement, label: HTMLElement, copied: boolean) {
    feedbackTimers.get(label)?.();
    const originalLabel = label.textContent;
    label.textContent = copied ? '✓ 已复制' : '请展开原文复制';
    button.classList.toggle('is-copied', copied);
    scheduleFeedbackReset(label, () => {
      label.textContent = originalLabel;
      button.classList.remove('is-copied');
    }, 2000);
  }

  async function copyActivePrompt(button: HTMLButtonElement, label: HTMLElement) {
    const text = resolveShareText();
    if (state.disposed || !text) return;
    const generation = feedbackGeneration;
    const isCurrent = () => !state.disposed && generation === feedbackGeneration && text === resolveShareText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (isCurrent()) showCopyFeedback(button, label, false);
      return;
    }
    if (!isCurrent()) return;
    showCopyFeedback(button, label, true);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mingyu:toast', {
        detail: {
          id: `copy-${Date.now()}`,
          message: '已复制提示词',
          tone: 'success',
          durationMs: 2000,
        },
      }));
    }
  }
  const deliveryCopyBtn = document.createElement('button');
  deliveryCopyBtn.type = 'button';
  deliveryCopyBtn.className =
    'workspace-ui-button is-primary is-medium workspace-prompt-delivery-button is-hero-copy';
  const deliveryCopyBtnText = document.createElement('span');
  deliveryCopyBtnText.textContent = '复制提示词';
  deliveryCopyBtn.append(createCopyIconSvg(), deliveryCopyBtnText);
  deliveryCopyBtn.addEventListener('click', () => void copyActivePrompt(deliveryCopyBtn, deliveryCopyBtnText));
  const dockCopyBtn = document.createElement('button');
  dockCopyBtn.type = 'button';
  dockCopyBtn.className = 'workspace-result-mobile-dock-copy';
  const dockCopyLabel = document.createElement('span');
  dockCopyLabel.setAttribute('data-default-text', '复制提示词');
  dockCopyLabel.textContent = '复制提示词';
  dockCopyBtn.append(createCopyIconSvg(), dockCopyLabel);
  dockCopyBtn.addEventListener('click', () => {
    void copyActivePrompt(dockCopyBtn, dockCopyLabel);
  });
  const externalShareBar = document.createElement('div');
  externalShareBar.className = 'workspace-external-share-bar';

  function syncButtons(hasPrompt = Boolean(resolveShareText())) {
    const disabled = state.disposed || !hasPrompt;
    deliveryCopyBtn.disabled = disabled;
    dockCopyBtn.disabled = disabled;
    for (const button of externalShareBar.querySelectorAll('button')) button.disabled = disabled;
  }

  function clearPreview() {
    cancelFeedback();
    syncButtons(false);
  }

  function renderExternalShareButtons() {
    cancelFeedback();
    externalShareBar.replaceChildren();
    const settings = loadExternalAiQuickJumpSettings();
    if (!settings.enabled) {
      externalShareBar.hidden = true;
      return;
    }
    const visibleClients = getVisibleExternalAiClients(settings);
    for (const client of visibleClients) {
      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'workspace-ui-button is-secondary is-small';
      const labelSpan = document.createElement('span');
      labelSpan.textContent = client.label;
      shareBtn.append(createShareActionIcon('send'), labelSpan);
      shareBtn.addEventListener('click', async () => {
        const text = resolveShareText();
        if (state.disposed || !text) return;
        const generation = feedbackGeneration;
        const outcome = await launchExternalAiClient(client, text).catch(() => undefined);
        if (state.disposed || generation !== feedbackGeneration || text !== resolveShareText()) return;
        if (outcome?.copied) {
          const { mode, webUrl } = outcome;
          feedbackTimers.get(labelSpan)?.();
          labelSpan.textContent = '已复制';
          if (mode === 'none' && webUrl && !shareBtn.nextElementSibling?.matches('[data-share-web-fallback]')) {
            const link = document.createElement('a');
            link.className = 'workspace-ui-button is-secondary is-small';
            link.setAttribute('data-share-web-fallback', '');
            link.href = webUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = '打开网页版';
            shareBtn.after(link);
          }
          scheduleFeedbackReset(labelSpan, () => {
            labelSpan.textContent = client.label;
          }, 1800);
        }
      });
      externalShareBar.appendChild(shareBtn);
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const nativeShareBtn = document.createElement('button');
      nativeShareBtn.type = 'button';
      nativeShareBtn.className = 'workspace-ui-button is-secondary is-small';
      const labelSpan = document.createElement('span');
      labelSpan.textContent = '分享';
      nativeShareBtn.append(createShareActionIcon('share'), labelSpan);
      nativeShareBtn.addEventListener('click', async () => {
        const text = resolveShareText();
        if (state.disposed || !text) return;
        await sharePromptViaSystem(text);
      });
      externalShareBar.appendChild(nativeShareBtn);
    }
    externalShareBar.setAttribute('data-count', String(externalShareBar.childElementCount));
    externalShareBar.hidden = externalShareBar.childElementCount === 0;
    syncButtons();
  }
  renderExternalShareButtons();
  if (typeof window !== 'undefined') {
    window.addEventListener(EXTERNAL_AI_JUMP_CHANGED_EVENT, renderExternalShareButtons, state.listenerOptions);
  }

  syncButtons();

  return { deliveryCopyBtn, dockCopyBtn, externalShareBar, syncButtons, cancelFeedback, clearPreview };
}
