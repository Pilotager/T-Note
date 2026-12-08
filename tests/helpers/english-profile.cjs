// The original desktop flows assert English labels. The bilingual flow covers system-language detection.
const { openLibrary } = require('../../src/main/storage/library.cjs');
module.exports = function useEnglishProfile(directory) {
  const lib = openLibrary(directory);
  try {
    lib.command('prefs.set', { key: 'language', value: 'en' });
  } finally {
    lib.close();
  }
};
