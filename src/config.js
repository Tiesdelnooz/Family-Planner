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

// Calendars of the kids or the whole family are shown in full colour, unless the settings menu says otherwise.
export const brightByName = (name) => /^(alle|everyone|family|iedereen|familie|gezin|allemaal|samen|kinder|kind|kids|kinderen)$/i.test(name);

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

export function tomorrow(timeZone, now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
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
