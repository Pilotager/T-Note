import { msg, errorText } from './i18n.js';
import { configuration, request } from './api.js';
const form = document.querySelector('form'),
  port = document.getElementById('port'),
  token = document.getElementById('token'),
  message = document.getElementById('message');
const config = await configuration();
port.value = config.port;
token.value = config.token;
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const next = { port: Number(port.value), token: token.value.trim() };
  try {
    await request(next, '/notebooks');
    await chrome.storage.local.set(next);
    message.textContent = msg('savedConnection');
  } catch (err) {
    message.textContent = errorText(err.message);
  }
});
