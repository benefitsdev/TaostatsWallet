// Register Service Worker and manage PWA install lifecycle
(function() {
  // Check if running in standalone mode (installed PWA)
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true ||
    document.referrer.includes('android-app://');

  window.isPWAInstalled = isStandalone;

  // If already running as installed standalone PWA and on the landing /index.html, immediately launch start.html!
  if (isStandalone) {
    const path = window.location.pathname;
    if (path === '/' || path === '/index.html' || path === '') {
      window.location.replace('/start.html');
      return;
    }
  }

  // Register service worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js')
        .then((reg) => {
          console.log('[PWA] Service Worker registered with scope:', reg.scope);
        })
        .catch((err) => {
          console.warn('[PWA] Service Worker registration failed:', err);
        });
    });
  }

  // Listen for beforeinstallprompt
  window.deferredPWAInstallPrompt = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    // Prevent the default browser mini-infobar
    e.preventDefault();
    // Stash the event so it can be triggered later
    window.deferredPWAInstallPrompt = e;
    window.dispatchEvent(new CustomEvent('pwa:caninstall', { detail: { prompt: e } }));
  });

  window.addEventListener('appinstalled', (evt) => {
    console.log('[PWA] Taostats Wallet was successfully installed!');
    window.isPWAInstalled = true;
    window.deferredPWAInstallPrompt = null;
    window.dispatchEvent(new CustomEvent('pwa:installed'));
    // Redirect to start.html after install if currently on index
    const path = window.location.pathname;
    if (path === '/' || path === '/index.html' || path === '') {
      setTimeout(() => {
        window.location.href = '/start.html';
      }, 800);
    }
  });

  // Global helper function to trigger installation
  window.triggerPWAInstall = async function() {
    if (!window.deferredPWAInstallPrompt) {
      return false;
    }
    const promptEvent = window.deferredPWAInstallPrompt;
    promptEvent.prompt();
    const result = await promptEvent.userChoice;
    window.deferredPWAInstallPrompt = null;
    if (result.outcome === 'accepted') {
      window.isPWAInstalled = true;
      return true;
    }
    return false;
  };
})();
