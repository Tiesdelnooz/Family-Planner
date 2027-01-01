// CALENDARS looks like "Alex=https://…/basic.ics; Kids=; Everyone=https://…/basic.ics".
// A name without an address is a person who has no calendar of their own.
// An address without a name belongs to everyone ("Alle"). An address is never used as a name,
// because names are shown on the screen.
const ADDRESS = /(https?|webcal):\/\/\S+/i;
const trim = (text) => text.replace(/^[\s"'<=:]+|[\s"'<>=:]+$/g, '');

// A usable calendar address, or '' if it isn't one.
export function cleanAddress(text) {
  const url = trim(text).replace(/,$/, '').replace(/^webcal:/i, 'https:');
  return /^(https:\/\/|http:\/\/localhost[:/])\S+$/i.test(url) && URL.canParse(url) ? url : '';
}
// A name for a tag, or '' if it can't be one.
export function cleanName(text) {
  const name = text.replace(/\s+/g, ' ').trim();
  return name.length > 20 || /[@/]/.test(name) ? '' : name;
}

// The first colour nobody in the list has.
export function freeColour(list) {
  let colour = 0;
  while (list.some((p) => p.colour === colour)) colour++;
  return colour;
}
// A photo arrives as base64 and must be a small JPEG. Returns null for anything else.
export function photoBytes(text) {
  if (typeof text !== 'string' || text.length > 300_000 || !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  try { return Uint8Array.from(atob(text), (c) => c.charCodeAt(0)); } catch { return null; }
}

export const today = (timeZone, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const tomorrow = (timeZone, now) => new Date(Date.parse(today(timeZone, now)) + 86400000).toISOString().slice(0, 10);

const isDate = (text) => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(text).getTime() > 0 && new Date(text).toISOString().startsWith(text);
// What changes about a to-do: only the fields that were sent. Returns null when something is wrong.
export function readTodo(body) {
  if (!body || typeof body !== 'object') return null;
  if (body.gone === true) return { gone: true };
  const out = {};
  if (body.isNew === true) out.isNew = true;
  if ('text' in body) {
    out.text = typeof body.text === 'string' ? body.text.trim().replace(/\s+/g, ' ') : '';
    if (!out.text || out.text.length > 100) return null;
  }
  for (const field of ['since', 'due', 'done']) {
    if (!(field in body)) continue;
    if (!isDate(body[field]) && (body[field] !== null || field === 'since')) return null;
    out[field] = body[field];
  }
  if ('someday' in body) {
    if (typeof body.someday !== 'boolean') return null;
    out.someday = body.someday;
  }
  if (out.isNew ? !out.text || !out.since : !Object.keys(out).length) return null;
  return out;
}
// Monday is 0.
export const weekdayOf = (date) => (new Date(date).getUTCDay() + 6) % 7;

export function parseCalendars(text = '') {
  return text.split(/[;\n]+/).map((line) => {
    const found = line.match(ADDRESS);
    if (!found) {
      const name = trim(line);
      return { name: /[@/]/.test(name) ? '' : name, url: '' };
    }
    return { name: trim(line.slice(0, found.index)) || 'Alle', url: cleanAddress(found[0]) };
  }).filter((c) => c.name);
}
