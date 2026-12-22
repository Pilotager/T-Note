'use strict';
const path = require('node:path');
const fs = require('node:fs');
const execFile = require('node:util').promisify(require('node:child_process').execFile);
const { atomicFile } = require('./sync.cjs');
const { editors, resolveProjects } = require('../../shared/projects.cjs');

async function git(root, args) {
  const { stdout } = await execFile(
    '/usr/bin/git',
    ['--no-pager', '--no-optional-locks', '--literal-pathspecs', '-C', root, ...args],
    {
      timeout: 4500,
      maxBuffer: 65536,
      env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, GIT_TERMINAL_PROMPT: '0' },
    },
  );
  return stdout.trim();
}

async function resolveFile(root, filename) {
  if (
    typeof filename !== 'string' ||
    !filename ||
    path.isAbsolute(filename) ||
    /[\x00-\x1f\\:]/.test(filename) ||
    filename.split('/').some((s) => s === '..' || s.toLowerCase() === '.git')
  )
    throw Error('Use a relative path inside the linked repository.');
  const file = await fs.promises.realpath(path.join(root, filename)).catch(() => null);
  if (
    !file ||
    !file.startsWith(root + '/') ||
    file.includes('/.git/') ||
    !(await fs.promises.stat(file)).isFile()
  )
    throw Error('File not found in the linked repository.');
  return file;
}

function createProjects({ userDir, library, chooseDirectory, shell, onChanged }) {
  const file = path.join(userDir, 'local-projects.json');
  let links = [];
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(data))
      links = data.filter(
        (link) =>
          link &&
          typeof link.root === 'string' &&
          path.isAbsolute(link.root) &&
          Object.hasOwn(editors, link.editor),
      );
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('Unable to load local project bindings.');
  }
  function save(next) {
    atomicFile(file, next);
    links = next;
    onChanged({ type: 'projects' });
  }
  return async function projects(name, { bookId, editor, filename, line } = {}) {
    if (name === 'project.list') return links;
    const books = library.books();
    if (!books.some((b) => b.id === bookId)) throw Error('Select a notebook first.');
    const link = resolveProjects(books, links).get(bookId);
    if (name === 'project.unlink') return save(links.filter((l) => l.bookId !== bookId));
    if (name === 'project.link' || name === 'project.editor') {
      if (!Object.hasOwn(editors, editor)) throw Error('Choose a code editor.');
      let root = link?.root;
      if (name === 'project.link') {
        const dir = await chooseDirectory('Select the root of a Git repository');
        if (!dir) return false;
        root = await fs.promises.realpath(dir);
        const gitRoot = await git(root, ['rev-parse', '--show-toplevel']).catch(() => null);
        if (!gitRoot || (await fs.promises.realpath(gitRoot)) !== root)
          throw Error('Select the root of a Git repository');
      }
      if (!root) throw Error('Link a Git repository first.');
      save([...links.filter((l) => l.bookId !== bookId), { bookId, root, editor }]);
      return true;
    }
    if (!link || !Object.hasOwn(editors, link.editor)) throw Error('Link a Git repository first.');
    const target = await resolveFile(link.root, filename);
    if (name === 'project.open') {
      if (!Number.isSafeInteger(line) || line < 1) throw Error('Invalid line number.');
      const encoded = target.split('/').map(encodeURIComponent).join('/');
      await shell.openExternal(link.editor + '://file' + encoded + ':' + line + ':1').catch(() => {
        throw Error('Could not open the selected editor. Check your project settings.');
      });
      return;
    }
    if (name === 'project.commit') {
      const info = await git(link.root, [
        'log',
        '-1',
        '--format=%h%x00%s',
        '--',
        path.relative(link.root, target),
      ]).catch(() => '');
      if (!info) return null;
      const [hash, subject] = info.split('\0');
      return { hash, subject: subject.slice(0, 200) };
    }
    throw Error('Unknown project action.');
  };
}
module.exports = { createProjects, resolveFile };
