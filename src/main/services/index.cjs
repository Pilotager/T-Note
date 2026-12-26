'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startServer } = require('./http.cjs');
const { syncLibrary, serviceURL, atomicFile, resetSyncCheckpoint, diagnoseEndpoints } = require('./sync.cjs');
const { runAI } = require('./ai.cjs');
const { fetchGithubSnippet } = require('./github-snippet.cjs');
const { fetchPageTitle } = require('./page-title.cjs');
const { listPlugins, importPlugin, resolveThemeAppearance } = require('./plugins.cjs');

const defaults = {
  couchURL: '',
  couchUser: '',
  autoSync: false,
  mcpEnabled: false,
  mcpWritable: false,
  mcpPort: 19845,
  aiProvider: 'compatible',
  aiURL: 'https://api.openai.com/v1',
  aiModel: '',
  aiEnabled: false,
  backupDirectory: '',
  autoBackup: false,
  disabledPlugins: [],
};
const secretNames = ['couchPassword', 'syncKey', 'aiKey', 'githubToken'];

function createServices({
  library,
  userDir,
  profileName = 'T-Note',
  onChange = () => {},
  safeStorage,
  chooseDirectory,
  shell,
  fetcher = fetch,
}) {
  if (!library || !userDir) throw Error('A library and a user data directory are required.');
  fs.mkdirSync(userDir, { recursive: true });
  const file = path.join(userDir, 'desktop-services.json');
  const mcpTokenFile = path.join(userDir, 'mcp-token');
  const pluginDir = path.join(userDir, 'plugins');
  fs.mkdirSync(pluginDir, { recursive: true });
  const stored = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  let config = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (Object.hasOwn(stored.config || {}, key)) config[key] = stored.config[key];
  }
  let sealed = { ...stored.sealed };
  let server = null;
  let syncJob = null;
  let lastSync = stored.lastSync || 0;
  let lastBackup = 0;
  const checkpoint = path.join(userDir, 'backup-checkpoint.json');
  let savedBackup;
  try {
    savedBackup = JSON.parse(fs.readFileSync(checkpoint, 'utf8'));
  } catch {}
  let backupError = '';
  let timer;
  let lastError = '';
  let activity = [];
  let writes = Promise.resolve();
  let closed = false;
  let syncEpoch = 0;
  const sessionSecrets = {};

  function readSecret(k) {
    if (Object.hasOwn(sessionSecrets, k)) return sessionSecrets[k];
    if (!sealed[k]) return '';
    if (!safeStorage?.isEncryptionAvailable()) throw Error('macOS credential storage is unavailable.');
    return safeStorage.decryptString(Buffer.from(sealed[k], 'base64'));
  }

  function seal(k, value) {
    if (typeof value !== 'string') throw Error('Invalid credential.');
    if (!value) {
      delete sealed[k];
      delete sessionSecrets[k];
      return;
    }
    if (!safeStorage?.isEncryptionAvailable())
      throw Error('macOS credential storage is unavailable. The secret was not saved.');
    sealed[k] = safeStorage.encryptString(value).toString('base64');
    sessionSecrets[k] = value;
  }

  function readMcpToken() {
    if (sessionSecrets.mcpToken) return sessionSecrets.mcpToken;
    try {
      const value = fs.readFileSync(mcpTokenFile, 'utf8').trim();
      if (value) {
        sessionSecrets.mcpToken = value;
        return value;
      }
    } catch {}
    return '';
  }

  function writeMcpToken(value) {
    if (typeof value !== 'string' || !value.trim()) throw Error('Invalid MCP token.');
    const token = value.trim();
    const tmp = mcpTokenFile + '.tmp.' + process.pid + '.' + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(tmp, token + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, mcpTokenFile);
    sessionSecrets.mcpToken = token;
    if (Object.hasOwn(sealed, 'mcpToken')) {
      delete sealed.mcpToken;
      persist();
    }
    return token;
  }

  function persist() {
    atomicFile(file, { config, sealed, lastSync });
  }

  function state() {
    return {
      ...config,
      ...Object.fromEntries(secretNames.map((k) => [k + 'Set', Boolean(sealed[k])])),
      mcpRunning: !!server,
      mcpSessions: server?.sessions() || [],
      mcpAddress: server ? 'http://127.0.0.1:' + server.port + '/mcp' : '',
      lastSync,
      syncing: Boolean(syncJob),
      lastBackup,
      lastError: backupError || lastError,
      activity: activity.slice(),
    };
  }

  function changed(event) {
    if (!closed) onChange(event);
  }

  function noteActivity(action, id, client, detail) {
    const event = {
      type: 'agent',
      eventId: crypto.randomUUID(),
      action,
      id,
      client,
      time: Date.now(),
      ...detail,
    };
    activity = [event, ...activity].slice(0, 100);
    changed(event);
  }

  async function restartServer() {
    if (server) {
      await server.close();
      server = null;
    }
    if (closed || !config.mcpEnabled) return;
    const token = readMcpToken() || writeMcpToken(crypto.randomBytes(32).toString('base64url'));
    server = await startServer({
      library,
      port: config.mcpPort,
      token,
      writable: () => config.mcpWritable,
      onChange: changed,
      onActivity: noteActivity,
    });
  }

  function serial(fn) {
    const run = writes.then(fn, fn);
    writes = run.catch(() => {});
    return run;
  }

  async function configure(p) {
    if (!p || typeof p !== 'object') throw Error('Invalid settings.');
    const before = config;
    const oldSealed = { ...sealed };
    const oldSecrets = { ...sessionSecrets };
    const next = { ...config };
    for (const [k, v] of Object.entries(p)) {
      if (secretNames.includes(k)) continue;
      if (!Object.hasOwn(defaults, k)) throw Error('Unknown preference ' + k);
      if (k === 'mcpPort') {
        if (!Number.isInteger(v) || v < 1024 || v > 65535)
          throw Error('Port must be between 1024 and 65535.');
      } else if (k === 'disabledPlugins') {
        if (!Array.isArray(v) || v.some((s) => typeof s !== 'string')) throw Error('Invalid plugin list.');
      } else if (typeof v !== typeof defaults[k]) throw Error('Invalid preference ' + k);
      if (['couchURL', 'aiURL'].includes(k) && v) serviceURL(v);
      if (k === 'aiProvider' && !['compatible', 'anthropic'].includes(v))
        throw Error('Unsupported AI provider.');
      if (k === 'backupDirectory' && v && (!path.isAbsolute(v) || !fs.statSync(v).isDirectory()))
        throw Error('Choose an existing backup folder.');
      next[k] = v;
    }
    if (syncJob && ['couchURL', 'couchUser', 'couchPassword', 'syncKey'].some((k) => Object.hasOwn(p, k)))
      throw Error('Wait for the current sync to finish before changing its connection.');
    const serverChanged =
      (next.mcpEnabled && !server) || ['mcpPort', 'mcpEnabled'].some((k) => next[k] !== before[k]);
    try {
      for (const [urlKey, secretKey] of [
        ['aiURL', 'aiKey'],
        ['couchURL', 'couchPassword'],
      ]) {
        if (
          before[urlKey] &&
          next[urlKey] &&
          new URL(before[urlKey]).origin !== new URL(next[urlKey]).origin &&
          !Object.hasOwn(p, secretKey)
        )
          seal(secretKey, '');
      }
      for (const k of secretNames) if (Object.hasOwn(p, k)) seal(k, p[k]);
      config = next;
      if (serverChanged) await restartServer();
      if (next.autoSync && !next.couchURL) throw Error('Enter your CouchDB database URL first.');
      if (next.autoBackup && !next.backupDirectory) throw Error('Select a backup folder first.');
      persist();
      syncEpoch = 0;
      lastError = '';
      changed({ type: 'settings' });
      return state();
    } catch (e) {
      config = before;
      sealed = oldSealed;
      for (const k of Object.keys(sessionSecrets)) delete sessionSecrets[k];
      Object.assign(sessionSecrets, oldSecrets);
      if (serverChanged) await restartServer().catch(() => {});
      persist();
      throw e;
    }
  }

  async function runSync() {
    if (syncJob) return syncJob;
    if (!config.couchURL) throw Error('Configure a CouchDB database before syncing.');
    syncEpoch = Date.now();
    const opts = {
      library,
      settings: { ...config },
      secrets: { syncKey: readSecret('syncKey'), couchPassword: readSecret('couchPassword') },
      directory: userDir,
      fetcher,
    };
    syncJob = syncLibrary(opts)
      .then((result) => {
        lastSync = result.time;
        lastError = '';
        persist();
        return result;
      })
      .catch((error) => {
        lastError = error.message;
        throw error;
      })
      .finally(() => {
        syncJob = null;
        changed({ type: 'sync', time: lastSync });
      });
    changed({ type: 'sync', time: lastSync });
    return syncJob;
  }

  let backupJob;
  function stamp(file) {
    const s = fs.statSync(file, { throwIfNoEntry: false });
    return s?.isFile() ? [s.ino, s.size, s.mtimeMs, s.ctimeMs].join(':') : '';
  }
  async function backup() {
    if (backupJob) {
      await backupJob;
      return backup();
    }
    if (!config.backupDirectory) throw Error('Choose a backup folder first.');
    const target = path.join(config.backupDirectory, 'T-Note-backup.json');
    if (
      savedBackup?.target === target &&
      savedBackup.token === library.backupToken() &&
      savedBackup.stamp &&
      savedBackup.stamp === stamp(target) &&
      savedBackup.history &&
      savedBackup.history === stamp(savedBackup.manifest) &&
      fs.existsSync(path.join(path.dirname(savedBackup.manifest), 'objects'))
    ) {
      lastBackup = savedBackup.time;
      backupError = '';
      return { path: target, time: lastBackup };
    }
    const { Worker } = require('node:worker_threads');
    backupJob = new Promise((resolve, reject) => {
      const worker = new Worker(path.join(__dirname, 'backup-worker.cjs'), {
        workerData: {
          userDir,
          profileName,
          target,
        },
        execArgv: [],
      });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', (code) => reject(Error('Backup worker stopped (' + code + ')')));
    });
    try {
      const { token, manifest } = await backupJob;
      const saved = {
        target,
        manifest,
        token,
        time: Date.now(),
        stamp: stamp(target),
        history: stamp(manifest),
      };
      atomicFile(checkpoint, saved);
      savedBackup = saved;
      lastBackup = saved.time;
      if (backupError) {
        backupError = '';
        changed({ type: 'settings' });
      }
      return { path: target, time: lastBackup };
    } finally {
      backupJob = null;
    }
  }

  async function folder(title) {
    const result = chooseDirectory
      ? await chooseDirectory(title)
      : await require('electron').dialog.showOpenDialog({
          title,
          properties: ['openDirectory', 'createDirectory'],
        });
    return typeof result === 'string' ? result : Array.isArray(result) ? result[0] : result?.filePaths?.[0];
  }

  let pluginCache = null;
  let pluginCacheKey = '';
  const invalidatePlugins = () => {
    pluginCache = null;
    pluginCacheKey = '';
  };
  const plugins = (force = false) => {
    const key = (config.disabledPlugins || []).join('\0');
    if (!force && pluginCache && pluginCacheKey === key) return pluginCache;
    pluginCache = listPlugins(pluginDir, config.disabledPlugins);
    pluginCacheKey = key;
    return pluginCache;
  };

  async function call(name, p = {}) {
    if (closed) throw Error('Services are closed.');
    switch (name) {
      case 'settings:get':
        return state();
      case 'settings:set':
        return serial(() => configure(p));
      case 'sync:run':
      case 'sync:now':
        return runSync();
      case 'sync:fullResync':
        resetSyncCheckpoint(userDir, config.couchURL);
        return runSync();
      case 'sync:diagnose':
        return diagnoseEndpoints({
          settings: config,
          secrets: {
            couchPassword: readSecret('couchPassword'),
            aiKey: readSecret('aiKey'),
          },
          fetcher,
        });
      case 'ai:edit':
        return runAI({ action: 'edit', payload: p, config, readSecret, fetcher });
      case 'ai:suggest':
        return runAI({ action: 'suggest', payload: p, config, readSecret, fetcher });
      case 'github:snippet':
        return fetchGithubSnippet({ payload: p, readSecret, fetcher });
      case 'url:title':
        return fetchPageTitle({ payload: p, fetcher });
      case 'mcp:credentials':
        if (!server) throw Error('Start the local server first.');
        return { url: 'http://127.0.0.1:' + server.port + '/mcp', token: readMcpToken() };
      case 'mcp:test': {
        if (!server) throw Error('Start the local server first.');
        const endpoint = 'http://127.0.0.1:' + server.port + '/mcp';
        const token = readMcpToken();
        const startedAt = Date.now();
        let sessionId = '';
        const rpc = async (id, method, params = {}) => {
          const headers = {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          };
          if (sessionId) headers['mcp-session-id'] = sessionId;
          const res = await fetcher(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
          });
          if (!res.ok) throw Error('HTTP ' + res.status);
          const sid = res.headers?.get?.('mcp-session-id');
          if (sid) sessionId = sid;
          const payload = await res.json();
          if (payload.error) throw Error(payload.error.message || 'MCP error');
          return payload.result;
        };
        try {
          const init = await rpc(1, 'initialize', {
            protocolVersion: '2025-11-25',
            clientInfo: { name: 't-note-self-test', version: '1.0.0' },
          });
          const listed = await rpc(2, 'tools/list', {});
          const resources = await rpc(3, 'resources/list', {});
          return {
            ok: true,
            ms: Math.max(1, Date.now() - startedAt),
            protocolVersion: init?.protocolVersion || '',
            toolCount: (listed?.tools || []).length,
            tools: (listed?.tools || []).map((t) => t.name),
            resourceCount: (resources?.resources || []).length,
            writable: Boolean(config.mcpWritable),
          };
        } finally {
          if (sessionId) {
            await fetcher(endpoint, {
              method: 'DELETE',
              headers: { Authorization: 'Bearer ' + token, 'mcp-session-id': sessionId },
            }).catch(() => {});
          }
        }
      }
      case 'mcp:logs':
        return server ? server.logs() : [];
      case 'mcp:clearLogs':
        server?.clearLogs();
        return [];
      case 'mcp:rotate':
        return serial(async () => {
          writeMcpToken(crypto.randomBytes(32).toString('base64url'));
          await restartServer();
          return state();
        });
      case 'backup:choose': {
        const dir = await folder('Select a folder for continuous backups');
        return dir ? serial(() => configure({ backupDirectory: dir })) : state();
      }
      case 'backup:run':
        return backup();
      case 'plugins:list':
        return plugins(false);
      case 'plugins:reload':
        return plugins(true);
      case 'plugins:install':
        return serial(async () => {
          const res = await importPlugin({
            pluginDir,
            disabledPlugins: config.disabledPlugins,
            chooseFolder: folder,
            onChanged: changed,
          });
          invalidatePlugins();
          return res;
        });
      case 'plugins:toggle':
        return serial(async () => {
          if (!plugins().some((x) => x.id === p.id)) throw Error('Plugin not found.');
          const ids = new Set(config.disabledPlugins);
          p.enabled ? ids.delete(p.id) : ids.add(p.id);
          await configure({ disabledPlugins: [...ids] });
          return plugins(true);
        });
      case 'plugins:folder':
        return shell?.openPath(pluginDir);
      default:
        throw Error('Unknown desktop service: ' + name);
    }
  }

  function start() {
    if (timer || closed) return;
    serial(restartServer).catch((e) => {
      lastError = e.message;
    });
    timer = setInterval(() => {
      if (config.autoBackup && !backupJob)
        backup().catch((e) => {
          backupError = e.message;
          changed({ type: 'settings' });
        });
      if (config.autoSync && Date.now() - syncEpoch > 55000) runSync().catch(() => {});
    }, 10000);
    timer.unref();
  }

  async function close() {
    closed = true;
    if (timer) clearInterval(timer);
    await writes;
    await backupJob?.catch(() => {});
    if (server) {
      await server.close();
      server = null;
    }
    await syncJob?.catch(() => {});
  }

  function themeAppearance(id) {
    if (!id || id === 'kanagawa' || id === 'dark') return 'dark';
    if (id === 'light') return 'light';
    if (id === 'system') return 'system';
    return resolveThemeAppearance(id, plugins());
  }

  return { call, start, close, themeAppearance };
}

module.exports = { createServices };
