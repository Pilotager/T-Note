'use strict';
const { decisionFromFence } = require('../../shared/decisions.cjs');
let parser;
function listDecisions(body) {
  if (!body.includes('decision')) return [];
  parser ??= require('markdown-it')();
  const lines = body.split(/\r\n?|\n/);
  return parser
    .parse(body, {})
    .map((token) => decisionFromFence(token, lines))
    .filter(Boolean);
}
module.exports = { listDecisions };
