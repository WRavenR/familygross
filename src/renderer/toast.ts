let hideTimer: number | undefined;

export function showToast(message: string, kind: 'error' | 'ok' = 'error'): void {
  const node = document.getElementById('toast');
  if (!node) return;
  node.textContent = message;
  node.dataset.kind = kind;
  node.hidden = false;
  if (hideTimer !== undefined) window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    node.hidden = true;
    hideTimer = undefined;
  }, 4500);
}
