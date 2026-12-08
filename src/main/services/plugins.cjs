'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { convertTheme } = require('./theme.cjs');
const { atomicFile } = require('./sync.cjs');

const manifestName = 't-note-plugin.json';

function findManifest(dir) {
  if (fs.existsSync(path.join(dir, manifestName))) return manifestName;
  const previous = fs.readdirSync(dir).filter(name => /^[a-z][a-z0-9-]*note-plugin\.json$/i.test(name));
  return previous.length === 1 ? previous[0] : undefined;
}

function loadPlugin(dir, disabledPlugins, filename = findManifest(dir)) {
  if (!filename) throw Error('Invalid plugin manifest.');
  const filePath = path.join(dir, filename);
  if (!fs.lstatSync(filePath).isFile() || fs.statSync(filePath).size > 512 * 1024)
    throw Error('Invalid plugin manifest.');
  const obj = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (
    typeof obj.id !== 'string' ||
    !/^[a-z][a-z0-9-]{0,63}$/.test(obj.id) ||
    typeof obj.name !== 'string' ||
    !obj.name.trim()
  )
    throw Error('The manifest needs an id and name.');
  if (
    obj.commands &&
    (!Array.isArray(obj.commands) ||
      obj.commands.some(
        (c) =>
          !c || typeof c.id !== 'string' || typeof c.title !== 'string' || typeof c.insert !== 'string',
      ))
  )
    throw Error('Invalid Markdown command definitions.');
  const css = typeof obj.css === 'string' ? obj.css : '';
  if (/@import\b|url\s*\(/i.test(css)) throw Error('Theme CSS must be self-contained.');
  let script = '';
  let entry = '';
  if (typeof obj.entry === 'string' && obj.entry.trim()) {
    const rel = obj.entry.trim();
    if (path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..'))
      throw Error('Invalid plugin entry file path.');
    const resolvedDir = fs.realpathSync(dir);
    const scriptPath = path.resolve(resolvedDir, rel);
    if (!scriptPath.startsWith(resolvedDir + path.sep) || !fs.existsSync(scriptPath))
      throw Error('Plugin entry file not found.');
    const stat = fs.lstatSync(scriptPath);
    if (!stat.isFile() || stat.size > 512 * 1024) throw Error('Invalid plugin entry file.');
    script = fs.readFileSync(scriptPath, 'utf8');
    entry = rel;
  }
  return {
    id: obj.id,
    name: obj.name,
    // Older imports stored a generated description when the theme had none.
    description: obj.kind === 'theme' && /^[a-z]+ v6 theme$/i.test(obj.description)
      ? ''
      : String(obj.description || ''),
    css,
    entry,
    script,
    commands: obj.commands || [],
    kind: obj.kind === 'theme' ? 'theme' : 'extension',
    appearance: obj.appearance === 'light' ? 'light' : 'dark',
    swatches: Array.isArray(obj.swatches) ? obj.swatches.slice(0, 3) : [],
    enabled: !disabledPlugins.includes(obj.id),
  };
}

function listPlugins(pluginDir, disabledPlugins) {
  return fs
    .readdirSync(pluginDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((dir) => {
      try {
        return [loadPlugin(path.join(pluginDir, dir.name), disabledPlugins)];
      } catch {
        return [];
      }
    });
}

async function importPlugin({ pluginDir, disabledPlugins, chooseFolder, onChanged }) {
  const source = await chooseFolder('Choose a plugin or theme folder');
  if (!source) return null;
  const filename = findManifest(source);
  const def = filename
    ? loadPlugin(source, disabledPlugins, filename)
    : convertTheme(source);
  const target = path.join(pluginDir, def.id);
  if (fs.existsSync(target)) throw Error('A plugin with that ID is already installed.');
  fs.mkdirSync(target);
  try {
    const { script, enabled, ...manifest } = def;
    atomicFile(path.join(target, manifestName), manifest);
    if (def.entry && script) {
      const destScript = path.join(target, def.entry);
      fs.mkdirSync(path.dirname(destScript), { recursive: true });
      fs.writeFileSync(destScript, script, 'utf8');
    }
  } catch (e) {
    fs.rmSync(target, { recursive: true, force: true });
    throw e;
  }
  onChanged({ type: 'settings' });
  return def;
}

function resolveThemeAppearance(id, pluginList) {
  if (id === 'system' || id === 'light' || id === 'dark') return id;
  if (id === 'kanagawa') return 'dark';
  return (
    pluginList.find((plugin) => plugin.id === id && plugin.enabled && plugin.kind === 'theme')?.appearance ||
    'dark'
  );
}

module.exports = { loadPlugin, listPlugins, importPlugin, resolveThemeAppearance };
