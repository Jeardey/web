const button = document.querySelector('#copy-badge');
const snippet = document.querySelector('#badge-html');
const status = document.querySelector('#copy-status');

button.hidden = false;
button.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(snippet.value);
    snippet.hidden = true;
    status.textContent = 'Copied!';
  } catch {
    snippet.hidden = false;
    snippet.focus();
    snippet.select();
    status.textContent = 'Press Ctrl+C or use your device’s Copy command.';
  }
});
