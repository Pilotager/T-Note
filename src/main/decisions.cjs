'use strict';
const { decisionFromFence } = require('../shared/decisions.cjs');
let parser;
function listDecisions(body) {
  if (!/^ {0,3}(?:`{3,}|~{3,})[ \t]*decision[ \t]*$/m.test(body)) return [];
  parser ??= require('markdown-it')();
  const lines = body.split(/\r\n?|\n/);
  return parser
    .parse(body, {})
    .map((token) => decisionFromFence(token, lines))
    .filter(Boolean);
}
module.exports = { listDecisions };
