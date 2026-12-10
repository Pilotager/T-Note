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

let fullLoaded = false;
let fullPromise = null;
const listeners = new Set();

export function onHljsReady(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function ensureLanguage(lang) {
  if (!lang || lang === 'mermaid' || lang === 'plaintext' || hljs.getLanguage(lang) || fullLoaded) {
    return false;
  }
  if (!fullPromise) {
    fullPromise = import('highlight.js')
      .then((mod) => {
        const full = mod.default || mod;
        for (const id of full.listLanguages()) {
          if (!hljs.getLanguage(id)) {
            const def = full.getLanguage(id);
            if (def) hljs.registerLanguage(id, () => def);
          }
        }
        fullLoaded = true;
        for (const fn of listeners) fn();
      })
      .catch(() => {
        fullPromise = null;
      });
  }
  return true;
}

export { hljs };
export default hljs;
