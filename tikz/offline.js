/* The editor still works when browser policy disables service workers or cache storage. */
(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  let connecting, usedCompiler = false;
  async function register() {
    const registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    if (registration.active) return registration;
    const worker = registration.installing || registration.waiting;
    if (!worker) return null;
    // The browser's ready promise stays pending if a first install fails. Watch
    // this specific attempt so a transient transfer failure can be retried.
    return new Promise(resolve => {
      function changed() {
        if (worker.state !== 'activated' && worker.state !== 'redundant') return;
        worker.removeEventListener('statechange', changed);
        resolve(worker.state === 'activated' ? registration : null);
      }
      worker.addEventListener('statechange', changed);
      changed();
    });
  }
  function connect() {
    if (!connecting) connecting = (async () => {
      for (const delay of [0, 1000, 4000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        const registration = await register().catch(() => null);
        if (registration) return registration;
      }
      connecting = undefined;
      return null;
    })();
    return connecting;
  }
  function warm() {
    connect().then(registration => {
      if (usedCompiler) registration?.active?.postMessage('cache-compiler');
    });
  }
  warm();
  window.addEventListener('online', warm);
  let lastUpdateCheck = Date.now();
  function checkForUpdate() {
    if (document.hidden || Date.now() - lastUpdateCheck < 60_000) return;
    lastUpdateCheck = Date.now();
    connect().then(registration => registration?.update()).catch(() => {});
  }
  document.addEventListener('visibilitychange', checkForUpdate);
  window.addEventListener('online', checkForUpdate);
  let controller = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const previous = controller;
    controller = navigator.serviceWorker.controller;
    if (!previous || !controller || document.getElementById('open-updated-studio')) return;
    // An open dialog or an uncommitted drag may still be in progress. A fresh
    // tab can use the new code without disturbing the current editing session.
    const link = document.createElement('a');
    link.id = 'open-updated-studio';
    link.href = './';
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Open updated editor';
    document.querySelector('.save-status')?.append(link);
  });
  window.tikzOffline = {
    compilerUsed() {
      // The worker shares in-flight warmups and can retry a failed download
      // after the next successful compile.
      usedCompiler = true;
      warm();
    }
  };
})();
