import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scss from 'highlight.js/lib/languages/scss';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

const CORE_LANGUAGES = [
  ['bash', bash],
  ['c', c],
  ['cpp', cpp],
  ['csharp', csharp],
  ['css', css],
  ['diff', diff],
  ['dockerfile', dockerfile],
  ['go', go],
  ['ini', ini],
  ['java', java],
  ['javascript', javascript],
  ['json', json],
  ['kotlin', kotlin],
  ['markdown', markdown],
  ['php', php],
  ['python', python],
  ['ruby', ruby],
  ['rust', rust],
  ['scss', scss],
  ['sql', sql],
  ['swift', swift],
  ['typescript', typescript],
  ['xml', xml],
  ['yaml', yaml],
];

for (const [name, grammar] of CORE_LANGUAGES) {
  hljs.registerLanguage(name, grammar);
}

const IGNORED_LANGUAGES = new Set(['mermaid', 'plaintext', 'plain', 'text', 'txt', 'math', 'csv', 'none']);

const LANGUAGE_ALIASES = {
  sh: 'bash',
  zsh: 'bash',
  shellsession: 'shell',
  console: 'shell',
  ps: 'powershell',
  ps1: 'powershell',
  pwsh: 'powershell',
  pl: 'perl',
  pm: 'perl',
  ex: 'elixir',
  exs: 'elixir',
  erl: 'erlang',
  hs: 'haskell',
  clj: 'clojure',
  cljs: 'clojure',
  ml: 'ocaml',
  fs: 'fsharp',
  tex: 'latex',
  gql: 'graphql',
  proto: 'protobuf',
  mk: 'makefile',
  make: 'makefile',
  bat: 'dos',
  cmd: 'dos',
  objc: 'objectivec',
  mm: 'objectivec',
  vb: 'vbnet',
  f90: 'fortran',
  f95: 'fortran',
  jl: 'julia',
  toml: 'ini',
  vue: 'xml',
  svelte: 'xml',
  astro: 'xml',
  svg: 'xml',
  html: 'xml',
  tsx: 'typescript',
  jsx: 'javascript',
};

const LAZY_LANGUAGES = {
  apache: () => import('highlight.js/lib/languages/apache'),
  applescript: () => import('highlight.js/lib/languages/applescript'),
  armasm: () => import('highlight.js/lib/languages/armasm'),
  awk: () => import('highlight.js/lib/languages/awk'),
  clojure: () => import('highlight.js/lib/languages/clojure'),
  cmake: () => import('highlight.js/lib/languages/cmake'),
  coffeescript: () => import('highlight.js/lib/languages/coffeescript'),
  crystal: () => import('highlight.js/lib/languages/crystal'),
  d: () => import('highlight.js/lib/languages/d'),
  dart: () => import('highlight.js/lib/languages/dart'),
  delphi: () => import('highlight.js/lib/languages/delphi'),
  django: () => import('highlight.js/lib/languages/django'),
  dns: () => import('highlight.js/lib/languages/dns'),
  dos: () => import('highlight.js/lib/languages/dos'),
  elixir: () => import('highlight.js/lib/languages/elixir'),
  elm: () => import('highlight.js/lib/languages/elm'),
  erb: () => import('highlight.js/lib/languages/erb'),
  erlang: () => import('highlight.js/lib/languages/erlang'),
  fortran: () => import('highlight.js/lib/languages/fortran'),
  fsharp: () => import('highlight.js/lib/languages/fsharp'),
  glsl: () => import('highlight.js/lib/languages/glsl'),
  gradle: () => import('highlight.js/lib/languages/gradle'),
  graphql: () => import('highlight.js/lib/languages/graphql'),
  groovy: () => import('highlight.js/lib/languages/groovy'),
  handlebars: () => import('highlight.js/lib/languages/handlebars'),
  haskell: () => import('highlight.js/lib/languages/haskell'),
  http: () => import('highlight.js/lib/languages/http'),
  julia: () => import('highlight.js/lib/languages/julia'),
  latex: () => import('highlight.js/lib/languages/latex'),
  less: () => import('highlight.js/lib/languages/less'),
  lisp: () => import('highlight.js/lib/languages/lisp'),
  llvm: () => import('highlight.js/lib/languages/llvm'),
  lua: () => import('highlight.js/lib/languages/lua'),
  makefile: () => import('highlight.js/lib/languages/makefile'),
  matlab: () => import('highlight.js/lib/languages/matlab'),
  nginx: () => import('highlight.js/lib/languages/nginx'),
  nim: () => import('highlight.js/lib/languages/nim'),
  nix: () => import('highlight.js/lib/languages/nix'),
  objectivec: () => import('highlight.js/lib/languages/objectivec'),
  ocaml: () => import('highlight.js/lib/languages/ocaml'),
  perl: () => import('highlight.js/lib/languages/perl'),
  powershell: () => import('highlight.js/lib/languages/powershell'),
  prolog: () => import('highlight.js/lib/languages/prolog'),
  properties: () => import('highlight.js/lib/languages/properties'),
  protobuf: () => import('highlight.js/lib/languages/protobuf'),
  r: () => import('highlight.js/lib/languages/r'),
  scala: () => import('highlight.js/lib/languages/scala'),
  scheme: () => import('highlight.js/lib/languages/scheme'),
  shell: () => import('highlight.js/lib/languages/shell'),
  stylus: () => import('highlight.js/lib/languages/stylus'),
  tcl: () => import('highlight.js/lib/languages/tcl'),
  thrift: () => import('highlight.js/lib/languages/thrift'),
  twig: () => import('highlight.js/lib/languages/twig'),
  vbnet: () => import('highlight.js/lib/languages/vbnet'),
  verilog: () => import('highlight.js/lib/languages/verilog'),
  vhdl: () => import('highlight.js/lib/languages/vhdl'),
  vim: () => import('highlight.js/lib/languages/vim'),
  wasm: () => import('highlight.js/lib/languages/wasm'),
  x86asm: () => import('highlight.js/lib/languages/x86asm'),
};

const inFlight = new Map();
const listeners = new Set();

export function onHljsReady(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function ensureLanguage(rawLang) {
  const normalized = String(rawLang || '').trim().toLowerCase();
  if (!normalized || IGNORED_LANGUAGES.has(normalized) || hljs.getLanguage(normalized)) {
    return null;
  }
  const canonical = LANGUAGE_ALIASES[normalized] || normalized;
  if (hljs.getLanguage(canonical)) {
    if (canonical !== normalized) {
      hljs.registerAliases(normalized, { languageName: canonical });
    }
    return null;
  }
  const loader = LAZY_LANGUAGES[canonical];
  if (!loader) return null;
  let job = inFlight.get(canonical);
  if (!job) {
    job = loader()
      .then((mod) => {
        const grammar = mod.default || mod;
        if (typeof grammar === 'function' && !hljs.getLanguage(canonical)) {
          hljs.registerLanguage(canonical, grammar);
        }
        if (canonical !== normalized && hljs.getLanguage(canonical)) {
          hljs.registerAliases(normalized, { languageName: canonical });
        }
        inFlight.delete(canonical);
        for (const fn of listeners) fn();
      })
      .catch(() => {
        inFlight.delete(canonical);
      });
    inFlight.set(canonical, job);
  }
  return job;
}

export { hljs };
export default hljs;
