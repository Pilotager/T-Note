const mapModes = { n: 'normal', i: 'insert', v: 'visual', o: 'operatorPending', '': undefined };

export function parseVimMappings(source = '') {
  const result = [];
  for (const [index, raw] of String(source).split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('"')) continue;
    const match = line.match(/^:?(n|v|i|o)?(map|noremap)\s+(\S+)\s+(.+)$/);
    if (!match) throw new Error('Invalid Vim mapping on line ' + (index + 1) + '. Example: imap jj <Esc>');
    if (match[1] && match[3].length > 1 && match[3].startsWith(':')) {
      throw new Error('An Ex command alias on line ' + (index + 1) + ' must use map without a mode prefix.');
    }
    result.push({
      mode: mapModes[match[1] || ''],
      recursive: match[2] === 'map',
      from: match[3],
      to: match[4],
    });
  }
  return result;
}

export function scrollVimPreview(element, command) {
  if (!element || !command.startsWith('vim:')) return false;
  switch (command) {
    case 'vim:move-to-start-of-file':
      element.scrollTop = 0;
      break;
    case 'vim:move-to-line':
      element.scrollTop = element.scrollHeight;
      break;
    case 'vim:scroll-down':
      element.scrollTop += 30;
      break;
    case 'vim:scroll-up':
      element.scrollTop -= 30;
      break;
    case 'vim:scroll-half-screen-down':
      element.scrollTop += element.clientHeight / 2;
      break;
    case 'vim:scroll-half-screen-up':
      element.scrollTop -= element.clientHeight / 2;
      break;
    case 'vim:scroll-full-screen-down':
      element.scrollTop += element.clientHeight;
      break;
    case 'vim:scroll-full-screen-up':
      element.scrollTop -= element.clientHeight;
      break;
    default:
      return false;
  }
  return true;
}
