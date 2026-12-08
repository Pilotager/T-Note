'use strict';

const IPC_PREFIX = 'fold:';

const CHANNELS = {
  clipboardText: 'fold:clipboard-text',
  load: 'fold:load',
  command: 'fold:command',
  edit: 'fold:edit',
  service: 'fold:service',
  file: 'fold:file',
  system: 'fold:system',
  action: 'fold:action',
  changed: 'fold:changed',
  saved: 'fold:saved',
  error: 'fold:error',
  language: 'fold:language',
};

const SCHEMES = {
  ui: 't-note-ui',
  asset: 't-note-asset',
  app: 't-note',
};

const UI_ORIGIN = `${SCHEMES.ui}://app/`;
const PAGE_URL = `${UI_ORIGIN}index.html`;
const LANGUAGE_ARG_PREFIX = '--t-note-language=';

module.exports = {
  IPC_PREFIX,
  CHANNELS,
  SCHEMES,
  UI_ORIGIN,
  PAGE_URL,
  LANGUAGE_ARG_PREFIX,
};
