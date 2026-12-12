const { pinyin } = require('pinyin-pro');
exports.keys = (title) => {
  const parts = pinyin(title, { toneType: 'none', type: 'array', nonZh: 'consecutive' });
  return ' ' + parts.join('') + ' ' + parts.map((s) => s[0]).join('');
};
