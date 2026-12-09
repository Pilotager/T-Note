import hljs from '../../lib/hljs.js';

const FENCE_LINE_RE = /^ {0,3}```(.*)$/;

const DISPLAY_NAMES = {
  abnf: 'ABNF',
  accesslog: 'Access Log',
  actionscript: 'ActionScript',
  ada: 'Ada',
  angelscript: 'AngelScript',
  apache: 'Apache',
  applescript: 'AppleScript',
  arcade: 'Arcade',
  arduino: 'Arduino',
  armasm: 'ARM Assembly',
  asciidoc: 'AsciiDoc',
  aspectj: 'AspectJ',
  autohotkey: 'AutoHotkey',
  autoit: 'AutoIt',
  avrasm: 'AVR Assembly',
  awk: 'Awk',
  bash: 'Shell',
  basic: 'BASIC',
  bnf: 'BNF',
  brainfuck: 'Brainfuck',
  c: 'C',
  cal: 'C/AL',
  capnproto: "Cap'n Proto",
  ceylon: 'Ceylon',
  clean: 'Clean',
  clojure: 'Clojure',
  cmake: 'CMake',
  coffeescript: 'CoffeeScript',
  coq: 'Coq',
  cos: 'Caché Object Script',
  cpp: 'C++',
  crmsh: 'crmsh',
  crystal: 'Crystal',
  csharp: 'C#',
  csp: 'CSP',
  css: 'CSS',
  d: 'D',
  dart: 'Dart',
  delphi: 'Delphi',
  diff: 'Diff',
  django: 'Django',
  dns: 'DNS Zone',
  dockerfile: 'Dockerfile',
  dos: 'Batch',
  dsconfig: 'dsconfig',
  dts: 'Device Tree',
  dust: 'Dust',
  ebnf: 'EBNF',
  elixir: 'Elixir',
  elm: 'Elm',
  erb: 'ERB',
  erlang: 'Erlang',
  excel: 'Excel',
  fix: 'FIX',
  flix: 'Flix',
  fortran: 'Fortran',
  fsharp: 'F#',
  gams: 'GAMS',
  gauss: 'GAUSS',
  gcode: 'G-code',
  gherkin: 'Gherkin',
  glsl: 'GLSL',
  gml: 'GML',
  go: 'Go',
  golo: 'Golo',
  gradle: 'Gradle',
  graphql: 'GraphQL',
  groovy: 'Groovy',
  haml: 'Haml',
  handlebars: 'Handlebars',
  haskell: 'Haskell',
  haxe: 'Haxe',
  hsp: 'HSP',
  http: 'HTTP',
  hy: 'Hy',
  inform7: 'Inform 7',
  ini: 'INI / TOML',
  irpf90: 'IRPF90',
  isbl: 'ISBL',
  java: 'Java',
  javascript: 'JavaScript',
  'jboss-cli': 'JBoss CLI',
  json: 'JSON',
  julia: 'Julia',
  kotlin: 'Kotlin',
  lasso: 'Lasso',
  latex: 'LaTeX',
  ldif: 'LDIF',
  leaf: 'Leaf',
  less: 'Less',
  lisp: 'Lisp',
  livecodeserver: 'LiveCode',
  livescript: 'LiveScript',
  llvm: 'LLVM IR',
  lsl: 'LSL',
  lua: 'Lua',
  makefile: 'Makefile',
  markdown: 'Markdown',
  mathematica: 'Mathematica',
  matlab: 'MATLAB',
  maxima: 'Maxima',
  mel: 'MEL',
  mercury: 'Mercury',
  mermaid: 'Mermaid',
  mipsasm: 'MIPS Assembly',
  mizar: 'Mizar',
  mojolicious: 'Mojolicious',
  monkey: 'Monkey',
  moonscript: 'MoonScript',
  n1ql: 'N1QL',
  nginx: 'Nginx',
  nim: 'Nim',
  nix: 'Nix',
  nsis: 'NSIS',
  objectivec: 'Objective-C',
  ocaml: 'OCaml',
  openscad: 'OpenSCAD',
  oxygene: 'Oxygene',
  parser3: 'Parser3',
  perl: 'Perl',
  pf: 'PF',
  pgsql: 'PostgreSQL',
  php: 'PHP',
  plaintext: 'Plain text',
  pony: 'Pony',
  powershell: 'PowerShell',
  processing: 'Processing',
  profile: 'Python Profiler',
  prolog: 'Prolog',
  properties: 'Properties',
  protobuf: 'Protocol Buffers',
  puppet: 'Puppet',
  purebasic: 'PureBASIC',
  python: 'Python',
  q: 'Q',
  qml: 'QML',
  r: 'R',
  reasonml: 'ReasonML',
  rib: 'RenderMan RIB',
  roboconf: 'Roboconf',
  routeros: 'RouterOS',
  rsl: 'RenderMan RSL',
  ruby: 'Ruby',
  ruleslanguage: 'Oracle Rules',
  rust: 'Rust',
  sas: 'SAS',
  scala: 'Scala',
  scheme: 'Scheme',
  scilab: 'Scilab',
  scss: 'SCSS',
  shell: 'Shell Session',
  smali: 'Smali',
  smalltalk: 'Smalltalk',
  sml: 'SML',
  sqf: 'SQF',
  sql: 'SQL',
  stan: 'Stan',
  stata: 'Stata',
  step21: 'STEP Part 21',
  stylus: 'Stylus',
  subunit: 'SubUnit',
  swift: 'Swift',
  taggerscript: 'Tagger Script',
  tap: 'TAP',
  tcl: 'Tcl',
  thrift: 'Thrift',
  tp: 'TP',
  twig: 'Twig',
  typescript: 'TypeScript',
  vala: 'Vala',
  vbnet: 'VB.NET',
  vbscript: 'VBScript',
  verilog: 'Verilog',
  vhdl: 'VHDL',
  vim: 'Vim Script',
  wasm: 'WebAssembly',
  wren: 'Wren',
  x86asm: 'x86 Assembly',
  xl: 'XL',
  xml: 'HTML / XML',
  xquery: 'XQuery',
  yaml: 'YAML',
  zephir: 'Zephir',
};

const EXTRA_ALIASES = [
  ['html', 'HTML'],
  ['jsx', 'JSX'],
  ['tsx', 'TSX'],
  ['toml', 'TOML'],
  ['vue', 'Vue'],
  ['svelte', 'Svelte'],
  ['mermaid', 'Mermaid'],
  ['math', 'Math / LaTeX'],
];

let cachedLanguageCatalog = null;

export function getCodeLanguageCatalog() {
  if (cachedLanguageCatalog) return cachedLanguageCatalog;
  const entries = new Map();
  const add = (key, display) => {
    const clean = String(key || '').trim();
    if (!clean) return;
    if (!entries.has(clean)) entries.set(clean, display);
  };

  for (const [id, display] of Object.entries(DISPLAY_NAMES)) {
    if (id === 'plaintext') continue;
    add(id, display);
  }
  for (const id of hljs.listLanguages()) {
    if (id === 'plaintext') continue;
    const def = hljs.getLanguage(id);
    const display = DISPLAY_NAMES[id] || def?.name || id;
    add(id, display);
    for (const alias of def?.aliases || []) {
      add(alias, display);
    }
  }
  for (const [alias, display] of EXTRA_ALIASES) {
    add(alias, display);
  }

  cachedLanguageCatalog = [...entries.entries()]
    .map(([token, display]) => ({ token, display }))
    .sort((a, b) => a.token.localeCompare(b.token));
  return cachedLanguageCatalog;
}

export function hasClosingFence(doc, lineEndPos) {
  const startLine = doc.lineAt(lineEndPos).number + 1;
  if (startLine > doc.lines) return false;
  let inside = true;
  let foundClosing = false;
  for (let n = startLine; n <= doc.lines; n++) {
    const match = FENCE_LINE_RE.exec(doc.line(n).text);
    if (!match) continue;
    const hasInfo = (match[1] ?? '').trim() !== '';
    if (!inside) {
      inside = true;
    } else if (hasInfo) {
      return false;
    } else {
      inside = false;
      foundClosing = true;
    }
  }
  return foundClosing && !inside;
}

export function extractInnerCode(raw) {
  const lines = String(raw || '').split('\n');
  if (lines.length >= 2 && /^ {0,3}(?:`{3,}|~{3,})/.test(lines[0])) {
    lines.shift();
    if (lines.length > 0 && /^ {0,3}(?:`{3,}|~{3,})\s*$/.test(lines.at(-1))) {
      lines.pop();
    }
  }
  return lines.join('\n');
}
