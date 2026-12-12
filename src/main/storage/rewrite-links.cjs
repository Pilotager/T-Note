'use strict';

// Rewrite link destinations while preserving the original Markdown, including code examples.
function rewriteLinks(markdown, rewrite, { bareLinks = false, label } = {}) {
  let fence = null;
  return markdown
    .split(/(?<=\n)/)
    .map((line) => {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (
          marker[1][0] === fence[0] &&
          marker[1].length >= fence.length &&
          line.slice(marker[0].length).trim() === ''
        )
          fence = null;
        return line;
      }
      if (fence || /^ {4}|^\t/.test(line)) return line;
      const rewriteOne = (dest, image) => {
        const url = dest.startsWith('<') ? dest.slice(1, -1) : dest;
        const next = rewrite(url, image);
        return next === url ? dest : next;
      };
      // Inline code is one token here, so links in a code span are left alone.
      return line.replace(
        /(`+)([^\n]*?)\1|(!?\[[^\]\n]*(?:\\\][^\]\n]*)*\]\(\s*)(<[^>\n]+>|(?:[^\s()\\]+|\\.|\([^()\n]*\))+)|^( {0,3}\[[^\]\n]+\]:\s*)(<[^>\n]+>|\S+)|(\b[a-z][a-z0-9+.-]*:\/\/(?:note[/:]|file[/:])[^\s<>()]+)/gi,
        (all, ticks, _code, prefix, url, ref, refurl, bare) => {
          if (bare) return bareLinks ? rewrite(bare, false) : bare;
          if (ticks) return all;
          if (ref) return ref + rewriteOne(refurl, true);
          const image = prefix.startsWith('!');
          const next = label && !image ? label(url.replace(/^<|>$/g, '')) : null;
          if (next != null)
            prefix = '[' + String(next).replace(/[\\[\]]/g, '\\$&') + prefix.slice(prefix.lastIndexOf(']'));
          return prefix + rewriteOne(url, image);
        },
      );
    })
    .join('');
}

module.exports = { rewriteLinks };
