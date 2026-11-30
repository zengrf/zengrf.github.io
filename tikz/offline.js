/* The editor still works when browser policy disables service workers or cache storage. */
(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const registration = navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .catch(() => null);
  window.tikzOffline = {
    compilerUsed() {
      // The worker shares in-flight warmups and can retry a failed download
      // after the next successful compile.
      registration.then(worker => worker?.active?.postMessage('cache-compiler'));
    }
  };
})();
