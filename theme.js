const root = document.documentElement;
const themeKey = 'jeardey-theme';
const themes = ['system', 'light', 'dark'];
let mode = 'dark';

try {
  const saved = localStorage.getItem(themeKey);
  if (themes.includes(saved)) mode = saved;
} catch {
  // The current page can still change themes when storage is unavailable.
}

function applyTheme(theme) {
  if (theme === 'system') {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = theme;
  }
}

applyTheme(mode);

document.addEventListener('DOMContentLoaded', () => {
  const select = document.querySelector('#theme');
  select.value = mode;
  select.addEventListener('change', () => {
    applyTheme(select.value);
    try {
      localStorage.setItem(themeKey, select.value);
    } catch {
      // The selected theme remains active until the page closes.
    }
  });
  document.querySelector('#theme-control').hidden = false;
});

