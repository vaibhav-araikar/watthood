// Keep this notice independent of the React tree. A failed lazy route can
// unmount that tree. Never read fields, display error text or replay actions.
const noticeId = 'wh-page-recovery';
const assetPath = /^\/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.(?:js|css)$/;

export function isPageAsset(value, origin) {
  if (typeof value !== 'string' || value.length > 512 || !origin) return false;
  if (!value.startsWith('/assets/') && !value.startsWith(origin + '/assets/')) return false;
  try {
    const url = new URL(value, origin);
    return url.origin === origin && assetPath.test(url.pathname) &&
      (value === url.pathname || value === origin + url.pathname);
  } catch {
    return false;
  }
}

export function missingImport(payload, origin) {
  const text = typeof payload === 'string' ? payload : payload?.message;
  if (typeof text !== 'string' || text.length > 1024) return false;
  // The Vite event can also carry an exception from module evaluation.
  // Only a recognized transport failure for a local app asset qualifies.
  const match = text.match(/^(?:Failed to fetch dynamically imported module:|error loading dynamically imported module:?|Unable to preload CSS for|Importing a module script failed:)\s+(\S+)$/i);
  return !!match && isPageAsset(match[1], origin);
}

// A failing route can leave the layout wider than the visible screen.
// Fixed positioning uses layout coordinates. Include the visual offset
// when the user has zoomed or panned within that layout.
function followViewport(win, dialog) {
  const view = win.visualViewport;
  if (!view) return () => {};

  function update() {
    const {width, height, offsetLeft, offsetTop} = view;
    if (![width, height, offsetLeft, offsetTop].every(Number.isFinite) ||
        width <= 0 || height <= 0) return;
    dialog.style.setProperty('--wh-recovery-w', width + 'px');
    dialog.style.setProperty('--wh-recovery-h', height + 'px');
    dialog.style.setProperty('--wh-recovery-x', (offsetLeft + width / 2) + 'px');
    dialog.style.setProperty('--wh-recovery-y', (offsetTop + height / 2) + 'px');
  }

  update();
  view.addEventListener('resize', update);
  view.addEventListener('scroll', update);
  win.addEventListener('resize', update);
  return () => {
    view.removeEventListener('resize', update);
    view.removeEventListener('scroll', update);
    win.removeEventListener('resize', update);
  };
}

export function installPageRecovery(win) {
  let disposeDialog;
  const doc = win.document;
  function show() {
    if (!doc.body || doc.getElementById(noticeId)) return;
    const dialog = doc.createElement('dialog');
    if (typeof dialog.showModal !== 'function') return;
    dialog.id = noticeId;
    dialog.setAttribute('aria-labelledby', noticeId + '-title');
    dialog.setAttribute('aria-describedby', noticeId + '-detail');

    const title = doc.createElement('h2');
    title.id = noticeId + '-title';
    title.textContent = 'Part of this page couldn’t load';
    const detail = doc.createElement('p');
    detail.id = noticeId + '-detail';
    detail.textContent = 'Check your connection and reload when you’re ready. Reloading may clear unsaved changes.';
    const actions = doc.createElement('div');
    const stay = doc.createElement('button');
    const reload = doc.createElement('button');
    stay.type = reload.type = 'button';
    stay.autofocus = true;
    stay.textContent = 'Stay here';
    reload.textContent = 'Reload page';
    stay.addEventListener('click', () => dialog.close());
    reload.addEventListener('click', event => {
      if (!event.isTrusted || !dialog.open || reload.disabled) return;
      reload.disabled = true;
      dialog.close();
      win.location.reload();
    });
    actions.append(stay, reload);
    dialog.append(title, detail, actions);
    doc.body.append(dialog);
    const stopTracking = followViewport(win, dialog);
    function clear() {
      stopTracking();
      dialog.remove();
      if (disposeDialog === clear) disposeDialog = undefined;
    }
    disposeDialog = clear;
    dialog.addEventListener('close', clear, {once: true});
    try { dialog.showModal(); } catch { clear(); }
  }

  // Leave normal error propagation and existing error boundaries intact.
  function onPreload(event) {
    if (missingImport(event.payload, win.location.origin)) show();
  }
  function onResource(event) {
    const el = event.target;
    if (el?.tagName === 'LINK' && el.rel === 'stylesheet' &&
        isPageAsset(el.href, win.location.origin) && el.href.endsWith('.css')) show();
    if (el?.tagName === 'SCRIPT' && el.type === 'module' &&
        isPageAsset(el.src, win.location.origin) && el.src.endsWith('.js')) show();
  }
  win.addEventListener('vite:preloadError', onPreload);
  win.addEventListener('error', onResource, true);
  return () => {
    win.removeEventListener('vite:preloadError', onPreload);
    win.removeEventListener('error', onResource, true);
    disposeDialog?.();
  };
}

if (typeof window !== 'undefined') {
  const remove = installPageRecovery(window);
  if (import.meta.hot) import.meta.hot.dispose(remove);
}
