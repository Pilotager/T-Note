'use strict';

const path = require('node:path');

const EXTENSION_LANGUAGES = {
  js: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  tsx: 'tsx',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  md: 'markdown',
  sh: 'bash',
  yml: 'yaml',
};

async function fetchGithubSnippet({ payload, readSecret, fetcher }) {
  const url = new URL(payload.url);
  if (url.origin !== 'https://github.com' || url.username || url.password)
    throw Error('Enter a github.com source file URL.');
  const match = url.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
  const lines = url.hash.match(/^#L(\d+)(?:-L(\d+))?$/);
  if (!match || !lines) throw Error('Select a source line or line range on GitHub first.');
  const parts = match[3].split('/').map(decodeURIComponent);
  if (parts.length < 2 || parts.some((x) => !x || x === '.' || x === '..'))
    throw Error('Invalid source file URL.');
  const owner = encodeURIComponent(decodeURIComponent(match[1]));
  const repo = encodeURIComponent(decodeURIComponent(match[2]));
  const api = 'https://api.github.com/repos/' + owner + '/' + repo + '/contents/';
  const key = readSecret('githubToken');
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': 'T-Note',
    'x-github-api-version': '2022-11-28',
  };
  if (key) headers.authorization = 'Bearer ' + key;
  let data;
  let filename;
  let matchedRef = '';
  // The web URL does not mark where a branch with slashes ends.
  for (let split = 1; split < Math.min(parts.length, 12); split++) {
    const ref = parts.slice(0, split).join('/');
    filename = parts.slice(split).join('/');
    const response = await fetcher(
      api + parts.slice(split).map(encodeURIComponent).join('/') + '?ref=' + encodeURIComponent(ref),
      { headers, redirect: 'error', signal: AbortSignal.timeout(15000) },
    );
    if (response.status === 404) continue;
    if (!response.ok)
      throw Error('GitHub returned HTTP ' + response.status + '. Check your repository access.');
    data = await response.json();
    matchedRef = ref;
    break;
  }
  if (data?.type !== 'file' || data?.encoding !== 'base64' || !data.content)
    throw Error('GitHub did not return a text file; check its size, path and access.');
  const source = Buffer.from(data.content, 'base64').toString('utf8').replace(/\r\n/g, '\n').split('\n');
  const start = Number(lines[1]);
  const end = Number(lines[2] || lines[1]);
  if (start < 1 || end < start || end > source.length || end - start > 2000)
    throw Error('Invalid line range (up to 2,001 lines).');
  const text = source.slice(start - 1, end).join('\n');
  const ext = path.extname(filename).slice(1).toLowerCase();
  const lang = EXTENSION_LANGUAGES[ext] || ext.replace(/[^a-z0-9]/g, '');
  const fence = '`'.repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), (x) => x[0].length + 1)));
  const isCommit = /^[a-f0-9]{40}$/i.test(matchedRef);
  const metaParts = [
    'filename="' + filename.replace(/"/g, '\\"') + '"',
    'url="' + url.href.replace(/"/g, '%22') + '"',
    'line="' + (start === end ? String(start) : start + '-' + end) + '"',
  ];
  if (matchedRef) {
    metaParts.push((isCommit ? 'commit="' : 'branch="') + matchedRef.replace(/"/g, '\\"') + '"');
  }
  const markdown = fence + (lang || 'text') + ' ' + metaParts.join(' ') + '\n' + text + '\n' + fence;
  return { markdown, language: lang, start, end, filename, ref: matchedRef };
}

module.exports = { fetchGithubSnippet };
