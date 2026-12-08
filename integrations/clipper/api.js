export async function configuration() {
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  return chrome.storage.local.get({ port: 19845, token: '', lastBook: 'inbox' });
}

export async function request(config, pathname, { method = 'GET', data } = {}) {
  const port = Number(config.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !config.token)
    throw new Error('Open Connection and enter your local API port and token.');
  const response = await fetch('http://127.0.0.1:' + port + pathname, {
    method,
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    headers: {
      authorization: 'Bearer ' + config.token,
      ...(data ? { 'content-type': 'application/json' } : {}),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  }).catch(() => {
    throw new Error('T-Note is unreachable. Open T-Note and check the local API connection.');
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'HTTP ' + response.status);
  return result;
}
