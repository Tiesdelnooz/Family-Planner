// CALENDARS looks like "Alex=https://…/basic.ics; Kids=; Everyone=https://…/basic.ics".
// A name without an address is a person who has no calendar of their own.
// An address without a name belongs to everyone ("Alle"). An address is never used as a name,
// because names are shown on the screen.
const ADDRESS = /(https?|webcal):\/\/\S+/i;
const trim = (text) => text.replace(/^[\s"'<=:]+|[\s"'<>=:]+$/g, '');

export function parseCalendars(text = '') {
  return text.split(/[;\n]+/).map((line) => {
    const found = line.match(ADDRESS);
    if (!found) {
      const name = trim(line);
      return { name: /[@/]/.test(name) ? '' : name, url: '' };
    }
    const url = trim(found[0]).replace(/,$/, '').replace(/^webcal:/i, 'https:');
    const usable = /^(https:\/\/|http:\/\/localhost[:/])/i.test(url);
    return { name: trim(line.slice(0, found.index)) || 'Alle', url: usable ? url : '' };
  }).filter((c) => c.name);
}
