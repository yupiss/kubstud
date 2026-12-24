let installPrompt;
let installed = false;

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  installed = true;
  installPrompt = null;
  document.getElementById('pwa-install')?.close();
});

export const offlineReady = new Promise(resolve => {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return resolve(false);
  const workers = navigator.serviceWorker;
  const timer = setTimeout(finish, 3000);
  function finish() {
    clearTimeout(timer);
    workers.removeEventListener('controllerchange', finish);
    resolve(Boolean(workers.controller));
  }
  workers.addEventListener('controllerchange', finish);
  workers.register('/sw.js').catch(error => {
    console.warn('Офлайн-режим КубСтуд недоступен:', error);
    finish();
  });
  if (workers.controller) finish();
});

function instructions(message) {
  let dialog = document.getElementById('pwa-install');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'pwa-install';
    dialog.setAttribute('aria-labelledby', 'pwa-title');
    const title = document.createElement('h2');
    title.id = 'pwa-title';
    title.textContent = 'Установка КубСтуд';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'link';
    close.textContent = 'Понятно';
    close.addEventListener('click', () => dialog.close());
    dialog.append(title, document.createElement('p'), close);
    document.body.append(dialog);
  }
  dialog.querySelector('p').textContent = message;
  if (!dialog.open) dialog.showModal();
}

export async function installApp() {
  if (installed || navigator.standalone || window.matchMedia('(display-mode: standalone)').matches) {
    return instructions('КубСтуд уже установлен на этом устройстве.');
  }
  if (!window.isSecureContext) {
    return instructions('Для установки откройте КубСтуд по защищённому адресу HTTPS.');
  }
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = null;
    try {
      await prompt.prompt();
      await prompt.userChoice;
      return;
    } catch {

    }
  }
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    instructions('Откройте КубСтуд в Safari. Нажмите «Поделиться» → «На экран „Домой“» → «Добавить».');
  } else if (/Android/.test(ua)) {
    instructions('В меню браузера выберите «Установить приложение» или «Добавить на главный экран» и подтвердите установку.');
  } else if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome/.test(ua)) {
    instructions('В Safari выберите «Файл» → «Добавить в Dock». Если такого пункта нет, откройте сайт в Chrome или Edge.');
  } else {
    instructions('В Chrome или Edge нажмите значок установки в адресной строке или выберите установку приложения в меню браузера. Если пункта нет, проверьте, не установлен ли уже КубСтуд.');
  }
}
