(() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  function setting(key, value) {
    try {
      if (value) localStorage.setItem(`kubstud.${key}`, value);
      return localStorage.getItem(`kubstud.${key}`);
    } catch { return value; }
  }
  let theme = setting('theme') || 'system';
  let density = setting('density') || 'normal';
  function apply() {
    root.dataset.theme = theme === 'system' ? (system.matches ? 'dark' : 'light') : theme;
    root.dataset.density = density;
    root.dataset.preference = theme;
    const dark = root.dataset.theme === 'dark';
    for (const button of document.querySelectorAll('[data-theme-toggle]')) {
      const label = dark ? 'Светлая тема' : 'Тёмная тема';
      button.ariaLabel = button.title = label;
      button.innerHTML = `<svg class="icon" aria-hidden="true"><use href="/icons.svg#${dark ? 'sun' : 'moon'}"/></svg><span>${label}</span>`;
    }
    for (const button of document.querySelectorAll('[data-theme-choice], [data-size]')) {
      button.ariaPressed = String(button.dataset.themeChoice === theme || button.dataset.size === density);
    }
  }
  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', apply);
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-theme-toggle], [data-theme-choice], [data-size]');
    if (!button) return;
    if (button.dataset.size) density = setting('density', button.dataset.size);
    else theme = setting('theme', button.dataset.themeChoice || (root.dataset.theme === 'dark' ? 'light' : 'dark'));
    apply();
  });
})();
