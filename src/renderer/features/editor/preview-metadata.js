function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatMetadataDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return (
    date.getFullYear() +
    '-' +
    pad2(date.getMonth() + 1) +
    '-' +
    pad2(date.getDate()) +
    ' ' +
    pad2(date.getHours()) +
    ':' +
    pad2(date.getMinutes()) +
    ':' +
    pad2(date.getSeconds())
  );
}

export function parseMetadataDateTime(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return NaN;
  const local = text.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/,
  );
  if (local) {
    const year = Number(local[1]);
    const month = Number(local[2]);
    const day = Number(local[3]);
    const hour = local[4] == null ? 0 : Number(local[4]);
    const minute = local[5] == null ? 0 : Number(local[5]);
    const second = local[6] == null ? 0 : Number(local[6]);
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31 ||
      hour > 23 ||
      minute > 59 ||
      second > 59
    ) {
      return NaN;
    }
    const date = new Date(year, month - 1, day, hour, minute, second, 0);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return NaN;
    }
    return date.getTime();
  }
  const timestamp = new Date(text).getTime();
  return Number.isNaN(timestamp) ? NaN : timestamp;
}
