const activePlugins = new Map();
const slashCommands = new Map();
const runtimeCommands = new Map();
const markdownTransforms = new Map();
const styleNodes = new Map();

export function getPluginSlashCommands() {
  const out = [];
  for (const items of slashCommands.values()) out.push(...items);
  return out;
}

export function getPluginRuntimeCommands() {
  const out = [];
  for (const items of runtimeCommands.values()) out.push(...items);
  return out;
}

export function applyPluginMarkdownTransforms(html, context = {}) {
  let out = html;
  for (const fns of markdownTransforms.values()) {
    for (const fn of fns) {
      try {
        const next = fn(out, context);
        if (typeof next === 'string') out = next;
      } catch {
        /* Isolate misbehaving plugin transforms. */
      }
    }
  }
  return out;
}

function disposePlugin(id) {
  const entry = activePlugins.get(id);
  if (entry) {
    for (const fn of entry.disposers.reverse()) {
      try {
        fn();
      } catch {}
    }
    activePlugins.delete(id);
  }
  slashCommands.delete(id);
  runtimeCommands.delete(id);
  markdownTransforms.delete(id);
  const styles = styleNodes.get(id) || [];
  for (const node of styles) node.remove();
  styleNodes.delete(id);
}

export function syncPluginRuntime(plugins, host = {}) {
  const list = Array.isArray(plugins) ? plugins : [];
  const nextIds = new Set();
  for (const plugin of list) {
    if (!plugin.enabled || !plugin.script) continue;
    nextIds.add(plugin.id);
    const prev = activePlugins.get(plugin.id);
    if (prev && prev.script === plugin.script) continue;
    disposePlugin(plugin.id);
    const disposers = [];
    const pluginSlash = [];
    const pluginCmds = [];
    const pluginMd = [];
    const pluginStyles = [];
    slashCommands.set(plugin.id, pluginSlash);
    runtimeCommands.set(plugin.id, pluginCmds);
    markdownTransforms.set(plugin.id, pluginMd);
    styleNodes.set(plugin.id, pluginStyles);
    const api = {
      pluginId: plugin.id,
      registerSlashCommand(def) {
        if (def && typeof def.label === 'string' && typeof def.insert === 'string') {
          pluginSlash.push({ label: def.label, insert: def.insert });
        }
      },
      registerCommand(def) {
        if (
          def &&
          typeof def.id === 'string' &&
          typeof def.title === 'string' &&
          typeof def.run === 'function'
        ) {
          pluginCmds.push({
            id: plugin.id + ':' + def.id,
            title: def.title,
            pluginName: plugin.name,
            run: def.run,
          });
        }
      },
      registerMarkdownTransform(fn) {
        if (typeof fn === 'function') pluginMd.push(fn);
      },
      addStyle(css) {
        if (typeof document === 'undefined' || typeof css !== 'string') return;
        const el = document.createElement('style');
        el.dataset.tnotePlugin = plugin.id;
        el.textContent = css;
        document.head.appendChild(el);
        pluginStyles.push(el);
      },
      notify(msg) {
        host.notify?.(String(msg || ''));
      },
      onDispose(fn) {
        if (typeof fn === 'function') disposers.push(fn);
      },
    };
    try {
      const fn = new Function('tnote', 'exports', plugin.script);
      const exp = {};
      fn(api, exp);
      if (typeof exp.activate === 'function') exp.activate(api);
      if (typeof exp.deactivate === 'function') disposers.push(() => exp.deactivate(api));
      activePlugins.set(plugin.id, { script: plugin.script, disposers });
    } catch (err) {
      disposePlugin(plugin.id);
      host.notify?.('Plugin ' + plugin.name + ': ' + (err.message || String(err)));
    }
  }
  for (const id of [...activePlugins.keys()]) {
    if (!nextIds.has(id)) disposePlugin(id);
  }
}

export function disposeAllPlugins() {
  for (const id of [...activePlugins.keys()]) disposePlugin(id);
}

export const hasMarkdownTransforms = () => [...markdownTransforms.values()].some((f) => f.length);
