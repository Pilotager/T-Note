import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, FolderOpen, PlugZap, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { fold } from '../../../lib/bridge';
import { emitPluginsChanged } from '../../../lib/events';
import { getLocale, tr } from '../../../lib/locale';
import { Field, Section, Toggle } from '../primitives';

export function SyncTab({ settings, busy, value, write, input, saveButton, run, service, setSettings }) {
  const [diag, setDiag] = useState(null);
  return (
    <>
      <Section id="sync" title="CouchDB">
        <p>
          {tr(
            'Connect to the same CouchDB database from each Mac. T-Note encrypts the synchronized library with your passphrase.',
          )}
        </p>
        {input('couchURL', 'Database URL', { placeholder: 'https://server.example/notes' })}
        {input('couchUser', 'Username')}
        {input('couchPassword', 'Password', { type: 'password', secret: true })}
        {input('syncKey', 'Sync passphrase', {
          type: 'password',
          secret: true,
          hint: 'Use the same passphrase on each device.',
        })}
        <Field title={tr('Sync automatically')} hint={tr('Check for changes about once a minute.')}>
          <Toggle
            text={tr('Sync automatically')}
            value={value('autoSync')}
            change={(v) => run(() => write({ autoSync: v }))}
          />
        </Field>
        {saveButton(['couchPassword', 'syncKey'])}
      </Section>
      <Section title={tr('Sync status')}>
        <Field title={tr('Last successful sync')}>
          <span>
            {settings.lastSync
              ? new Date(settings.lastSync).toLocaleString(getLocale())
              : tr('Not synced yet')}
          </span>
        </Field>
        <div className="fp-actions">
          <button
            disabled={busy}
            onClick={() =>
              run(
                async () => {
                  const r = await service('sync:run');
                  setSettings(await service('settings:get'));
                  return r;
                },
                (r) => tr('Synchronized {n} notes.', { n: r.notes }),
              )
            }
          >
            {tr('Sync now')}
          </button>
          <button
            disabled={busy || !settings.couchURL}
            onClick={() =>
              run(
                async () => {
                  const r = await service('sync:fullResync');
                  setSettings(await service('settings:get'));
                  return r;
                },
                (r) => tr('Synchronized {n} notes.', { n: r.notes }),
              )
            }
          >
            {tr('Resync from Scratch')}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const res = await service('sync:diagnose');
                setDiag(res);
                return res;
              })
            }
          >
            {tr('Diagnose Connection')}
          </button>
        </div>
        {Array.isArray(diag) && (
          <div className="fp-diag-list" role="region" aria-label={tr('Network diagnosis')}>
            {diag.length ? (
              diag.map((item) => (
                <div key={item.name} className={'fp-diag-row ' + (item.ok ? 'ok' : 'err')}>
                  <strong>{tr(item.name)}</strong>
                  <span>{item.detail}</span>
                  <small>{item.ms} ms</small>
                </div>
              ))
            ) : (
              <p className="fp-path">{tr('No remote endpoints configured.')}</p>
            )}
          </div>
        )}
      </Section>
    </>
  );
}

function formatBytes(bytes = 0) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}

export function BackupTab({ settings, busy, run, service, write, setSettings, onAction }) {
  const [attachments, setAttachments] = useState(null);
  const loadAttachments = useCallback(async () => {
    try {
      const res = await fold.command('attachment.list', {
        captureDraft: localStorage.getItem('t-note-capture-v1'),
      });
      setAttachments(res);
    } catch {
      setAttachments(null);
    }
  }, []);

  useEffect(() => {
    void loadAttachments();
  }, [loadAttachments]);

  return (
    <>
      <Section id="backup" title={tr('Continuous backup')}>
        <Field title={tr('Backup folder')} hint={tr('Saves notes, attachments, tags and revision history.')}>
          <button
            disabled={busy}
            onClick={() => run(async () => setSettings(await service('backup:choose')))}
          >
            <FolderOpen size={14} /> {tr('Choose folder…')}
          </button>
        </Field>
        {settings.backupDirectory && <p className="fp-path">{settings.backupDirectory}</p>}
        <Field title={tr('Continuous backup')}>
          <Toggle
            text={tr('Continuous backup')}
            value={settings.autoBackup}
            change={(v) => run(() => write({ autoBackup: v }))}
          />
        </Field>
        <div className="fp-actions">
          <button
            disabled={busy || !settings.backupDirectory}
            onClick={() =>
              run(
                () => service('backup:run'),
                (r) => tr('Saved {path}', { path: r.path }),
              )
            }
          >
            {tr('Back up now')}
          </button>
        </div>
      </Section>
      <Section title={tr('Library snapshots')}>
        <div className="fp-actions">
          <button onClick={() => onAction?.('backup')}>{tr('Save backup as…')}</button>
          <button onClick={() => onAction?.('restoreBackup')}>{tr('Restore from backup…')}</button>
        </div>
      </Section>
      <Section id="attachments" title={tr('Attachments & Storage')}>
        <Field
          title={tr('Stored attachments')}
          hint={tr('Unused attachments are not referenced by any note or revision.')}
        >
          <span className="fp-attach-summary">
            {attachments
              ? tr('{count} files ({size}) · {orphans} unused ({orphanSize})', {
                  count: attachments.totalCount,
                  size: formatBytes(attachments.totalBytes),
                  orphans: attachments.orphanCount,
                  orphanSize: formatBytes(attachments.orphanBytes),
                })
              : tr('Loading…')}
          </span>
        </Field>
        <div className="fp-actions">
          <button
            disabled={busy || !attachments || attachments.orphanCount === 0}
            onClick={() =>
              run(
                async () => {
                  const res = await fold.command('attachment.pruneOrphans', {
                    captureDraft: localStorage.getItem('t-note-capture-v1'),
                  });
                  await loadAttachments();
                  return res;
                },
                (r) =>
                  tr('Removed {count} unused attachments ({size} freed).', {
                    count: r.deletedCount,
                    size: formatBytes(r.freedBytes),
                  }),
              )
            }
          >
            <Trash2 size={14} /> {tr('Clean Up Unused Attachments')}
          </button>
          <button disabled={busy} onClick={() => void loadAttachments()}>
            <RefreshCw size={14} /> {tr('Refresh')}
          </button>
        </div>
        {attachments?.items?.length > 0 && (
          <div className="fp-attach-list">
            {attachments.items.slice(0, 30).map((item) => (
              <div key={item.id} className={'fp-attach-row' + (item.orphan ? ' orphan' : '')}>
                <strong title={item.name}>{item.name}</strong>
                <span className="fp-attach-meta">
                  {item.orphan
                    ? tr('Unused')
                    : item.noteCount > 0
                      ? tr('{n} notes', { n: item.noteCount })
                      : tr('Revision only')}
                </span>
                <small>{formatBytes(item.size)}</small>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

export function LocalServerTab({ settings, input, run, service, write, copy, setSettings }) {
  return (
    <Section id="mcp" title={tr('MCP and local HTTP server')}>
      <div className="fp-mcp-steps">
        <div className="fp-mcp-step">
          <div className="fp-mcp-step-head">
            <span className="fp-step-num">1</span>
            <strong>{tr('Enable and configure')}</strong>
          </div>
          <Field
            title={tr('Enable local server')}
            hint={tr('Connect a desktop agent to the notes on this Mac.')}
          >
            <Toggle
              text={tr('Enable local server')}
              value={settings.mcpRunning}
              change={(v) => run(() => write({ mcpEnabled: v }))}
            />
          </Field>
          <Field
            title={tr('Allow agent writes')}
            hint={tr('Agents can create and update notes, notebooks and tags.')}
          >
            <Toggle
              text={tr('Allow agent writes')}
              value={settings.mcpWritable}
              change={(v) => run(() => write({ mcpWritable: v }))}
            />
          </Field>
          {input('mcpPort', 'Loopback port', { type: 'number', hint: 'Default 19845, auto-saved.' })}
        </div>

        {settings.mcpRunning && (
          <>
            <McpSetupWizard
              address={settings.mcpAddress}
              run={run}
              service={service}
              copy={copy}
              setSettings={setSettings}
            />
            <McpVerifyStep service={service} />
            <McpLogsPanel service={service} />
          </>
        )}
      </div>

      {settings.activity?.length > 0 && (
        <details className="fp-mcp-activity">
          <summary>{tr('Recent agent activity')}</summary>
          {settings.activity.slice(0, 8).map((a, i) => (
            <p key={i}>
              {tr(a.action)} · {new Date(a.time).toLocaleTimeString(getLocale())}
            </p>
          ))}
        </details>
      )}
    </Section>
  );
}

const MCP_CLIENTS = [
  ['claude-code', 'Claude Code'],
  ['cursor', 'Cursor'],
  ['claude-desktop', 'Claude Desktop'],
  ['codex', 'Codex'],
];

function buildMcpSnippet(client, url, token) {
  if (client === 'claude-code') {
    return `claude mcp add -s user --transport http t-note ${url} --header "Authorization: Bearer ${token}"`;
  }
  if (client === 'codex') {
    return `[mcp_servers.t-note]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${token}" }`;
  }
  return JSON.stringify(
    {
      mcpServers: {
        't-note': {
          type: 'http',
          url,
          headers: { Authorization: 'Bearer ' + token },
        },
      },
    },
    null,
    2,
  );
}

function McpSetupWizard({ address, run, service, copy, setSettings }) {
  const [client, setClient] = useState('claude-code');
  const preview = buildMcpSnippet(client, address, '<YOUR_TOKEN>');
  return (
    <div className="fp-mcp-step fp-mcp-wizard">
      <div className="fp-mcp-step-head">
        <span className="fp-step-num">2</span>
        <strong>{tr('Copy client configuration')}</strong>
        <code className="fp-mcp-addr">{address}</code>
      </div>
      <div className="fp-mcp-tabs" role="tablist" aria-label={tr('MCP client setup')}>
        {MCP_CLIENTS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={client === id}
            className={client === id ? 'active' : ''}
            onClick={() => setClient(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <pre className="fp-mcp-code">{preview}</pre>
      <div className="fp-actions">
        <button
          className="fp-primary"
          onClick={() =>
            run(async () => {
              const c = await service('mcp:credentials');
              await copy(buildMcpSnippet(client, c.url, c.token));
            }, 'Connection settings copied.')
          }
        >
          <Copy size={13} /> {tr('Copy connection')}
        </button>
        <button
          onClick={() =>
            run(async () => {
              const c = await service('mcp:credentials');
              await copy(c.token);
            }, 'API token copied.')
          }
        >
          {tr('Copy token')}
        </button>
        <button
          onClick={() => run(async () => setSettings(await service('mcp:rotate')), 'Access token replaced.')}
        >
          {tr('Rotate token')}
        </button>
      </div>
    </div>
  );
}

function McpVerifyStep({ service }) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);
  async function testConnection() {
    setTesting(true);
    try {
      const info = await service('mcp:test');
      setResult(info);
    } catch (e) {
      setResult({ ok: false, error: e.message || String(e) });
    } finally {
      setTesting(false);
    }
  }
  return (
    <div className="fp-mcp-step">
      <div className="fp-mcp-step-head">
        <span className="fp-step-num">3</span>
        <strong>{tr('Verify connection')}</strong>
        <button type="button" className="fp-mcp-test-btn" disabled={testing} onClick={testConnection}>
          <PlugZap size={13} /> {testing ? tr('Testing…') : tr('Test connection')}
        </button>
      </div>
      {result && (
        <div className={'fp-mcp-test-result ' + (result.ok ? 'ok' : 'err')} role="status">
          {result.ok ? (
            <>
              <div className="fp-mcp-test-summary">
                <CheckCircle2 size={14} />
                <span>
                  {tr('Connected · {tools} tools · {resources} resources · {ms} ms', {
                    tools: result.toolCount,
                    resources: result.resourceCount,
                    ms: result.ms,
                  })}
                </span>
              </div>
              <div className="fp-mcp-tool-chips">
                {(result.tools || []).map((name) => (
                  <code key={name}>{name}</code>
                ))}
              </div>
            </>
          ) : (
            <div className="fp-mcp-test-summary">
              <XCircle size={14} />
              <span>{result.error}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function McpLogsPanel({ service }) {
  const [logs, setLogs] = useState([]);
  async function refresh() {
    try {
      setLogs((await service('mcp:logs')) || []);
    } catch {}
  }
  useEffect(() => {
    refresh();
  }, []);
  return (
    <div className="fp-mcp-logs">
      <div className="fp-mcp-logs-head">
        <strong>{tr('Server logs')}</strong>
        <div>
          <button type="button" onClick={refresh}>
            <RefreshCw size={12} /> {tr('Refresh')}
          </button>
          <button
            type="button"
            onClick={async () => {
              await service('mcp:clearLogs');
              setLogs([]);
            }}
          >
            {tr('Clear')}
          </button>
        </div>
      </div>
      {logs.length ? (
        <div className="fp-mcp-log-list">
          {logs.slice(0, 30).map((entry) => (
            <div
              key={entry.id}
              className={'fp-mcp-log-row' + (entry.status >= 400 || entry.error ? ' err' : '')}
            >
              <time>{new Date(entry.time).toLocaleTimeString(getLocale())}</time>
              <span className="fp-log-status">{entry.status}</span>
              <code>
                {entry.method} {entry.path}
              </code>
              {entry.detail && <span className="fp-log-detail">{entry.detail}</span>}
              {entry.error && <span className="fp-log-err">{entry.error}</span>}
              <small>{entry.ms}ms</small>
            </div>
          ))}
        </div>
      ) : (
        <p className="fp-path">{tr('No requests logged yet.')}</p>
      )}
    </div>
  );
}

export function IntegrationsTab({ value, write, run, input, saveButton, prefs = {}, updatePrefs }) {
  const [presetInput, setPresetInput] = useState('');
  const customPresets = Array.isArray(prefs.aiPromptPresets) ? prefs.aiPromptPresets : [];
  function addPreset() {
    const clean = presetInput.trim();
    if (!clean || customPresets.includes(clean)) return;
    updatePrefs?.({ aiPromptPresets: [...customPresets, clean] });
    setPresetInput('');
  }
  return (
    <>
      <Section id="ai" title={tr('AI Integrations')} collapsible>
        <Field title={tr('Enable AI editing')}>
          <Toggle
            text={tr('Enable AI editing')}
            value={value('aiEnabled')}
            change={(v) => run(() => write({ aiEnabled: v }))}
          />
        </Field>
        {value('aiEnabled') && (
          <>
            <Field title={tr('Provider')}>
              <select
                value={value('aiProvider')}
                onChange={(e) => {
                  const provider = e.target.value;
                  run(() =>
                    write({
                      aiProvider: provider,
                      aiURL:
                        provider === 'anthropic'
                          ? 'https://api.anthropic.com/v1'
                          : 'https://api.openai.com/v1',
                      aiModel: '',
                    }),
                  );
                }}
              >
                <option value="compatible">OpenAI-compatible</option>
                <option value="anthropic">Anthropic</option>
              </select>
            </Field>
            {input('aiURL', 'API base URL')}
            {input('aiModel', 'Model ID', { placeholder: 'Installed or hosted model ID' })}
            {input('aiKey', 'API key', {
              type: 'password',
              secret: true,
              hint: 'Optional for a local model.',
            })}
            {saveButton(['aiKey'])}
            <div className="fp-preset-box">
              <strong>{tr('Custom AI prompt presets')}</strong>
              <div className="fp-preset-add">
                <input
                  type="text"
                  value={presetInput}
                  placeholder={tr('Add a reusable editing prompt…')}
                  onChange={(e) => setPresetInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addPreset();
                    }
                  }}
                />
                <button type="button" onClick={addPreset}>
                  {tr('Add')}
                </button>
              </div>
              {customPresets.length > 0 && (
                <div className="fp-preset-chips">
                  {customPresets.map((p) => (
                    <span key={p} className="fp-preset-chip">
                      {p}
                      <button
                        type="button"
                        aria-label={tr('Remove')}
                        onClick={() =>
                          updatePrefs?.({ aiPromptPresets: customPresets.filter((x) => x !== p) })
                        }
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </Section>
      <Section id="github" title="GitHub">
        <p>
          {tr(
            'Embed source lines from a repository. Add a personal access token to read private repositories.',
          )}
        </p>
        {input('githubToken', 'Personal access token', { type: 'password', secret: true })}
        {saveButton(['githubToken'])}
      </Section>
    </>
  );
}

export function PluginsTab({ plugins, setPlugins, busy, run, service }) {
  return (
    <Section id="plugins" title={tr('Installed plugins')}>
      <p>
        {tr(
          'Choose a folder containing a T-Note plugin or a theme package. Imported themes appear under Themes.',
        )}
      </p>
      {!plugins.length && <p>{tr('No local plugins installed.')}</p>}
      {plugins.map((p) => (
        <Field title={p.name + (p.entry ? ' · JS' : '')} hint={p.description} key={p.id}>
          <Toggle
            text={tr('Enable {name}', { name: p.name })}
            value={p.enabled}
            change={(v) =>
              run(async () => {
                setPlugins(await service('plugins:toggle', { id: p.id, enabled: v }));
                emitPluginsChanged();
              })
            }
          />
        </Field>
      ))}
      <div className="fp-actions">
        <button
          className={busy ? 'fp-plugin-progress' : undefined}
          disabled={busy}
          onClick={() =>
            run(async () => {
              await service('plugins:install');
              setPlugins(await service('plugins:list'));
              emitPluginsChanged();
            })
          }
        >
          {tr('Install from folder…')}
        </button>
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              await service('plugins:reload');
              setPlugins(await service('plugins:list'));
              emitPluginsChanged();
            }, 'Plugins reloaded.')
          }
        >
          <RefreshCw size={13} /> {tr('Reload plugins')}
        </button>
        <button onClick={() => run(() => service('plugins:folder'))}>{tr('Open plugins folder')}</button>
      </div>
    </Section>
  );
}
